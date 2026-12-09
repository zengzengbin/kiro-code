import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  AtSign,
  Bot,
  Cpu,
  ListOrdered,
  Shield,
  Slash,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { PermissionMode, SlashCommand } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';

const PERMISSION_LABELS: Record<PermissionMode, string> = {
  ask: '询问审批',
  'auto-edit': '自动编辑',
  'full-auto': '全自动',
};

const SOURCE_BADGE: Record<SlashCommand['source'], { label: string; cls: string }> = {
  skill: { label: '技能', cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400' },
  acp: { label: 'Kiro', cls: 'bg-blue-500/12 text-blue-700 dark:text-blue-400' },
  steering: { label: '规范', cls: 'bg-violet-500/12 text-violet-700 dark:text-violet-400' },
  agent: { label: '智能体', cls: 'bg-amber-500/12 text-amber-700 dark:text-amber-400' },
  builtin: { label: '内置', cls: 'bg-[var(--bg-subtle)] text-[var(--text-muted)]' },
};

const BUILTIN_AGENT_LABELS: Record<string, string> = {
  kiro_default: '默认智能体',
  kiro_planner: '规划智能体',
  kiro_help: '帮助助手',
};

export const Composer: React.FC = () => {
  const {
    threads,
    activeThreadId,
    agents,
    localSlashCommands,
    acpSlashCommands,
    threadModels,
    queues,
    composerDraftInjection,
    consumeComposerInjection,
    sendPrompt,
    cancelTurn,
    removeQueuedPrompt,
    setThreadPermissionMode,
    setThreadAgent,
    setThreadModel,
  } = useAppStore();

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;
  const [text, setText] = useState('');
  const [slashIndex, setSlashIndex] = useState(0);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionFiles, setMentionFiles] = useState<string[]>([]);
  const [mentionIndex, setMentionIndex] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // External draft injection (e.g., clicking a skill pill, @mention from file panel, or diff review comment)
  useEffect(() => {
    if (!composerDraftInjection) return;
    setText((prev) => {
      if (!prev.trim()) return composerDraftInjection;
      if (composerDraftInjection.startsWith('/')) return composerDraftInjection;
      return `${prev}${prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' '}${composerDraftInjection}`;
    });
    consumeComposerInjection();
    setTimeout(() => textareaRef.current?.focus(), 20);
  }, [composerDraftInjection, consumeComposerInjection]);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  // Merge slash commands: ACP-advertised + local Kiro skills + steering + built-in GUI commands
  const allSlashCommands = useMemo(() => {
    const map = new Map<string, SlashCommand>();
    const acpList = activeThread ? acpSlashCommands[activeThread.id] || [] : [];
    for (const c of localSlashCommands) map.set(c.name, c);
    for (const c of acpList) map.set(c.name, c);
    return Array.from(map.values());
  }, [localSlashCommands, acpSlashCommands, activeThread]);

  // Detect leading `/` command popup
  const slashMatch = useMemo(() => {
    const m = text.match(/^\/([^\s]*)$/);
    return m ? m[1] : null;
  }, [text]);

  const filteredSlash = useMemo(() => {
    if (slashMatch === null) return [];
    const q = slashMatch.toLowerCase();
    return allSlashCommands
      .filter((c) => !q || c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q))
      .slice(0, 12);
  }, [slashMatch, allSlashCommands]);

  useEffect(() => {
    setSlashIndex(0);
  }, [slashMatch]);

  // Detect `@file` mention at end of text
  useEffect(() => {
    const m = text.match(/(?:^|\s)@([^\s@]*)$/);
    if (!m || !activeThread) {
      setMentionQuery(null);
      setMentionFiles([]);
      return;
    }
    const q = m[1];
    setMentionQuery(q);
    let cancelled = false;
    void window.kiroApi.searchFiles(activeThread.cwd, q).then((files) => {
      if (!cancelled) {
        setMentionFiles(files.slice(0, 10));
        setMentionIndex(0);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [text, activeThread]);

  if (!activeThread) return null;

  const isRunning = activeThread.status === 'running' || activeThread.status === 'waiting-approval';
  const queue = queues[activeThread.id] || [];
  const models = threadModels[activeThread.id] || [];

  const applySlashCommand = (cmd: SlashCommand) => {
    if (cmd.source === 'builtin') {
      setText('');
      void sendPrompt(activeThread.id, `/${cmd.name}`);
      return;
    }
    setText(`/${cmd.name} `);
    textareaRef.current?.focus();
  };

  const applyMentionFile = (relPath: string) => {
    setText((prev) => prev.replace(/(^|\s)@[^\s@]*$/, `$1@${relPath} `));
    setMentionQuery(null);
    textareaRef.current?.focus();
  };

  const handleSubmit = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setText('');
    void sendPrompt(activeThread.id, trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (slashMatch !== null && filteredSlash.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % filteredSlash.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + filteredSlash.length) % filteredSlash.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        applySlashCommand(filteredSlash[slashIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setText('');
        return;
      }
    }

    if (mentionQuery !== null && mentionFiles.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((i) => (i + 1) % mentionFiles.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex((i) => (i - 1 + mentionFiles.length) % mentionFiles.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        applyMentionFile(mentionFiles[mentionIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionQuery(null);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="shrink-0 px-5 pb-4 pt-1">
      <div className="relative mx-auto max-w-3xl">
        {/* Slash Command / Skill Popover */}
        {slashMatch !== null && filteredSlash.length > 0 && (
          <div className="absolute bottom-full left-0 right-0 z-30 mb-2 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--border-color)] bg-[var(--bg-subtle)]/70 px-3 py-1.5 text-[11px] text-[var(--text-muted)]">
              <span className="flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                <Sparkles className="h-3 w-3" />
                <span>Kiro 技能与斜杠命令</span>
              </span>
              <span>↑↓ 选择 · Tab/Enter 确认</span>
            </div>
            <div className="max-h-64 overflow-y-auto p-1">
              {filteredSlash.map((cmd, idx) => {
                const badge = SOURCE_BADGE[cmd.source];
                const selected = idx === slashIndex;
                return (
                  <button
                    key={`${cmd.source}-${cmd.name}`}
                    type="button"
                    onMouseEnter={() => setSlashIndex(idx)}
                    onClick={() => applySlashCommand(cmd)}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                      selected ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="font-mono font-semibold text-[var(--text-primary)]">
                        /{cmd.name}
                      </span>
                      <span className="truncate text-[11.5px] text-[var(--text-secondary)]">
                        {cmd.description}
                      </span>
                    </div>
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* @File Mention Popover */}
        {mentionQuery !== null && mentionFiles.length > 0 && (
          <div className="absolute bottom-full left-0 right-0 z-30 mb-2 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-xl">
            <div className="border-b border-[var(--border-color)] bg-[var(--bg-subtle)]/70 px-3 py-1.5 text-[11px] text-[var(--text-muted)]">
              引用工作区文件 (@)
            </div>
            <div className="max-h-52 overflow-y-auto p-1">
              {mentionFiles.map((f, idx) => (
                <button
                  key={f}
                  type="button"
                  onMouseEnter={() => setMentionIndex(idx)}
                  onClick={() => applyMentionFile(f)}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-mono text-xs ${
                    idx === mentionIndex
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <AtSign className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                  <span className="truncate">{f}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Codex Prompt Queue Dock */}
        {queue.length > 0 && (
          <div className="mb-2 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)]/80">
            <div className="flex items-center gap-1.5 border-b border-[var(--border-color)] px-3 py-1 text-[11px] font-medium text-[var(--text-secondary)]">
              <ListOrdered className="h-3 w-3" />
              <span>待发送队列 ({queue.length}) · 当前轮次结束后自动执行</span>
            </div>
            <div className="divide-y divide-[var(--border-color)]">
              {queue.map((q, idx) => (
                <div key={q.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="font-mono text-[10.5px] text-[var(--text-muted)]">#{idx + 1}</span>
                    <span className="truncate text-[var(--text-primary)]">{q.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void removeQueuedPrompt(activeThread.id, q.id)}
                    className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-rose-500"
                    title="移出队列"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Main Codex Composer Card */}
        <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-xs transition focus-within:border-[var(--border-strong)]">
          <textarea
            ref={textareaRef}
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isRunning
                ? 'Kiro 正在执行，继续输入可加入发送队列...'
                : '向 Kiro 下达开发指令… 输入 / 调用技能，输入 @ 引用文件'
            }
            className="w-full resize-none bg-transparent px-4 pt-3 pb-2 text-[13.5px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />

          {/* Bottom Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-1">
              {/* Quick / and @ triggers */}
              <button
                type="button"
                onClick={() => {
                  setText('/');
                  textareaRef.current?.focus();
                }}
                title="调用 Kiro 技能或斜杠命令 (/)"
                className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11.5px] text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Slash className="h-3.5 w-3.5" />
                <span>技能</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setText((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@`);
                  textareaRef.current?.focus();
                }}
                title="引用工作区文件 (@)"
                className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11.5px] text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <AtSign className="h-3.5 w-3.5" />
                <span>文件</span>
              </button>

              <div className="mx-0.5 h-3.5 w-px bg-[var(--border-color)]" />

              {/* Agent selector */}
              <label className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
                <Bot className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <select
                  value={activeThread.agentName || 'kiro_default'}
                  onChange={(e) => void setThreadAgent(activeThread.id, e.target.value)}
                  className="cursor-pointer bg-transparent text-[11.5px] font-medium text-[var(--text-primary)] focus:outline-none"
                >
                  {agents.map((a) => (
                    <option key={a.name} value={a.name} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                      {BUILTIN_AGENT_LABELS[a.name] || a.name}
                    </option>
                  ))}
                </select>
              </label>

              {/* Model selector (when ACP exposes available models) */}
              {models.length > 0 && (
                <label className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
                  <Cpu className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <select
                    value={activeThread.modelId || models[0]?.id || ''}
                    onChange={(e) => void setThreadModel(activeThread.id, e.target.value)}
                    className="max-w-[140px] cursor-pointer truncate bg-transparent text-[11.5px] font-medium text-[var(--text-primary)] focus:outline-none"
                  >
                    {models.map((m) => (
                      <option key={m.id} value={m.id} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {/* Permission mode selector */}
              <label className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
                <Shield className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <select
                  value={activeThread.permissionMode}
                  onChange={(e) =>
                    void setThreadPermissionMode(activeThread.id, e.target.value as PermissionMode)
                  }
                  className="cursor-pointer bg-transparent text-[11.5px] font-medium text-[var(--text-primary)] focus:outline-none"
                >
                  {(Object.keys(PERMISSION_LABELS) as PermissionMode[]).map((mode) => (
                    <option key={mode} value={mode} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                      {PERMISSION_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Right Send / Stop Controls */}
            <div className="flex items-center gap-1.5">
              {isRunning && (
                <button
                  type="button"
                  onClick={() => void cancelTurn(activeThread.id)}
                  className="flex h-7 items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 text-xs font-medium text-rose-600 transition hover:bg-rose-500/20 dark:text-rose-400"
                  title="停止当前执行"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>停止</span>
                </button>
              )}

              <button
                type="button"
                disabled={!text.trim()}
                onClick={handleSubmit}
                title={isRunning ? '加入发送队列' : '发送 (Enter)'}
                className="flex h-7 items-center gap-1 rounded-lg bg-[var(--accent-bg)] px-2.5 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35"
              >
                {isRunning ? (
                  <>
                    <ListOrdered className="h-3.5 w-3.5" />
                    <span>排队</span>
                  </>
                ) : (
                  <ArrowUp className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
