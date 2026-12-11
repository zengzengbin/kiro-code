import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, net, Notification, protocol, screen, session, shell, Tray } from 'electron';
import { classifyExternalUrl } from '@shared/externalUrl';
import type { ActiveRunningThreadSummary, AppSettings, BonusCreditPool, ImageAttachmentInput, KiroLoginEvent, KiroLoginMethod, PermissionMode, PermissionRequest, Project, Thread, ThreadMode } from '@shared/types';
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
  applyHunk,
  getFileDiffSections,
  revertFile,
  undoRevert,
  type HunkAction,
  searchWorkspaceFiles,
  stageFile,
  unstageFile,
} from './git/gitService';
import { discoverKiroResources, findKiroBinary, inspectKiroEnvironment, listKiroModels } from './kiro/discovery';
import { cleanArchivedAndOldCaches, inspectStorageDiskUsage } from './storage/maintenance';
import { AppStore } from './storage/store';
import { TerminalManager } from './terminal/ptyManager';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let billingWindow: BrowserWindow | null = null;
let isQuitting = false;
let forceQuitConfirmed = false;
let store: AppStore;
let acpManager: AcpSessionManager;
let terminalManager: TerminalManager;
let activeLoginProc: ChildProcess | null = null;
const activeNotifications = new Set<Notification>();

// Required on Windows so native bottom-right Toast notifications display under "Kiro Code" instead of being dropped
if (process.platform === 'win32') {
  app.setAppUserModelId('com.kirocode.gui');
}

// Register privileged custom protocol for safely serving saved image attachments
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'kiro-attachment',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

// Enforce single instance so double-clicking the desktop shortcut never spawns duplicate apps
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

function getAppIconPath(): string | undefined {
  const candidates = [
    path.join(__dirname, '../build/icon.ico'),
    path.join(process.resourcesPath || '', 'build/icon.ico'),
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return undefined;
}

function showAndFocusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (!mainWindow.isVisible()) mainWindow.show();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
}

function forceQuitApp(): void {
  forceQuitConfirmed = true;
  isQuitting = true;
  app.quit();
}

function requestAppQuit(): void {
  const activeThreads: ActiveRunningThreadSummary[] = acpManager?.getActiveRunningThreads() || [];
  if (activeThreads.length === 0) {
    forceQuitApp();
    return;
  }

  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
    showAndFocusMainWindow();
    sendToRenderer('app:confirmQuit', { activeThreads });
    return;
  }

  const lines = activeThreads
    .slice(0, 5)
    .map((t) => {
      const stateLabel =
        t.status === 'waiting-approval'
          ? '等待权限审批'
          : t.status === 'compacting'
            ? '正在压缩上下文'
            : '正在执行任务';
      const queueSuffix = t.queuedCount > 0 ? `（另有 ${t.queuedCount} 条排队消息）` : '';
      return `• 「${t.title}」— ${stateLabel}${queueSuffix}`;
    })
    .join('\n');
  const extra = activeThreads.length > 5 ? `\n…等共 ${activeThreads.length} 个会话` : '';
  const choice = dialog.showMessageBoxSync({
    type: 'warning',
    buttons: ['继续运行', '终止任务并退出'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    title: 'Kiro Code — 任务正在运行',
    message: `当前有 ${activeThreads.length} 个会话任务正在运行，确认退出 Kiro Code？`,
    detail: `${lines}${extra}\n\n退出将立即终止正在执行的任务。`,
  });
  if (choice === 1) {
    forceQuitApp();
  }
}

