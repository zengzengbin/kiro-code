import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Coins,
  Copy,
  FileDiff,
  FolderTree,
  GitBranch,
  Loader2,
  Minus,
  Moon,
  PanelLeft,
  Settings,
  Square,
  Sun,
  Terminal as TerminalIcon,
  X,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { deriveSubAgents } from '@/utils/subAgents';

function formatCompactCount(n: number): string {
  if (n >= 100_000) return `${Math.round(n / 1000)}k`;
  if (n >= 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

function formatCompactCredits(val: number): string {
  if (val >= 10_000) return Math.round(val).toLocaleString('en-US');
  if (val >= 1000) return Math.round(val).toLocaleString('en-US');
  return val.toFixed(1);
}

export const TitleBar: React.FC = () => {
  const {
    projects,
    threads,
    timelines,
    activeProjectId,
    activeThreadId,
    gitStatus,
    kiroEnv,
    usageSummary,
    settings,
    sidebarOpen,
    rightPanelOpen,
    rightPanelTab,
    terminalOpen,
    setSidebarOpen,
    setRightPanelOpen,
    openSubAgentInPanel,
    setTerminalOpen,
    setSettingsOpen,
    setLoginModalOpen,
    setUsageModalOpen,
    updateSettings,
  } = useAppStore();

  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.kiroApi?.windowIsMaximized) return;
    void window.kiroApi.windowIsMaximized().then(setIsMaximized).catch(() => {});
    return window.kiroApi.onWindowMaximizedChange?.(setIsMaximized);
  }, []);

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;
  const activeProject = projects.find((p) => p.id === (activeThread?.projectId || activeProjectId)) || null;

  const isDark =
    settings.theme === 'dark' ||
    (settings.theme === 'system' &&
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches));

  const toggleTheme = () => {
    void updateSettings({ theme: isDark ? 'light' : 'dark' });
  };

  const cliReady = Boolean(kiroEnv?.installed && kiroEnv?.authenticated);
  const cliInstalledOnly = Boolean(kiroEnv?.installed && !kiroEnv?.authenticated);

  const hasGitChanges = Boolean(gitStatus && gitStatus.files.length > 0);
  const diffActive = rightPanelOpen && rightPanelTab === 'diff';
  const filesActive = rightPanelOpen && rightPanelTab === 'files';
  const subAgentsActive = rightPanelOpen && rightPanelTab === 'subagents';

  const subAgents = useMemo(
    () => (activeThread ? deriveSubAgents(timelines[activeThread.id] || []) : []),
    [activeThread, timelines]
  );
  const runningSubAgents = subAgents.filter((a) => a.status === 'in_progress' || a.status === 'pending');
  const failedSubAgents = subAgents.filter((a) => a.status === 'failed');

  return (
    <header className="titlebar-drag apple-glass relative z-20 flex h-11 shrink-0 select-none items-center border-b border-[var(--border-color)] bg-[var(--bg-titlebar)] pl-2.5 pr-0 text-xs">
      {/* Left Navigation & Draggable Breadcrumb */}
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
        <button
          type="button"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          title={sidebarOpen ? '收起侧边栏 (Ctrl+B)' : '展开侧边栏 (Ctrl+B)'}
          className={`apple-press flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
            sidebarOpen
              ? 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              : 'bg-[var(--bg-active)] text-[var(--text-primary)]'
          }`}
        >
          <PanelLeft className="h-4 w-4" />
        </button>

        {/* Brand mark (draggable) */}
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap pl-0.5">
          <div className="flex h-[21px] w-[21px] items-center justify-center rounded-[6px] bg-[var(--accent-bg)] text-[10.5px] font-bold text-[var(--accent-fg)] shadow-2xs">
            K
          </div>
          <span className="text-[13px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
            Kiro Code
          </span>
        </div>

        {/* Context Breadcrumb (draggable, auto-truncates before crowding right controls) */}
        {activeProject && (
          <div className="flex min-w-0 items-center gap-1.5 overflow-hidden text-[12.5px]">
            <span className="shrink-0 text-[var(--text-muted)]/55">/</span>
            <span
              className={` truncate font-medium ${
                activeThread
                  ? 'max-w-[140px] shrink-0 text-[var(--text-secondary)]'
                  : 'min-w-0 text-[var(--text-primary)]'
              }`}
              title={activeProject.path}
            >
              {activeProject.name}
            </span>
            {activeThread && (
              <>
                <span className="shrink-0 text-[var(--text-muted)]/55">/</span>
                <span
                  className="min-w-0 truncate font-medium text-[var(--text-primary)]"
                  title={activeThread.title}
                >
                  {activeThread.title}
                </span>
              </>
            )}
          </div>
        )}

        {gitStatus?.isGitRepo && gitStatus.branch && (
          <div
            className="ml-0.5 hidden shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] lg:inline-flex"
            title={`当前 Git 分支：${gitStatus.branch}`}
          >
            <GitBranch className="h-3 w-3 text-[var(--text-muted)]" />
            <span className="max-w-[110px] truncate font-mono">{gitStatus.branch}</span>
          </div>
        )}

        {activeThread?.mode === 'worktree' && (
          <span className="shrink-0 whitespace-nowrap rounded-md bg-indigo-500/12 px-2 py-0.5 text-[10.5px] font-medium text-indigo-600 dark:text-indigo-400">
            Worktree
          </span>
        )}
      </div>

      {/* Guaranteed Middle Open Drag Zone — never collapses even on 920px narrow windows */}
      <div className="h-full min-w-[48px] shrink-0" aria-hidden="true" />

      {/* Right Toolbar & Flush Window Controls — shrink-0 & whitespace-nowrap prevent vertical wrapping */}
      <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
        {/* Surface CLI pill ONLY when attention is needed (restraint when healthy) */}
        {kiroEnv && !cliReady && (
          <button
            type="button"
            onClick={() => (cliInstalledOnly ? setLoginModalOpen(true) : setSettingsOpen(true))}
            title={cliInstalledOnly ? '点击登录 Kiro CLI' : '未检测到 Kiro CLI，点击配置路径'}
            className="apple-press flex h-7 items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 text-[11px] font-medium text-amber-700 hover:bg-amber-500/16 dark:text-amber-300"
          >
            <AlertTriangle className="h-3 w-3 shrink-0 text-amber-500" />
            <span>{cliInstalledOnly ? '登录 Kiro' : '配置 CLI'}</span>
          </button>
        )}

        {/* Sub-Agent Live Status Capsule (surfaces automatically when thread delegates sub-agents) */}
        {subAgents.length > 0 && (
          <button
            type="button"
            onClick={() => {
              const target =
                runningSubAgents[runningSubAgents.length - 1] || subAgents[subAgents.length - 1];
              if (subAgentsActive) {
                setRightPanelOpen(false);
              } else {
                openSubAgentInPanel(target?.subtaskId || null);
              }
            }}
            title={
              runningSubAgents.length > 0
                ? `${runningSubAgents.length} 个子 Agent 正在工作（点击查看实时进度）`
                : `共 ${subAgents.length} 个子 Agent 已结束（点击在右侧栏查看详情）`
            }
            className={`apple-press flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium ${
              runningSubAgents.length > 0
                ? 'animate-pulse border-blue-500/35 bg-blue-500/12 text-blue-700 hover:bg-blue-500/18 dark:text-blue-300'
                : failedSubAgents.length > 0
                ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 hover:bg-rose-500/16 dark:text-rose-300'
                : 'border-emerald-500/25 bg-emerald-500/8 text-emerald-700 hover:bg-emerald-500/14 dark:text-emerald-300'
            }`}
          >
            {runningSubAgents.length > 0 ? (
              <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
            ) : (
              <Bot className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>
              {runningSubAgents.length > 0
                ? `${runningSubAgents.length} 个子 Agent 运行中`
                : failedSubAgents.length > 0
                ? `子 Agent ${failedSubAgents.length} 失败`
                : `${subAgents.length} 个子 Agent 已完成`}
            </span>
          </button>
        )}

        {/* Compact Credits Pill */}
        <button
          type="button"
          onClick={() => setUsageModalOpen(true)}
          className="apple-press flex h-7 items-center gap-1.5 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)]/80 px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          title={
            usageSummary?.synced
              ? `剩余可用积分：${usageSummary.remainingCredits.toLocaleString()}（点击查看明细）`
              : '查看套餐额度与赠送积分'
          }
        >
          <Coins className="h-3.5 w-3.5 shrink-0 text-amber-500" />
          <span className="font-mono tabular-nums">
            {usageSummary?.synced ? formatCompactCredits(usageSummary.remainingCredits) : '额度'}
          </span>
        </button>

        {/* Apple-style Segmented Workspace Switcher (Diff / Files / Terminal) */}
        <div className="flex items-center gap-0.5 rounded-lg bg-[var(--bg-active)]/70 p-0.5">
          <button
            type="button"
            onClick={() => setRightPanelOpen(!diffActive, 'diff')}
            className={`apple-press flex h-6 items-center gap-1.5 rounded-[6px] px-2 text-[11.5px] ${
              diffActive
                ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-2xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title={
              hasGitChanges
                ? `代码变更审查 (+${gitStatus?.totalAdditions ?? 0} / -${gitStatus?.totalDeletions ?? 0}) · Ctrl+Shift+B`
                : '切换代码变更审查面板 (Ctrl+Shift+B)'
            }
          >
            <FileDiff className="h-3.5 w-3.5 shrink-0" />
            <span>变更</span>
            {hasGitChanges && gitStatus && (
              <span className="flex items-center gap-1 font-mono text-[10.5px] tabular-nums">
                {gitStatus.totalAdditions > 0 && (
                  <span className="text-emerald-600 dark:text-emerald-400">
                    +{formatCompactCount(gitStatus.totalAdditions)}
                  </span>
                )}
                {gitStatus.totalDeletions > 0 && (
                  <span className="text-rose-600 dark:text-rose-400">
                    -{formatCompactCount(gitStatus.totalDeletions)}
                  </span>
                )}
                {gitStatus.totalAdditions === 0 && gitStatus.totalDeletions === 0 && (
                  <span className="text-[var(--text-muted)]">{gitStatus.files.length}</span>
                )}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setRightPanelOpen(!filesActive, 'files')}
            className={`apple-press flex h-6 items-center gap-1 rounded-[6px] px-2 text-[11.5px] ${
              filesActive
                ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-2xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title="切换工作区文件浏览"
          >
            <FolderTree className="h-3.5 w-3.5 shrink-0" />
            <span>文件</span>
          </button>

          <button
            type="button"
            onClick={() => setRightPanelOpen(!subAgentsActive, 'subagents')}
            className={`apple-press flex h-6 items-center gap-1 rounded-[6px] px-2 text-[11.5px] ${
              subAgentsActive
                ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-2xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title="切换子 Agent 工作视图面板"
          >
            <Bot className="h-3.5 w-3.5 shrink-0" />
            <span>子 Agent</span>
            {subAgents.length > 0 && (
              <span className="font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
                {subAgents.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTerminalOpen(!terminalOpen)}
            className={`apple-press flex h-6 items-center gap-1 rounded-[6px] px-2 text-[11.5px] ${
              terminalOpen
                ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-2xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title="切换内嵌终端 (Ctrl+`)"
          >
            <TerminalIcon className="h-3.5 w-3.5 shrink-0" />
            <span>终端</span>
          </button>
        </div>

        {/* Utility Icons: Theme & Settings */}
        <div className="flex items-center gap-0.5 pl-0.5">
          <button
            type="button"
            onClick={toggleTheme}
            title={isDark ? '切换到浅色主题' : '切换到深色主题'}
            className="apple-press flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title={
              cliReady
                ? `设置 · ${kiroEnv?.version || 'Kiro CLI 就绪'}`
                : 'Kiro Code 设置与环境诊断'
            }
            className="apple-press relative flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Settings className="h-3.5 w-3.5" />
            {!kiroEnv && (
              <span className="absolute right-1 top-1 h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--text-muted)]" />
            )}
          </button>
        </div>

        <div className="ml-0.5 h-4 w-px bg-[var(--border-color)]" />

        {/* Flush Windows 11 Caption Controls — Fitts's Law top-right corner target */}
        <div className="flex h-11 items-center">
          <button
            type="button"
            onClick={() => void window.kiroApi.windowMinimize()}
            className="flex h-11 w-11 items-center justify-center text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            title="最小化"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void window.kiroApi.windowMaximizeToggle()}
            className="flex h-11 w-11 items-center justify-center text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            title={isMaximized ? '向下还原' : '最大化'}
          >
            {isMaximized ? <Copy className="h-3 w-3 -scale-x-100" /> : <Square className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={() => void window.kiroApi.windowClose()}
            className="flex h-11 w-11 items-center justify-center text-[var(--text-secondary)] transition-colors hover:bg-rose-500 hover:text-white"
            title="隐藏到系统托盘（右键托盘图标可退出）"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
