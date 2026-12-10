import { contextBridge, ipcRenderer } from 'electron';
import type {
  ActiveRunningThreadSummary,
  AppSettings,
  CleanupResult,
  CompactSessionResult,
  GitStatusSummary,
  GitWorktreeInfo,
  ImageAttachmentInput,
  KiroAgent,
  KiroEnvironment,
  KiroLoginEvent,
  KiroLoginMethod,
  KiroModelOption,
  KiroSkill,
  PermissionMode,
  PermissionRequest,
  PersistedState,
  Project,
  QueuedPrompt,
  SlashCommand,
  StorageDiskSummary,
  TerminalEvent,
  Thread,
  ThreadContextUsage,
  ThreadMode,
  ThreadStreamEvent,
  UsageSummary,
  WorkspaceFileEntry,
} from '@shared/types';

export interface KiroDesktopApi {
  // Bootstrap & Settings
  getInitialState: () => Promise<PersistedState>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  testDesktopNotification: () => Promise<boolean>;

  // Kiro CLI environment & resources
  inspectKiroEnv: (customPath?: string) => Promise<KiroEnvironment>;
  listKiroModels: (customPath?: string) => Promise<{ models: KiroModelOption[]; defaultModel: string }>;
  launchKiroLogin: (method?: KiroLoginMethod) => Promise<{ started: boolean; message: string }>;
  cancelKiroLogin: () => Promise<void>;
  openExternalUrl: (url: string) => Promise<void>;
  discoverResources: (projectCwd?: string) => Promise<{
    skills: KiroSkill[];
    agents: KiroAgent[];
    slashCommands: SlashCommand[];
  }>;

  // Projects & Threads
  pickProjectFolder: () => Promise<Project | null>;
  addProjectPath: (folderPath: string) => Promise<Project>;
  deleteProject: (projectId: string) => Promise<void>;
  createThread: (input: {
    projectId: string;
    title?: string;
    mode: ThreadMode;
    agentName?: string;
    permissionMode?: PermissionMode;
  }) => Promise<Thread>;
  updateThread: (threadId: string, patch: Partial<Thread>) => Promise<Thread | undefined>;
  archiveThread: (threadId: string) => Promise<Thread | undefined>;
  restoreThread: (threadId: string) => Promise<Thread | undefined>;
  deleteThread: (threadId: string, removeWorktreeDir?: boolean) => Promise<void>;

  // ACP Conversation
  sendPrompt: (threadId: string, text: string, images?: ImageAttachmentInput[]) => Promise<{ queued: boolean }>;
  cancelTurn: (threadId: string) => Promise<void>;
  resetSession: (threadId: string) => Promise<void>;
  removeQueuedPrompt: (threadId: string, promptId: string) => Promise<void>;
  getThreadRuntimeInfo: (threadId: string) => Promise<{
    queue: QueuedPrompt[];
    acpCommands: SlashCommand[];
    models: KiroModelOption[];
    effortOptions: string[];
    currentEffort?: string;
    contextUsage: ThreadContextUsage | null;
    pendingPermissions: PermissionRequest[];
    isCompacting: boolean;
  }>;
  switchAgent: (threadId: string, agentName: string) => Promise<void>;
  switchModel: (threadId: string, modelId: string) => Promise<void>;
  switchEffort: (threadId: string, effortLevel: string) => Promise<void>;
  setThreadContextLimit: (threadId: string, limitTokens: number | null) => Promise<Thread | undefined>;
  autoTitleThread: (threadId: string) => Promise<{ title?: string; modelId?: string }>;
  compactSession: (threadId: string) => Promise<CompactSessionResult>;
  resolvePermission: (requestId: string, optionId: string | null) => Promise<void>;

  // Usage & Storage Maintenance
  getUsageSummary: () => Promise<UsageSummary>;
  syncOfficialQuota: () => Promise<{ synced: boolean; message: string; summary?: UsageSummary }>;
  inspectStorageDisk: (retentionDays?: number) => Promise<StorageDiskSummary>;
  runAutoArchiveNow: (days?: number) => Promise<Thread[]>;
  cleanStorage: (options: {
    purgeArchivedThreads?: boolean;
    cleanOldKiroSessions?: boolean;
    cleanOldKiroLogs?: boolean;
    olderThanDays?: number;
  }) => Promise<CleanupResult>;