function createSystemTray(): void {
  if (tray) return;
  const iconPath = getAppIconPath();
  const img = iconPath ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(img);
  tray.setToolTip('Kiro Code');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '显示 Kiro Code',
      click: () => showAndFocusMainWindow(),
    },
    {
      label: '额度与积分中心',
      click: () => {
        showAndFocusMainWindow();
        sendToRenderer('app:openUsageModal', {});
      },
    },
    { type: 'separator' },
    {
      label: '退出 Kiro Code',
      click: () => {
        requestAppQuit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('click', () => showAndFocusMainWindow());
  tray.on('double-click', () => showAndFocusMainWindow());
}

function parseKiroDashboardText(bodyText: string): {
  planName: string;
  planUsed: number;
  planLimit: number;
  resetsOnLabel?: string;
  bonusPools: BonusCreditPool[];
} | null {
  const planMatch = bodyText.match(/([\d,.]+)\s*used\s*\/\s*([\d,.]+)\s*covered in plan/i);
  const bonusRegex = /([^\n]*?(?:bonus|add-on|trial)[^\n]*?)\s+([\d,.]+)\s*\/\s*([\d,.]+)\s*used(?:\s*\((\d+)\s*days?\s*left\))?/gi;
  const bonusPools: BonusCreditPool[] = [];

  // Also scan line-by-line pairs where label is on same line or previous line
  const lines = bodyText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(/^([\d,.]+)\s*\/\s*([\d,.]+)\s*used(?:\s*\((\d+)\s*days?\s*left\))?$/i);
    if (m) {
      const label = i > 0 ? lines[i - 1] : 'Bonus credits';
      if (!/covered in plan/i.test(label)) {
        bonusPools.push({
          name: label.replace(/^[^\w\u4e00-\u9fa5]+/, '').trim() || 'Bonus credits',
          used: Number.parseFloat(m[1].replace(/,/g, '')) || 0,
          limit: Number.parseFloat(m[2].replace(/,/g, '')) || 0,
          daysLeft: m[3] ? Number.parseInt(m[3], 10) : undefined,
        });
      }
      continue;
    }
    const inline = line.match(/^(.*?)\s+([\d,.]+)\s*\/\s*([\d,.]+)\s*used(?:\s*\((\d+)\s*days?\s*left\))?$/i);
    if (inline && !/covered in plan/i.test(line)) {
      const label = inline[1].replace(/^[^\w\u4e00-\u9fa5]+/, '').trim();
      if (label && /bonus|add-on|trial|credit|re:invent/i.test(label)) {
        bonusPools.push({
          name: label,
          used: Number.parseFloat(inline[2].replace(/,/g, '')) || 0,
          limit: Number.parseFloat(inline[3].replace(/,/g, '')) || 0,
          daysLeft: inline[4] ? Number.parseInt(inline[4], 10) : undefined,
        });
      }
    }
  }

  // Fallback regex scan if line scan missed anything
  if (bonusPools.length === 0) {
    let bm: RegExpExecArray | null;
    while ((bm = bonusRegex.exec(bodyText)) !== null) {
      bonusPools.push({
        name: bm[1].trim() || 'Bonus credits',
        used: Number.parseFloat(bm[2].replace(/,/g, '')) || 0,
        limit: Number.parseFloat(bm[3].replace(/,/g, '')) || 0,
        daysLeft: bm[4] ? Number.parseInt(bm[4], 10) : undefined,
      });
    }
  }

  if (!planMatch && bonusPools.length === 0) {
    return null;
  }

  const tierMatch = bodyText.match(/\b(Kiro\s+(?:Power|Pro\+|Pro|Free))\b/i);
  const resetMatch = bodyText.match(/resets\s+on\s+([0-9/-]+)/i);

  return {
    planName: tierMatch ? tierMatch[1] : 'Kiro Plan',
    planUsed: planMatch ? Number.parseFloat(planMatch[1].replace(/,/g, '')) || 0 : 0,
    planLimit: planMatch ? Number.parseFloat(planMatch[2].replace(/,/g, '')) || 0 : 0,
    resetsOnLabel: resetMatch ? resetMatch[1] : undefined,
    bonusPools,
  };
}

function isLikelyAuthPage(url: string, bodyText: string): boolean {
  if (!url || url === 'about:blank') return false;
  if (!/^https:\/\/app\.kiro\.dev/i.test(url)) return true;
  if (/^https:\/\/app\.kiro\.dev\/(?:signin|login|auth|oauth)/i.test(url)) return true;
  const hasDashboard = /covered in plan|estimated usage|bonus credits/i.test(bodyText);
  if (hasDashboard) return false;
  return /sign\s+in|log\s+in|continue\s+with\s+(?:google|github)|get\s+started/i.test(bodyText);
}

