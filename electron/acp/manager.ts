import crypto from 'node:crypto';
import type {
  KiroModelOption,
  PermissionOption,
  PermissionRequest,
  PlanEntry,
  QueuedPrompt,
  SlashCommand,
  Thread,
  ThreadStatus,
  ThreadStreamEvent,
  TimelineItem,
  ToolDiffBlock,
  ToolLocation,
} from '@shared/types';
import { findKiroBinary } from '../kiro/discovery';
import type { AppStore } from '../storage/store';
import { AcpProcessClient } from './client';

interface PendingPermission {
  request: PermissionRequest;
  resolve: (decision: { outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' } }) => void;
}

interface ThreadRuntime {
  client: AcpProcessClient;
  activeAssistantId: string | null;
  running: boolean;
  queue: QueuedPrompt[];
  acpCommands: SlashCommand[];
  models: KiroModelOption[];
}

function safeStringify(val: unknown): string | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'string') return val;
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}

function extractTextFromContent(content: unknown): string {
  if (!content) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map(extractTextFromContent).filter(Boolean).join('\n');
  }
  if (typeof content === 'object') {
    const obj = content as Record<string, unknown>;
    if (typeof obj.text === 'string') return obj.text;
    if (obj.content) return extractTextFromContent(obj.content);
  }
  return '';
}

function extractDiffsFromContent(content: unknown): ToolDiffBlock[] {
  const diffs: ToolDiffBlock[] = [];
  if (!Array.isArray(content)) return diffs;
  for (const item of content) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (obj.type === 'diff' && typeof obj.path === 'string') {
      diffs.push({
        path: obj.path,
        oldText: typeof obj.oldText === 'string' ? obj.oldText : undefined,
        newText: typeof obj.newText === 'string' ? obj.newText : undefined,
      });
    }
  }
  return diffs;
}

export class AcpSessionManager {
  private readonly store: AppStore;
  private readonly emit: (event: ThreadStreamEvent) => void;
  private readonly runtimes = new Map<string, ThreadRuntime>();
  private readonly pendingPermissions = new Map<string, PendingPermission>();

  constructor(store: AppStore, emit: (event: ThreadStreamEvent) => void) {
    this.store = store;
    this.emit = emit;
  }

  getQueue(threadId: string): QueuedPrompt[] {
    return this.runtimes.get(threadId)?.queue || [];
  }

  getAcpCommands(threadId: string): SlashCommand[] {
    return this.runtimes.get(threadId)?.acpCommands || [];
  }

  getModels(threadId: string): KiroModelOption[] {
    return this.runtimes.get(threadId)?.models || [];
  }

  getPendingPermissions(threadId?: string): PermissionRequest[] {
    const list: PermissionRequest[] = [];
    for (const p of this.pendingPermissions.values()) {
      if (!threadId || p.request.threadId === threadId) {
        list.push(p.request);
      }
    }
    return list;
  }

  private setThreadStatus(threadId: string, status: ThreadStatus, lastError?: string): void {
    this.store.updateThread(threadId, { status, lastError });
    this.emit({ threadId, type: 'status', payload: { status, lastError } });
  }

  private emitQueue(threadId: string, queue: QueuedPrompt[]): void {
    this.emit({ threadId, type: 'queue_updated', payload: queue });
  }

