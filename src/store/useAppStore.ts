import { create } from 'zustand';
import type {
  AppSettings,
  GitStatusSummary,
  KiroAgent,
  KiroEnvironment,
  KiroModelOption,
  KiroSkill,
  PermissionMode,
  PermissionRequest,
  Project,
  QueuedPrompt,
  SlashCommand,
  Thread,
  ThreadMode,
  ThreadStatus,
  ThreadStreamEvent,
  TimelineItem,
} from '@shared/types';

export type RightPanelTab = 'diff' | 'files';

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
  localSlashCommands: SlashCommand[];
  acpSlashCommands: Record<string, SlashCommand[]>;
  threadModels: Record<string, KiroModelOption[]>;
  queues: Record<string, QueuedPrompt[]>;
  pendingPermissions: Record<string, PermissionRequest[]>;

  gitStatus: GitStatusSummary | null;
  diffRefreshTick: number;

  // UI Layout
  sidebarOpen: boolean;
  rightPanelOpen: boolean;
  rightPanelTab: RightPanelTab;
  terminalOpen: boolean;
  settingsOpen: boolean;
  loginModalOpen: boolean;
  composerDraftInjection: string | null;
  toast: { message: string; level: 'info' | 'error' } | null;

  // Actions
  bootstrap: () => Promise<void>;
  refreshKiroEnv: (customPath?: string) => Promise<void>;
  refreshResources: (cwd?: string) => Promise<void>;
  refreshGitStatus: (cwd?: string) => Promise<void>;

  addProjectViaPicker: () => Promise<Project | null>;
  addProjectByPath: (folderPath: string) => Promise<Project>;
  deleteProject: (projectId: string) => Promise<void>;

  selectProject: (projectId: string) => void;
  selectThread: (threadId: string) => Promise<void>;
  createThread: (projectId: string, mode?: ThreadMode, title?: string) => Promise<Thread>;
  renameThread: (threadId: string, title: string) => Promise<void>;
  deleteThread: (threadId: string, removeWorktreeDir?: boolean) => Promise<void>;
  setThreadPermissionMode: (threadId: string, mode: PermissionMode) => Promise<void>;
  setThreadAgent: (threadId: string, agentName: string) => Promise<void>;
  setThreadModel: (threadId: string, modelId: string) => Promise<void>;

  sendPrompt: (threadId: string, text: string) => Promise<void>;
  cancelTurn: (threadId: string) => Promise<void>;
  resetSession: (threadId: string) => Promise<void>;
  removeQueuedPrompt: (threadId: string, promptId: string) => Promise<void>;
  resolvePermission: (requestId: string, optionId: string | null) => Promise<void>;

  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  setSidebarOpen: (open: boolean) => void;
  setRightPanelOpen: (open: boolean, tab?: RightPanelTab) => void;
  setRightPanelTab: (tab: RightPanelTab) => void;
  setTerminalOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setLoginModalOpen: (open: boolean) => void;
  injectComposerText: (text: string) => void;
  consumeComposerInjection: () => void;
  showToast: (message: string, level?: 'info' | 'error') => void;

  handleStreamEvent: (event: ThreadStreamEvent) => void;
}

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  kiroBinaryPath: '',
  defaultAgent: 'kiro_default',
  defaultPermissionMode: 'ask',
  fontSize: 14,
  autoRefreshDiff: true,
};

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
  localSlashCommands: [],
  acpSlashCommands: {},
  threadModels: {},
  queues: {},
  pendingPermissions: {},

  gitStatus: null,
  diffRefreshTick: 0,

  sidebarOpen: true,
  rightPanelOpen: true,
  rightPanelTab: 'diff',
  terminalOpen: false,
  settingsOpen: false,
  loginModalOpen: false,
  composerDraftInjection: null,
  toast: null,

  bootstrap: async () => {
    const initial = await window.kiroApi.getInitialState();
    const firstThread = initial.threads[0] || null;
    const firstProject =
      (firstThread && initial.projects.find((p) => p.id === firstThread.projectId)) ||
      initial.projects[0] ||
      null;

    set({
      initialized: true,
      projects: initial.projects,
      threads: initial.threads,
      timelines: initial.timelines,
      settings: initial.settings,
      activeProjectId: firstProject?.id || null,
      activeThreadId: firstThread?.id || null,
    });

    const activeCwd = firstThread?.cwd || firstProject?.path;
    await Promise.all([
      get().refreshKiroEnv(initial.settings.kiroBinaryPath),
      get().refreshResources(activeCwd),
      activeCwd ? get().refreshGitStatus(activeCwd) : Promise.resolve(),
    ]);

    if (firstThread) {
      const rt = await window.kiroApi.getThreadRuntimeInfo(firstThread.id);
      set((s) => ({
        queues: { ...s.queues, [firstThread.id]: rt.queue },
        acpSlashCommands: { ...s.acpSlashCommands, [firstThread.id]: rt.acpCommands },
        threadModels: { ...s.threadModels, [firstThread.id]: rt.models },
        pendingPermissions: { ...s.pendingPermissions, [firstThread.id]: rt.pendingPermissions },
      }));
    }
  },

  refreshKiroEnv: async (customPath) => {
    try {
      const env = await window.kiroApi.inspectKiroEnv(customPath);
      set({ kiroEnv: env });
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

  refreshResources: async (cwd) => {
    try {
      const res = await window.kiroApi.discoverResources(cwd);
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
      set({ projects: [project, ...existing], activeProjectId: project.id });
      const thread = await get().createThread(project.id, 'local');
      await get().refreshResources(thread.cwd);
      await get().refreshGitStatus(thread.cwd);
      return project;
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : String(err), 'error');
      return null;
    }
  },

  addProjectByPath: async (folderPath) => {
    const project = await window.kiroApi.addProjectPath(folderPath);
    const existing = get().projects.filter((p) => p.id !== project.id);
    set({ projects: [project, ...existing], activeProjectId: project.id });
    const thread = await get().createThread(project.id, 'local');
    await get().refreshResources(thread.cwd);
    await get().refreshGitStatus(thread.cwd);
    return project;
  },

  deleteProject: async (projectId) => {
    await window.kiroApi.deleteProject(projectId);
    const remainingProjects = get().projects.filter((p) => p.id !== projectId);
    const remainingThreads = get().threads.filter((t) => t.projectId !== projectId);
    const nextThread = remainingThreads[0] || null;
    set({
      projects: remainingProjects,
      threads: remainingThreads,
      activeProjectId: nextThread?.projectId || remainingProjects[0]?.id || null,
      activeThreadId: nextThread?.id || null,
    });
    await get().refreshGitStatus(nextThread?.cwd);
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

  selectThread: async (threadId) => {
    const thread = get().threads.find((t) => t.id === threadId);
    if (!thread) return;
    set({ activeThreadId: thread.id, activeProjectId: thread.projectId });
    const [rt] = await Promise.all([
      window.kiroApi.getThreadRuntimeInfo(thread.id),
      get().refreshResources(thread.cwd),
      get().refreshGitStatus(thread.cwd),
    ]);
    set((s) => ({
      queues: { ...s.queues, [thread.id]: rt.queue },
      acpSlashCommands: { ...s.acpSlashCommands, [thread.id]: rt.acpCommands },
      threadModels: { ...s.threadModels, [thread.id]: rt.models },
      pendingPermissions: { ...s.pendingPermissions, [thread.id]: rt.pendingPermissions },
    }));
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
    const updated = await window.kiroApi.updateThread(threadId, { title: title.trim() || '新线程' });
    if (!updated) return;
    set((s) => ({
      threads: s.threads.map((t) => (t.id === threadId ? updated : t)),
    }));
  },

  deleteThread: async (threadId, removeWorktreeDir = false) => {
    await window.kiroApi.deleteThread(threadId, removeWorktreeDir);
    const remaining = get().threads.filter((t) => t.id !== threadId);
    const currentWasDeleted = get().activeThreadId === threadId;
    const next = currentWasDeleted ? remaining[0] || null : get().threads.find((t) => t.id === get().activeThreadId) || null;
    set((s) => {
      const nextTimelines = { ...s.timelines };
      delete nextTimelines[threadId];
      return {
        threads: remaining,
        timelines: nextTimelines,
        activeThreadId: next?.id || null,
        activeProjectId: next?.projectId || s.activeProjectId,
      };
    });
    if (next) {
      await get().refreshGitStatus(next.cwd);
    }
  },

  setThreadPermissionMode: async (threadId, permissionMode) => {
    const updated = await window.kiroApi.updateThread(threadId, { permissionMode });
    if (!updated) return;
    set((s) => ({
      threads: s.threads.map((t) => (t.id === threadId ? updated : t)),
    }));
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
  },

  sendPrompt: async (threadId, text) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    // Handle GUI built-in slash commands locally
    if (trimmed === '/clear') {
      await get().resetSession(threadId);
      get().showToast('已重置当前线程会话');
      return;
    }
    if (trimmed === '/diff') {
      set({ rightPanelOpen: true, rightPanelTab: 'diff' });
      void get().refreshGitStatus();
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

    // Optimistically update auto-title in UI if first message
    const thread = get().threads.find((t) => t.id === threadId);
    const items = get().timelines[threadId] || [];
    if (thread && items.filter((i) => i.kind === 'user').length === 0 && thread.title === '新线程') {
      const autoTitle = trimmed.replace(/\s+/g, ' ').slice(0, 38);
      set((s) => ({
        threads: s.threads.map((t) => (t.id === threadId ? { ...t, title: autoTitle } : t)),
      }));
    }

    try {
      const res = await window.kiroApi.sendPrompt(threadId, trimmed);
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
    set((s) => ({
      timelines: { ...s.timelines, [threadId]: [] },
      queues: { ...s.queues, [threadId]: [] },
      pendingPermissions: { ...s.pendingPermissions, [threadId]: [] },
    }));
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
    }
  },

  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  setRightPanelOpen: (open, tab) =>
    set((s) => ({ rightPanelOpen: open, rightPanelTab: tab || s.rightPanelTab })),
  setRightPanelTab: (tab) => set({ rightPanelTab: tab, rightPanelOpen: true }),
  setTerminalOpen: (open) => set({ terminalOpen: open }),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setLoginModalOpen: (open) => set({ loginModalOpen: open }),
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
        void get().refreshGitStatus();
      }
      return;
    }

    if (type === 'timeline_append_text') {
      const { id, chunk } = payload as { id: string; chunk: string };
      set((s) => {
        const list = [...(s.timelines[threadId] || [])];
        const idx = list.findIndex((i) => i.id === id);
        if (idx >= 0 && list[idx].kind === 'assistant') {
          const prev = list[idx] as Extract<TimelineItem, { kind: 'assistant' }>;
          list[idx] = { ...prev, text: prev.text + chunk, updatedAt: Date.now() };
          return { timelines: { ...s.timelines, [threadId]: list } };
        }
        return s;
      });
      return;
    }

    if (type === 'timeline_append_thinking') {
      const { id, chunk } = payload as { id: string; chunk: string };
      set((s) => {
        const list = [...(s.timelines[threadId] || [])];
        const idx = list.findIndex((i) => i.id === id);
        if (idx >= 0 && list[idx].kind === 'assistant') {
          const prev = list[idx] as Extract<TimelineItem, { kind: 'assistant' }>;
          list[idx] = { ...prev, thinking: (prev.thinking || '') + chunk, updatedAt: Date.now() };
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
          ? s.threads.map((t) => (t.id === threadId && !t.modelId ? { ...t, modelId: currentModelId } : t))
          : s.threads,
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
        void get().refreshGitStatus();
      }
    }
  },
}));
