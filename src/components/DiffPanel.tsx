import React, { useEffect, useMemo, useState } from 'react';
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
  const [diffText, setDiffText] = useState('');
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [reviewComment, setReviewComment] = useState('');

  // Auto-select first changed file when file list updates
  useEffect(() => {
    if (!gitStatus || gitStatus.files.length === 0) {
      setSelectedFile(null);
      setDiffText('');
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
      setDiffText('');
      return;
    }
    let cancelled = false;
    setLoadingDiff(true);
    void window.kiroApi
      .getFileDiff(cwd, selectedFile.path, selectedFile.status)
      .then((text) => {
        if (!cancelled) setDiffText(text);
      })
      .catch(() => {
        if (!cancelled) setDiffText('');
      })
      .finally(() => {
        if (!cancelled) setLoadingDiff(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cwd, selectedFile, diffRefreshTick]);

  const parsedLines = useMemo(() => parseUnifiedDiff(diffText), [diffText]);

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
      await window.kiroApi.revertFile(cwd, file.path, file.status);
      showToast(`已撤销改动：${file.path}`);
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

          {/* Unified Diff Viewer */}
          <div className="flex-1 overflow-auto bg-[var(--bg-canvas)] font-mono text-[11.5px] leading-5">
            {loadingDiff ? (
              <div className="p-4 text-xs text-[var(--text-muted)]">加载 Diff 中...</div>
            ) : parsedLines.length === 0 ? (
              <div className="p-4 text-xs text-[var(--text-muted)]">无文本差异可显示</div>
            ) : (
              <div className="min-w-max py-1">
                {parsedLines.map((line, idx) => {
                  if (line.type === 'meta') {
                    return (
                      <div key={idx} className="px-3 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                        {line.content}
                      </div>
                    );
                  }
                  if (line.type === 'hunk') {
                    return (
                      <div
                        key={idx}
                        className="my-1 bg-[var(--diff-hunk-bg)] px-3 py-0.5 text-[11px] text-[var(--diff-hunk-text)]"
                      >
                        {line.content}
                      </div>
                    );
                  }
                  const rowCls =
                    line.type === 'add'
                      ? 'bg-[var(--diff-add-bg)] text-[var(--diff-add-text)]'
                      : line.type === 'del'
                      ? 'bg-[var(--diff-del-bg)] text-[var(--diff-del-text)]'
                      : 'text-[var(--text-primary)]';
                  const sign = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';

                  return (
                    <div key={idx} className={`flex whitespace-pre ${rowCls}`}>
                      <span className="w-9 shrink-0 select-none pr-2 text-right text-[10.5px] text-[var(--text-muted)] opacity-60">
                        {line.oldLine ?? ''}
                      </span>
                      <span className="w-9 shrink-0 select-none pr-2 text-right text-[10.5px] text-[var(--text-muted)] opacity-60">
                        {line.newLine ?? ''}
                      </span>
                      <span className="w-4 shrink-0 select-none text-center opacity-80">{sign}</span>
                      <span className="pr-4">{line.content}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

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