  private async ensureRuntime(thread: Thread): Promise<ThreadRuntime> {
    const existing = this.runtimes.get(thread.id);
    if (existing && existing.client.isAlive) {
      return existing;
    }

    const customBin = this.store.getSettings().kiroBinaryPath;
    const binaryPath = findKiroBinary(customBin);
    if (!binaryPath) {
      throw new Error('未找到 kiro-cli 可执行文件，请先安装 Kiro CLI 或在设置中指定其路径。');
    }

    const runtime: ThreadRuntime = {
      client: new AcpProcessClient({
        binaryPath,
        cwd: thread.cwd,
        agentName: thread.agentName || this.store.getSettings().defaultAgent,
        callbacks: {
          onSessionUpdate: (params) => this.handleSessionUpdate(thread.id, params),
          onPermissionRequest: (params) => this.handlePermissionRequest(thread.id, params),
          onStderr: (text) => {
            // Surface critical auth/startup errors to timeline if needed
            if (/not logged in|unauthenticated|expired|please run.*login/i.test(text)) {
              const sysItem: TimelineItem = {
                id: crypto.randomUUID(),
                kind: 'system',
                level: 'warning',
                text: `Kiro CLI 提示：${text.trim()}`,
                createdAt: Date.now(),
              };
              this.store.upsertTimelineItem(thread.id, sysItem);
              this.emit({ threadId: thread.id, type: 'timeline_upsert', payload: sysItem });
            }
          },
          onExit: (code) => {
            const rt = this.runtimes.get(thread.id);
            if (rt && rt.running) {
              rt.running = false;
              this.finalizeActiveAssistant(thread.id);
              this.setThreadStatus(
                thread.id,
                code && code !== 0 ? 'error' : 'idle',
                code && code !== 0 ? `kiro-cli acp 异常退出 (code=${code})` : undefined
              );
            }
          },
        },
      }),
      activeAssistantId: null,
      running: false,
      queue: existing?.queue || [],
      acpCommands: existing?.acpCommands || [],
      models: existing?.models || [],
    };

    this.runtimes.set(thread.id, runtime);
    await runtime.client.start();

    if (runtime.client.sessionId) {
      this.store.updateThread(thread.id, { acpSessionId: runtime.client.sessionId });
    }

    // Parse advertised models if session/new returned them
    const sessionRes = runtime.client.sessionNewResult;
    const modelsObj = sessionRes?.models as
      | { availableModels?: Array<{ modelId?: string; id?: string; name?: string; description?: string }>; currentModelId?: string }
      | undefined;
    if (modelsObj?.availableModels && Array.isArray(modelsObj.availableModels)) {
      runtime.models = modelsObj.availableModels
        .map((m) => ({
          id: m.modelId || m.id || '',
          name: m.name || m.modelId || m.id || '',
          description: m.description,
        }))
        .filter((m) => Boolean(m.id));
      this.emit({
        threadId: thread.id,
        type: 'models_updated',
        payload: { models: runtime.models, currentModelId: modelsObj.currentModelId },
      });
    }

    if (thread.modelId) {
      await runtime.client.setModel(thread.modelId);
    }

    return runtime;
  }

  async sendPrompt(threadId: string, rawText: string): Promise<{ queued: boolean }> {
    const text = rawText.trim();
    if (!text) return { queued: false };
    const thread = this.store.getThread(threadId);
    if (!thread) throw new Error('线程不存在');

    // Auto-title thread on first user message
    const timeline = this.store.getTimeline(threadId);
    if (timeline.filter((i) => i.kind === 'user').length === 0 && (thread.title === '新线程' || thread.title === 'New Thread')) {
      const cleanTitle = text.replace(/\s+/g, ' ').slice(0, 38);
      this.store.updateThread(threadId, { title: cleanTitle });
    }

    const existing = this.runtimes.get(threadId);
    if (existing?.running) {
      const queuedItem: QueuedPrompt = {
        id: crypto.randomUUID(),
        threadId,
        text,
        createdAt: Date.now(),
      };
      existing.queue.push(queuedItem);
      this.emitQueue(threadId, [...existing.queue]);
      return { queued: true };
    }

    void this.executePromptTurn(threadId, text);
    return { queued: false };
  }

  removeQueuedPrompt(threadId: string, promptId: string): void {
    const rt = this.runtimes.get(threadId);
    if (!rt) return;
    rt.queue = rt.queue.filter((q) => q.id !== promptId);
    this.emitQueue(threadId, [...rt.queue]);
  }

  cancelTurn(threadId: string): void {
    const rt = this.runtimes.get(threadId);
    if (!rt) return;
    rt.client.cancel();
    // Cancel any pending permissions for this thread
    for (const [reqId, pending] of this.pendingPermissions.entries()) {
      if (pending.request.threadId === threadId) {
        this.pendingPermissions.delete(reqId);
        pending.resolve({ outcome: { outcome: 'cancelled' } });
        this.emit({ threadId, type: 'permission_resolved', payload: { requestId: reqId } });
      }
    }
  }

  async resetSession(threadId: string): Promise<void> {
    this.cancelTurn(threadId);
    const rt = this.runtimes.get(threadId);
    if (rt) {
      rt.client.dispose();
      rt.queue = [];
      this.runtimes.delete(threadId);
    }
    this.store.clearTimeline(threadId);
    this.setThreadStatus(threadId, 'idle');
  }

