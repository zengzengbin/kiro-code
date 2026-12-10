import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Bot, FileDiff, FolderTree, PanelRightClose } from 'lucide-react';
import type { ActiveRunningThreadSummary } from '@shared/types';
import { Composer } from '@/components/Composer';
import { DiffPanel } from '@/components/DiffPanel';
import { FilesPanel } from '@/components/FilesPanel';
import { LoginModal } from '@/components/LoginModal';
import { SettingsModal } from '@/components/SettingsModal';
import { Sidebar } from '@/components/Sidebar';
import { StorageModal } from '@/components/StorageModal';
import { SubAgentsPanel } from '@/components/SubAgentsPanel';
import { TerminalPanel } from '@/components/TerminalPanel';
import { ThreadView } from '@/components/ThreadView';
import { TitleBar } from '@/components/TitleBar';
import { UsageModal } from '@/components/UsageModal';
import { useAppStore } from '@/store/useAppStore';

/** Apple WWDC progressive rubber-band resistance at soft boundaries */
function rubberband(overshoot: number, dimension: number, constant = 0.35): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

function readStoredSize(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = Number(window.localStorage.getItem(key));
    if (Number.isFinite(raw) && raw >= min && raw <= max) return raw;
  } catch {
    // ignore
  }
  return fallback;
}

function useAppleResizable(opts: {
  storageKey: string;
  initial: number;
  min: number;
  max: number;
  axis: 'x' | 'y';
  invert?: boolean;
}) {
  const { storageKey, initial, min, max, axis, invert = false } = opts;
  const [size, setSize] = useState<number>(() => readStoredSize(storageKey, initial, min, max));
  const [dragging, setDragging] = useState(false);
  const [settling, setSettling] = useState(false);
  const dragStartRef = useRef<{ pointer: number; startSize: number } | null>(null);
  const liveSizeRef = useRef(size);
  liveSizeRef.current = size;

  const persist = useCallback(
    (val: number) => {
      try {
        window.localStorage.setItem(storageKey, String(Math.round(val)));
      } catch {
        // ignore
      }
    },
    [storageKey]
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStartRef.current = {
        pointer: axis === 'x' ? e.clientX : e.clientY,
        startSize: liveSizeRef.current,
      };
      setSettling(false);
      setDragging(true);
    },
    [axis]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const st = dragStartRef.current;
      if (!st) return;
      const pos = axis === 'x' ? e.clientX : e.clientY;
      const delta = pos - st.pointer;
      const raw = st.startSize + (invert ? -delta : delta);

      let next = raw;
      if (raw < min) {
        next = Math.max(min - 22, min - rubberband(min - raw, 48));
      } else if (raw > max) {
        next = Math.min(max + 22, max + rubberband(raw - max, 48));
      }
      setSize(next);
    },
    [axis, invert, min, max]
  );

  const finishDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragStartRef.current) return;
      dragStartRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setDragging(false);
      const clamped = Math.max(min, Math.min(max, liveSizeRef.current));
      if (Math.abs(clamped - liveSizeRef.current) > 0.5) {
        setSettling(true);
        setSize(clamped);
      }
      persist(clamped);
    },
    [min, max, persist]
  );

  const onDoubleClick = useCallback(() => {
    setSettling(true);
    setSize(initial);
    persist(initial);
  }, [initial, persist]);

  return {
    size,
    dragging,
    settling,
    handleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: finishDrag,
      onPointerCancel: finishDrag,
      onDoubleClick,
    },
  };
}

