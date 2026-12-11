import { create } from 'zustand';
import type {
  AppSettings,
  CleanupResult,
  GitStatusSummary,
  ImageAttachmentInput,
  KiroAgent,
  KiroEnvironment,
  KiroModelOption,
  KiroSkill,
  PermissionMode,
  PermissionRequest,
  Project,
  QueuedPrompt,
  SlashCommand,
  StorageDiskSummary,
  Thread,
  ThreadContextUsage,
  ThreadMode,
  ThreadStatus,
  ThreadStreamEvent,
  TimelineItem,
  UsageSummary,
} from '@shared/types';

export type RightPanelTab = 'diff' | 'files' | 'subagents';

interface AppStoreState {
  initialized: boolean;
  projects: Project[];
  threads: Thread[];
  timelines: Record<string, TimelineItem[]>;
  settings: AppSettings;

  activeProjectId: string | null;
  activeThreadId: string | null;

  kiroEnv: KiroEnvironment | null;
  skills: KiroSkill[];
  agents: KiroAgent[];
  globalModels: KiroModelOption[];
  localSlashCommands: SlashCommand[];
  acpSlashCommands: Record<string, SlashCommand[]>;
  threadModels: Record<string, KiroModelOption[]>;
  threadEfforts: Record<string, { effortOptions: string[]; currentEffort?: string }>;
  threadContextUsage: Record<string, ThreadContextUsage | null>;
  queues: Record<string, QueuedPrompt[]>;
  pendingPermissions: Record<string, PermissionRequest[]>;
  compactingThreads: Record<string, boolean>;

  usageSummary: UsageSummary | null;
  storageSummary: StorageDiskSummary | null;

  gitStatus: GitStatusSummary | null;
  diffRefreshTick: number;

  // UI Layout
  sidebarOpen: boolean;
  rightPanelOpen: boolean;
  rightPanelTab: RightPanelTab;
  selectedSubAgentId: string | null;
  terminalOpen: boolean;
  settingsOpen: boolean;
  loginModalOpen: boolean;
  usageModalOpen: boolean;
  storageModalOpen: boolean;
  composerDraftInjection: string | null;
  toast: { message: string; level: 'info' | 'error' } | null;

  // Actions
  bootstrap: () => Promise<void>;
  refreshKiroEnv: (customPath?: string) => Promise<void>;
  refreshModels: (customPath?: string) => Promise<void>;
  refreshResources: (cwd?: string) => Promise<void>;
  refreshGitStatus: (cwd?: string) => Promise<void>;
  refreshUsageSummary: () => Promise<void>;
  refreshStorageSummary: (retentionDays?: number) => Promise<void>;

  addProjectViaPicker: () => Promise<Project | null>;
  addProjectByPath: (folderPath: string) => Promise<Project>;
  deleteProject: (projectId: string) => Promise<void>;

  selectProject: (projectId: string) => void;
  openHome: (projectId: string) => void;
  selectThread: (threadId: string) => Promise<void>;
  createThread: (projectId: string, mode?: ThreadMode, title?: string) => Promise<Thread>;
  renameThread: (threadId: string, title: string) => Promise<void>;
  autoTitleThread: (threadId: string) => Promise<void>;
  archiveThread: (threadId: string) => Promise<void>;
  restoreThread: (threadId: string) => Promise<void>;
  deleteThread: (threadId: string, removeWorktreeDir?: boolean) => Promise<void>;
  setThreadPermissionMode: (threadId: string, mode: PermissionMode) => Promise<void>;
  setThreadAgent: (threadId: string, agentName: string) => Promise<void>;
  setThreadModel: (threadId: string, modelId: string) => Promise<void>;
  setThreadEffort: (threadId: string, effortLevel: string) => Promise<void>;
  setThreadContextLimit: (threadId: string, limitTokens: number | null) => Promise<void>;
  compactSession: (threadId: string) => Promise<void>;

  runAutoArchiveNow: (days?: number) => Promise<number>;
  cleanStorage: (options: {
    purgeArchivedThreads?: boolean;
    cleanOldKiroSessions?: boolean;
    cleanOldKiroLogs?: boolean;
    olderThanDays?: number;
  }) => Promise<CleanupResult>;

