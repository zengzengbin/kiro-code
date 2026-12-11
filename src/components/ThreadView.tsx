import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Bot,
  Brain,
  Check,
  CheckCircle2,
  Copy,
  ChevronDown,
  ChevronRight,
  Circle,
  FileCode2,
  FileEdit,
  FolderOpen,
  ListChecks,
  Loader2,
  Search,
  ShieldAlert,
  Sparkles,
  Terminal as TerminalIcon,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import type { ImageAttachment, PermissionRequest, TimelineItem } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { MarkdownContent } from '@/utils/markdown';
import {
  deriveSubAgents,
  formatSubAgentDuration,
  isHiddenSubAgentChildItem,
  isSubAgentToolCall,
  type SubAgentViewData,
} from '@/utils/subAgents';

function ToolIcon({ kind }: { kind?: string }) {
  switch (kind) {
    case 'execute':
      return <TerminalIcon className="h-3.5 w-3.5 text-[var(--text-secondary)]" />;
    case 'edit':
    case 'delete':
      return <FileEdit className="h-3.5 w-3.5 text-[var(--text-secondary)]" />;
    case 'read':
      return <FileCode2 className="h-3.5 w-3.5 text-[var(--text-secondary)]" />;
    case 'search':
      return <Search className="h-3.5 w-3.5 text-[var(--text-secondary)]" />;
    default:
      return <Wrench className="h-3.5 w-3.5 text-[var(--text-secondary)]" />;
  }
}

