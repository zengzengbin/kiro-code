import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import type { AppSettings, KiroLoginEvent, KiroLoginMethod, PermissionMode, Project, Thread, ThreadMode } from '@shared/types';
import { AcpSessionManager } from './acp/manager';
import {
  createWorktree,
  getFileDiff,
  getGitStatusSummary,
  isGitRepository,
  listDirectoryEntries,
  listWorktrees,
  readWorkspaceFilePreview,
  removeWorktree,
  revertFile,
  searchWorkspaceFiles,
  stageFile,
  unstageFile,
} from './git/gitService';
import { discoverKiroResources, findKiroBinary, inspectKiroEnvironment, listKiroModels } from './kiro/discovery';
import { cleanArchivedAndOldCaches, inspectStorageDiskUsage } from './storage/maintenance';
import { AppStore } from './storage/store';
import { TerminalManager } from './terminal/ptyManager';

let mainWindow: BrowserWindow | null = null;
let store: AppStore;
let acpManager: AcpSessionManager;
let terminalManager: TerminalManager;
let activeLoginProc: ChildProcess | null = null;

function stripAnsi(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');
}

function sendToRenderer(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function createWindow(): void {
  const iconPath = path.join(__dirname, '../build/icon.ico');
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#f7f7f8',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function createProjectFromPath(folderPath: string): Promise<Project> {
  const normalized = path.resolve(folderPath);
  if (!fs.existsSync(normalized) || !fs.statSync(normalized).isDirectory()) {
    throw new Error(`目录不存在：${normalized}`);
  }
  const gitInfo = await isGitRepository(normalized);
  const now = Date.now();
  const project: Project = {
    id: crypto.randomUUID(),
    name: path.basename(normalized) || normalized,
    path: normalized,
    isGitRepo: gitInfo.isGitRepo,
    defaultBranch: gitInfo.branch,
    addedAt: now,
    lastOpenedAt: now,
  };
  return store.upsertProject(project);
}

function registerIpcHandlers(): void {
  ipcMain.handle('app:getInitialState', () => store.getState());
  ipcMain.handle('app:updateSettings', (_e, patch: Partial<AppSettings>) => store.updateSettings(patch));

  ipcMain.handle('kiro:inspectEnv', (_e, customPath?: string) =>
    inspectKiroEnvironment(customPath ?? store.getSettings().kiroBinaryPath)
  );
  ipcMain.handle('kiro:listModels', async (_e, customPath?: string) => {
    const res = await listKiroModels(customPath ?? store.getSettings().kiroBinaryPath);
    acpManager.registerModelCatalog(res.models);
    return res;
  });

  ipcMain.handle('kiro:cancelLogin', () => {
    if (activeLoginProc) {
      try {
        activeLoginProc.kill();
      } catch {
        // ignore
      }
      activeLoginProc = null;
    }
  });

  ipcMain.handle('os:openExternal', (_e, url: string) => shell.openExternal(url));

  ipcMain.handle('kiro:launchLogin', async (_e, method: KiroLoginMethod = 'google') => {
    const bin = findKiroBinary(store.getSettings().kiroBinaryPath);
    if (!bin) {
      return { started: false, message: '未检测到 kiro-cli，请先确认安装路径。' };
    }

    // Cancel any previous in-flight login process
    if (activeLoginProc) {
      try {
        activeLoginProc.kill();
      } catch {
        // ignore
      }
      activeLoginProc = null;
    }

    // Visible interactive terminal window (supports Pro / Enterprise Identity Center & manual choices)
    if (method === 'terminal') {
      if (process.platform === 'win32') {
        // Use cmd /c start so Windows allocates a real visible foreground console window from an Electron GUI app
        const escapedBin = bin.replace(/'/g, "''");
        spawn(
          'cmd.exe',
          ['/c', 'start', 'Kiro CLI Login', 'powershell.exe', '-NoExit', '-Command', `& '${escapedBin}' login`],
          { detached: true, stdio: 'ignore', windowsHide: false }
        ).unref();
      } else {
        spawn(bin, ['login'], { detached: true, stdio: 'ignore' }).unref();
      }
      const ev: KiroLoginEvent = {
        status: 'running',
        message: '已弹出可见终端窗口运行 kiro-cli login，请在终端选择登录方式并在浏览器完成授权后点击“检测登录状态”。',
      };
      sendToRenderer('kiro:loginEvent', ev);
      return { started: true, message: ev.message };
    }

    // Direct non-interactive OAuth login so kiro-cli skips the terminal TUI menu and launches browser immediately
    const args =
      method === 'google'
        ? ['login', '--social', 'google']
        : method === 'github'
        ? ['login', '--social', 'github']
        : ['login', '--license', 'free'];

    const proc = spawn(bin, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, NO_COLOR: '1' },
    });
    activeLoginProc = proc;

    let fullOutput = '';
    let authUrl: string | undefined;
    let userCode: string | undefined;
    let openedFallbackBrowser = false;

    const emitState = (status: KiroLoginEvent['status'], message: string) => {
      sendToRenderer('kiro:loginEvent', {
        status,
        message,
        output: fullOutput.trim(),
        authUrl,
        userCode,
      } satisfies KiroLoginEvent);
    };

    emitState('running', '正在拉起浏览器进行 Kiro 登录授权...');

    const handleChunk = (chunk: Buffer) => {
      const text = stripAnsi(chunk.toString('utf8'));
      fullOutput += text;

      const urlMatch = fullOutput.match(/https?:\/\/[^\s"'<>)\]]+/i);
      if (urlMatch && !authUrl) {
        authUrl = urlMatch[0].replace(/[.,;]+$/, '');
        // Guarantee browser opens even if kiro-cli fails to trigger ShellExecute in non-TTY mode
        if (!openedFallbackBrowser) {
          openedFallbackBrowser = true;
          void shell.openExternal(authUrl);
        }
      }

      const codeMatch = fullOutput.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/);
      if (codeMatch) {
        userCode = codeMatch[1];
      }

      emitState(
        'running',
        authUrl
          ? '已在浏览器打开登录页面，请在浏览器完成授权（若未弹出可点击下方链接）'
          : '正在向 Kiro 请求登录授权链接...'
      );
    };

    proc.stdout?.on('data', handleChunk);
    proc.stderr?.on('data', handleChunk);

    proc.on('error', (err) => {
      if (activeLoginProc === proc) activeLoginProc = null;
      emitState('error', `启动 kiro-cli login 失败：${err.message}`);
    });

    proc.on('exit', (code) => {
      if (activeLoginProc === proc) activeLoginProc = null;
      if (code === 0) {
        emitState('success', 'Kiro 账号登录成功！');
      } else {
        emitState('error', `登录流程已结束（退出码 ${code ?? -1}）。如未成功，可改用“在终端中手动登录”。`);
      }
    });

    return { started: true, message: '正在启动浏览器登录授权...' };
  });

  ipcMain.handle('kiro:discoverResources', (_e, projectCwd?: string) => discoverKiroResources(projectCwd));

  ipcMain.handle('project:pickFolder', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择项目文件夹',
      properties: ['openDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return createProjectFromPath(res.filePaths[0]);
  });

  ipcMain.handle('project:addPath', (_e, folderPath: string) => createProjectFromPath(folderPath));

  ipcMain.handle('project:delete', (_e, projectId: string) => {
    const threads = store.getThreads().filter((t) => t.projectId === projectId);
    for (const t of threads) {
      acpManager.disposeThread(t.id);
    }
    store.deleteProject(projectId);
  });

  ipcMain.handle(
    'thread:create',
    async (
      _e,
      input: {
        projectId: string;
        title?: string;
        mode: ThreadMode;
        agentName?: string;
        permissionMode?: PermissionMode;
      }
    ) => {
      const project = store.getProjects().find((p) => p.id === input.projectId);
      if (!project) throw new Error('项目不存在');

      let cwd = project.path;
      let worktreeBranch: string | undefined;
      let worktreePath: string | undefined;

      if (input.mode === 'worktree') {
        const wt = await createWorktree(project.path, input.title || 'thread');
        cwd = wt.worktreePath;
        worktreePath = wt.worktreePath;
        worktreeBranch = wt.branch;
      }

      const now = Date.now();
      const settings = store.getSettings();
      const thread: Thread = {
        id: crypto.randomUUID(),
        projectId: project.id,
        title: input.title?.trim() || '新线程',
        cwd,
        mode: input.mode,
        worktreeBranch,
        worktreePath,
        agentName: input.agentName || settings.defaultAgent,
        modelId: settings.defaultModel || 'auto',
        permissionMode: input.permissionMode || settings.defaultPermissionMode,
        status: 'idle',
        createdAt: now,
        updatedAt: now,
      };
      return store.upsertThread(thread);
    }
  );

  ipcMain.handle('thread:update', (_e, threadId: string, patch: Partial<Thread>) =>
    store.updateThread(threadId, patch)
  );
  ipcMain.handle('thread:archive', (_e, threadId: string) => {
    acpManager.disposeThread(threadId);
    return store.archiveThread(threadId);
  });
  ipcMain.handle('thread:restore', (_e, threadId: string) => store.restoreThread(threadId));

  ipcMain.handle('thread:delete', async (_e, threadId: string, removeWorktreeDir = false) => {
    const thread = store.getThread(threadId);
    acpManager.disposeThread(threadId);
    if (removeWorktreeDir && thread?.mode === 'worktree' && thread.worktreePath) {
      const project = store.getProjects().find((p) => p.id === thread.projectId);
      if (project) {
        try {
          await removeWorktree(project.path, thread.worktreePath);
        } catch {
          // best effort
        }
      }
    }
    store.deleteThread(threadId);
  });

  // ACP
  ipcMain.handle('acp:sendPrompt', (_e, threadId: string, text: string) =>
    acpManager.sendPrompt(threadId, text)
  );
  ipcMain.handle('acp:cancelTurn', (_e, threadId: string) => {
    acpManager.cancelTurn(threadId);
  });
  ipcMain.handle('acp:resetSession', (_e, threadId: string) => acpManager.resetSession(threadId));
  ipcMain.handle('acp:removeQueuedPrompt', (_e, threadId: string, promptId: string) => {
    acpManager.removeQueuedPrompt(threadId, promptId);
  });
  ipcMain.handle('acp:getThreadRuntimeInfo', (_e, threadId: string) => ({
    queue: acpManager.getQueue(threadId),
    acpCommands: acpManager.getAcpCommands(threadId),
    models: acpManager.getModels(threadId),
    ...acpManager.getEffortState(threadId),
    contextUsage: acpManager.getContextUsage(threadId),
    pendingPermissions: acpManager.getPendingPermissions(threadId),
  }));
  ipcMain.handle('acp:switchAgent', (_e, threadId: string, agentName: string) =>
    acpManager.switchAgent(threadId, agentName)
  );
  ipcMain.handle('acp:switchModel', (_e, threadId: string, modelId: string) =>
    acpManager.switchModel(threadId, modelId)
  );
  ipcMain.handle('acp:switchEffort', (_e, threadId: string, effortLevel: string) =>
    acpManager.switchEffort(threadId, effortLevel)
  );
  ipcMain.handle('acp:setThreadContextLimit', (_e, threadId: string, limitTokens: number | null) =>
    acpManager.setThreadContextLimit(threadId, limitTokens)
  );
  ipcMain.handle('acp:compactSession', (_e, threadId: string) =>
    acpManager.compactSession(threadId)
  );
  ipcMain.handle('acp:resolvePermission', (_e, requestId: string, optionId: string | null) => {
    acpManager.resolvePermission(requestId, optionId);
  });

  // Usage & Storage Maintenance
  ipcMain.handle('usage:getSummary', () => store.getUsageSummary());
  ipcMain.handle('storage:inspectDisk', (_e, retentionDays?: number) =>
    inspectStorageDiskUsage(store, retentionDays)
  );
  ipcMain.handle('storage:runAutoArchive', (_e, days?: number) =>
    store.runAutoArchive(days ?? store.getSettings().autoArchiveDays)
  );
  ipcMain.handle(
    'storage:clean',
    (
      _e,
      options: {
        purgeArchivedThreads?: boolean;
        cleanOldKiroSessions?: boolean;
        cleanOldKiroLogs?: boolean;
        olderThanDays?: number;
      }
    ) => cleanArchivedAndOldCaches(store, options)
  );

  // Git & FS
  ipcMain.handle('git:status', (_e, cwd: string) => getGitStatusSummary(cwd));
  ipcMain.handle('git:diff', (_e, cwd: string, filePath: string, status?: string) =>
    getFileDiff(cwd, filePath, status)
  );
  ipcMain.handle('git:stage', (_e, cwd: string, filePath: string) => stageFile(cwd, filePath));
  ipcMain.handle('git:unstage', (_e, cwd: string, filePath: string) => unstageFile(cwd, filePath));
  ipcMain.handle('git:revert', (_e, cwd: string, filePath: string, status?: string) =>
    revertFile(cwd, filePath, status)
  );
  ipcMain.handle('git:worktrees', (_e, cwd: string) => listWorktrees(cwd));
  ipcMain.handle('fs:listDirectory', (_e, rootDir: string, relDir?: string) =>
    listDirectoryEntries(rootDir, relDir)
  );
  ipcMain.handle('fs:searchFiles', (_e, rootDir: string, query: string) =>
    searchWorkspaceFiles(rootDir, query)
  );
  ipcMain.handle('fs:readFilePreview', (_e, rootDir: string, relPath: string) =>
    readWorkspaceFilePreview(rootDir, relPath)
  );
  ipcMain.handle('os:openPath', (_e, targetPath: string) => shell.openPath(targetPath));

  // Terminal
  ipcMain.handle('term:create', (_e, cwd: string, cols?: number, rows?: number) =>
    terminalManager.create(cwd, cols, rows)
  );
  ipcMain.handle('term:write', (_e, terminalId: string, data: string) => {
    terminalManager.write(terminalId, data);
  });
  ipcMain.handle('term:resize', (_e, terminalId: string, cols: number, rows: number) => {
    terminalManager.resize(terminalId, cols, rows);
  });
  ipcMain.handle('term:dispose', (_e, terminalId: string) => {
    terminalManager.dispose(terminalId);
  });

  // Window
  ipcMain.handle('win:minimize', () => mainWindow?.minimize());
  ipcMain.handle('win:maximizeToggle', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.handle('win:close', () => mainWindow?.close());
}

app.whenReady().then(() => {
  store = new AppStore();
  // Auto-archive stale inactive threads on startup according to user retention setting (7/14/30 days)
  store.runAutoArchive(store.getSettings().autoArchiveDays);
  acpManager = new AcpSessionManager(store, (ev) => sendToRenderer('acp:event', ev));
  terminalManager = new TerminalManager((ev) => sendToRenderer('term:event', ev));
  registerIpcHandlers();
  createWindow();

  // Periodic background auto-archive check every 6 hours
  setInterval(() => {
    store?.runAutoArchive(store.getSettings().autoArchiveDays);
  }, 6 * 60 * 60 * 1000).unref();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  acpManager?.disposeAll();
  terminalManager?.disposeAll();
  store?.flush();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