  sendPrompt: (threadId: string, text: string, images?: ImageAttachmentInput[]) => Promise<void>;
  cancelTurn: (threadId: string) => Promise<void>;
  resetSession: (threadId: string) => Promise<void>;
  removeQueuedPrompt: (threadId: string, promptId: string) => Promise<void>;
  resolvePermission: (requestId: string, optionId: string | null) => Promise<void>;

  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  setSidebarOpen: (open: boolean) => void;
  setRightPanelOpen: (open: boolean, tab?: RightPanelTab) => void;
  setRightPanelTab: (tab: RightPanelTab) => void;
  openSubAgentInPanel: (subtaskId?: string | null) => void;
  setSelectedSubAgentId: (subtaskId: string | null) => void;
  setTerminalOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setLoginModalOpen: (open: boolean) => void;
  setUsageModalOpen: (open: boolean) => void;
  setStorageModalOpen: (open: boolean) => void;
  injectComposerText: (text: string) => void;
  consumeComposerInjection: () => void;
  showToast: (message: string, level?: 'info' | 'error') => void;

  handleStreamEvent: (event: ThreadStreamEvent) => void;
}

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  kiroBinaryPath: '',
  defaultAgent: 'kiro_default',
  defaultModel: 'claude-sonnet-5.5',
  defaultContextLimitTokens: undefined,
  autoCompactThresholdPercent: 95,
  defaultPermissionMode: 'ask',
  fontSize: 14,
  autoRefreshDiff: true,
  autoArchiveDays: 14,
  autoCleanLogsDays: 14,
  quotaPlan: {
    planName: '未同步套餐',
    monthlyCreditLimit: 0,
    planUsedAtSync: 0,
    billingCycleStartDay: 1,
    bonusPools: [],
    manualBaselineUsed: 0,
  },
};

let gitRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let resourcesReqSeq = 0;