  async switchAgent(threadId: string, agentName: string): Promise<void> {
    this.store.updateThread(threadId, { agentName });
    const rt = this.runtimes.get(threadId);
    if (rt) {
      rt.client.dispose();
      this.runtimes.delete(threadId);
    }
  }

  async switchModel(threadId: string, modelId: string): Promise<void> {
    this.store.updateThread(threadId, { modelId });
    const rt = this.runtimes.get(threadId);
    if (rt?.client.isAlive) {
      await rt.client.setModel(modelId);
    }
  }

  resolvePermission(requestId: string, optionId: string | null): void {
    const pending = this.pendingPermissions.get(requestId);
    if (!pending) return;
    this.pendingPermissions.delete(requestId);
    const { threadId } = pending.request;

    if (optionId) {
      pending.resolve({ outcome: { outcome: 'selected', optionId } });
    } else {
      pending.resolve({ outcome: { outcome: 'cancelled' } });
    }

    this.emit({ threadId, type: 'permission_resolved', payload: { requestId } });
    const rt = this.runtimes.get(threadId);
    if (rt?.running) {
      this.setThreadStatus(threadId, 'running');
    }
  }

  disposeThread(threadId: string): void {
    const rt = this.runtimes.get(threadId);
    if (rt) {
      rt.client.dispose();
      this.runtimes.delete(threadId);
    }
  }

  disposeAll(): void {
    for (const [id, rt] of this.runtimes.entries()) {
      rt.client.dispose();
      this.runtimes.delete(id);
    }
  }

  private async executePromptTurn(threadId: string, text: string): Promise<void> {
    const thread = this.store.getThread(threadId);
    if (!thread) return;

    const userItem: TimelineItem = {
      id: crypto.randomUUID(),
      kind: 'user',
      text,
      createdAt: Date.now(),
    };
    this.store.upsertTimelineItem(threadId, userItem);
    this.emit({ threadId, type: 'timeline_upsert', payload: userItem });

    this.setThreadStatus(threadId, 'running');

    let runtime: ThreadRuntime;
    try {
      runtime = await this.ensureRuntime(thread);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const errItem: TimelineItem = {
        id: crypto.randomUUID(),
        kind: 'system',
        level: 'error',
        text: message,
        createdAt: Date.now(),
      };
      this.store.upsertTimelineItem(threadId, errItem);
      this.emit({ threadId, type: 'timeline_upsert', payload: errItem });
      this.setThreadStatus(threadId, 'error', message);
      return;
    }

    runtime.running = true;
    runtime.activeAssistantId = null;

    try {
      await runtime.client.prompt(text);
      this.finalizeActiveAssistant(threadId);
      runtime.running = false;
      this.setThreadStatus(threadId, 'idle');
      this.emit({ threadId, type: 'turn_complete', payload: {} });
    } catch (err) {
      this.finalizeActiveAssistant(threadId);
      runtime.running = false;
      const message = err instanceof Error ? err.message : String(err);
      const errItem: TimelineItem = {
        id: crypto.randomUUID(),
        kind: 'system',
        level: 'error',
        text: `执行失败：${message}`,
        createdAt: Date.now(),
      };
      this.store.upsertTimelineItem(threadId, errItem);
      this.emit({ threadId, type: 'timeline_upsert', payload: errItem });
      this.setThreadStatus(threadId, 'error', message);
    }

    // Drain prompt queue if user queued follow-ups while running
    const latestRt = this.runtimes.get(threadId);
    if (latestRt && !latestRt.running && latestRt.queue.length > 0) {
      const next = latestRt.queue.shift()!;
      this.emitQueue(threadId, [...latestRt.queue]);
      void this.executePromptTurn(threadId, next.text);
    }
  }