async function syncOfficialBilling(options?: { silentOnly?: boolean }): Promise<{
  synced: boolean;
  message: string;
  summary?: ReturnType<AppStore['getUsageSummary']>;
}> {
  const silentOnly = Boolean(options?.silentOnly);

  if (billingWindow && !billingWindow.isDestroyed()) {
    if (!silentOnly) {
      billingWindow.show();
      billingWindow.focus();
      return { synced: false, message: '官方账单同步窗口已打开，请在窗口中完成登录后自动抓取余额。' };
    }
    return { synced: false, message: '正在后台静默同步官方余额。' };
  }

  return new Promise((resolve) => {
    const iconPath = getAppIconPath();
    const win = new BrowserWindow({
      width: 1080,
      height: 760,
      show: false,
      title: 'Kiro 官方余额同步 (app.kiro.dev) — 登录后自动同步',
      ...(iconPath ? { icon: iconPath } : {}),
      webPreferences: {
        partition: 'persist:kiro-billing',
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    billingWindow = win;
    const startedAt = Date.now();
    let resolved = false;
    let windowShown = false;

    const finish = (payload: {
      synced: boolean;
      message: string;
      summary?: ReturnType<AppStore['getUsageSummary']>;
    }) => {
      if (resolved) return;
      resolved = true;
      clearInterval(pollTimer);
      resolve(payload);
    };

    const revealIfInteractive = () => {
      if (silentOnly || windowShown || win.isDestroyed()) return;
      windowShown = true;
      win.show();
      win.focus();
    };

    win.webContents.on('did-fail-load', (_e, errorCode) => {
      // Ignore ERR_ABORTED (-3) triggered by normal OAuth/SPA redirects
      if (errorCode === -3) return;
      if (silentOnly) {
        finish({ synced: false, message: '后台静默校准网络不可达，已跳过。' });
        if (!win.isDestroyed()) win.close();
      } else {
        revealIfInteractive();
      }
    });

    const pollTimer = setInterval(async () => {
      if (win.isDestroyed()) {
        finish({ synced: false, message: '已关闭官方账单同步窗口。' });
        return;
      }
      const elapsed = Date.now() - startedAt;
      try {
        const url = win.webContents.getURL();
        let bodyText = '';
        if (/^https:\/\/app\.kiro\.dev/i.test(url)) {
          bodyText = ((await win.webContents.executeJavaScript(
            'document.body ? document.body.innerText : ""'
          )) as string) || '';
          const parsed = parseKiroDashboardText(bodyText);
          if (parsed) {
            store.updateSettings({
              quotaPlan: {
                planName: parsed.planName,
                monthlyCreditLimit: parsed.planLimit,
                planUsedAtSync: parsed.planUsed,
                billingCycleStartDay: store.getSettings().quotaPlan.billingCycleStartDay || 1,
                resetsOnLabel: parsed.resetsOnLabel,
                bonusPools: parsed.bonusPools,
                manualBaselineUsed: 0,
                syncedAt: Date.now(),
              },
            });
            const summary = store.getUsageSummary();
            sendToRenderer('usage:synced', summary);
            finish({
              synced: true,
              message: windowShown
                ? `同步成功：${parsed.planName}（剩余总计 ${summary.remainingCredits.toFixed(2)} 积分）`
                : `已静默同步：${parsed.planName}（剩余总计 ${summary.remainingCredits.toFixed(2)} 积分）`,
              summary,
            });
            if (!windowShown) {
              if (!win.isDestroyed()) win.close();
            } else {
              setTimeout(() => {
                if (!win.isDestroyed()) win.close();
              }, 600);
            }
            return;
          }
        }

        // After brief grace period for silent SSO redirects, detect if login is required
        if (elapsed >= 2500 && isLikelyAuthPage(url, bodyText)) {
          if (silentOnly) {
            finish({ synced: false, message: '后台静默同步跳过：登录态已过期，需手动登录。' });
            if (!win.isDestroyed()) win.close();
          } else {
            revealIfInteractive();
          }
          return;
        }

        // Fallback timeout when page doesn't render expected dashboard text
        if (elapsed >= 12000 && !windowShown) {
          if (silentOnly) {
            finish({ synced: false, message: '后台静默校准超时，已跳过。' });
            if (!win.isDestroyed()) win.close();
          } else {
            revealIfInteractive();
          }
        }
      } catch {
        // Page may still be navigating
      }
    }, 1000);

    win.on('closed', () => {
      billingWindow = null;
      finish({ synced: false, message: '已关闭官方账单同步窗口。' });
    });

    void win.loadURL('https://app.kiro.dev');
  });
}

async function maybeRunSilentBillingCalibration(): Promise<void> {
  if (!store || isQuitting) return;
  try {
    const billingSession = session.fromPartition('persist:kiro-billing');
    const cookies = await billingSession.cookies.get({});
    if (cookies.length === 0 && !store.getSettings().quotaPlan.syncedAt) {
      return;
    }
    await syncOfficialBilling({ silentOnly: true });
  } catch {
    // Non-critical background calibration
  }
}

function stripAnsi(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');
}

function sendToRenderer(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function isMainWindowInBackground(): boolean {
  return !mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible() || !mainWindow.isFocused();
}

function showDesktopNotification(options: { title: string; body: string; threadId?: string }): boolean {
  if (!Notification.isSupported()) return false;
  try {
    const iconPath = getAppIconPath();
    const n = new Notification({
      title: options.title,
      body: options.body,
      ...(iconPath ? { icon: iconPath } : {}),
    });
    activeNotifications.add(n);
    n.on('click', () => {
      showAndFocusMainWindow();
      if (options.threadId) {
        sendToRenderer('app:focusThread', options.threadId);
      }
    });
    n.on('close', () => {
      activeNotifications.delete(n);
    });
    n.show();
    return true;
  } catch {
    return false;
  }
}

function summarizeAssistantForNotification(threadId: string): { isQuestion: boolean; snippet: string } {
  const items = store?.getTimeline(threadId) || [];
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];
    if (item.kind === 'assistant' && item.text.trim()) {
      const cleaned = item.text
        .replace(/```[\s\S]*?```/g, '[代码块]')
        .replace(/[#>*_`]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      const tail = cleaned.slice(-60);
      const isQuestion = /[？?]\s*$/.test(cleaned) || /(请确认|请选择|是否需要|要不要|你希望|请告诉我|哪个方案)/.test(tail);
      const snippet = cleaned.length > 84 ? `${cleaned.slice(0, 84)}…` : cleaned;
      return { isQuestion, snippet };
    }
  }
  return { isQuestion: false, snippet: '点击查看详细回复' };
}

interface WindowState {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
}

function getWindowStatePath(): string {
  return path.join(app.getPath('userData'), 'window-state.json');
}

/** Last window bounds, only if they still fit on a connected display. */
function loadWindowState(): WindowState | null {
  try {
    const s = JSON.parse(fs.readFileSync(getWindowStatePath(), 'utf8')) as WindowState;
    if (![s.x, s.y, s.width, s.height].every(Number.isFinite)) return null;
    const area = screen.getDisplayMatching({ x: s.x, y: s.y, width: s.width, height: s.height }).workArea;
    const visible =
      s.x + 100 <= area.x + area.width && s.x + s.width - 100 >= area.x && s.y >= area.y - 10 && s.y + 40 <= area.y + area.height;
    if (!visible) return null;
    return { ...s, width: Math.min(s.width, area.width), height: Math.min(s.height, area.height) };
  } catch {
    return null;
  }
}

function saveWindowState(win: BrowserWindow): void {
  try {
    const b = win.getNormalBounds();
    const state: WindowState = { ...b, maximized: win.isMaximized() };
    fs.writeFileSync(getWindowStatePath(), JSON.stringify(state), 'utf8');
  } catch {
    // non-critical
  }
}

async function openExternalSafely(rawUrl: string): Promise<void> {
  const trimmed = (rawUrl || '').trim();
  const kind = classifyExternalUrl(trimmed);
  if (kind === 'web' || kind === 'mailto') {
    await shell.openExternal(trimmed);
    return;
  }
  if (kind === 'file') {
    try {
      const localPath = fileURLToPath(trimmed);
      shell.showItemInFolder(localPath);
    } catch {
      // Ignore malformed file:// URL
    }
  }
}

function isInternalAppUrl(targetUrl: string, devUrl?: string): boolean {
  try {
    const parsed = new URL(targetUrl);
    if (devUrl) {
      return parsed.origin === new URL(devUrl).origin;
    }
    const appIndex = new URL(pathToFileURL(path.join(__dirname, '../dist/index.html')).toString());
    return parsed.protocol === 'file:' && parsed.pathname.toLowerCase() === appIndex.pathname.toLowerCase();
  } catch {
    return false;
  }
}

function createWindow(): void {
  const iconPath = getAppIconPath();
  // First launch: moderate size relative to the work area (never full-screen on small/high-DPI laptops);
  // afterwards restore the user's last size/position.
  const { width: workW, height: workH } = screen.getPrimaryDisplay().workAreaSize;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
  const saved = loadWindowState();
  const bounds = saved
    ? { x: saved.x, y: saved.y, width: saved.width, height: saved.height }
    : {
        width: Math.min(clamp(Math.round(workW * 0.76), 1080, 1400), workW),
        height: Math.min(clamp(Math.round(workH * 0.82), 680, 880), workH),
        center: true,
      };
  const darkTheme = store?.getSettings().theme === 'dark';
  mainWindow = new BrowserWindow({
    ...bounds,
    show: false,
    minWidth: Math.min(920, workW),
    minHeight: Math.min(600, workH),
    frame: false,
    thickFrame: true,
    autoHideMenuBar: true,
    backgroundColor: darkTheme ? '#111215' : '#ffffff',
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (saved?.maximized) mainWindow?.maximize();
    mainWindow?.show();
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.setMenuBarVisibility(false);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void openExternalSafely(url);
    return { action: 'deny' };
  });

  // Prevent any in-app link click from hijacking and navigating the Electron window away from Kiro Code
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isInternalAppUrl(url, devUrl)) return;
    event.preventDefault();
    void openExternalSafely(url);
  });

  // Native right-click context menu: inputs (Cut/Copy/Paste), links (Open in default browser / Copy URL), and text selections
  mainWindow.webContents.on('context-menu', (_event, params) => {
    const hasSelection = Boolean(params.selectionText && params.selectionText.trim().length > 0);
    if (params.isEditable) {
      const hasClipboardImage = !clipboard.readImage().isEmpty();
      const canPaste = params.editFlags.canPaste || hasClipboardImage;
      const menu = Menu.buildFromTemplate([
        { label: '撤销', role: 'undo', enabled: params.editFlags.canUndo },
        { label: '重做', role: 'redo', enabled: params.editFlags.canRedo },
        { type: 'separator' },
        { label: '剪切', role: 'cut', enabled: params.editFlags.canCut },
        { label: '复制', role: 'copy', enabled: params.editFlags.canCopy },
        { label: '粘贴', role: 'paste', enabled: canPaste },
        { type: 'separator' },
        { label: '全选', role: 'selectAll', enabled: params.editFlags.canSelectAll },
      ]);
      menu.popup({ window: mainWindow ?? undefined });
      return;
    }

    const linkUrl = (params.linkURL || '').trim();
    const linkKind = classifyExternalUrl(linkUrl);
    if (linkKind !== 'unsupported') {
      const linkText = (params.linkText || '').trim();
      const menuItems: Electron.MenuItemConstructorOptions[] = [
        {
          label: linkKind === 'file' ? '在文件资源管理器中显示' : '在默认浏览器中打开链接',
          click: () => {
            void openExternalSafely(linkUrl);
          },
        },
        {
          label: '复制链接地址',
          click: () => {
            clipboard.writeText(linkUrl);
          },
        },
      ];
      if (hasSelection) {
        menuItems.push({ type: 'separator' }, { label: '复制选中文本', role: 'copy' });
      } else if (linkText && linkText !== linkUrl) {
        menuItems.push({
          label: '复制链接文字',
          click: () => {
            clipboard.writeText(linkText);
          },
        });
      }
      const menu = Menu.buildFromTemplate(menuItems);
      menu.popup({ window: mainWindow ?? undefined });
      return;
    }

    if (hasSelection) {
      const menu = Menu.buildFromTemplate([{ label: '复制', role: 'copy' }]);
      menu.popup({ window: mainWindow ?? undefined });
    }
  });

  // Clicking top-right Close silently hides to system tray; real quit is from Tray menu
  mainWindow.on('close', (event) => {
    if (mainWindow) saveWindowState(mainWindow);
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('focus', () => mainWindow?.flashFrame(false));
  mainWindow.on('maximize', () => sendToRenderer('win:maximized', true));
  mainWindow.on('unmaximize', () => sendToRenderer('win:maximized', false));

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
  ipcMain.handle('app:testNotification', () =>
    showDesktopNotification({
      title: 'Kiro Code 桌面通知已就绪',
      body: '当后台任务完成、Kiro 提问或需要审批时，将在屏幕右下角提醒你。',
    })
  );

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

  ipcMain.handle('os:openExternal', (_e, url: string) => openExternalSafely(url));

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
        title: input.title?.trim() || '新会话',
        cwd,
        mode: input.mode,
        worktreeBranch,
        worktreePath,
        agentName: input.agentName || settings.defaultAgent,
        modelId: settings.defaultModel || 'auto',
        effortLevel: settings.defaultEffortLevel,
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
  ipcMain.handle('acp:sendPrompt', (_e, threadId: string, text: string, images?: ImageAttachmentInput[]) =>
    acpManager.sendPrompt(threadId, text, images)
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
    isCompacting: acpManager.isCompacting(threadId),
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
  ipcMain.handle('acp:autoTitleThread', (_e, threadId: string) =>
    acpManager.generateAutoTitle(threadId, undefined, true)
  );
  ipcMain.handle('acp:compactSession', (_e, threadId: string) =>
    acpManager.compactSession(threadId)
  );
  ipcMain.handle('acp:resolvePermission', (_e, requestId: string, optionId: string | null) => {
    acpManager.resolvePermission(requestId, optionId);
  });

  // Usage & Storage Maintenance
  ipcMain.handle('usage:getSummary', () => store.getUsageSummary());
  ipcMain.handle('usage:syncOfficial', () => syncOfficialBilling({ silentOnly: false }));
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
  ipcMain.handle('git:diffSections', (_e, cwd: string, filePath: string, status?: string) =>
    getFileDiffSections(cwd, filePath, status)
  );
  ipcMain.handle('git:revert', (_e, cwd: string, filePath: string, status?: string, allowNoUndo?: boolean) =>
    revertFile(cwd, filePath, status, !!allowNoUndo)
  );
  ipcMain.handle('git:undoRevert', (_e, id: string) => undoRevert(id));
  ipcMain.handle(
    'git:applyHunk',
    (_e, cwd: string, filePath: string, hunkIndex: number, hunkHeader: string, action: HunkAction) =>
      applyHunk(cwd, filePath, hunkIndex, hunkHeader, action)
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
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('win:isMaximized', () => Boolean(mainWindow?.isMaximized()));
  ipcMain.handle('win:close', () => mainWindow?.close());
  ipcMain.handle('app:confirmForceQuit', () => {
    forceQuitApp();
  });
}

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    showAndFocusMainWindow();
  });

  app.whenReady().then(() => {
    store = new AppStore();

    // Hidden application menu with standard Edit roles so Ctrl+C / Ctrl+V / Ctrl+X / Ctrl+A / Ctrl+Z work reliably everywhere
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: '编辑',
          submenu: [
            { role: 'undo', label: '撤销' },
            { role: 'redo', label: '重做' },
            { type: 'separator' },
            { role: 'cut', label: '剪切' },
            { role: 'copy', label: '复制' },
            { role: 'paste', label: '粘贴' },
            { role: 'pasteAndMatchStyle', label: '粘贴并匹配样式' },
            { role: 'delete', label: '删除' },
            { type: 'separator' },
            { role: 'selectAll', label: '全选' },
          ],
        },
      ])
    );

    // Safe read-only protocol to serve image attachments persisted inside userData/kiro-code-data/attachments
    protocol.handle('kiro-attachment', (request) => {
      try {
        const parsed = new URL(request.url);
        const rawPath = parsed.searchParams.get('p');
        if (!rawPath) return new Response('Missing path', { status: 400 });
        const attachmentsRoot = path.resolve(store.getAttachmentsDir());
        const targetPath = path.resolve(rawPath);
        const rel = path.relative(attachmentsRoot, targetPath);
        if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(targetPath)) {
          return new Response('Not found', { status: 404 });
        }
        return net.fetch(pathToFileURL(targetPath).toString());
      } catch {
        return new Response('Bad request', { status: 400 });
      }
    });
    // Auto-archive stale inactive threads on startup according to user retention setting (7/14/30 days)
    store.runAutoArchive(store.getSettings().autoArchiveDays);
    acpManager = new AcpSessionManager(store, (ev) => {
      sendToRenderer('acp:event', ev);
      const inBackground = isMainWindowInBackground();
      if (!inBackground) return;

      // Flash taskbar subtly when unfocused
      if (
        (ev.type === 'turn_complete' || ev.type === 'permission_request' || ev.type === 'error') &&
        mainWindow &&
        !mainWindow.isDestroyed()
      ) {
        mainWindow.flashFrame(true);
      }

      // Windows bottom-right native desktop toast notifications (when enabled, default true)
      if (store.getSettings().desktopNotifications === false) return;
      const threadTitle = store.getThread(ev.threadId)?.title || '当前会话';

      if (ev.type === 'permission_request') {
        const req = ev.payload as PermissionRequest | undefined;
        const actionTitle = req?.title?.trim() || '需要你的审批确认';
        showDesktopNotification({
          title: 'Kiro 需要你的确认',
          body: `「${threadTitle}」${actionTitle}`,
          threadId: ev.threadId,
        });
      } else if (ev.type === 'turn_complete') {
        const { isQuestion, snippet } = summarizeAssistantForNotification(ev.threadId);
        showDesktopNotification({
          title: isQuestion ? 'Kiro 有问题需要你回复' : 'Kiro 任务已完成',
          body: `「${threadTitle}」${snippet}`,
          threadId: ev.threadId,
        });
      } else if (ev.type === 'error') {
        const msg =
          typeof ev.payload === 'string'
            ? ev.payload
            : typeof (ev.payload as { message?: string } | undefined)?.message === 'string'
              ? (ev.payload as { message: string }).message
              : '执行出现异常，请点击查看';
        showDesktopNotification({
          title: 'Kiro 执行遇到错误',
          body: `「${threadTitle}」${msg.slice(0, 84)}`,
          threadId: ev.threadId,
        });
      }
    });
    terminalManager = new TerminalManager((ev) => sendToRenderer('term:event', ev));
    registerIpcHandlers();
    createWindow();
    createSystemTray();

    // Silent official quota calibration on startup (reuses persist:kiro-billing session; never pops up UI)
    mainWindow?.webContents.once('did-finish-load', () => {
      setTimeout(() => {
        void maybeRunSilentBillingCalibration();
      }, 2500).unref();
    });

    // Periodic silent quota calibration every 4 hours while running in tray
    setInterval(() => {
      void maybeRunSilentBillingCalibration();
    }, 4 * 60 * 60 * 1000).unref();

    // Periodic background auto-archive check every 6 hours
    setInterval(() => {
      store?.runAutoArchive(store.getSettings().autoArchiveDays);
    }, 6 * 60 * 60 * 1000).unref();

    app.on('activate', () => {
      showAndFocusMainWindow();
    });
  });

  app.on('before-quit', (event) => {
    if (!forceQuitConfirmed) {
      const activeThreads = acpManager?.getActiveRunningThreads() || [];
      if (activeThreads.length > 0) {
        event.preventDefault();
        isQuitting = false;
        requestAppQuit();
        return;
      }
    }
    isQuitting = true;
    acpManager?.disposeAll();
    terminalManager?.disposeAll();
    store?.flush();
  });

  app.on('window-all-closed', () => {
    // Keep app alive in system tray until user explicitly clicks Quit from tray menu
    if (isQuitting && process.platform !== 'darwin') {
      app.quit();
    }
  });
}