/** 自动刷新 Git 变更的防抖：Kiro 连续改文件时合并为一次（尾沿 300ms）。手动操作仍立即刷新。 */
function scheduleGitRefresh(run: () => void, delayMs = 300): void {
  if (gitRefreshTimer) clearTimeout(gitRefreshTimer);
  gitRefreshTimer = setTimeout(() => {
    gitRefreshTimer = null;
    run();
  }, delayMs);
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  initialized: false,
  projects: [],
  threads: [],
  timelines: {},
  settings: DEFAULT_SETTINGS,

  activeProjectId: null,
  activeThreadId: null,

  kiroEnv: null,
  skills: [],
  agents: [],
  globalModels: [],
  localSlashCommands: [],
  acpSlashCommands: {},
  threadModels: {},
  threadEfforts: {},
  threadContextUsage: {},
  queues: {},
  pendingPermissions: {},
  compactingThreads: {},

  usageSummary: null,
  storageSummary: null,

  gitStatus: null,
  diffRefreshTick: 0,

  sidebarOpen: true,
  rightPanelOpen: false,
  rightPanelTab: 'diff',
  selectedSubAgentId: null,
  terminalOpen: false,
  settingsOpen: false,
  loginModalOpen: false,
  usageModalOpen: false,
  storageModalOpen: false,
  composerDraftInjection: null,
  toast: null,

  bootstrap: async () => {
    const initial = await window.kiroApi.getInitialState();
    // Launch into the home page of the most recently used project; never auto-open a history thread
    const latestThread =
      initial.threads.filter((t) => !t.archivedAt).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null;
    const firstProject =
      (latestThread && initial.projects.find((p) => p.id === latestThread.projectId)) ||
      initial.projects[0] ||
      null;

    const latestTurnByThread = new Map<string, { credits: number; elapsedMs?: number }>();
    for (const rec of initial.usageRecords || []) {
      if (latestTurnByThread.has(rec.threadId)) continue;
      if (rec.modelId.includes('(自动命名)')) continue;
      latestTurnByThread.set(rec.threadId, { credits: rec.credits, elapsedMs: rec.elapsedMs });
    }
    const hydratedThreads = initial.threads.map((t) => {
      if (t.lastTurnCredits !== undefined || t.lastTurnElapsedMs !== undefined) return t;
      const latest = latestTurnByThread.get(t.id);
      if (!latest) return t;
      return {
        ...t,
        lastTurnCredits: latest.credits,
        ...(latest.elapsedMs !== undefined ? { lastTurnElapsedMs: latest.elapsedMs } : {}),
      };
    });

    const seededContextUsage: Record<string, ThreadContextUsage | null> = {};
    for (const t of hydratedThreads) {
      if (t.contextUsage) {
        seededContextUsage[t.id] = t.contextUsage;
      }
    }

    const activeCwd = firstProject?.path;
    // Load local skills/steering before marking initialized so `/` works immediately on first paint
    const initialResourcesSeq = ++resourcesReqSeq;
    const initialResources = await window.kiroApi.discoverResources(activeCwd).catch(() => null);

    set({
      initialized: true,
      projects: initial.projects,
      threads: hydratedThreads,
      timelines: initial.timelines,
      threadContextUsage: seededContextUsage,
      settings: initial.settings,
      activeProjectId: firstProject?.id || null,
      activeThreadId: null,
      ...(initialResources && initialResourcesSeq === resourcesReqSeq
        ? {
            skills: initialResources.skills,
            agents: initialResources.agents,
            localSlashCommands: initialResources.slashCommands,
          }
        : {}),
    });

    await Promise.all([
      get().refreshKiroEnv(initial.settings.kiroBinaryPath),
      get().refreshModels(initial.settings.kiroBinaryPath),
      initialResources ? Promise.resolve() : get().refreshResources(activeCwd),
      get().refreshUsageSummary(),
      get().refreshStorageSummary(initial.settings.autoArchiveDays),
      activeCwd ? get().refreshGitStatus(activeCwd) : Promise.resolve(),
    ]);
  },

  refreshKiroEnv: async (customPath) => {
    try {
      const env = await window.kiroApi.inspectKiroEnv(customPath);
      set({ kiroEnv: env });
      if (env.installed && env.authenticated && get().globalModels.length === 0) {
        void get().refreshModels(customPath);
      }
    } catch (err) {
      set({
        kiroEnv: {
          installed: false,
          binaryPath: null,
          version: null,
          authenticated: false,
          accountSummary: null,
          acpSupported: false,
          error: err instanceof Error ? err.message : String(err),
        },
      });
    }
  },

  refreshModels: async (customPath) => {
    try {
      const res = await window.kiroApi.listKiroModels(customPath);
      if (res.models.length > 0) {
        set({ globalModels: res.models });
      }
    } catch {
      // ignore
    }
  },

  refreshUsageSummary: async () => {
    try {
      const summary = await window.kiroApi.getUsageSummary();
      set({ usageSummary: summary });
    } catch {
      // ignore
    }
  },

  refreshStorageSummary: async (retentionDays) => {
    try {
      const summary = await window.kiroApi.inspectStorageDisk(retentionDays);
      set({ storageSummary: summary });
    } catch {
      // ignore
    }
  },

  refreshResources: async (cwd) => {
    const reqSeq = ++resourcesReqSeq;
    try {
      const res = await window.kiroApi.discoverResources(cwd);
      if (reqSeq !== resourcesReqSeq) return;
      set({
        skills: res.skills,
        agents: res.agents,
        localSlashCommands: res.slashCommands,
      });
    } catch {
      // ignore
    }
  },

  refreshGitStatus: async (cwd) => {
    const targetCwd =
      cwd ||
      get().threads.find((t) => t.id === get().activeThreadId)?.cwd ||
      get().projects.find((p) => p.id === get().activeProjectId)?.path;
    if (!targetCwd) {
      set({ gitStatus: null });
      return;
    }
    try {
      const summary = await window.kiroApi.getGitStatus(targetCwd);
      set((s) => ({ gitStatus: summary, diffRefreshTick: s.diffRefreshTick + 1 }));
    } catch {
      set({ gitStatus: null });
    }
  },

  addProjectViaPicker: async () => {
    try {
      const project = await window.kiroApi.pickProjectFolder();
      if (!project) return null;
      const existing = get().projects.filter((p) => p.id !== project.id);
      set({ projects: [project, ...existing] });
      get().openHome(project.id);
      return project;
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : String(err), 'error');
      return null;
    }
  },

  addProjectByPath: async (folderPath) => {
    const project = await window.kiroApi.addProjectPath(folderPath);
    const existing = get().projects.filter((p) => p.id !== project.id);
    set({ projects: [project, ...existing] });
    get().openHome(project.id);
    return project;
  },

  deleteProject: async (projectId) => {
    await window.kiroApi.deleteProject(projectId);
    const remainingProjects = get().projects.filter((p) => p.id !== projectId);
    const remainingThreads = get().threads.filter((t) => t.projectId !== projectId);
    const nextThread = remainingThreads[0] || null;
    const nextProject = remainingProjects.find((p) => p.id === (nextThread?.projectId || remainingProjects[0]?.id));
    set({
      projects: remainingProjects,
      threads: remainingThreads,
      activeProjectId: nextThread?.projectId || remainingProjects[0]?.id || null,
      activeThreadId: nextThread?.id || null,
    });
    await Promise.all([
      get().refreshResources(nextThread?.cwd || nextProject?.path),
      get().refreshGitStatus(nextThread?.cwd || nextProject?.path),
    ]);
  },

  selectProject: (projectId) => {
    const project = get().projects.find((p) => p.id === projectId);
    if (!project) return;
    const projectThread = get().threads.find((t) => t.projectId === projectId);
    if (projectThread) {
      void get().selectThread(projectThread.id);
    } else {
      set({ activeProjectId: projectId, activeThreadId: null });
      void get().refreshResources(project.path);
      void get().refreshGitStatus(project.path);
    }
  },

  openHome: (projectId) => {
    const project = get().projects.find((p) => p.id === projectId);
    if (!project) return;
    set({ activeProjectId: projectId, activeThreadId: null });
    void get().refreshResources(project.path);
    void get().refreshGitStatus(project.path);
  },

  selectThread: async (threadId) => {
    const thread = get().threads.find((t) => t.id === threadId);
    if (!thread) return;
    set({ activeThreadId: thread.id, activeProjectId: thread.projectId });
    const [rt] = await Promise.all([
      window.kiroApi.getThreadRuntimeInfo(thread.id),
      get().refreshResources(thread.cwd),
      get().refreshGitStatus(thread.cwd),
    ]);
    set((s) => {
      const nextCompacting = { ...s.compactingThreads };
      if (rt.isCompacting) nextCompacting[thread.id] = true;
      else delete nextCompacting[thread.id];
      return {
        queues: { ...s.queues, [thread.id]: rt.queue },
        acpSlashCommands: { ...s.acpSlashCommands, [thread.id]: rt.acpCommands },
        threadModels: { ...s.threadModels, [thread.id]: rt.models },
        threadEfforts: {
          ...s.threadEfforts,
          [thread.id]: { effortOptions: rt.effortOptions, currentEffort: rt.currentEffort },
        },
        threadContextUsage: {
          ...s.threadContextUsage,
          [thread.id]: rt.contextUsage ?? thread.contextUsage ?? s.threadContextUsage[thread.id] ?? null,
        },
        pendingPermissions: { ...s.pendingPermissions, [thread.id]: rt.pendingPermissions },
        compactingThreads: nextCompacting,
      };
    });
  },

  createThread: async (projectId, mode = 'local', title) => {
    const thread = await window.kiroApi.createThread({ projectId, mode, title });
    set((s) => ({
      threads: [thread, ...s.threads],
      timelines: { ...s.timelines, [thread.id]: [] },
      activeProjectId: projectId,
      activeThreadId: thread.id,
    }));
    await Promise.all([get().refreshResources(thread.cwd), get().refreshGitStatus(thread.cwd)]);
    if (mode === 'worktree') {
      get().showToast(`已创建隔离 Worktree 分支：${thread.worktreeBranch}`);
    }
    return thread;
  },

  renameThread: async (threadId, title) => {
    const updated = await window.kiroApi.updateThread(threadId, {
      title: title.trim() || '新会话',
      titleLocked: true,
    });
    if (!updated) return;
    set((s) => ({
      threads: s.threads.map((t) => (t.id === threadId ? updated : t)),
    }));
  },

  autoTitleThread: async (threadId) => {
    get().showToast('正在用低耗模型智能命名...');
    const res = await window.kiroApi.autoTitleThread(threadId);
    if (res?.title) {
      get().showToast(`已自动命名：${res.title}`);
    } else {
      get().showToast('暂无足够对话内容可供命名', 'error');
    }
  },

  archiveThread: async (threadId) => {
    const updated = await window.kiroApi.archiveThread(threadId);
    if (!updated) return;
    const nextThreads = get().threads.map((t) => (t.id === threadId ? updated : t));
    const wasActive = get().activeThreadId === threadId;
    set({
      threads: nextThreads,
      activeThreadId: wasActive ? null : get().activeThreadId,
    });
    void get().refreshStorageSummary();
    get().showToast('会话已归档（业务代码不受影响）');
  },

  restoreThread: async (threadId) => {
    const updated = await window.kiroApi.restoreThread(threadId);
    if (!updated) return;
    set((s) => ({
      threads: s.threads.map((t) => (t.id === threadId ? updated : t)),
    }));
    void get().refreshStorageSummary();
    get().showToast(`已恢复会话：${updated.title}`);
  },

  deleteThread: async (threadId, removeWorktreeDir = false) => {
    await window.kiroApi.deleteThread(threadId, removeWorktreeDir);
    const remaining = get().threads.filter((t) => t.id !== threadId);
    const currentWasDeleted = get().activeThreadId === threadId;
    set((s) => {
      const nextTimelines = { ...s.timelines };
      delete nextTimelines[threadId];
      const nextCompacting = { ...s.compactingThreads };
      delete nextCompacting[threadId];
      return {
        threads: remaining,
        timelines: nextTimelines,
        compactingThreads: nextCompacting,
        // Deleting the open thread returns to the project's home page instead of jumping into another thread
        activeThreadId: currentWasDeleted ? null : s.activeThreadId,
      };
    });
    if (currentWasDeleted) {
      await get().refreshGitStatus();
    }
  },

  setThreadPermissionMode: async (threadId, permissionMode) => {
    const updated = await window.kiroApi.updateThread(threadId, { permissionMode });
    if (!updated) return;
    set((s) => ({
      threads: s.threads.map((t) => (t.id === threadId ? updated : t)),
    }));
    // Remember the last choice for new threads
    void get().updateSettings({ defaultPermissionMode: permissionMode });
  },

  setThreadAgent: async (threadId, agentName) => {
    await window.kiroApi.switchAgent(threadId, agentName);
    set((s) => ({
      threads: s.threads.map((t) => (t.id === threadId ? { ...t, agentName } : t)),
    }));
    get().showToast(`已切换 Agent：${agentName}`);
  },

  setThreadModel: async (threadId, modelId) => {
    await window.kiroApi.switchModel(threadId, modelId);
    set((s) => ({
      threads: s.threads.map((t) => (t.id === threadId ? { ...t, modelId } : t)),
    }));
    void get().updateSettings({ defaultModel: modelId });
    get().showToast(`已切换模型：${modelId}`);
  },

  setThreadEffort: async (threadId, effortLevel) => {
    const labels: Record<string, string> = {
      low: '低思考',
      medium: '中思考',
      high: '高思考',
      xhigh: '超高思考',
      max: '极限思考',
    };
    await window.kiroApi.switchEffort(threadId, effortLevel);
    set((s) => {
      const existingOpts = s.threadEfforts[threadId]?.effortOptions;
      return {
        threads: s.threads.map((t) => (t.id === threadId ? { ...t, effortLevel } : t)),
        threadEfforts: {
          ...s.threadEfforts,
          [threadId]: {
            effortOptions:
              existingOpts && existingOpts.length > 0
                ? existingOpts
                : ['low', 'medium', 'high', 'xhigh', 'max'],
            currentEffort: effortLevel,
          },
        },
      };
    });
    void get().updateSettings({ defaultEffortLevel: effortLevel });
    get().showToast(`已切换思考强度：${labels[effortLevel] || effortLevel}`);
  },

  setThreadContextLimit: async (threadId, limitTokens) => {
    const updated = await window.kiroApi.setThreadContextLimit(threadId, limitTokens);
    if (updated) {
      set((s) => ({
        threads: s.threads.map((t) => (t.id === threadId ? updated : t)),
      }));
      const label = updated.contextLimitTokens
        ? `${Math.round(updated.contextLimitTokens / 1000)}K（达 95% 自动压缩）`
        : '模型默认上限（达 80% Kiro 原生自动压缩）';
      get().showToast(`已设置当前会话上下文上限：${label}`);
    }
  },

  compactSession: async (threadId) => {
    const state = get();
    const thread = state.threads.find((t) => t.id === threadId);
    if (state.compactingThreads[threadId] || thread?.status === 'compacting') {
      get().showToast('上下文正在压缩中，请稍候…');
      return;
    }
    if (thread?.status === 'running' || thread?.status === 'waiting-approval') {
      get().showToast('当前会话正在执行任务，请等待本轮完成后再压缩', 'error');
      return;
    }

    set((s) => ({
      compactingThreads: { ...s.compactingThreads, [threadId]: true },
    }));
    get().showToast('正在压缩上下文，请稍等…');

    try {
      const res = await window.kiroApi.compactSession(threadId);
      if (res.ok) {
        const countText = res.compactionCount ? `（累计第 ${res.compactionCount} 次）` : '';
        get().showToast(`上下文压缩完成${countText}`);
      } else if (res.reason === 'already_compacting') {
        get().showToast('上下文正在压缩中，请稍候…');
      } else if (res.reason === 'busy') {
        get().showToast('当前会话正在执行任务，请等待本轮完成后再压缩', 'error');
      } else if (res.reason === 'not_started') {
        get().showToast('当前会话尚未启动 ACP，请先发送一条消息', 'error');
      } else {
        get().showToast('上下文压缩失败，请稍后重试', 'error');
      }
    } catch {
      get().showToast('上下文压缩失败，请稍后重试', 'error');
    } finally {
      set((s) => {
        const next = { ...s.compactingThreads };
        delete next[threadId];
        return { compactingThreads: next };
      });
    }
  },

  runAutoArchiveNow: async (days) => {
    const archived = await window.kiroApi.runAutoArchiveNow(days);
    const initial = await window.kiroApi.getInitialState();
    const activeRemaining = initial.threads.filter((t) => !t.archivedAt);
    set((s) => ({
      threads: initial.threads,
      activeThreadId:
        s.activeThreadId && activeRemaining.some((t) => t.id === s.activeThreadId)
          ? s.activeThreadId
          : activeRemaining[0]?.id || null,
    }));
    await get().refreshStorageSummary(days);
    return archived.length;
  },

  cleanStorage: async (options) => {
    const res = await window.kiroApi.cleanStorage(options);
    const initial = await window.kiroApi.getInitialState();
    set({
      threads: initial.threads,
      timelines: initial.timelines,
    });
    await get().refreshStorageSummary(options.olderThanDays);
    return res;
  },

  sendPrompt: async (threadId, text, images) => {
    const trimmed = text.trim();
    const hasImages = Boolean(images && images.length > 0);
    if (!trimmed && !hasImages) return;

    // Handle GUI built-in slash commands locally (only when no image attachments)
    if (!hasImages && trimmed === '/clear') {
      await get().resetSession(threadId);
      get().showToast('已重置当前会话');
      return;
    }
    if (trimmed === '/compact') {
      await get().compactSession(threadId);
      return;
    }
    if (trimmed === '/diff') {
      set({ rightPanelOpen: true, rightPanelTab: 'diff' });
      void get().refreshGitStatus();
      return;
    }
    if (trimmed === '/subagents') {
      set({ rightPanelOpen: true, rightPanelTab: 'subagents' });
      return;
    }
    if (trimmed === '/files') {
      set({ rightPanelOpen: true, rightPanelTab: 'files' });
      return;
    }
    if (trimmed === '/terminal') {
      set((s) => ({ terminalOpen: !s.terminalOpen }));
      return;
    }
    if (trimmed === '/settings') {
      set({ settingsOpen: true });
      return;
    }
    if (trimmed === '/worktree') {
      const pid = get().activeProjectId;
      if (pid) {
        try {
          await get().createThread(pid, 'worktree');
        } catch (err) {
          get().showToast(err instanceof Error ? err.message : String(err), 'error');
        }
      }
      return;
    }

    // Optimistically update short placeholder title in UI if first message (background low-cost model will refine it)
    const thread = get().threads.find((t) => t.id === threadId);
    const items = get().timelines[threadId] || [];
    if (
      thread &&
      items.filter((i) => i.kind === 'user').length === 0 &&
      (thread.title === '新会话' || thread.title === '新线程') &&
      !thread.titleLocked
    ) {
      const autoTitle = trimmed
        ? trimmed.replace(/\s+/g, ' ').slice(0, 24)
        : (images && images.length > 1 ? `图片分析 (${images.length}张)` : images?.[0]?.name || '图片分析').slice(0, 24);
      set((s) => ({
        threads: s.threads.map((t) => (t.id === threadId ? { ...t, title: autoTitle } : t)),
      }));
    }

    try {
      const res = await window.kiroApi.sendPrompt(threadId, trimmed, hasImages ? images : undefined);
      if (res.queued) {
        get().showToast('已加入发送队列，当前轮次完成后自动执行');
      }
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  },

  cancelTurn: async (threadId) => {
    await window.kiroApi.cancelTurn(threadId);
  },

  resetSession: async (threadId) => {
    await window.kiroApi.resetSession(threadId);
    set((s) => {
      const nextCompacting = { ...s.compactingThreads };
      delete nextCompacting[threadId];
      return {
        threads: s.threads.map((t) =>
          t.id === threadId
            ? {
                ...t,
                compactionCount: 0,
                lastTurnCredits: undefined,
                lastTurnElapsedMs: undefined,
                ...(!t.titleLocked ? { title: '新会话', autoTitled: false } : {}),
              }
            : t
        ),
        threadContextUsage: { ...s.threadContextUsage, [threadId]: null },
        timelines: { ...s.timelines, [threadId]: [] },
        queues: { ...s.queues, [threadId]: [] },
        pendingPermissions: { ...s.pendingPermissions, [threadId]: [] },
        compactingThreads: nextCompacting,
      };
    });
  },

  removeQueuedPrompt: async (threadId, promptId) => {
    await window.kiroApi.removeQueuedPrompt(threadId, promptId);
  },

  resolvePermission: async (requestId, optionId) => {
    await window.kiroApi.resolvePermission(requestId, optionId);
  },

  updateSettings: async (patch) => {
    const updated = await window.kiroApi.updateSettings(patch);
    set({ settings: updated });
    if (patch.kiroBinaryPath !== undefined) {
      await get().refreshKiroEnv(updated.kiroBinaryPath);
      await get().refreshModels(updated.kiroBinaryPath);
    }
    if (patch.quotaPlan !== undefined) {
      await get().refreshUsageSummary();
    }
    if (patch.autoArchiveDays !== undefined) {
      await get().refreshStorageSummary(updated.autoArchiveDays);
    }
  },

  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  setRightPanelOpen: (open, tab) =>
    set((s) => ({ rightPanelOpen: open, rightPanelTab: tab || s.rightPanelTab })),
  setRightPanelTab: (tab) => set({ rightPanelTab: tab, rightPanelOpen: true }),
  openSubAgentInPanel: (subtaskId) =>
    set((s) => ({
      rightPanelOpen: true,
      rightPanelTab: 'subagents',
      selectedSubAgentId: subtaskId !== undefined ? subtaskId : s.selectedSubAgentId,
    })),
  setSelectedSubAgentId: (subtaskId) => set({ selectedSubAgentId: subtaskId }),
  setTerminalOpen: (open) => set({ terminalOpen: open }),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setLoginModalOpen: (open) => set({ loginModalOpen: open }),
  setUsageModalOpen: (open) => {
    set({ usageModalOpen: open });
    if (open) void get().refreshUsageSummary();
  },
  setStorageModalOpen: (open) => {
    set({ storageModalOpen: open });
    if (open) void get().refreshStorageSummary();
  },
  injectComposerText: (text) => set({ composerDraftInjection: text }),
  consumeComposerInjection: () => set({ composerDraftInjection: null }),
  showToast: (message, level = 'info') => {
    set({ toast: { message, level } });
    setTimeout(() => {
      if (get().toast?.message === message) {
        set({ toast: null });
      }
    }, 3200);
  },

  handleStreamEvent: (event) => {
    const { threadId, type, payload } = event;

    if (type === 'status') {
      const p = payload as { status: ThreadStatus; lastError?: string };
      set((s) => ({
        threads: s.threads.map((t) =>
          t.id === threadId ? { ...t, status: p.status, lastError: p.lastError, updatedAt: Date.now() } : t
        ),
      }));
      return;
    }

    if (type === 'title_updated') {
      const p = payload as { title: string; autoTitled?: boolean };
      set((s) => ({
        threads: s.threads.map((t) =>
          t.id === threadId
            ? { ...t, title: p.title, ...(p.autoTitled !== undefined ? { autoTitled: p.autoTitled } : {}) }
            : t
        ),
      }));
      return;
    }

    if (type === 'timeline_upsert') {
      const item = payload as TimelineItem;
      set((s) => {
        const list = [...(s.timelines[threadId] || [])];
        const idx = list.findIndex((i) => i.id === item.id);
        if (idx >= 0) list[idx] = item;
        else list.push(item);
        return { timelines: { ...s.timelines, [threadId]: list } };
      });
      if (item.kind === 'tool_call' && item.status === 'completed' && threadId === get().activeThreadId && get().settings.autoRefreshDiff) {
        scheduleGitRefresh(() => void get().refreshGitStatus());
      }
      return;
    }

    if (type === 'timeline_append_text') {
      const { id, chunk, thinkingDurationMs } = payload as {
        id: string;
        chunk: string;
        thinkingDurationMs?: number;
      };
      set((s) => {
        const list = [...(s.timelines[threadId] || [])];
        const idx = list.findIndex((i) => i.id === id);
        if (idx >= 0 && list[idx].kind === 'assistant') {
          const prev = list[idx] as Extract<TimelineItem, { kind: 'assistant' }>;
          const now = Date.now();
          const resolvedDuration =
            thinkingDurationMs ??
            prev.thinkingDurationMs ??
            (prev.thinkingStartedAt ? Math.max(100, now - prev.thinkingStartedAt) : undefined);
          list[idx] = {
            ...prev,
            text: prev.text + chunk,
            ...(resolvedDuration !== undefined ? { thinkingDurationMs: resolvedDuration } : {}),
            updatedAt: now,
          };
          return { timelines: { ...s.timelines, [threadId]: list } };
        }
        return s;
      });
      return;
    }

    if (type === 'timeline_append_thinking') {
      const { id, chunk, thinkingStartedAt } = payload as {
        id: string;
        chunk: string;
        thinkingStartedAt?: number;
      };
      set((s) => {
        const list = [...(s.timelines[threadId] || [])];
        const idx = list.findIndex((i) => i.id === id);
        if (idx >= 0 && list[idx].kind === 'assistant') {
          const prev = list[idx] as Extract<TimelineItem, { kind: 'assistant' }>;
          const now = Date.now();
          list[idx] = {
            ...prev,
            thinking: (prev.thinking || '') + chunk,
            thinkingStartedAt: prev.thinkingStartedAt ?? thinkingStartedAt ?? now,
            updatedAt: now,
          };
          return { timelines: { ...s.timelines, [threadId]: list } };
        }
        return s;
      });
      return;
    }

    if (type === 'permission_request') {
      const req = payload as PermissionRequest;
      set((s) => ({
        pendingPermissions: {
          ...s.pendingPermissions,
          [threadId]: [...(s.pendingPermissions[threadId] || []), req],
        },
      }));
      return;
    }

    if (type === 'permission_resolved') {
      const { requestId } = payload as { requestId: string };
      set((s) => ({
        pendingPermissions: {
          ...s.pendingPermissions,
          [threadId]: (s.pendingPermissions[threadId] || []).filter((r) => r.requestId !== requestId),
        },
      }));
      return;
    }

    if (type === 'available_commands') {
      const cmds = payload as SlashCommand[];
      set((s) => ({
        acpSlashCommands: { ...s.acpSlashCommands, [threadId]: cmds },
      }));
      return;
    }

    if (type === 'models_updated') {
      const { models, currentModelId } = payload as { models: KiroModelOption[]; currentModelId?: string };
      set((s) => ({
        threadModels: { ...s.threadModels, [threadId]: models },
        threads: currentModelId
          ? s.threads.map((t) => (t.id === threadId ? { ...t, modelId: currentModelId } : t))
          : s.threads,
      }));
      return;
    }

    if (type === 'effort_updated') {
      const { effortOptions, currentEffort } = payload as {
        effortOptions: string[];
        currentEffort?: string;
      };
      if (!effortOptions || effortOptions.length === 0) return;
      set((s) => ({
        threadEfforts: { ...s.threadEfforts, [threadId]: { effortOptions, currentEffort } },
        threads: currentEffort
          ? s.threads.map((t) => (t.id === threadId ? { ...t, effortLevel: currentEffort } : t))
          : s.threads,
      }));
      return;
    }

    if (type === 'context_usage') {
      const usage = payload as ThreadContextUsage;
      set((s) => ({
        threadContextUsage: { ...s.threadContextUsage, [threadId]: usage },
        threads: s.threads.map((t) =>
          t.id === threadId
            ? {
                ...t,
                contextUsage: usage,
                ...(typeof usage.compactionCount === 'number' ? { compactionCount: usage.compactionCount } : {}),
              }
            : t
        ),
      }));
      return;
    }

    if (type === 'compaction_updated') {
      const { compactionCount } = payload as { compactionCount: number };
      set((s) => {
        const prevUsage = s.threadContextUsage[threadId];
        return {
          threads: s.threads.map((t) => (t.id === threadId ? { ...t, compactionCount } : t)),
          threadContextUsage: prevUsage
            ? { ...s.threadContextUsage, [threadId]: { ...prevUsage, compactionCount } }
            : s.threadContextUsage,
        };
      });
      return;
    }

    if (type === 'credit_usage') {
      const { turnCredits, elapsedMs, isConversationTurn, threadCredits, usageSummary } = payload as {
        turnCredits: number;
        elapsedMs?: number;
        isConversationTurn?: boolean;
        threadCredits: number;
        usageSummary: UsageSummary;
      };
      set((s) => ({
        usageSummary,
        threads: s.threads.map((t) =>
          t.id === threadId
            ? {
                ...t,
                creditsUsed: threadCredits,
                ...(isConversationTurn
                  ? {
                      lastTurnCredits: turnCredits,
                      ...(elapsedMs !== undefined ? { lastTurnElapsedMs: elapsedMs } : {}),
                    }
                  : {}),
              }
            : t
        ),
      }));
      return;
    }

    if (type === 'queue_updated') {
      const queue = payload as QueuedPrompt[];
      set((s) => ({
        queues: { ...s.queues, [threadId]: queue },
      }));
      return;
    }

    if (type === 'turn_complete') {
      if (threadId === get().activeThreadId && get().settings.autoRefreshDiff) {
        scheduleGitRefresh(() => void get().refreshGitStatus());
      }
    }
  },
}));
