import type { TimelineItem } from '@shared/types';

export type ToolCallTimelineItem = Extract<TimelineItem, { kind: 'tool_call' }>;

export interface SubAgentViewData {
  /** TimelineItem.id of the parent sub-agent tool_call */
  id: string;
  toolCallId: string;
  /** Unique subtask key (_meta.kiro.agentSubtaskId when available, otherwise toolCallId) */
  subtaskId: string;
  name: string;
  prompt: string;
  explanation?: string;
  contextFiles: string[];
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  steps: ToolCallTimelineItem[];
  thinking?: string;
  liveText?: string;
  output?: string;
  createdAt: number;
  updatedAt: number;
}

export function isSubAgentRootCard(item: ToolCallTimelineItem): boolean {
  return Boolean(
    item.isSubAgent ||
      /^Sub-agent:\s*/i.test(item.title) ||
      item.toolCallId.startsWith('invoke_subagent_')
  );
}

export function isSubAgentToolCall(item: TimelineItem): item is ToolCallTimelineItem {
  return item.kind === 'tool_call' && isSubAgentRootCard(item);
}

/**
 * Returns true for internal child tool calls / plans belonging to a sub-agent,
 * which should be grouped inside the sub-agent view instead of cluttering the main conversation.
 */
export function isHiddenSubAgentChildItem(item: TimelineItem): boolean {
  if (item.kind === 'tool_call') {
    return !isSubAgentRootCard(item) && Boolean(item.agentSubtaskId);
  }
  if (item.kind === 'plan') {
    return Boolean(item.agentSubtaskId);
  }
  return false;
}

function parseSubAgentRawInput(
  rawInput: string | undefined,
  fallbackTitle: string
): { name: string; prompt: string; explanation?: string; contextFiles: string[] } {
  const titleName = fallbackTitle.replace(/^Sub-agent:\s*/i, '').trim();
  const fallbackName = titleName && titleName !== fallbackTitle ? titleName : 'sub-agent';

  if (!rawInput) {
    return { name: fallbackName, prompt: '', contextFiles: [] };
  }

  try {
    const parsed = JSON.parse(rawInput) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      const name = typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : fallbackName;
      const prompt = typeof parsed.prompt === 'string' ? parsed.prompt : '';
      const explanation =
        typeof parsed.explanation === 'string' && parsed.explanation.trim()
          ? parsed.explanation.trim()
          : undefined;
      const contextFiles = Array.isArray(parsed.contextFiles)
        ? parsed.contextFiles.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
        : [];
      return { name, prompt, explanation, contextFiles };
    }
  } catch {
    // rawInput may be plain text in custom adapters
  }

  return { name: fallbackName, prompt: rawInput, contextFiles: [] };
}

function normalizeSubAgentOutput(rawOutput: string | undefined): string | undefined {
  if (!rawOutput) return undefined;
  const trimmed = rawOutput.trim();
  if (!trimmed) return undefined;

  if (trimmed.startsWith('{') || trimmed.startsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (typeof parsed === 'string') return parsed;
      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (typeof obj.output === 'string') return obj.output;
        if (typeof obj.result === 'string') return obj.result;
        if (typeof obj.message === 'string') return obj.message;
        if (typeof obj.text === 'string') return obj.text;
      }
    } catch {
      // Not JSON; render directly as Markdown
    }
  }
  return rawOutput;
}

export function deriveSubAgents(items: TimelineItem[]): SubAgentViewData[] {
  const list: SubAgentViewData[] = [];
  const bySubtaskId = new Map<string, SubAgentViewData>();

  for (const item of items) {
    if (!isSubAgentToolCall(item)) continue;
    const subtaskId = item.agentSubtaskId || item.toolCallId;
    const meta = parseSubAgentRawInput(item.rawInput, item.title);
    const entry: SubAgentViewData = {
      id: item.id,
      toolCallId: item.toolCallId,
      subtaskId,
      name: meta.name,
      prompt: meta.prompt,
      explanation: meta.explanation,
      contextFiles: meta.contextFiles,
      status: item.status,
      steps: [],
      thinking: item.subAgentThinking,
      liveText: item.subAgentText,
      output: normalizeSubAgentOutput(item.rawOutput),
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    };
    list.push(entry);
    bySubtaskId.set(subtaskId, entry);
  }

  for (const item of items) {
    if (item.kind !== 'tool_call' || isSubAgentRootCard(item) || !item.agentSubtaskId) continue;
    let parent = bySubtaskId.get(item.agentSubtaskId);
    if (!parent) {
      // Provisional parent if a child tool_call arrives before the parent card
      parent = {
        id: `provisional-${item.agentSubtaskId}`,
        toolCallId: item.agentSubtaskId,
        subtaskId: item.agentSubtaskId,
        name: 'sub-agent',
        prompt: '',
        contextFiles: [],
        status: 'in_progress',
        steps: [],
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      };
      list.push(parent);
      bySubtaskId.set(item.agentSubtaskId, parent);
    }
    parent.steps.push(item);
    if (item.updatedAt > parent.updatedAt) {
      parent.updatedAt = item.updatedAt;
    }
  }

  return list;
}

export function formatSubAgentDuration(startMs: number, endMs: number): string {
  const diff = Math.max(0, endMs - startMs);
  if (diff < 1000) return '<1s';
  if (diff < 60_000) return `${(diff / 1000).toFixed(1)}s`;
  const mins = Math.floor(diff / 60_000);
  const secs = Math.round((diff % 60_000) / 1000);
  return `${mins}m ${secs}s`;
}