function ToolCallCard({ item }: { item: Extract<TimelineItem, { kind: 'tool_call' }> }) {
  const [expanded, setExpanded] = useState(item.status === 'failed');

  return (
    <div className="my-2.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)]">
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs transition-colors hover:bg-[var(--bg-subtle)]/80"
      >
        <div className="flex min-w-0 items-center gap-2">
          {item.status === 'completed' ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          ) : item.status === 'failed' ? (
            <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
          ) : (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-500" />
          )}
          <ToolIcon kind={item.toolKind} />
          <span className="truncate font-medium text-[var(--text-primary)]">{item.title}</span>
          {item.locations && item.locations.length > 0 && (
            <span className="hidden truncate rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-muted)] sm:inline-block">
              {item.locations[0].path}
              {item.locations[0].line ? `:${item.locations[0].line}` : ''}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
          <span>
            {item.status === 'completed'
              ? '完成'
              : item.status === 'failed'
              ? '失败'
              : '执行中'}
          </span>
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </div>
      </button>

      {expanded && (
        <div className="space-y-2 border-t border-[var(--border-color)] bg-[var(--bg-subtle)]/60 p-3 text-xs">
          {item.rawInput && (
            <div>
              <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                输入参数
              </div>
              <pre className="max-h-44 overflow-auto rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-2 font-mono text-[11.5px] text-[var(--text-primary)]">
                {item.rawInput}
              </pre>
            </div>
          )}

          {item.diffs && item.diffs.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10.5px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                文件变更预览
              </div>
              {item.diffs.map((d, idx) => (
                <div
                  key={`${d.path}-${idx}`}
                  className="overflow-hidden rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                >
                  <div className="border-b border-[var(--border-color)] bg-[var(--bg-subtle)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)]">
                    {d.path}
                  </div>
                  <div className="max-h-52 overflow-auto p-2 font-mono text-[11.5px] leading-relaxed">
                    {d.oldText &&
                      d.oldText.split(/\r?\n/).slice(0, 40).map((line, li) => (
                        <div key={`o-${li}`} className="bg-[var(--diff-del-bg)] px-1 text-[var(--diff-del-text)]">
                          - {line}
                        </div>
                      ))}
                    {d.newText &&
                      d.newText.split(/\r?\n/).slice(0, 40).map((line, li) => (
                        <div key={`n-${li}`} className="bg-[var(--diff-add-bg)] px-1 text-[var(--diff-add-text)]">
                          + {line}
                        </div>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {item.rawOutput && (
            <div>
              <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                输出结果
              </div>
              <pre className="max-h-56 overflow-auto rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-2 font-mono text-[11.5px] whitespace-pre-wrap text-[var(--text-secondary)]">
                {item.rawOutput}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SubAgentTimelineCard({
  agent,
  isSelectedInPanel,
  onInspect,
}: {
  agent: SubAgentViewData;
  isSelectedInPanel: boolean;
  onInspect: (subtaskId: string) => void;
}) {
  const isRunning = agent.status === 'in_progress' || agent.status === 'pending';
  const latestStep = agent.steps[agent.steps.length - 1];
  const summaryLine = isRunning && latestStep
    ? `正在执行：${latestStep.title}`
    : agent.explanation || (agent.prompt ? agent.prompt.replace(/\s+/g, ' ').slice(0, 110) : '');

  return (
    <div
      className={`my-2.5 overflow-hidden rounded-xl border transition ${
        isSelectedInPanel
          ? 'border-blue-500/45 bg-[var(--bg-surface)] ring-1 ring-blue-500/20'
          : 'border-[var(--border-color)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
      }`}
    >
      <button
        type="button"
        onClick={() => onInspect(agent.subtaskId)}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-[var(--bg-subtle)]/70"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
              isRunning
                ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                : agent.status === 'failed'
                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                : 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {isRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bot className="h-4 w-4" />}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate font-semibold text-[var(--text-primary)]">
                子 Agent · {agent.name}
              </span>
              {agent.steps.length > 0 && (
                <span className="shrink-0 rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)]">
                  {agent.steps.filter((s) => s.status === 'completed').length}/{agent.steps.length} 步
                </span>
              )}
              <span className="hidden shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--text-muted)] sm:inline">
                {formatSubAgentDuration(agent.createdAt, agent.updatedAt)}
              </span>
            </div>
            {summaryLine && (
              <div className="mt-0.5 truncate text-[11.5px] text-[var(--text-muted)]">
                {summaryLine}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
              agent.status === 'completed'
                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                : agent.status === 'failed'
                ? 'bg-rose-500/12 text-rose-700 dark:text-rose-400'
                : 'bg-blue-500/12 text-blue-600 dark:text-blue-400'
            }`}
          >
            {agent.status === 'completed' ? '已完成' : agent.status === 'failed' ? '失败' : '运行中'}
          </span>
          <span className="inline-flex items-center gap-0.5 text-[11px] text-[var(--text-muted)]">
            <span className="hidden sm:inline">侧栏</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </button>
    </div>
  );
}

function PlanCard({ item }: { item: Extract<TimelineItem, { kind: 'plan' }> }) {
  const doneCount = item.entries.filter((e) => e.status === 'completed').length;
  return (
    <div className="my-2.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3">
      <div className="mb-2 flex items-center justify-between text-xs">
        <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
          <ListChecks className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
          <span>执行计划</span>
        </div>
        <span className="font-mono text-[11px] text-[var(--text-muted)]">
          {doneCount}/{item.entries.length}
        </span>
      </div>
      <div className="space-y-1.5">
        {item.entries.map((entry, idx) => (
          <div key={idx} className="flex items-start gap-2 text-xs">
            {entry.status === 'completed' ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
            ) : entry.status === 'in_progress' ? (
              <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-blue-500" />
            ) : (
              <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--border-strong)]" />
            )}
            <span
              className={
                entry.status === 'completed'
                  ? 'text-[var(--text-muted)] line-through'
                  : 'text-[var(--text-primary)]'
              }
            >
              {entry.content}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function formatThinkingDuration(ms?: number): string {
  if (!ms || ms < 100) return '';
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const mins = Math.floor(ms / 60_000);
  const secs = Math.round((ms % 60_000) / 1000);
  return `${mins}m ${secs}s`;
}

function getLatestThinkingLine(thinking?: string): string {
  if (!thinking) return '';
  const lines = thinking
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines[lines.length - 1] || '';
}

function CopyReplyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
      title="复制整条回复（Markdown）"
      className="mt-1 flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] opacity-0 transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] group-hover/reply:opacity-100 focus:opacity-100"
    >
      {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
      <span>{copied ? '已复制' : '复制'}</span>
    </button>
  );
}

function AssistantBubble({ item }: { item: Extract<TimelineItem, { kind: 'assistant' }> }) {
  // Default collapsed; user click persists explicit open/close preference for this bubble
  const [showThinking, setShowThinking] = useState(false);
  const [liveElapsedMs, setLiveElapsedMs] = useState<number>(0);
  const thinkingBodyRef = useRef<HTMLDivElement>(null);

  const hasThinking = Boolean(item.thinking && item.thinking.trim());
  const isActivelyThinking = Boolean(item.isStreaming && !item.text && hasThinking);

  useEffect(() => {
    if (!isActivelyThinking) return;
    const startAt = item.thinkingStartedAt || item.createdAt || Date.now();
    setLiveElapsedMs(Math.max(100, Date.now() - startAt));
    const timer = window.setInterval(() => {
      setLiveElapsedMs(Math.max(100, Date.now() - startAt));
    }, 100);
    return () => window.clearInterval(timer);
  }, [isActivelyThinking, item.thinkingStartedAt, item.createdAt]);

  useEffect(() => {
    if (showThinking && isActivelyThinking && thinkingBodyRef.current) {
      thinkingBodyRef.current.scrollTop = thinkingBodyRef.current.scrollHeight;
    }
  }, [showThinking, isActivelyThinking, item.thinking]);

  const durationText = isActivelyThinking
    ? formatThinkingDuration(liveElapsedMs)
    : formatThinkingDuration(item.thinkingDurationMs);
  const latestPreviewLine = isActivelyThinking && !showThinking ? getLatestThinkingLine(item.thinking) : '';

  return (
    <div className="my-4 space-y-2.5">
      {hasThinking && (
        <div className="overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)]/65 transition-colors">
          <button
            type="button"
            onClick={() => setShowThinking((v) => !v)}
            className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            {isActivelyThinking ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-500" />
            ) : (
              <Brain className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            )}
            <span className="shrink-0">
              {isActivelyThinking
                ? `正在思考${durationText ? ` · ${durationText}` : '…'}`
                : durationText
                  ? `已思考 ${durationText}`
                  : '思考过程'}
            </span>
            <span className="ml-auto flex shrink-0 items-center gap-1 text-[10.5px] font-normal text-[var(--text-muted)]">
              <span>{showThinking ? '收起' : '展开详情'}</span>
              {showThinking ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </span>
          </button>

          {/* Compact single-line live preview while actively thinking (auto-collapses once reply text starts) */}
          {latestPreviewLine && (
            <div
              onClick={() => setShowThinking(true)}
              title="点击展开完整思考过程"
              className="cursor-pointer border-t border-[var(--border-color)]/60 px-3 py-1.5 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
            >
              <div className="truncate">{latestPreviewLine}</div>
            </div>
          )}

          {showThinking && (
            <div
              ref={thinkingBodyRef}
              className="max-h-72 overflow-y-auto border-t border-[var(--border-color)] px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-[var(--text-secondary)]"
            >
              {item.thinking}
              {isActivelyThinking && (
                <span className="ml-1 inline-block h-3 w-1 animate-pulse rounded-xs bg-amber-500 align-middle" />
              )}
            </div>
          )}
        </div>
      )}

      {item.text ? (
        <div className="group/reply px-0.5">
          <MarkdownContent content={item.text} />
          {item.isStreaming ? (
            <span className="ml-1 inline-block h-3.5 w-1.5 animate-pulse rounded-xs bg-[var(--text-primary)] align-middle" />
          ) : (
            <CopyReplyButton text={item.text} />
          )}
        </div>
      ) : item.isStreaming && !hasThinking ? (
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Kiro 正在思考...</span>
        </div>
      ) : null}
    </div>
  );
}

function toAttachmentUrl(filePath: string): string {
  return `kiro-attachment://local?p=${encodeURIComponent(filePath)}`;
}

function renderUserTextWithSlashTokens(text: string, knownNames: Set<string>): React.ReactNode {
  const regex = /(^|\s)(\/[a-zA-Z0-9_-]+)(?=\s|$)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let leadingChain = true;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const leadWs = match[1];
    const token = match[2];
    const tokenStart = match.index + leadWs.length;
    const between = text.slice(lastIndex, tokenStart);
    if (between.trim().length > 0) {
      leadingChain = false;
    }
    const name = token.slice(1);
    const shouldBadge = leadingChain || knownNames.has(name);
    if (!shouldBadge) {
      continue;
    }
    if (tokenStart > lastIndex) {
      parts.push(<React.Fragment key={`t-${lastIndex}`}>{text.slice(lastIndex, tokenStart)}</React.Fragment>);
    }
    parts.push(
      <span
        key={`s-${tokenStart}`}
        className="inline-flex items-center rounded-md bg-[var(--accent-bg)] px-1.5 py-0.5 font-mono text-xs font-medium text-[var(--accent-fg)]"
      >
        {token}
      </span>
    );
    lastIndex = tokenStart + token.length;
  }

  if (parts.length === 0) return text;
  if (lastIndex < text.length) {
    parts.push(<React.Fragment key={`t-${lastIndex}`}>{text.slice(lastIndex)}</React.Fragment>);
  }
  return parts;
}

function UserBubble({ text, images }: { text: string; images?: ImageAttachment[] }) {
  const [lightboxImg, setLightboxImg] = useState<ImageAttachment | null>(null);
  const localSlashCommands = useAppStore((s) => s.localSlashCommands);
  const knownSlashNames = useMemo(() => new Set(localSlashCommands.map((c) => c.name)), [localSlashCommands]);

  useEffect(() => {
    if (!lightboxImg) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxImg(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxImg]);

  return (
    <div className="my-5 flex justify-end">
      <div className="max-w-[84%] rounded-[20px] border border-[var(--border-color)] bg-[var(--bg-subtle)] px-4 py-2.5 text-[14px] leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap shadow-2xs">
        {images && images.length > 0 && (
          <div className={`flex flex-wrap gap-2 ${text ? 'mb-2' : ''}`}>
            {images.map((img) => (
              <button
                key={img.id}
                type="button"
                onClick={() => setLightboxImg(img)}
                title={`点击查看大图 · ${img.name}`}
                className="group relative overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] transition hover:border-[var(--border-strong)]"
              >
                <img
                  src={toAttachmentUrl(img.filePath)}
                  alt={img.name}
                  className="max-h-40 max-w-[200px] object-cover transition group-hover:opacity-95"
                />
              </button>
            ))}
          </div>
        )}
        {text ? renderUserTextWithSlashTokens(text, knownSlashNames) : null}
      </div>

      {lightboxImg && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-xs"
          onClick={() => setLightboxImg(null)}
        >
          <div
            className="relative flex max-h-[90vh] max-w-[90vw] flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex w-full items-center justify-between gap-4 text-xs text-white/85">
              <span className="truncate font-mono">{lightboxImg.name}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void window.kiroApi.openPathInExplorer(lightboxImg.filePath)}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/12 px-2.5 py-1 text-white hover:bg-white/22"
                  title={lightboxImg.filePath}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>打开所在位置</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxImg(null)}
                  className="rounded-lg bg-white/12 p-1 text-white hover:bg-white/22"
                  title="关闭 (Esc)"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <img
              src={toAttachmentUrl(lightboxImg.filePath)}
              alt={lightboxImg.name}
              className="max-h-[80vh] max-w-[88vw] rounded-2xl border border-white/15 object-contain shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function formatPermissionOptionLabel(kind: string, name: string): string {
  if (kind === 'allow_once' || /^allow\s*once$/i.test(name)) return '仅本次允许';
  if (kind === 'allow_always' || /^allow\s*always$/i.test(name)) return '总是允许';
  if (kind === 'reject_once' || /^reject(\s*once)?$/i.test(name) || /^deny$/i.test(name)) return '拒绝本次';
  if (kind === 'reject_always' || /^reject\s*always$/i.test(name)) return '总是拒绝';
  return name;
}

function PermissionApprovalCard({
  request,
  onResolve,
}: {
  request: PermissionRequest;
  onResolve: (requestId: string, optionId: string | null) => void;
}) {
  return (
    <div className="mx-auto my-3 max-w-3xl overflow-hidden rounded-xl border border-amber-500/40 bg-amber-500/5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/20 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
        <div className="flex min-w-0 items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span className="truncate">Kiro 请求操作权限：{request.title}</span>
        </div>
        {request.subAgentName && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-medium text-amber-800 dark:text-amber-200">
            <Bot className="h-3 w-3" />
            <span>来自子 Agent：{request.subAgentName}</span>
          </span>
        )}
      </div>
      <div className="space-y-2.5 p-3.5 text-xs">
        {request.description && (
          <p className="text-[var(--text-secondary)]">{request.description}</p>
        )}
        {request.rawInput && (
          <pre className="max-h-36 overflow-auto rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-2.5 font-mono text-[11.5px] text-[var(--text-primary)]">
            {request.rawInput}
          </pre>
        )}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {request.options.map((opt) => {
            const isReject = /reject|deny|cancel/i.test(opt.kind);
            const isPrimary = opt.kind === 'allow_once' || (!isReject && request.options[0]?.optionId === opt.optionId);
            return (
              <button
                key={opt.optionId}
                type="button"
                onClick={() => onResolve(request.requestId, opt.optionId)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  isPrimary
                    ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)] hover:opacity-90'
                    : isReject
                    ? 'border border-rose-500/30 bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 dark:text-rose-400'
                    : 'border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {formatPermissionOptionLabel(opt.kind, opt.name)}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => onResolve(request.requestId, null)}
            className="ml-auto rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            取消
          </button>
        </div>
      </div>
    </div>
  );
}

const STARTER_PROMPTS = [
  '帮我梳理当前项目的架构和核心入口文件',
  '检查当前 Git 变更并做一次代码审查',
  '帮我排查最近的报错并给出修复方案',
  '为关键模块补充单元测试并运行验证',
];

export const ThreadView: React.FC = () => {
  const {
    projects,
    threads,
    timelines,
    activeProjectId,
    activeThreadId,
    pendingPermissions,
    compactingThreads,
    skills,
    kiroEnv,
    rightPanelOpen,
    rightPanelTab,
    selectedSubAgentId,
    addProjectViaPicker,
    sendPrompt,
    resolvePermission,
    injectComposerText,
    openSubAgentInPanel,
    refreshKiroEnv,
    setLoginModalOpen,
  } = useAppStore();

  const scrollRef = useRef<HTMLDivElement>(null);
  // Follow streaming output only while the user is at the bottom; scrolling up to read history pauses it
  const stickToBottomRef = useRef(true);
  const activeThread = threads.find((t) => t.id === activeThreadId) || null;
  const activeProject = projects.find((p) => p.id === (activeThread?.projectId || activeProjectId)) || null;
  const items = activeThread ? timelines[activeThread.id] || [] : [];
  const permissions = activeThread ? pendingPermissions[activeThread.id] || [] : [];
  const isCompacting = Boolean(
    activeThread && (compactingThreads?.[activeThread.id] || activeThread.status === 'compacting')
  );
  const subAgentMap = useMemo(() => {
    const map = new Map<string, SubAgentViewData>();
    for (const sa of deriveSubAgents(items)) {
      map.set(sa.id, sa);
      map.set(sa.subtaskId, sa);
    }
    return map;
  }, [items]);

  const handleQuickLogin = () => {
    setLoginModalOpen(true);
  };

  useEffect(() => {
    stickToBottomRef.current = true;
  }, [activeThreadId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [activeThreadId, items.length, items[items.length - 1], permissions.length, isCompacting]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const loginBanner =
    kiroEnv?.installed && !kiroEnv?.authenticated ? (
      <div className="mx-auto mb-4 flex max-w-3xl items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/8 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
        <div className="flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-500" />
          <span>
            已检测到 <strong>{kiroEnv.version || 'kiro-cli'}</strong>，但尚未登录 Kiro 账号。登录后即可直接对话。
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleQuickLogin()}
            className="rounded-lg bg-[var(--accent-bg)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--accent-fg)]"
          >
            一键登录
          </button>
          <button
            type="button"
            onClick={() => void refreshKiroEnv()}
            className="rounded-lg border border-amber-500/30 px-2.5 py-1 text-[11.5px] hover:bg-amber-500/10"
          >
            已登录，刷新
          </button>
        </div>
      </div>
    ) : null;

  if (!activeProject) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
        {loginBanner && <div className="mb-6 w-full max-w-xl text-left">{loginBanner}</div>}
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-bg)] text-lg font-bold text-[var(--accent-fg)] shadow-sm">
          K
        </div>
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
          欢迎使用 Kiro Code
        </h1>
        <p className="mt-2 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
          基于 Kiro CLI 原生 ACP 协议打造的 Codex 风格桌面工作台。支持多会话并行、Git Worktree 隔离、实时 Diff 审查与 <code className="rounded bg-[var(--bg-subtle)] px-1 py-0.5 font-mono">/技能名</code> 快捷调用。
        </p>
        <button
          type="button"
          onClick={() => void addProjectViaPicker()}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[var(--accent-bg)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90"
        >
          <FolderOpen className="h-4 w-4" />
          <span>打开一个本地项目开始</span>
        </button>
      </div>
    );
  }

  if (!activeThread) {
    // Home page: pick a project context, type below to start a new thread
    return (
      <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto p-8 text-center">
        {loginBanner && <div className="mb-6 w-full max-w-2xl text-left">{loginBanner}</div>}
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl border border-[var(--border-color)] bg-[var(--bg-subtle)] text-sm font-bold text-[var(--text-primary)]">
          K
        </div>
        <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
          今天想在 {activeProject.name} 里完成什么？
        </h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">{activeProject.path}</p>
        <p className="mt-3 text-xs text-[var(--text-secondary)]">
          在下方输入即自动新建会话，或从左侧选择历史会话继续
        </p>

        <div className="mt-6 grid w-full max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => injectComposerText(prompt)}
              className="apple-press rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-3 text-left text-xs leading-relaxed text-[var(--text-secondary)] shadow-2xs hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)]"
            >
              {prompt}
            </button>
          ))}
        </div>

        {skills.length > 0 && (
          <div className="mt-6 w-full max-w-2xl">
            <div className="mb-2.5 flex items-center justify-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
              <Sparkles className="h-3 w-3" />
              <span>快捷调用 Kiro Skills</span>
            </div>
            <div className="flex flex-wrap justify-center gap-1.5">
              {skills.slice(0, 8).map((skill) => (
                <button
                  key={skill.name}
                  type="button"
                  onClick={() => injectComposerText(`/${skill.name} `)}
                  title={skill.description}
                  className="apple-press rounded-full border border-[var(--border-color)] bg-[var(--bg-subtle)]/80 px-3 py-1 font-mono text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                >
                  /{skill.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-6 sm:px-10 pt-6 pb-4">
      {loginBanner}
      {items.length === 0 ? (
        <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center py-10 text-center">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl border border-[var(--border-color)] bg-[var(--bg-subtle)] text-sm font-bold text-[var(--text-primary)]">
            K
          </div>
          <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
            今天想在 {activeProject.name} 里完成什么？
          </h2>
          <p className="mt-1 font-mono text-[11.5px] text-[var(--text-muted)]">
            {activeThread.cwd}
          </p>

          {/* Starter Prompts */}
          <div className="mt-6 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
            {STARTER_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => void sendPrompt(activeThread.id, prompt)}
                className="apple-press rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-3 text-left text-xs leading-relaxed text-[var(--text-secondary)] shadow-2xs hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)]"
              >
                {prompt}
              </button>
            ))}
          </div>

          {/* Quick Kiro Skills */}
          {skills.length > 0 && (
            <div className="mt-6 w-full">
              <div className="mb-2.5 flex items-center justify-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                <Sparkles className="h-3 w-3" />
                <span>快捷调用 Kiro Skills（输入 / 也可随时呼出）</span>
              </div>
              <div className="flex flex-wrap justify-center gap-1.5">
                {skills.slice(0, 8).map((skill) => (
                  <button
                    key={skill.name}
                    type="button"
                    onClick={() => injectComposerText(`/${skill.name} `)}
                    title={skill.description}
                    className="apple-press rounded-full border border-[var(--border-color)] bg-[var(--bg-subtle)]/80 px-3 py-1 font-mono text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                  >
                    /{skill.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="mx-auto max-w-[760px] pb-6">
          {items.map((item) => {
            if (isHiddenSubAgentChildItem(item)) return null;
            if (item.kind === 'user') return <UserBubble key={item.id} text={item.text} images={item.images} />;
            if (item.kind === 'assistant') return <AssistantBubble key={item.id} item={item} />;
            if (item.kind === 'tool_call') {
              if (isSubAgentToolCall(item)) {
                const sa = subAgentMap.get(item.id) || subAgentMap.get(item.agentSubtaskId || item.toolCallId);
                if (sa) {
                  return (
                    <SubAgentTimelineCard
                      key={item.id}
                      agent={sa}
                      isSelectedInPanel={
                        rightPanelOpen && rightPanelTab === 'subagents' && selectedSubAgentId === sa.subtaskId
                      }
                      onInspect={(subtaskId) => openSubAgentInPanel(subtaskId)}
                    />
                  );
                }
              }
              return <ToolCallCard key={item.id} item={item} />;
            }
            if (item.kind === 'plan') return <PlanCard key={item.id} item={item} />;
            return (
              <div
                key={item.id}
                className={`my-2 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                  item.level === 'error'
                    ? 'border-rose-500/30 bg-rose-500/8 text-rose-700 dark:text-rose-300'
                    : item.level === 'warning'
                    ? 'border-amber-500/30 bg-amber-500/8 text-amber-700 dark:text-amber-300'
                    : 'border-[var(--border-color)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-pre-wrap">{item.text}</span>
              </div>
            );
          })}

          {permissions.map((req) => (
            <PermissionApprovalCard
              key={req.requestId}
              request={req}
              onResolve={(id, optId) => void resolvePermission(id, optId)}
            />
          ))}

          {activeThread.status === 'running' &&
            permissions.length === 0 &&
            (items.length === 0 || items[items.length - 1].kind !== 'assistant') && (
              <div className="my-3 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />
                <span>Kiro CLI 执行中...</span>
              </div>
            )}

          {isCompacting && (
            <div className="my-3 flex items-center gap-2.5 rounded-xl border border-indigo-500/25 bg-indigo-500/8 px-3.5 py-2.5 text-xs text-indigo-700 dark:text-indigo-300">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-500" />
              <div className="min-w-0">
                <div className="font-medium">正在压缩上下文，请稍等…</div>
                <div className="mt-0.5 text-[11px] opacity-80">
                  正在精简并摘要历史对话以释放上下文窗口，完成后将自动刷新占用统计
                </div>
              </div>
            </div>
          )}

        </div>
      )}
    </div>
  );
};
