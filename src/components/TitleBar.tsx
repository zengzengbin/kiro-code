import React from 'react';
import {
  Archive,
  Coins,
  FileDiff,
  FolderTree,
  GitBranch,
  Minus,
  Moon,
  PanelLeft,
  PanelRight,
  Settings,
  Square,
  Sun,
  Terminal as TerminalIcon,
  X,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';

export const TitleBar: React.FC = () => {
  const {
    projects,
    threads,
    activeProjectId,
    activeThreadId,
    gitStatus,
    kiroEnv,
    usageSummary,
    storageSummary,
    settings,
    sidebarOpen,
    rightPanelOpen,
    rightPanelTab,
    terminalOpen,
    setSidebarOpen,
    setRightPanelOpen,
    setTerminalOpen,
    setSettingsOpen,
    setUsageModalOpen,
    setStorageModalOpen,
    updateSettings,
  } = useAppStore();

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;
  const activeProject = projects.find((p) => p.id === (activeThread?.projectId || activeProjectId)) || null;

  const isDark =
    settings.theme === 'dark' ||
    (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  const toggleTheme = () => {
    void updateSettings({ theme: isDark ? 'light' : 'dark' });
  };

  const cliReady = Boolean(kiroEnv?.installed && kiroEnv?.authenticated);
  const cliInstalledOnly = Boolean(kiroEnv?.installed && !kiroEnv?.authenticated);

  return (
    <header className="titlebar-drag flex h-10 shrink-0 select-none items-center justify-between border-b border-[var(--border-color)] bg-[var(--bg-sidebar)] px-2.5 text-xs">
      {/* Left: Brand & Sidebar Toggle */}
      <div className="titlebar-no-drag flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          title="切换侧边栏 (Ctrl+B)"
          className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <PanelLeft className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2 pl-1">
          <div className="flex h-5 w-5 items-center justify-center rounded-md bg-[var(--accent-bg)] text-[10px] font-bold text-[var(--accent-fg)]">
            K
          </div>
          <span className="font-semibold tracking-tight text-[var(--text-primary)]">Kiro Code</span>
        </div>

        {activeProject && (
          <div className="ml-2 flex items-center gap-1.5 text-[var(--text-muted)]">
            <span>/</span>
            <span className="max-w-[140px] truncate font-medium text-[var(--text-secondary)]">
              {activeProject.name}
            </span>
            {activeThread && (
              <>
                <span>/</span>
                <span className="max-w-[220px] truncate text-[var(--text-primary)]">
                  {activeThread.title}
                </span>
              </>
            )}
          </div>
        )}

        {gitStatus?.isGitRepo && gitStatus.branch && (
          <div className="ml-1.5 flex items-center gap-1 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
            <GitBranch className="h-3 w-3 text-[var(--text-muted)]" />
            <span className="max-w-[120px] truncate font-mono">{gitStatus.branch}</span>
          </div>
        )}

        {activeThread?.mode === 'worktree' && (
          <span className="rounded-full bg-indigo-500/12 px-2 py-0.5 text-[10.5px] font-medium text-indigo-600 dark:text-indigo-400">
            Worktree 隔离
          </span>
        )}
      </div>

      {/* Right: Status, Panel Toggles, Window Controls */}
      <div className="titlebar-no-drag flex items-center gap-1">
        {/* Credits & Quota Pill */}
        <button
          type="button"
          onClick={() => setUsageModalOpen(true)}
          className="flex items-center gap-1.5 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          title="查看额度、赠送积分、消耗与剩余情况"
        >
          <Coins className="h-3 w-3 text-amber-500" />
          <span className="font-mono">
            {usageSummary?.synced
              ? `余 ${usageSummary.remainingCredits >= 1000 ? Math.round(usageSummary.remainingCredits).toLocaleString() : usageSummary.remainingCredits.toFixed(1)}`
              : '查额度'}
          </span>
        </button>

        {/* Archive & Disk Cleanup Pill */}
        <button
          type="button"
          onClick={() => setStorageModalOpen(true)}
          className="flex items-center gap-1.5 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          title="自动归档（7/14天）与清理归档对话磁盘占用"
        >
          <Archive className="h-3 w-3 text-[var(--text-muted)]" />
          <span>归档清理</span>
          {(storageSummary?.archivedThreadCount || 0) > 0 && (
            <span className="rounded-full bg-[var(--bg-active)] px-1.5 font-mono text-[10px] text-[var(--text-primary)]">
              {storageSummary?.archivedThreadCount}
            </span>
          )}
        </button>

        {/* Kiro CLI Status Pill */}
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="mr-1 flex items-center gap-1.5 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
          title="查看 Kiro CLI 状态与设置"
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              !kiroEnv
                ? 'animate-pulse bg-[var(--border-strong)]'
                : cliReady
                  ? 'bg-emerald-500'
                  : cliInstalledOnly
                    ? 'bg-amber-500'
                    : 'bg-rose-500'
            }`}
          />
          <span>
            {!kiroEnv
              ? '检测 CLI…'
              : cliReady
              ? kiroEnv?.version?.replace(/^kiro-cli\s*/i, 'CLI ') || 'Kiro CLI 就绪'
              : cliInstalledOnly
              ? '需登录 Kiro'
              : '未检测到 CLI'}
          </span>
        </button>

        {/* Diff Panel Toggle */}
        <button
          type="button"
          onClick={() =>
            setRightPanelOpen(!(rightPanelOpen && rightPanelTab === 'diff'), 'diff')
          }
          className={`flex h-7 items-center gap-1.5 rounded-md px-2 transition ${
            rightPanelOpen && rightPanelTab === 'diff'
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          }`}
          title="切换代码变更审查面板"
        >
          <FileDiff className="h-3.5 w-3.5" />
          <span>变更</span>
          {gitStatus && gitStatus.files.length > 0 && (
            <span className="flex items-center gap-1 font-mono text-[10.5px]">
              <span className="text-emerald-600 dark:text-emerald-400">+{gitStatus.totalAdditions}</span>
              <span className="text-rose-600 dark:text-rose-400">-{gitStatus.totalDeletions}</span>
            </span>
          )}
        </button>

        {/* Files Panel Toggle */}
        <button
          type="button"
          onClick={() =>
            setRightPanelOpen(!(rightPanelOpen && rightPanelTab === 'files'), 'files')
          }
          className={`flex h-7 items-center gap-1 rounded-md px-2 transition ${
            rightPanelOpen && rightPanelTab === 'files'
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          }`}
          title="切换工作区文件浏览"
        >
          <FolderTree className="h-3.5 w-3.5" />
          <span>文件</span>
        </button>

        {/* Terminal Toggle */}
        <button
          type="button"
          onClick={() => setTerminalOpen(!terminalOpen)}
          className={`flex h-7 items-center gap-1 rounded-md px-2 transition ${
            terminalOpen
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          }`}
          title="切换内嵌终端 (Ctrl+`)"
        >
          <TerminalIcon className="h-3.5 w-3.5" />
          <span>终端</span>
        </button>

        {/* Right Panel Collapse / Expand Button */}
        <button
          type="button"
          onClick={() => setRightPanelOpen(!rightPanelOpen)}
          className={`flex h-7 w-7 items-center justify-center rounded-md transition ${
            rightPanelOpen
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          }`}
          title={rightPanelOpen ? '收起右侧边栏 (Ctrl+Shift+B)' : '展开右侧边栏 (Ctrl+Shift+B)'}
        >
          <PanelRight className="h-3.5 w-3.5" />
        </button>

        <div className="mx-1 h-4 w-px bg-[var(--border-color)]" />

        <button
          type="button"
          onClick={toggleTheme}
          title={isDark ? '切换到浅色主题' : '切换到深色主题'}
          className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          title="设置"
          className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>

        <div className="mx-1 h-4 w-px bg-[var(--border-color)]" />

        {/* Native-like Windows Controls */}
        <button
          type="button"
          onClick={() => void window.kiroApi.windowMinimize()}
          className="flex h-7 w-8 items-center justify-center rounded text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
          title="最小化"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void window.kiroApi.windowMaximizeToggle()}
          className="flex h-7 w-8 items-center justify-center rounded text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
          title="最大化 / 还原"
        >
          <Square className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={() => void window.kiroApi.windowClose()}
          className="flex h-7 w-8 items-center justify-center rounded text-[var(--text-secondary)] transition hover:bg-rose-500 hover:text-white"
          title="最小化到系统托盘（右键托盘图标可退出）"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
};
