import React, { useMemo, useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  FolderPlus,
  GitBranch,
  MessageSquarePlus,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Thread } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';

function formatRelativeTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

function StatusDot({ status }: { status: Thread['status'] }) {
  if (status === 'running') {
    return <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-blue-500" title="运行中" />;
  }
  if (status === 'waiting-approval') {
    return (
      <span
        className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-amber-500 ring-2 ring-amber-500/30"
        title="等待权限审批"
      />
    );
  }
  if (status === 'error') {
    return <span className="h-2 w-2 shrink-0 rounded-full bg-rose-500" title="出错" />;
  }
  return <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--border-strong)]" />;
}

export const Sidebar: React.FC = () => {
  const {
    projects,
    threads,
    activeProjectId,
    activeThreadId,
    skills,
    settings,
    kiroEnv,
    setLoginModalOpen,
    setUsageModalOpen,
    addProjectViaPicker,
    deleteProject,
    createThread,
    openHome,
    selectThread,
    renameThread,
    autoTitleThread,
    archiveThread,
    deleteThread,
    setStorageModalOpen,
    showToast,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const archivedCount = useMemo(() => threads.filter((t) => Boolean(t.archivedAt)).length, [threads]);

  const filteredByProject = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, Thread[]>();
    for (const p of projects) {
      const list = threads
        .filter((t) => t.projectId === p.id && !t.archivedAt)
        .filter((t) => !q || t.title.toLowerCase().includes(q) || p.name.toLowerCase().includes(q))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      map.set(p.id, list);
    }
    return map;
  }, [projects, threads, query]);

  const handleQuickNewThread = async (mode: 'local' | 'worktree' = 'local') => {
    const pid = activeProjectId || projects[0]?.id;
    if (!pid) {
      await addProjectViaPicker();
      return;
    }
    // Local thread: go to home page, the thread is created on first send (no empty "新会话" piling up)
    if (mode === 'local') {
      openHome(pid);
      return;
    }
    try {
      await createThread(pid, mode);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const commitRename = async () => {
    if (editingThreadId && editingTitle.trim()) {
      await renameThread(editingThreadId, editingTitle);
    }
    setEditingThreadId(null);
  };

  return (
    <aside className="flex h-full w-[268px] shrink-0 flex-col border-r border-[var(--border-color)] bg-[var(--bg-sidebar)] select-none">
      {/* Top Action Bar */}
      <div className="p-2.5 pb-2 space-y-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleQuickNewThread('local')}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-bg)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)] shadow-xs transition hover:opacity-90"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span>新建会话</span>
          </button>
          <button
            type="button"
            onClick={() => void handleQuickNewThread('worktree')}
            title="新建 Git Worktree 隔离会话"
            className="flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <GitBranch className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索项目或会话..."
            className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] py-1.5 pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
          />
        </div>
      </div>

      {/* Projects & Threads Tree */}
      <div className="flex-1 overflow-y-auto px-2 py-1 space-y-2">
        {projects.length === 0 ? (
          <div className="mt-8 px-3 text-center">
            <div className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-muted)]">
              <FolderOpen className="h-5 w-5" />
            </div>
            <p className="text-xs font-medium text-[var(--text-primary)]">还没有工作区项目</p>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              添加一个本地代码目录即可开始与 Kiro CLI 对话
            </p>
            <button
              type="button"
              onClick={() => void addProjectViaPicker()}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>打开本地项目</span>
            </button>
          </div>
        ) : (
          projects.map((project) => {
            const projectThreads = filteredByProject.get(project.id) || [];
            const isCollapsed = Boolean(collapsed[project.id]);
            return (
              <div key={project.id} className="space-y-0.5">
                {/* Project Header */}
                <div className="group flex items-center justify-between rounded-md px-1.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
                  <button
                    type="button"
                    onClick={() => setCollapsed((c) => ({ ...c, [project.id]: !c[project.id] }))}
                    className="flex min-w-0 flex-1 items-center gap-1 text-left"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                    )}
                    <span className="truncate text-[var(--text-primary)]">{project.name}</span>
                  </button>

                  <div className="flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => openHome(project.id)}
                      title="在此项目新建会话"
                      className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                    {project.isGitRepo && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await createThread(project.id, 'worktree');
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : String(err), 'error');
                          }
                        }}
                        title="新建 Worktree 隔离会话"
                        className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]"
                      >
                        <GitBranch className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void deleteProject(project.id)}
                      title="从列表移除项目（不删除本地文件）"
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Threads list */}
                {!isCollapsed && (
                  <div className="space-y-0.5 pl-2">
                    {projectThreads.length === 0 ? (
                      <div className="px-2 py-1 text-[11px] text-[var(--text-muted)]">暂无会话</div>
                    ) : (
                      projectThreads.map((thread) => {
                        const isActive = thread.id === activeThreadId;
                        const isEditing = editingThreadId === thread.id;
                        return (
                          <div
                            key={thread.id}
                            onClick={() => !isEditing && void selectThread(thread.id)}
                            className={`group flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition ${
                              isActive
                                ? 'bg-[var(--bg-active)] font-medium text-[var(--text-primary)]'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <StatusDot status={thread.status} />
                              {isEditing ? (
                                <input
                                  autoFocus
                                  value={editingTitle}
                                  onChange={(e) => setEditingTitle(e.target.value)}
                                  onBlur={() => void commitRename()}
                                  onKeyDown={(e) => {
                                    if (e.nativeEvent.isComposing) return;
                                    if (e.key === 'Enter') void commitRename();
                                    if (e.key === 'Escape') setEditingThreadId(null);
                                  }}
                                  onClick={(e) => e.stopPropagation()}
                                  className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1 py-0.5 text-xs text-[var(--text-primary)] focus:outline-none"
                                />
                              ) : (
                                <span className="truncate">{thread.title}</span>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              {thread.mode === 'worktree' && (
                                <span className="rounded bg-indigo-500/12 px-1 py-0.2 text-[9.5px] font-medium text-indigo-600 dark:text-indigo-400">
                                  WT
                                </span>
                              )}
                              <span className="text-[10.5px] text-[var(--text-muted)] group-hover:hidden">
                                {formatRelativeTime(thread.updatedAt)}
                              </span>
                              <div className="hidden items-center gap-0.5 group-hover:flex">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void autoTitleThread(thread.id);
                                  }}
                                  title="用低耗模型智能重命名"
                                  className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                >
                                  <Sparkles className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingThreadId(thread.id);
                                    setEditingTitle(thread.title);
                                  }}
                                  title="重命名"
                                  className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void archiveThread(thread.id);
                                  }}
                                  title="归档此会话"
                                  className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                >
                                  <Archive className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void deleteThread(thread.id, thread.mode === 'worktree');
                                  }}
                                  title={thread.mode === 'worktree' ? '删除会话并清理 Worktree' : '删除会话'}
                                  className="rounded p-0.5 text-[var(--text-muted)] hover:text-rose-500"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Footer */}
      <div className="border-t border-[var(--border-color)] p-2 space-y-1.5">
        <div className="flex items-center justify-between px-1.5 text-[11px] text-[var(--text-muted)]">
          <span className="flex items-center gap-1">
            <Sparkles className="h-3 w-3" />
            <span>已发现 {skills.length} 个 Kiro 技能</span>
          </span>
          <button
            type="button"
            onClick={() => setStorageModalOpen(true)}
            className="flex items-center gap-1 text-[10.5px] hover:text-[var(--text-primary)]"
            title="打开归档与磁盘清理管理"
          >
            <Archive className="h-3 w-3" />
            <span>
              已归档 {archivedCount}
              {settings.autoArchiveDays > 0 ? ` · ${settings.autoArchiveDays}天` : ''}
            </span>
          </button>
        </div>
        <button
          type="button"
          onClick={() => void addProjectViaPicker()}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <FolderPlus className="h-3.5 w-3.5" />
          <span>添加项目目录</span>
        </button>

        {/* Logged-in Kiro account */}
        {(() => {
          const checking = !kiroEnv;
          const loggedIn = Boolean(kiroEnv?.authenticated);
          const account = checking ? '正在检测账号…' : loggedIn ? kiroEnv?.accountSummary || '已登录' : '未登录 Kiro 账号';
          return (
            <button
              type="button"
              disabled={checking}
              onClick={() => (loggedIn ? setUsageModalOpen(true) : setLoginModalOpen(true))}
              title={loggedIn ? `当前登录：${account}（点击查看额度与积分）` : '点击登录 Kiro 账号'}
              className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition hover:bg-[var(--bg-hover)]"
            >
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                  loggedIn
                    ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)]'
                    : 'border border-dashed border-[var(--border-strong)] text-[var(--text-muted)]'
                }`}
              >
                {loggedIn ? account.charAt(0).toUpperCase() : '?'}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-[var(--text-primary)]">{account}</span>
                <span className="block truncate text-[10.5px] text-[var(--text-muted)]">
                  {checking
                    ? '读取 kiro-cli 登录状态'
                    : loggedIn
                    ? kiroEnv?.accountProvider
                      ? `${kiroEnv.accountProvider} 登录`
                      : 'Kiro 账号'
                    : kiroEnv?.installed
                      ? '点击登录'
                      : '未检测到 kiro-cli'}
                </span>
              </span>
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  checking ? 'animate-pulse bg-[var(--border-strong)]' : loggedIn ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
            </button>
          );
        })()}
      </div>
    </aside>
  );
};
