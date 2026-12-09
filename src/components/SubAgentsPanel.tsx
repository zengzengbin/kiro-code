import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  FileEdit,
  Loader2,
  Search,
  Terminal as TerminalIcon,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { MarkdownContent } from '@/utils/markdown';
import {
  deriveSubAgents,
  formatSubAgentDuration,
  type SubAgentViewData,
  type ToolCallTimelineItem,
} from '@/utils/subAgents';

function StepToolIcon({ kind }: { kind?: string }) {
  switch (kind) {
    case 'execute':
      return <TerminalIcon className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />;
    case 'edit':
    case 'delete':
      return <FileEdit className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />;
    case 'read':
      return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />;
    case 'search':
      return <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />;
    default:
      return <Wrench className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />;
  }
}

function StatusBadge({ status }: { status: SubAgentViewData['status'] }) {
  if (status === 'completed') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="h-3 w-3" />
        <span>已完成</span>
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/12 px-2 py-0.5 text-[10.5px] font-medium text-rose-700 dark:text-rose-400">
        <XCircle className="h-3 w-3" />
        <span>失败</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/12 px-2 py-0.5 text-[10.5px] font-medium text-blue-600 dark:text-blue-400">
      <Loader2 className="h-3 w-3 animate-spin" />
      <span>运行中</span>
    </span>
  );
}