export const App: React.FC = () => {
  const {
    initialized,
    settings,
    sidebarOpen,
    rightPanelOpen,
    rightPanelTab,
    activeThreadId,
    timelines,
    terminalOpen,
    settingsOpen,
    loginModalOpen,
    usageModalOpen,
    storageModalOpen,
    toast,
    gitStatus,
    bootstrap,
    handleStreamEvent,
    setSidebarOpen,
    setRightPanelOpen,
    setRightPanelTab,
    setTerminalOpen,
    setUsageModalOpen,
    refreshUsageSummary,
  } = useAppStore();

  const sidebarResize = useAppleResizable({
    storageKey: 'kiro.ui.sidebarWidth',
    initial: 260,
    min: 220,
    max: 380,
    axis: 'x',
  });

  const rightResize = useAppleResizable({
    storageKey: 'kiro.ui.rightPanelWidth',
    initial: 400,
    min: 320,
    max: 600,
    axis: 'x',
    invert: true,
  });

  const activeSubAgentCount = useMemo(() => {
    if (!activeThreadId) return 0;
    const list = timelines[activeThreadId] || [];
    return list.filter(
      (i) =>
        i.kind === 'tool_call' &&
        (i.isSubAgent || /^Sub-agent:\s*/i.test(i.title) || i.toolCallId.startsWith('invoke_subagent_'))
    ).length;
  }, [activeThreadId, timelines]);

  const terminalResize = useAppleResizable({
    storageKey: 'kiro.ui.terminalHeight',
    initial: 220,
    min: 140,
    max: 460,
    axis: 'y',
    invert: true,
  });

  const [quitConfirmThreads, setQuitConfirmThreads] = useState<ActiveRunningThreadSummary[] | null>(null);

  useEffect(() => {
    void bootstrap();
    const offThread = window.kiroApi.onThreadEvent((ev) => {
      handleStreamEvent(ev);
    });
    const offOpenUsage = window.kiroApi.onOpenUsageModal(() => {
      setUsageModalOpen(true);
    });
    const offFocusThread = window.kiroApi.onFocusThread((threadId) => {
      void useAppStore.getState().selectThread(threadId);
    });
    const offUsageSynced = window.kiroApi.onUsageSynced(() => {
      void refreshUsageSummary();
    });
    const offConfirmQuit = window.kiroApi.onConfirmQuit(({ activeThreads }) => {
      setQuitConfirmThreads(activeThreads);
    });
    return () => {
      offThread();
      offOpenUsage();
      offFocusThread();
      offUsageSynced();
      offConfirmQuit();
    };
  }, [bootstrap, handleStreamEvent, setUsageModalOpen, refreshUsageSummary]);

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

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && quitConfirmThreads) {
        e.preventDefault();
        setQuitConfirmThreads(null);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setRightPanelOpen(!useAppStore.getState().rightPanelOpen);
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen(!useAppStore.getState().sidebarOpen);
      } else if ((e.ctrlKey || e.metaKey) && e.key === '`') {
        e.preventDefault();
        setTerminalOpen(!useAppStore.getState().terminalOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quitConfirmThreads, setSidebarOpen, setRightPanelOpen, setTerminalOpen]);

  if (!initialized) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[var(--bg-canvas)] text-xs text-[var(--text-muted)]">
        正在初始化 Kiro Code...
      </div>
    );
  }

  return (
    <div
      className={`flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] ${
        sidebarResize.dragging || rightResize.dragging ? 'cursor-col-resize select-none' : ''
      } ${terminalResize.dragging ? 'cursor-row-resize select-none' : ''}`}
    >
      <TitleBar />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Rail: Projects & Threads with 1:1 Resizable Splitter */}
        {sidebarOpen && (
          <div
            style={{
              width: `${sidebarResize.size}px`,
              transition: sidebarResize.settling ? 'width 240ms var(--spring-snappy)' : 'none',
            }}
            className="relative flex h-full shrink-0"
          >
            <Sidebar />
            <div
              {...sidebarResize.handleProps}
              title="拖拽调节侧栏宽度（双击恢复默认）"
              className="group absolute -right-1 top-0 bottom-0 z-20 w-2.5 cursor-col-resize touch-none"
            >
              <div
                className={`mx-auto h-full w-[2px] rounded-full transition-colors ${
                  sidebarResize.dragging
                    ? 'bg-[var(--accent-tint)]'
                    : 'bg-transparent group-hover:bg-[var(--border-strong)]'
                }`}
              />
            </div>
          </div>
        )}

        {/* Center Pane: Conversation Stream + Floating Composer + Resizable Terminal */}
        <main className="relative flex min-w-[360px] flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
          <ThreadView />
          <Composer />
          {terminalOpen && (
            <div
              style={{
                height: `${terminalResize.size}px`,
                transition: terminalResize.settling ? 'height 240ms var(--spring-snappy)' : 'none',
              }}
              className="relative flex shrink-0 flex-col"
            >
              <div
                {...terminalResize.handleProps}
                title="拖拽调节终端高度（双击恢复默认）"
                className="group absolute -top-1 left-0 right-0 z-20 h-2.5 cursor-row-resize touch-none"
              >
                <div
                  className={`my-auto h-[2px] w-full transition-colors ${
                    terminalResize.dragging
                      ? 'bg-[var(--accent-tint)]'
                      : 'bg-transparent group-hover:bg-[var(--border-strong)]'
                  }`}
                />
              </div>
              <TerminalPanel />
            </div>
          )}
        </main>

        {/* Right Inspection Pane: Diff Review & Files (Cleanly hidden when collapsed — no dead 28px gutter) */}
        {rightPanelOpen && (
          <aside
            style={{
              width: `${rightResize.size}px`,
              transition: rightResize.settling ? 'width 240ms var(--spring-snappy)' : 'none',
            }}
            className="relative flex h-full shrink-0 flex-col border-l border-[var(--border-color)] bg-[var(--bg-sidebar)]"
          >
            <div
              {...rightResize.handleProps}
              title="拖拽调节审查面板宽度（双击恢复默认）"
              className="group absolute -left-1 top-0 bottom-0 z-20 w-2.5 cursor-col-resize touch-none"
            >
              <div
                className={`mx-auto h-full w-[2px] rounded-full transition-colors ${
                  rightResize.dragging
                    ? 'bg-[var(--accent-tint)]'
                    : 'bg-transparent group-hover:bg-[var(--border-strong)]'
                }`}
              />
            </div>

            <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--border-color)] px-2.5 text-xs">
              <div className="flex items-center gap-0.5 rounded-lg bg-[var(--bg-active)]/70 p-0.5">
                <button
                  type="button"
                  onClick={() => setRightPanelTab('diff')}
                  className={`apple-press flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 ${
                    rightPanelTab === 'diff'
                      ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-2xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <FileDiff className="h-3.5 w-3.5" />
                  <span>代码审查</span>
                  {gitStatus && gitStatus.files.length > 0 && (
                    <span className="rounded-full bg-[var(--bg-subtle)] px-1.5 font-mono text-[10px] tabular-nums">
                      {gitStatus.files.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setRightPanelTab('files')}
                  className={`apple-press flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 ${
                    rightPanelTab === 'files'
                      ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-2xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <FolderTree className="h-3.5 w-3.5" />
                  <span>文件</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightPanelTab('subagents')}
                  className={`apple-press flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 ${
                    rightPanelTab === 'subagents'
                      ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-2xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Bot className="h-3.5 w-3.5" />
                  <span>子 Agent</span>
                  {activeSubAgentCount > 0 && (
                    <span className="rounded-full bg-[var(--bg-subtle)] px-1.5 font-mono text-[10px] tabular-nums">
                      {activeSubAgentCount}
                    </span>
                  )}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setRightPanelOpen(false)}
                title="收起右侧面板 (Ctrl+Shift+B)"
                className="apple-press flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <PanelRightClose className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-hidden">
              {rightPanelTab === 'diff' ? (
                <DiffPanel />
              ) : rightPanelTab === 'files' ? (
                <FilesPanel />
              ) : (
                <SubAgentsPanel />
              )}
            </div>
          </aside>
        )}
      </div>

      {settingsOpen && <SettingsModal />}
      {loginModalOpen && <LoginModal />}
      {usageModalOpen && <UsageModal />}
      {storageModalOpen && <StorageModal />}

      {quitConfirmThreads && quitConfirmThreads.length > 0 && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-black/35 p-4 backdrop-blur-xs dark:bg-black/55"
          onClick={() => setQuitConfirmThreads(null)}
        >
          <div
            className="apple-modal-panel w-full max-w-md rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  当前有 {quitConfirmThreads.length} 个任务正在运行，确认退出？
                </h3>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                  退出 Kiro Code 将立即终止正在执行的任务。你也可以隐藏到系统托盘，让任务在后台继续运行并在完成时通知你。
                </p>
              </div>
            </div>

            <div className="mt-3.5 max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)] p-2">
              {quitConfirmThreads.map((item) => {
                const statusText =
                  item.status === 'waiting-approval'
                    ? '等待审批'
                    : item.status === 'compacting'
                      ? '压缩上下文'
                      : '运行中';
                const dotClass =
                  item.status === 'waiting-approval'
                    ? 'bg-amber-500'
                    : 'animate-pulse bg-[var(--accent-tint)]';
                return (
                  <button
                    key={item.threadId}
                    type="button"
                    onClick={() => {
                      setQuitConfirmThreads(null);
                      void useAppStore.getState().selectThread(item.threadId);
                    }}
                    title="点击跳转到该会话"
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
                      <span className="truncate font-medium text-[var(--text-primary)]">{item.title}</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                      {statusText}
                      {item.queuedCount > 0 ? ` · +${item.queuedCount} 排队` : ''}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuitConfirmThreads(null)}
                className="apple-press rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuitConfirmThreads(null);
                  void window.kiroApi.windowClose();
                }}
                className="apple-press rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                隐藏到托盘运行
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuitConfirmThreads(null);
                  void window.kiroApi.confirmForceQuit();
                }}
                className="apple-press rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-2xs hover:bg-rose-700"
              >
                终止任务并退出
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          className={`apple-popover apple-glass fixed bottom-5 right-5 z-50 max-w-sm rounded-2xl border px-4 py-2.5 text-xs font-medium ${
            toast.level === 'error'
              ? 'border-rose-500/40 bg-rose-600/95 text-white'
              : 'border-[var(--border-color)] bg-[var(--bg-surface)]/95 text-[var(--text-primary)]'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
};