  private ensureActiveAssistant(threadId: string): Extract<TimelineItem, { kind: 'assistant' }> {
    const rt = this.runtimes.get(threadId);
    const list = this.store.getTimeline(threadId);
    if (rt?.activeAssistantId) {
      const found = list.find((i) => i.id === rt.activeAssistantId && i.kind === 'assistant');
      if (found && found.kind === 'assistant') {
        return found;
      }
    }
    const now = Date.now();
    const item: Extract<TimelineItem, { kind: 'assistant' }> = {
      id: crypto.randomUUID(),
      kind: 'assistant',
      text: '',
      thinking: '',
      isStreaming: true,
      createdAt: now,
      updatedAt: now,
    };
    if (rt) rt.activeAssistantId = item.id;
    this.store.upsertTimelineItem(threadId, item);
    this.emit({ threadId, type: 'timeline_upsert', payload: item });
    return item;
  }

  private finalizeActiveAssistant(threadId: string): void {
    const rt = this.runtimes.get(threadId);
    if (!rt?.activeAssistantId) return;
    const list = this.store.getTimeline(threadId);
    const found = list.find((i) => i.id === rt.activeAssistantId && i.kind === 'assistant');
    if (found && found.kind === 'assistant') {
      const updated = { ...found, isStreaming: false, updatedAt: Date.now() };
      this.store.upsertTimelineItem(threadId, updated);
      this.emit({ threadId, type: 'timeline_upsert', payload: updated });
    }
    rt.activeAssistantId = null;
  }

