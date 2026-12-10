import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import type { Project, Thread } from '@shared/types';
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
    return <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[var(--accent-tint)]" title="运行中" />;
  }
  if (status === 'waiting-approval') {
    return (
      <span
        className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-amber-500 ring-2 ring-amber-500/30"
        title="等待权限审批"
      />
    );
  }
  if (status === 'compacting') {
    return (
      <span
        className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-indigo-500 ring-2 ring-indigo-500/25"
        title="正在压缩上下文"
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
    usageSummary,
    setSettingsOpen,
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
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    folderPath: string;
    thread?: Thread;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: 'thread'; thread: Thread }
    | { kind: 'project'; project: Project; threadCount: number }
    | null
  >(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pendingDelete) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingDelete(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingDelete]);

  useEffect(() => {
    if (!contextMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    const closeMenu = () => setContextMenu(null);
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('blur', closeMenu);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('blur', closeMenu);
    };
  }, [contextMenu]);

  const handleOpenFolder = async (folderPath: string) => {
    setContextMenu(null);
    try {
      const errMsg = await window.kiroApi.openPathInExplorer(folderPath);
      if (errMsg) {
        showToast(`无法打开文件夹：${errMsg}`, 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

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
    <aside className="flex h-full w-full flex-col border-r border-[var(--border-color)] bg-[var(--bg-sidebar)] select-none">
      {/* Top Action Bar */}
      <div className="space-y-2.5 px-3 pt-3 pb-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleQuickNewThread('local')}
            className="apple-press flex h-8 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-bg)] px-3 text-xs font-medium text-[var(--accent-fg)] shadow-2xs hover:opacity-92"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span>新建会话</span>
          </button>
          <button
            type="button"
            onClick={() => void handleQuickNewThread('worktree')}
            title="新建 Git Worktree 隔离会话"
            className="apple-press flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <GitBranch className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void addProjectViaPicker()}
            title="添加本地项目目录"
            className="apple-press flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Spotlight-style Soft Search Field */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索项目或会话…"
            className="w-full rounded-xl border border-transparent bg-[var(--bg-hover)] py-1.5 pl-8 pr-2.5 text-xs text-[var(--text-primary)] transition placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] focus:outline-none"
          />
        </div>
      </div>

      {/* Projects & Threads Tree */}
      <div
        onScroll={() => contextMenu && setContextMenu(null)}
        className="flex-1 space-y-3 overflow-y-auto px-2.5 py-1.5"
      >
        {projects.length === 0 ? (
          <div className="mt-8 px-3 text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-muted)] shadow-2xs">
              <FolderOpen className="h-5 w-5" />
            </div>
            <p className="text-xs font-medium text-[var(--text-primary)]">还没有工作区项目</p>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
              添加一个本地目录即可开始与 Kiro CLI 对话
            </p>
            <button
              type="button"
              onClick={() => void addProjectViaPicker()}
              className="apple-press mt-3.5 inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] shadow-2xs hover:bg-[var(--bg-hover)]"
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
              <div key={project.id} className="space-y-1">
                {/* Project Section Header */}
                <div
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setContextMenu({
                      x: Math.min(e.clientX, Math.max(16, window.innerWidth - 190)),
                      y: Math.min(e.clientY, Math.max(16, window.innerHeight - 120)),
                      folderPath: project.path,
                    });
                  }}
                  className="group flex items-center justify-between rounded-lg px-1.5 py-1 text-xs font-semibold tracking-[-0.01em] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <button
                    type="button"
                    onClick={() => setCollapsed((c) => ({ ...c, [project.id]: !c[project.id] }))}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                    )}
                    <span className="truncate text-[var(--text-primary)]">{project.name}</span>
                  </button>

                  <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => openHome(project.id)}
                      title="在此项目新建会话"
                      className="apple-press rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]"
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
                        className="apple-press rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]"
                      >
                        <GitBranch className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const threadCount = threads.filter((t) => t.projectId === project.id).length;
                        setPendingDelete({ kind: 'project', project, threadCount });
                      }}
                      title="从列表移除项目（不删除本地文件）"
                      className="apple-press rounded-md p-1 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Threads list */}
                {!isCollapsed && (
                  <div className="space-y-0.5 pl-2">
                    {projectThreads.length === 0 ? (
                      <div className="px-2.5 py-1.5 text-[11px] text-[var(--text-muted)]">暂无会话</div>
                    ) : (
                      projectThreads.map((thread) => {
                        const isActive = thread.id === activeThreadId;
                        const isEditing = editingThreadId === thread.id;
                        return (
                          <div
                            key={thread.id}
                            onClick={() => !isEditing && void selectThread(thread.id)}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setContextMenu({
                                x: Math.min(e.clientX, Math.max(16, window.innerWidth - 190)),
                                y: Math.min(e.clientY, Math.max(16, window.innerHeight - 210)),
                                folderPath: thread.worktreePath || thread.cwd || project.path,
                                thread,
                              });
                            }}
                            className={`group flex cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs transition ${
                              isActive
                                ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-2xs ring-1 ring-black/[0.04] dark:bg-[var(--bg-active)] dark:ring-white/[0.06]'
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
                                  className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs text-[var(--text-primary)] focus:outline-none"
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
                              <span className="text-[10.5px] tabular-nums text-[var(--text-muted)] group-hover:hidden">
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
                                  className="apple-press rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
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
                                  className="apple-press rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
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
                                  className="apple-press rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                >
                                  <Archive className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPendingDelete({ kind: 'thread', thread });
                                  }}
                                  title={thread.mode === 'worktree' ? '删除会话并清理 Worktree' : '删除会话'}
                                  className="apple-press rounded p-0.5 text-[var(--text-muted)] hover:text-rose-500"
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

      {/* Streamlined Bottom Footer: Skills/Archive Micro-Row + Unified Account Card */}
      <div className="space-y-1.5 border-t border-[var(--border-color)] px-2.5 py-2.5">
        <div className="flex items-center justify-between px-1.5 text-[11px] text-[var(--text-muted)]">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="apple-press flex items-center gap-1 rounded-md py-0.5 transition-colors hover:text-[var(--text-primary)]"
            title="查看已发现的 Kiro 技能与环境设置"
          >
            <Sparkles className="h-3 w-3" />
            <span>{skills.length} 个 Kiro 技能</span>
          </button>
          <button
            type="button"
            onClick={() => setStorageModalOpen(true)}
            className="apple-press flex items-center gap-1 rounded-md py-0.5 text-[10.5px] transition-colors hover:text-[var(--text-primary)]"
            title="自动归档与磁盘缓存清理"
          >
            <Archive className="h-3 w-3" />
            <span>
              归档 {archivedCount}
              {settings.autoArchiveDays > 0 ? ` · ${settings.autoArchiveDays}天` : ''}
            </span>
          </button>
        </div>

        {/* Logged-in Kiro account + integrated quota summary */}
        {(() => {
          const checking = !kiroEnv;
          const loggedIn = Boolean(kiroEnv?.authenticated);
          const account = checking ? '正在检测账号…' : loggedIn ? kiroEnv?.accountSummary || '已登录' : '未登录 Kiro 账号';
          const providerText = loggedIn
            ? kiroEnv?.accountProvider
              ? `${kiroEnv.accountProvider} 登录`
              : 'Kiro 账号'
            : '';
          const quotaText =
            loggedIn && usageSummary?.synced
              ? `余 ${Math.round(usageSummary.remainingCredits).toLocaleString('en-US')}`
              : '';
          const subLine = checking
            ? '读取 kiro-cli 登录状态'
            : loggedIn
              ? [providerText, quotaText].filter(Boolean).join(' · ')
              : kiroEnv?.installed
                ? '点击登录'
                : '未检测到 kiro-cli';

          return (
            <button
              type="button"
              disabled={checking}
              onClick={() => (loggedIn ? setUsageModalOpen(true) : setLoginModalOpen(true))}
              title={loggedIn ? `当前登录：${account}（点击查看额度与积分）` : '点击登录 Kiro 账号'}
              className="apple-press flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left hover:bg-[var(--bg-hover)]"
            >
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                  loggedIn
                    ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)]'
                    : 'border border-dashed border-[var(--border-strong)] text-[var(--text-muted)]'
                }`}
              >
                {loggedIn ? account.charAt(0).toUpperCase() : '?'}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-[var(--text-primary)]">{account}</span>
                <span className="block truncate text-[10.5px] text-[var(--text-muted)]">{subLine}</span>
              </span>
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  checking ? 'animate-pulse bg-[var(--border-strong)]' : loggedIn ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
            </button>
          );
        })()}
      </div>

      {/* Right-Click Context Menu for Conversations & Projects */}
      {contextMenu && (
        <div
          ref={menuRef}
          style={{
            left: `${contextMenu.x}px`,
            top: `${contextMenu.y}px`,
            ['--popover-origin' as string]: 'top left',
          }}
          className="apple-popover apple-glass fixed z-50 min-w-[172px] overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)]/95 p-1 text-xs shadow-lg"
        >
          <button
            type="button"
            onClick={() => void handleOpenFolder(contextMenu.folderPath)}
            title={contextMenu.folderPath}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
            <span>打开文件夹</span>
          </button>

          {contextMenu.thread && (
            <>
              <div className="my-1 h-px bg-[var(--border-color)]" />
              <button
                type="button"
                onClick={() => {
                  const tid = contextMenu.thread!.id;
                  setContextMenu(null);
                  void autoTitleThread(tid);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                <span>智能重命名</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = contextMenu.thread!;
                  setContextMenu(null);
                  setEditingThreadId(target.id);
                  setEditingTitle(target.title);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
              >
                <Pencil className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                <span>重命名</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const tid = contextMenu.thread!.id;
                  setContextMenu(null);
                  void archiveThread(tid);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
              >
                <Archive className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                <span>归档会话</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = contextMenu.thread!;
                  setContextMenu(null);
                  setPendingDelete({ kind: 'thread', thread: target });
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-rose-600 transition hover:bg-rose-500/10 dark:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span>{contextMenu.thread.mode === 'worktree' ? '删除并清理 Worktree' : '删除会话'}</span>
              </button>
            </>
          )}
        </div>
      )}

      {pendingDelete && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-xs dark:bg-black/55"
          onClick={() => setPendingDelete(null)}
        >
          <div
            className="apple-modal-panel w-full max-w-sm rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {pendingDelete.kind === 'thread' ? (
              <>
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {pendingDelete.thread.mode === 'worktree' ? '确认删除会话并清理 Worktree？' : '确认删除会话？'}
                </h3>
                <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                  即将永久删除会话「<span className="font-medium text-[var(--text-primary)]">{pendingDelete.thread.title}</span>」的聊天记录与关联图片附件
                  {pendingDelete.thread.mode === 'worktree' ? '，并清理对应的 Git Worktree 目录' : ''}，此操作无法撤销。
                </p>
              </>
            ) : (
              <>
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">确认移除项目？</h3>
                <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                  即将从 Kiro Code 移除项目「<span className="font-medium text-[var(--text-primary)]">{pendingDelete.project.name}</span>」
                  {pendingDelete.threadCount > 0
                    ? `及其全部 ${pendingDelete.threadCount} 个会话记录与关联附件`
                    : '及其会话记录'}
                  （不会删除本地硬盘上的项目源码文件夹），此操作无法撤销。
                </p>
              </>
            )}
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="apple-press rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingDelete;
                  setPendingDelete(null);
                  if (target.kind === 'thread') {
                    void deleteThread(target.thread.id, target.thread.mode === 'worktree');
                  } else {
                    void deleteProject(target.project.id);
                  }
                }}
                className="apple-press rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-2xs hover:bg-rose-700"
              >
                {pendingDelete.kind === 'project' ? '确认移除' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
