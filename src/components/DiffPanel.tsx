import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  FileDiff,
  GitBranch,
  MessageSquarePlus,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import type { GitFileChange } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { parseUnifiedDiff } from '@/utils/diffParser';
import { DiffViewer, type DiffViewMode, type HunkOp } from './DiffViewer';

const STATUS_STYLE: Record<GitFileChange['status'], { label: string; cls: string }> = {
  M: { label: 'M', cls: 'text-amber-600 dark:text-amber-400' },
  A: { label: 'A', cls: 'text-emerald-600 dark:text-emerald-400' },
  D: { label: 'D', cls: 'text-rose-600 dark:text-rose-400' },
  R: { label: 'R', cls: 'text-blue-600 dark:text-blue-400' },
  '?': { label: 'U', cls: 'text-emerald-600 dark:text-emerald-400' },
  U: { label: '!', cls: 'text-rose-600 dark:text-rose-400' },
};

export const DiffPanel: React.FC = () => {
  const {
    threads,
    projects,
    activeThreadId,
    activeProjectId,
    gitStatus,
    diffRefreshTick,
    refreshGitStatus,
    sendPrompt,
    showToast,
  } = useAppStore();

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;
  const activeProject = projects.find((p) => p.id === (activeThread?.projectId || activeProjectId)) || null;
  const cwd = activeThread?.cwd || activeProject?.path || '';

  const [selectedFile, setSelectedFile] = useState<GitFileChange | null>(null);
  const [sections, setSections] = useState<{ staged: string; unstaged: string }>({ staged: '', unstaged: '' });
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [undo, setUndo] = useState<{ id: string; label: string } | null>(null);
  const undoTimer = useRef<number | null>(null);
  const [reviewComment, setReviewComment] = useState('');
  const [viewMode, setViewMode] = useState<DiffViewMode>(() =>
    window.localStorage.getItem('kiro.diffViewMode') === 'split' ? 'split' : 'unified'
  );
  const changeViewMode = (m: DiffViewMode) => {
    setViewMode(m);
    window.localStorage.setItem('kiro.diffViewMode', m);
  };
  // Auto-select first changed file when file list updates
  useEffect(() => {
    if (!gitStatus || gitStatus.files.length === 0) {
      setSelectedFile(null);
      setSections({ staged: '', unstaged: '' });
      return;
    }
    const stillExists = selectedFile
      ? gitStatus.files.find((f) => f.path === selectedFile.path)
      : null;
    setSelectedFile(stillExists || gitStatus.files[0]);
  }, [gitStatus, diffRefreshTick]);

  // Load diff for selected file
  useEffect(() => {
    if (!cwd || !selectedFile) {
      setSections({ staged: '', unstaged: '' });
      return;
    }
    let cancelled = false;
    setLoadingDiff(true);
    void window.kiroApi
      .getFileDiffSections(cwd, selectedFile.path, selectedFile.status)
      .then((res) => {
        if (!cancelled) setSections(res);
      })
      .catch(() => {
        if (!cancelled) setSections({ staged: '', unstaged: '' });
      })
      .finally(() => {
        if (!cancelled) setLoadingDiff(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cwd, selectedFile, diffRefreshTick]);

  const stagedLines = useMemo(() => parseUnifiedDiff(sections.staged), [sections.staged]);
  const unstagedLines = useMemo(() => parseUnifiedDiff(sections.unstaged), [sections.unstaged]);
  const hasDiff = stagedLines.length > 0 || unstagedLines.length > 0;

  useEffect(() => () => {
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
  }, []);

  const offerUndo = (id: string | null, label: string) => {
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    if (!id) {
      setUndo(null);
      return;
    }
    setUndo({ id, label });
    undoTimer.current = window.setTimeout(() => setUndo(null), 8000);
  };

  const handleUndo = async () => {
    if (!undo || !cwd) return;
    const { id } = undo;
    setUndo(null);
    try {
      await window.kiroApi.undoRevert(id);
      showToast('已撤回。若文件原先已暂存，暂存状态需重新暂存');
      await refreshGitStatus(cwd);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleStageToggle = async (file: GitFileChange) => {
    if (!cwd) return;
    try {
      if (file.staged) await window.kiroApi.unstageFile(cwd, file.path);
      else await window.kiroApi.stageFile(cwd, file.path);
      await refreshGitStatus(cwd);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleRevert = async (file: GitFileChange) => {
    if (!cwd) return;
    try {
      let id: string | null;
      try {
        id = await window.kiroApi.revertFile(cwd, file.path, file.status);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.includes('NO_UNDO')) throw err;
        if (!window.confirm(`「${file.path}」过大，撤销后无法找回。确定继续吗？`)) return;
        id = await window.kiroApi.revertFile(cwd, file.path, file.status, true);
      }
      showToast(`已撤销改动：${file.path}`);
      offerUndo(id, `已撤销 ${file.path.split('/').pop()}`);
      await refreshGitStatus(cwd);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleHunkAction = async (hunkIndex: number, header: string, action: HunkOp) => {
    if (!cwd || !selectedFile) return;
    try {
      const id = await window.kiroApi.applyHunk(cwd, selectedFile.path, hunkIndex, header, action);
      if (action === 'revert') offerUndo(id, '已撤销代码块');
      else showToast(action === 'stage' ? '已暂存该代码块' : '已取消暂存该代码块');
      await refreshGitStatus(cwd);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleSendReviewNote = () => {
    if (!activeThread || !selectedFile || !reviewComment.trim()) return;
    const msg = `请审查并修改 @${selectedFile.path} 的当前改动：\n${reviewComment.trim()}`;
    setReviewComment('');
    void sendPrompt(activeThread.id, msg);
  };

  if (!cwd) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-xs text-[var(--text-muted)]">
        请先打开一个项目目录
      </div>
    );
  }

  if (!gitStatus?.isGitRepo) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-[var(--text-muted)]">
        <FileDiff className="mb-2 h-6 w-6 opacity-40" />
        <p className="font-medium text-[var(--text-secondary)]">当前目录不是 Git 仓库</p>
        <p className="mt-1 text-[11px]">初始化 Git 后即可实时查看行级代码 Diff 与审查改动</p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header summary */}
      <div className="flex items-center justify-between border-b border-[var(--border-color)] px-3 py-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <GitBranch className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          <span className="truncate font-mono font-medium text-[var(--text-primary)]">
            {gitStatus.branch}
          </span>
          <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
            {gitStatus.files.length} 个文件
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px]">
            <span className="text-emerald-600 dark:text-emerald-400">+{gitStatus.totalAdditions}</span>{' '}
            <span className="text-rose-600 dark:text-rose-400">-{gitStatus.totalDeletions}</span>
          </span>
          <div className="flex rounded bg-[var(--bg-subtle)] p-0.5 text-[10.5px]">
            {(['unified', 'split'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => changeViewMode(m)}
                className={`rounded px-1.5 py-0.5 ${
                  viewMode === m ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {m === 'unified' ? '统一' : '分栏'}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void refreshGitStatus(cwd)}
            title="刷新 Git 变更"
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {gitStatus.files.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-[var(--text-muted)]">
          <Check className="mb-2 h-6 w-6 text-emerald-500/70" />
          <p className="font-medium text-[var(--text-secondary)]">工作区干净，暂无未提交改动</p>
          <p className="mt-1 text-[11px]">Kiro 修改文件后，这里会自动展示实时 Diff</p>
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Changed files list */}
          <div className="max-h-48 shrink-0 overflow-y-auto border-b border-[var(--border-color)] p-1.5 space-y-0.5">
            {gitStatus.files.map((file) => {
              const st = STATUS_STYLE[file.status];
              const isSelected = selectedFile?.path === file.path;
              return (
                <div
                  key={file.path}
                  onClick={() => setSelectedFile(file)}
                  className={`group flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition ${
                    isSelected
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={`w-3 shrink-0 font-mono text-[11px] font-bold ${st.cls}`}>
                      {st.label}
                    </span>
                    <span className="truncate font-mono text-[11.5px]">{file.path}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="font-mono text-[10.5px]">
                      {file.additions > 0 && (
                        <span className="text-emerald-600 dark:text-emerald-400">+{file.additions}</span>
                      )}
                      {file.deletions > 0 && (
                        <span className="ml-1 text-rose-600 dark:text-rose-400">-{file.deletions}</span>
                      )}
                    </span>
                    <div className="hidden items-center gap-0.5 group-hover:flex">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleStageToggle(file);
                        }}
                        title={file.staged ? '取消暂存 (Unstage)' : '暂存 (Stage)'}
                        className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                      >
                        {file.staged ? <Minus className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleRevert(file);
                        }}
                        title="撤销此文件改动"
                        className="rounded p-0.5 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Diff Viewer */}
          <div className="flex-1 overflow-auto bg-[var(--bg-canvas)] font-mono text-[11.5px] leading-5">
            {loadingDiff ? (
              <div className="p-4 text-xs text-[var(--text-muted)]">加载 Diff 中...</div>
            ) : !hasDiff ? (
              <div className="p-4 text-xs text-[var(--text-muted)]">无文本差异可显示</div>
            ) : (
              <>
                {stagedLines.length > 0 && (
                  <section>
                    <div className="sticky left-0 top-0 z-10 border-b border-[var(--border-color)] bg-[var(--bg-sidebar)] px-3 py-1 font-sans text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      已暂存
                    </div>
                    <DiffViewer
                      lines={stagedLines}
                      mode={viewMode}
                      ops={['unstage']}
                      onHunkAction={(i, h, a) => void handleHunkAction(i, h, a)}
                    />
                  </section>
                )}
                {unstagedLines.length > 0 && (
                  <section>
                    <div className="sticky left-0 top-0 z-10 border-b border-[var(--border-color)] bg-[var(--bg-sidebar)] px-3 py-1 font-sans text-[11px] font-medium text-amber-600 dark:text-amber-400">
                      {selectedFile?.status === '?' ? '未跟踪新文件' : '未暂存'}
                    </div>
                    <DiffViewer
                      lines={unstagedLines}
                      mode={viewMode}
                      ops={selectedFile?.status === '?' ? [] : ['stage', 'revert']}
                      onHunkAction={(i, h, a) => void handleHunkAction(i, h, a)}
                    />
                  </section>
                )}
              </>
            )}
          </div>

          {undo && (
            <div className="flex shrink-0 items-center justify-between border-t border-[var(--border-color)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">
              <span>{undo.label}</span>
              <button
                type="button"
                onClick={() => void handleUndo()}
                className="rounded px-2 py-0.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                撤回
              </button>
            </div>
          )}

          {/* Codex-style Inline Review Comment Box */}
          {selectedFile && activeThread && (
            <div className="shrink-0 border-t border-[var(--border-color)] bg-[var(--bg-sidebar)] p-2">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleSendReviewNote();
                  }}
                  placeholder={`对 ${selectedFile.path.split('/').pop()} 提审查意见，直接发给 Kiro 修改...`}
                  className="flex-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!reviewComment.trim()}
                  onClick={handleSendReviewNote}
                  title="发送审查意见到当前会话"
                  className="flex h-7 items-center gap-1 rounded-lg bg-[var(--accent-bg)] px-2.5 text-xs font-medium text-[var(--accent-fg)] disabled:opacity-35"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  <span>提建议</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