  // Git & Files
  getGitStatus: (cwd: string) => Promise<GitStatusSummary>;
  getFileDiff: (cwd: string, filePath: string, status?: string) => Promise<string>;
  stageFile: (cwd: string, filePath: string) => Promise<void>;
  unstageFile: (cwd: string, filePath: string) => Promise<void>;
  getFileDiffSections: (cwd: string, filePath: string, status?: string) => Promise<{ staged: string; unstaged: string }>;
  /** 返回撤回 ID；文件过大无法快照时抛出含 NO_UNDO 的错误，需传 allowNoUndo=true 确认后重试 */
  revertFile: (cwd: string, filePath: string, status?: string, allowNoUndo?: boolean) => Promise<string | null>;
  undoRevert: (id: string) => Promise<void>;
  applyHunk: (
    cwd: string,
    filePath: string,
    hunkIndex: number,
    hunkHeader: string,
    action: 'stage' | 'unstage' | 'revert'
  ) => Promise<string | null>;
  listWorktrees: (cwd: string) => Promise<GitWorktreeInfo[]>;
  listDirectory: (rootDir: string, relDir?: string) => Promise<WorkspaceFileEntry[]>;
  searchFiles: (rootDir: string, query: string) => Promise<string[]>;
  readFilePreview: (rootDir: string, relPath: string) => Promise<{ content: string; truncated: boolean }>;
  openPathInExplorer: (targetPath: string) => Promise<string>;

  // Integrated Terminal
  createTerminal: (cwd: string, cols?: number, rows?: number) => Promise<string>;
  writeTerminal: (terminalId: string, data: string) => Promise<void>;
  resizeTerminal: (terminalId: string, cols: number, rows: number) => Promise<void>;
  disposeTerminal: (terminalId: string) => Promise<void>;

  // Window controls
  windowMinimize: () => Promise<void>;
  windowMaximizeToggle: () => Promise<boolean>;
  windowIsMaximized: () => Promise<boolean>;
  windowClose: () => Promise<void>;
  confirmForceQuit: () => Promise<void>;

  // Event Subscriptions
  onThreadEvent: (handler: (event: ThreadStreamEvent) => void) => () => void;
  onTerminalEvent: (handler: (event: TerminalEvent) => void) => () => void;
  onLoginEvent: (handler: (event: KiroLoginEvent) => void) => () => void;
  onOpenUsageModal: (handler: () => void) => () => void;
  onFocusThread: (handler: (threadId: string) => void) => () => void;
  onUsageSynced: (handler: (summary: UsageSummary) => void) => () => void;
  onWindowMaximizedChange: (handler: (maximized: boolean) => void) => () => void;
  onConfirmQuit: (handler: (payload: { activeThreads: ActiveRunningThreadSummary[] }) => void) => () => void;
}