function SubAgentStepItem({ step }: { step: ToolCallTimelineItem }) {
  const [expanded, setExpanded] = useState(step.status === 'failed');
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs transition hover:bg-[var(--bg-hover)]"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          {step.status === 'completed' ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          ) : step.status === 'failed' ? (
            <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
          ) : (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-500" />
          )}
          <StepToolIcon kind={step.toolKind} />
          <span className="truncate font-medium text-[var(--text-primary)]">{step.title}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1 text-[10.5px] text-[var(--text-muted)]">
          {step.locations && step.locations.length > 0 && (
            <span className="max-w-[110px] truncate rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono">
              {step.locations[0].path.split(/[/\\]/).pop()}
            </span>
          )}
          {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        </div>
      </button>

      {expanded && (
        <div className="space-y-2 border-t border-[var(--border-color)] bg-[var(--bg-subtle)]/60 p-2.5 text-[11.5px]">
          {step.rawInput && (
            <div>
              <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                输入参数
              </div>
              <pre className="max-h-36 overflow-auto rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-2 font-mono text-[11px] whitespace-pre-wrap text-[var(--text-primary)]">
                {step.rawInput}
              </pre>
            </div>
          )}
          {step.diffs && step.diffs.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                变更预览
              </div>
              {step.diffs.map((d, idx) => (
                <div
                  key={`${d.path}-${idx}`}
                  className="overflow-hidden rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]"
                >
                  <div className="border-b border-[var(--border-color)] bg-[var(--bg-subtle)] px-2 py-1 font-mono text-[10.5px] text-[var(--text-secondary)]">
                    {d.path}
                  </div>
                  <div className="max-h-40 overflow-auto p-1.5 font-mono text-[11px]">
                    {d.oldText &&
                      d.oldText
                        .split(/\r?\n/)
                        .slice(0, 25)
                        .map((line, li) => (
                          <div key={`o-${li}`} className="bg-[var(--diff-del-bg)] px-1 text-[var(--diff-del-text)]">
                            - {line}
                          </div>
                        ))}
                    {d.newText &&
                      d.newText
                        .split(/\r?\n/)
                        .slice(0, 25)
                        .map((line, li) => (
                          <div key={`n-${li}`} className="bg-[var(--diff-add-bg)] px-1 text-[var(--diff-add-text)]">
                            + {line}
                          </div>
                        ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {step.rawOutput && (
            <div>
              <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                输出结果
              </div>
              <pre className="max-h-44 overflow-auto rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-2 font-mono text-[11px] whitespace-pre-wrap text-[var(--text-secondary)]">
                {step.rawOutput}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export const SubAgentsPanel: React.FC = () => {
  const activeThreadId = useAppStore((s) => s.activeThreadId);
  const timelines = useAppStore((s) => s.timelines);
  const selectedSubAgentId = useAppStore((s) => s.selectedSubAgentId);
  const setSelectedSubAgentId = useAppStore((s) => s.setSelectedSubAgentId);

  const items = activeThreadId ? timelines[activeThreadId] || [] : [];
  const subAgents = useMemo(() => deriveSubAgents(items), [items]);
  const hasRunning = subAgents.some((a) => a.status === 'in_progress' || a.status === 'pending');

  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    if (!hasRunning) return;
    setNowTick(Date.now());
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasRunning]);

  const activeAgent = useMemo(() => {
    if (subAgents.length === 0) return null;
    if (selectedSubAgentId) {
      const matched = subAgents.find((a) => a.subtaskId === selectedSubAgentId || a.id === selectedSubAgentId);
      if (matched) return matched;
    }
    const running = [...subAgents].reverse().find((a) => a.status === 'in_progress' || a.status === 'pending');
    return running || subAgents[subAgents.length - 1];
  }, [subAgents, selectedSubAgentId]);

  const [showPrompt, setShowPrompt] = useState(false);
  const [showThinking, setShowThinking] = useState(false);
  const [copiedOutput, setCopiedOutput] = useState(false);

  useEffect(() => {
    // Auto-expand prompt when a brand-new running sub-agent has no output yet
    if (activeAgent && !activeAgent.output && activeAgent.steps.length === 0) {
      setShowPrompt(true);
    } else {
      setShowPrompt(false);
    }
    setShowThinking(false);
  }, [activeAgent?.subtaskId, Boolean(activeAgent?.output)]);

  if (!activeThreadId || subAgents.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-6 text-center">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-muted)] shadow-2xs">
          <Bot className="h-5 w-5" />
        </div>
        <p className="text-xs font-medium text-[var(--text-primary)]">当前会话暂无子 Agent 任务</p>
        <p className="mt-1 max-w-[240px] text-[11px] leading-relaxed text-[var(--text-muted)]">
          当主 Agent 委派独立子任务时，子 Agent 的任务提示词、内部执行步骤与最终结论会实时汇总在此处。
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden text-xs">
      {/* Sub-Agent Roster List */}
      <div className="max-h-44 shrink-0 space-y-1 overflow-y-auto border-b border-[var(--border-color)] bg-[var(--bg-subtle)]/35 p-2">
        {subAgents.map((agent, idx) => {
          const isSelected = activeAgent?.subtaskId === agent.subtaskId;
          const isRunning = agent.status === 'in_progress' || agent.status === 'pending';
          const endMs = isRunning ? Math.max(nowTick, agent.updatedAt) : agent.updatedAt;
          return (
            <button
              key={agent.subtaskId}
              type="button"
              onClick={() => setSelectedSubAgentId(agent.subtaskId)}
              className={`apple-press flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition ${
                isSelected
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs ring-1 ring-black/[0.05] dark:bg-[var(--bg-active)] dark:ring-white/[0.08]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <div
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                    isRunning
                      ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                      : agent.status === 'failed'
                      ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                      : 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {isRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bot className="h-3.5 w-3.5" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-semibold text-[var(--text-primary)]">{agent.name}</span>
                    <span className="shrink-0 font-mono text-[10px] text-[var(--text-muted)]">#{idx + 1}</span>
                  </div>
                  {(agent.explanation || agent.prompt) && (
                    <div className="truncate text-[11px] text-[var(--text-muted)]">
                      {agent.explanation || agent.prompt}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 flex-col items-end gap-0.5">
                <span className="font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
                  {formatSubAgentDuration(agent.createdAt, endMs)}
                </span>
                {agent.steps.length > 0 && (
                  <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.2 font-mono text-[10px] text-[var(--text-secondary)]">
                    {agent.steps.length} 步
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Sub-Agent Detail Stream */}
      {activeAgent && (
        <div className="flex-1 space-y-3 overflow-y-auto p-3">
          {/* Summary Header Card */}
          <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3 shadow-2xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Bot className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                  {activeAgent.name}
                </span>
              </div>
              <StatusBadge status={activeAgent.status} />
            </div>

            {activeAgent.explanation && (
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                {activeAgent.explanation}
              </p>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-2 text-[10.5px] text-[var(--text-muted)]">
              <span className="font-mono tabular-nums">
                耗时{' '}
                {formatSubAgentDuration(
                  activeAgent.createdAt,
                  activeAgent.status === 'in_progress' || activeAgent.status === 'pending'
                    ? Math.max(nowTick, activeAgent.updatedAt)
                    : activeAgent.updatedAt
                )}
              </span>
              {activeAgent.steps.length > 0 && (
                <>
                  <span>·</span>
                  <span>内部调用 {activeAgent.steps.length} 步</span>
                </>
              )}
              {activeAgent.contextFiles.length > 0 && (
                <>
                  <span>·</span>
                  <span>附带文件 {activeAgent.contextFiles.length} 个</span>
                </>
              )}
            </div>
          </div>

          {/* Collapsible Delegated Task Prompt */}
          {(activeAgent.prompt || activeAgent.contextFiles.length > 0) && (
            <div className="overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)]">
              <button
                type="button"
                onClick={() => setShowPrompt((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <span>任务提示词（Prompt）</span>
                {showPrompt ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
              {showPrompt && (
                <div className="space-y-2 border-t border-[var(--border-color)] bg-[var(--bg-subtle)]/50 p-3">
                  {activeAgent.prompt && (
                    <pre className="max-h-52 overflow-auto whitespace-pre-wrap font-sans text-[11.5px] leading-relaxed text-[var(--text-primary)]">
                      {activeAgent.prompt}
                    </pre>
                  )}
                  {activeAgent.contextFiles.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {activeAgent.contextFiles.map((file, i) => (
                        <span
                          key={`${file}-${i}`}
                          className="rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)]"
                        >
                          {file}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Optional Sub-Agent Internal Thinking */}
          {activeAgent.thinking && (
            <div className="overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)]">
              <button
                type="button"
                onClick={() => setShowThinking((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <span className="flex items-center gap-1.5">
                  <Brain className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <span>内部思考过程</span>
                </span>
                {showThinking ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
              {showThinking && (
                <div className="max-h-48 overflow-auto border-t border-[var(--border-color)] bg-[var(--bg-subtle)]/50 p-3 text-[11.5px] leading-relaxed whitespace-pre-wrap text-[var(--text-secondary)]">
                  {activeAgent.thinking}
                </div>
              )}
            </div>
          )}

          {/* Internal Tool Call Steps Timeline */}
          {activeAgent.steps.length > 0 && (
            <div className="space-y-1.5">
              <div className="px-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                内部执行步骤（{activeAgent.steps.filter((s) => s.status === 'completed').length}/{activeAgent.steps.length}）
              </div>
              <div className="space-y-1.5">
                {activeAgent.steps.map((step) => (
                  <SubAgentStepItem key={step.id} step={step} />
                ))}
              </div>
            </div>
          )}

          {/* Running Placeholder when still working */}
          {(activeAgent.status === 'in_progress' || activeAgent.status === 'pending') && !activeAgent.output && (
            <div className="flex items-center gap-2 rounded-xl border border-blue-500/20 bg-blue-500/6 px-3 py-2.5 text-xs text-blue-700 dark:text-blue-300">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              <span className="truncate">
                {activeAgent.liveText
                  ? activeAgent.liveText.trim().split(/\r?\n/).pop()
                  : activeAgent.steps.length > 0
                  ? `正在执行：${activeAgent.steps[activeAgent.steps.length - 1].title}`
                  : '子 Agent 正在独立分析并执行任务…'}
              </span>
            </div>
          )}

          {/* Final Result / Markdown Conclusion */}
          {activeAgent.output && (
            <div className="overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-2xs">
              <div className="flex items-center justify-between border-b border-[var(--border-color)] bg-[var(--bg-subtle)]/55 px-3 py-2">
                <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">子 Agent 汇报结论</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(activeAgent.output || '');
                    setCopiedOutput(true);
                    setTimeout(() => setCopiedOutput(false), 1600);
                  }}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  title="复制结论 Markdown"
                >
                  {copiedOutput ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedOutput ? '已复制' : '复制'}</span>
                </button>
              </div>
              <div className="p-3 text-[12.5px] leading-relaxed text-[var(--text-primary)]">
                <MarkdownContent content={activeAgent.output} />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
