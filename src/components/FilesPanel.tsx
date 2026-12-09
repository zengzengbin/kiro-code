import React, { useEffect, useState } from 'react';
import { AtSign, ChevronLeft, ExternalLink, FileCode2, Folder } from 'lucide-react';
import type { WorkspaceFileEntry } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';

export const FilesPanel: React.FC = () => {
  const { threads, projects, activeThreadId, activeProjectId, injectComposerText } = useAppStore();
  const activeThread = threads.find((t) => t.id === activeThreadId) || null;
  const activeProject = projects.find((p) => p.id === (activeThread?.projectId || activeProjectId)) || null;
  const rootDir = activeThread?.cwd || activeProject?.path || '';

  const [relDir, setRelDir] = useState('');
  const [entries, setEntries] = useState<WorkspaceFileEntry[]>([]);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [previewContent, setPreviewContent] = useState('');
  const [truncated, setTruncated] = useState(false);

  useEffect(() => {
    setRelDir('');
    setPreviewPath(null);
    setPreviewContent('');
  }, [rootDir]);

  useEffect(() => {
    if (!rootDir) return;
    void window.kiroApi.listDirectory(rootDir, relDir).then(setEntries).catch(() => setEntries([]));
  }, [rootDir, relDir]);

  const openFile = async (entry: WorkspaceFileEntry) => {
    if (entry.isDirectory) {
      setRelDir(entry.relativePath);
      return;
    }
    setPreviewPath(entry.relativePath);
    try {
      const res = await window.kiroApi.readFilePreview(rootDir, entry.relativePath);
      setPreviewContent(res.content);
      setTruncated(res.truncated);
    } catch {
      setPreviewContent('(无法读取该文件内容)');
      setTruncated(false);
    }
  };

  const goUp = () => {
    if (!relDir) return;
    const parts = relDir.split('/');
    parts.pop();
    setRelDir(parts.join('/'));
  };

  if (!rootDir) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-xs text-[var(--text-muted)]">
        请先打开一个项目目录
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Breadcrumb Bar */}
      <div className="flex items-center justify-between border-b border-[var(--border-color)] px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-1.5">
          {relDir && (
            <button
              type="button"
              onClick={goUp}
              className="rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              title="返回上级目录"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
          )}
          <span className="truncate font-mono text-[11.5px] text-[var(--text-primary)]">
            /{relDir}
          </span>
        </div>
        <button
          type="button"
          onClick={() => void window.kiroApi.openPathInExplorer(rootDir)}
          title="在资源管理器中打开"
          className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Directory Listing */}
      <div className="max-h-56 shrink-0 overflow-y-auto border-b border-[var(--border-color)] p-1.5 space-y-0.5">
        {entries.map((entry) => (
          <div
            key={entry.relativePath}
            onClick={() => void openFile(entry)}
            className={`group flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition ${
              previewPath === entry.relativePath
                ? 'bg-[var(--bg-active)] font-medium text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              {entry.isDirectory ? (
                <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500/80" />
              ) : (
                <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              )}
              <span className="truncate font-mono text-[11.5px]">{entry.name}</span>
            </div>
            {!entry.isDirectory && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  injectComposerText(`@${entry.relativePath} `);
                }}
                title="引用到输入框 (@)"
                className="hidden items-center gap-0.5 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] group-hover:flex"
              >
                <AtSign className="h-3 w-3" />
                <span>引用</span>
              </button>
            )}
          </div>
        ))}
      </div>

      {/* File Preview */}
      <div className="flex flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
        {previewPath ? (
          <>
            <div className="flex items-center justify-between border-b border-[var(--border-color)] bg-[var(--bg-subtle)]/60 px-3 py-1.5 text-[11px]">
              <span className="truncate font-mono text-[var(--text-secondary)]">{previewPath}</span>
              <button
                type="button"
                onClick={() => injectComposerText(`@${previewPath} `)}
                className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <AtSign className="h-3 w-3" />
                <span>引用到对话</span>
              </button>
            </div>
            <pre className="flex-1 overflow-auto p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text-primary)]">
              {previewContent}
              {truncated && '\n\n... (文件过大，仅预览前 256 KB)'}
            </pre>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center p-4 text-xs text-[var(--text-muted)]">
            点击文件预览内容，或悬停一键 @引用
          </div>
        )}
      </div>
    </div>
  );
};