const api: KiroDesktopApi = {
  getInitialState: () => ipcRenderer.invoke('app:getInitialState'),
  updateSettings: (patch) => ipcRenderer.invoke('app:updateSettings', patch),
  testDesktopNotification: () => ipcRenderer.invoke('app:testNotification'),

  inspectKiroEnv: (customPath) => ipcRenderer.invoke('kiro:inspectEnv', customPath),
  listKiroModels: (customPath) => ipcRenderer.invoke('kiro:listModels', customPath),
  launchKiroLogin: (method) => ipcRenderer.invoke('kiro:launchLogin', method),
  cancelKiroLogin: () => ipcRenderer.invoke('kiro:cancelLogin'),
  openExternalUrl: (url) => ipcRenderer.invoke('os:openExternal', url),
  discoverResources: (projectCwd) => ipcRenderer.invoke('kiro:discoverResources', projectCwd),

  pickProjectFolder: () => ipcRenderer.invoke('project:pickFolder'),
  addProjectPath: (folderPath) => ipcRenderer.invoke('project:addPath', folderPath),
  deleteProject: (projectId) => ipcRenderer.invoke('project:delete', projectId),
  createThread: (input) => ipcRenderer.invoke('thread:create', input),
  updateThread: (threadId, patch) => ipcRenderer.invoke('thread:update', threadId, patch),
  archiveThread: (threadId) => ipcRenderer.invoke('thread:archive', threadId),
  restoreThread: (threadId) => ipcRenderer.invoke('thread:restore', threadId),
  deleteThread: (threadId, removeWorktreeDir) => ipcRenderer.invoke('thread:delete', threadId, removeWorktreeDir),

  sendPrompt: (threadId, text, images) => ipcRenderer.invoke('acp:sendPrompt', threadId, text, images),
  cancelTurn: (threadId) => ipcRenderer.invoke('acp:cancelTurn', threadId),
  resetSession: (threadId) => ipcRenderer.invoke('acp:resetSession', threadId),
  removeQueuedPrompt: (threadId, promptId) => ipcRenderer.invoke('acp:removeQueuedPrompt', threadId, promptId),
  getThreadRuntimeInfo: (threadId) => ipcRenderer.invoke('acp:getThreadRuntimeInfo', threadId),
  switchAgent: (threadId, agentName) => ipcRenderer.invoke('acp:switchAgent', threadId, agentName),
  switchModel: (threadId, modelId) => ipcRenderer.invoke('acp:switchModel', threadId, modelId),
  switchEffort: (threadId, effortLevel) => ipcRenderer.invoke('acp:switchEffort', threadId, effortLevel),
  setThreadContextLimit: (threadId, limitTokens) =>
    ipcRenderer.invoke('acp:setThreadContextLimit', threadId, limitTokens),
  autoTitleThread: (threadId) => ipcRenderer.invoke('acp:autoTitleThread', threadId),
  compactSession: (threadId) => ipcRenderer.invoke('acp:compactSession', threadId),
  resolvePermission: (requestId, optionId) => ipcRenderer.invoke('acp:resolvePermission', requestId, optionId),

  getUsageSummary: () => ipcRenderer.invoke('usage:getSummary'),
  syncOfficialQuota: () => ipcRenderer.invoke('usage:syncOfficial'),
  inspectStorageDisk: (retentionDays) => ipcRenderer.invoke('storage:inspectDisk', retentionDays),
  runAutoArchiveNow: (days) => ipcRenderer.invoke('storage:runAutoArchive', days),
  cleanStorage: (options) => ipcRenderer.invoke('storage:clean', options),

  getGitStatus: (cwd) => ipcRenderer.invoke('git:status', cwd),
  getFileDiff: (cwd, filePath, status) => ipcRenderer.invoke('git:diff', cwd, filePath, status),
  stageFile: (cwd, filePath) => ipcRenderer.invoke('git:stage', cwd, filePath),
  unstageFile: (cwd, filePath) => ipcRenderer.invoke('git:unstage', cwd, filePath),
  getFileDiffSections: (cwd, filePath, status) => ipcRenderer.invoke('git:diffSections', cwd, filePath, status),
  revertFile: (cwd, filePath, status, allowNoUndo) =>
    ipcRenderer.invoke('git:revert', cwd, filePath, status, allowNoUndo),
  undoRevert: (id) => ipcRenderer.invoke('git:undoRevert', id),
  applyHunk: (cwd, filePath, hunkIndex, hunkHeader, action) =>
    ipcRenderer.invoke('git:applyHunk', cwd, filePath, hunkIndex, hunkHeader, action),
  listWorktrees: (cwd) => ipcRenderer.invoke('git:worktrees', cwd),
  listDirectory: (rootDir, relDir) => ipcRenderer.invoke('fs:listDirectory', rootDir, relDir),
  searchFiles: (rootDir, query) => ipcRenderer.invoke('fs:searchFiles', rootDir, query),
  readFilePreview: (rootDir, relPath) => ipcRenderer.invoke('fs:readFilePreview', rootDir, relPath),
  openPathInExplorer: (targetPath) => ipcRenderer.invoke('os:openPath', targetPath),

  createTerminal: (cwd, cols, rows) => ipcRenderer.invoke('term:create', cwd, cols, rows),
  writeTerminal: (terminalId, data) => ipcRenderer.invoke('term:write', terminalId, data),
  resizeTerminal: (terminalId, cols, rows) => ipcRenderer.invoke('term:resize', terminalId, cols, rows),
  disposeTerminal: (terminalId) => ipcRenderer.invoke('term:dispose', terminalId),

  windowMinimize: () => ipcRenderer.invoke('win:minimize'),
  windowMaximizeToggle: () => ipcRenderer.invoke('win:maximizeToggle'),
  windowIsMaximized: () => ipcRenderer.invoke('win:isMaximized'),
  windowClose: () => ipcRenderer.invoke('win:close'),
  confirmForceQuit: () => ipcRenderer.invoke('app:confirmForceQuit'),

  onThreadEvent: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: ThreadStreamEvent) => handler(payload);
    ipcRenderer.on('acp:event', listener);
    return () => ipcRenderer.removeListener('acp:event', listener);
  },
  onTerminalEvent: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: TerminalEvent) => handler(payload);
    ipcRenderer.on('term:event', listener);
    return () => ipcRenderer.removeListener('term:event', listener);
  },
  onLoginEvent: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: KiroLoginEvent) => handler(payload);
    ipcRenderer.on('kiro:loginEvent', listener);
    return () => ipcRenderer.removeListener('kiro:loginEvent', listener);
  },
  onOpenUsageModal: (handler) => {
    const listener = () => handler();
    ipcRenderer.on('app:openUsageModal', listener);
    return () => ipcRenderer.removeListener('app:openUsageModal', listener);
  },
  onFocusThread: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, threadId: string) => handler(threadId);
    ipcRenderer.on('app:focusThread', listener);
    return () => ipcRenderer.removeListener('app:focusThread', listener);
  },
  onUsageSynced: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: UsageSummary) => handler(payload);
    ipcRenderer.on('usage:synced', listener);
    return () => ipcRenderer.removeListener('usage:synced', listener);
  },
  onWindowMaximizedChange: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, maximized: boolean) => handler(maximized);
    ipcRenderer.on('win:maximized', listener);
    return () => ipcRenderer.removeListener('win:maximized', listener);
  },
  onConfirmQuit: (handler) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: { activeThreads: ActiveRunningThreadSummary[] }
    ) => handler(payload);
    ipcRenderer.on('app:confirmQuit', listener);
    return () => ipcRenderer.removeListener('app:confirmQuit', listener);
  },
};

contextBridge.exposeInMainWorld('kiroApi', api);
