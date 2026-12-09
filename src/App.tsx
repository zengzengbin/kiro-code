import React, { useEffect } from 'react';
import { FileDiff, FolderTree } from 'lucide-react';
import { Composer } from '@/components/Composer';
import { DiffPanel } from '@/components/DiffPanel';
import { FilesPanel } from '@/components/FilesPanel';
import { LoginModal } from '@/components/LoginModal';
import { SettingsModal } from '@/components/SettingsModal';
import { Sidebar } from '@/components/Sidebar';
import { TerminalPanel } from '@/components/TerminalPanel';
import { ThreadView } from '@/components/ThreadView';
import { TitleBar } from '@/components/TitleBar';
import { useAppStore } from '@/store/useAppStore';

export const App: React.FC = () => {
  const {
    initialized,
    settings,
    sidebarOpen,
    rightPanelOpen,
    rightPanelTab,
    terminalOpen,
    settingsOpen,
    loginModalOpen,
    toast,
    gitStatus,
    bootstrap,
    handleStreamEvent,
    setSidebarOpen,
    setRightPanelTab,
    setTerminalOpen,
  } = useAppStore();

  useEffect(() => {
    void bootstrap();
    const off = window.kiroApi.onThreadEvent((ev) => {
      handleStreamEvent(ev);
    });
    return () => off();
  }, [bootstrap, handleStreamEvent]);

  // Apply light/dark class on root element
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const dark =
        settings.theme === 'dark' ||
        (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      root.classList.toggle('dark', dark);
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

  // Global Codex-style keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen(!useAppStore.getState().sidebarOpen);
      } else if ((e.ctrlKey || e.metaKey) && e.key === '`') {
        e.preventDefault();
        setTerminalOpen(!useAppStore.getState().terminalOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setSidebarOpen, setTerminalOpen]);

  if (!initialized) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[var(--bg-canvas)] text-xs text-[var(--text-muted)]">
        正在初始化 Kiro Code...
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <TitleBar />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Rail: Projects & Threads */}
        {sidebarOpen && <Sidebar />}

        {/* Center Pane: Conversation Stream + Composer + Toggleable Terminal */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
          <ThreadView />
          <Composer />
          {terminalOpen && <TerminalPanel />}
        </main>

        {/* Right Inspection Pane: Diff Review & Files */}
        {rightPanelOpen && (
          <aside className="flex h-full w-[420px] shrink-0 flex-col border-l border-[var(--border-color)] bg-[var(--bg-sidebar)]">
            <div className="flex h-9 shrink-0 items-center gap-1 border-b border-[var(--border-color)] px-2 text-xs">
              <button
                type="button"
                onClick={() => setRightPanelTab('diff')}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 transition ${
                  rightPanelTab === 'diff'
                    ? 'bg-[var(--bg-active)] font-medium text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <FileDiff className="h-3.5 w-3.5" />
                <span>代码审查</span>
                {gitStatus && gitStatus.files.length > 0 && (
                  <span className="rounded-full bg-[var(--bg-surface)] px-1.5 text-[10px] font-mono">
                    {gitStatus.files.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setRightPanelTab('files')}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 transition ${
                  rightPanelTab === 'files'
                    ? 'bg-[var(--bg-active)] font-medium text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <FolderTree className="h-3.5 w-3.5" />
                <span>文件</span>
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-hidden">
              {rightPanelTab === 'diff' ? <DiffPanel /> : <FilesPanel />}
            </div>
          </aside>
        )}
      </div>

      {settingsOpen && <SettingsModal />}
      {loginModalOpen && <LoginModal />}

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border px-3.5 py-2 text-xs font-medium shadow-lg ${
            toast.level === 'error'
              ? 'border-rose-500/40 bg-rose-600 text-white'
              : 'border-[var(--border-color)] bg-[var(--accent-bg)] text-[var(--accent-fg)]'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
};