  private handleSessionUpdate(threadId: string, params: Record<string, unknown>): void {
    const update = (params.update || params) as Record<string, unknown>;
    const kind = String(update.sessionUpdate || update.type || '');
    const rt = this.runtimes.get(threadId);

    if (kind === 'agent_message_chunk') {
      const chunk = extractTextFromContent(update.content);
      if (!chunk) return;
      const assistant = this.ensureActiveAssistant(threadId);
      assistant.text += chunk;
      assistant.updatedAt = Date.now();
      this.store.upsertTimelineItem(threadId, assistant);
      this.emit({
        threadId,
        type: 'timeline_append_text',
        payload: { id: assistant.id, chunk },
      });
      return;
    }

    if (kind === 'agent_thought_chunk') {
      const chunk = extractTextFromContent(update.content);
      if (!chunk) return;
      const assistant = this.ensureActiveAssistant(threadId);
      assistant.thinking = (assistant.thinking || '') + chunk;
      assistant.updatedAt = Date.now();
      this.store.upsertTimelineItem(threadId, assistant);
      this.emit({
        threadId,
        type: 'timeline_append_thinking',
        payload: { id: assistant.id, chunk },
      });
      return;
    }

    if (kind === 'tool_call' || kind === 'tool_call_update') {
      // Close current streaming assistant bubble before tool card so chronological order stays clean
      if (kind === 'tool_call') {
        this.finalizeActiveAssistant(threadId);
      }
      const toolCallId = String(update.toolCallId || crypto.randomUUID());
      const list = this.store.getTimeline(threadId);
      const existing = list.find(
        (i): i is Extract<TimelineItem, { kind: 'tool_call' }> => i.kind === 'tool_call' && i.toolCallId === toolCallId
      );

      const locations: ToolLocation[] | undefined = Array.isArray(update.locations)
        ? (update.locations as Array<{ path?: string; line?: number }>)
            .filter((l) => typeof l.path === 'string')
            .map((l) => ({ path: l.path!, line: l.line }))
        : existing?.locations;

      const diffs = extractDiffsFromContent(update.content);
      const textOut = extractTextFromContent(update.content);
      const rawOut = safeStringify(update.rawOutput) || (textOut || undefined);
      const rawIn = safeStringify(update.rawInput);
      const rawStatus = String(update.status || existing?.status || 'in_progress');
      const status: 'pending' | 'in_progress' | 'completed' | 'failed' =
        rawStatus === 'completed' || rawStatus === 'failed' || rawStatus === 'pending'
          ? rawStatus
          : 'in_progress';

      const now = Date.now();
      const item: Extract<TimelineItem, { kind: 'tool_call' }> = {
        id: existing?.id || `tc-${toolCallId}`,
        kind: 'tool_call',
        toolCallId,
        title: typeof update.title === 'string' && update.title ? update.title : existing?.title || '工具调用',
        toolKind: typeof update.kind === 'string' ? update.kind : existing?.toolKind,
        status,
        rawInput: rawIn ?? existing?.rawInput,
        rawOutput: rawOut ?? existing?.rawOutput,
        locations,
        diffs: diffs.length > 0 ? diffs : existing?.diffs,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      this.store.upsertTimelineItem(threadId, item);
      this.emit({ threadId, type: 'timeline_upsert', payload: item });
      return;
    }

    if (kind === 'plan') {
      const entriesRaw = Array.isArray(update.entries) ? update.entries : [];
      const entries: PlanEntry[] = entriesRaw.map((e: Record<string, unknown>) => ({
        content: String(e.content || ''),
        priority: typeof e.priority === 'string' ? e.priority : undefined,
        status:
          e.status === 'completed' || e.status === 'in_progress' ? e.status : 'pending',
      }));
      const list = this.store.getTimeline(threadId);
      const lastPlan = [...list].reverse().find((i) => i.kind === 'plan');
      const now = Date.now();
      const item: Extract<TimelineItem, { kind: 'plan' }> = {
        id: lastPlan?.id || crypto.randomUUID(),
        kind: 'plan',
        entries,
        createdAt: lastPlan?.createdAt || now,
        updatedAt: now,
      };
      this.store.upsertTimelineItem(threadId, item);
      this.emit({ threadId, type: 'timeline_upsert', payload: item });
      return;
    }

    if (kind === 'available_commands_update') {
      const cmdsRaw = Array.isArray(update.availableCommands) ? update.availableCommands : [];
      const parsed: SlashCommand[] = cmdsRaw
        .map((c: Record<string, unknown>) => ({
          name: String(c.name || '').replace(/^\//, ''),
          description: String(c.description || 'Kiro CLI 命令'),
          source: 'acp' as const,
          argumentHint:
            c.input && typeof c.input === 'object' && typeof (c.input as Record<string, unknown>).hint === 'string'
              ? String((c.input as Record<string, unknown>).hint)
              : undefined,
        }))
        .filter((c) => Boolean(c.name));
      if (rt) {
        rt.acpCommands = parsed;
      }
      this.emit({ threadId, type: 'available_commands', payload: parsed });
    }
  }

  private async handlePermissionRequest(
    threadId: string,
    params: Record<string, unknown>
  ): Promise<{ outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' } }> {
    const thread = this.store.getThread(threadId);
    const toolCall = (params.toolCall || {}) as Record<string, unknown>;
    const rawOptions = Array.isArray(params.options) ? params.options : [];
    const options: PermissionOption[] = rawOptions.map((o: Record<string, unknown>) => ({
      optionId: String(o.optionId || ''),
      name: String(o.name || o.optionId || '允许'),
      kind: String(o.kind || 'allow_once'),
    }));

    const mode = thread?.permissionMode || 'ask';
    const toolKind = typeof toolCall.kind === 'string' ? toolCall.kind : undefined;

    // Auto-approve logic for full-auto or auto-edit
    const pickAllow = () =>
      options.find((o) => o.kind === 'allow_once') ||
      options.find((o) => o.kind === 'allow_always') ||
      options.find((o) => /allow|approve|yes/i.test(o.kind) || /allow|approve|yes/i.test(o.name));

    if (mode === 'full-auto') {
      const chosen = pickAllow();
      if (chosen) {
        return { outcome: { outcome: 'selected', optionId: chosen.optionId } };
      }
    } else if (mode === 'auto-edit' && (toolKind === 'read' || toolKind === 'edit' || toolKind === 'search')) {
      const chosen = pickAllow();
      if (chosen) {
        return { outcome: { outcome: 'selected', optionId: chosen.optionId } };
      }
    }

    const requestId = crypto.randomUUID();
    const request: PermissionRequest = {
      requestId,
      threadId,
      sessionId: String(params.sessionId || ''),
      toolCallId: typeof toolCall.toolCallId === 'string' ? toolCall.toolCallId : undefined,
      title: typeof toolCall.title === 'string' ? toolCall.title : '请求执行操作',
      description: extractTextFromContent(toolCall.content) || undefined,
      toolKind,
      rawInput: safeStringify(toolCall.rawInput),
      options,
      createdAt: Date.now(),
    };

    this.setThreadStatus(threadId, 'waiting-approval');
    this.emit({ threadId, type: 'permission_request', payload: request });

    return new Promise((resolve) => {
      this.pendingPermissions.set(requestId, { request, resolve });
    });
  }
}
