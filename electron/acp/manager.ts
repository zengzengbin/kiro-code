import crypto from 'node:crypto';
import fs from 'node:fs';
import type {
  ActiveRunningThreadSummary,
  CompactSessionResult,
  ImageAttachment,
  ImageAttachmentInput,
  KiroModelOption,
  PermissionOption,
  PermissionRequest,
  PlanEntry,
  QueuedPrompt,
  SlashCommand,
  Thread,
  ThreadContextUsage,
  ThreadStatus,
  ThreadStreamEvent,
  TimelineItem,
  ToolDiffBlock,
  ToolLocation,
} from '@shared/types';
import {
  CLAUDE_55_EFFORT_LEVELS,
  findKiroBinary,
  getDefaultClaude55Effort,
  isAllowedClaude55Model,
} from '../kiro/discovery';
import type { AppStore } from '../storage/store';
import { AcpProcessClient, type AcpPromptImage } from './client';
import { parseKiroContextUsageUpdate } from './contextUsage';
import { isCompliantTitle, isMeaningfulForTitle, SessionTitleGenerator } from './titleGenerator';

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
  effortOptions: string[];
  currentEffort?: string;
  contextUsage: ThreadContextUsage | null;
  autoCompacting: boolean;
  lastAutoCompactAt: number;
  lastCompactionCountedAt: number;
  initializingConfig: boolean;
  /** Last time this runtime started or finished a turn; used to reclaim idle kiro-cli processes */
  lastActivityAt: number;
}

/** Idle kiro-cli acp processes are stopped after this; the next message resumes the session via session/load */
const IDLE_RUNTIME_TTL_MS = 20 * 60 * 1000;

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
  private readonly modelMaxWindowMap = new Map<string, number>();
  private readonly titleGenerating = new Set<string>();
  private readonly warmingContextThreads = new Set<string>();
  private readonly titleGenerator: SessionTitleGenerator;

  constructor(store: AppStore, emit: (event: ThreadStreamEvent) => void) {
    this.store = store;
    this.emit = emit;
    this.titleGenerator = new SessionTitleGenerator(() =>
      findKiroBinary(this.store.getSettings().kiroBinaryPath)
    );
    setInterval(() => this.reapIdleRuntimes(), 60 * 1000).unref();
  }

  /** Stop kiro-cli processes of threads idle for a while; state (queue/models/usage) stays and the session resumes on next send. */
  reapIdleRuntimes(now = Date.now(), ttlMs = IDLE_RUNTIME_TTL_MS): string[] {
    const reaped: string[] = [];
    for (const [threadId, rt] of this.runtimes.entries()) {
      if (!rt.client.isAlive || rt.running || rt.autoCompacting || rt.initializingConfig) continue;
      if (rt.queue.length > 0 || this.getPendingPermissions(threadId).length > 0) continue;
      if (now - rt.lastActivityAt < ttlMs) continue;
      rt.client.dispose();
      reaped.push(threadId);
    }
    return reaped;
  }

  registerModelCatalog(models: KiroModelOption[]): void {
    for (const m of models) {
      if (m.id && m.contextWindowTokens && m.contextWindowTokens > 0) {
        this.modelMaxWindowMap.set(m.id, m.contextWindowTokens);
      }
    }
  }

  private resolveModelMaxTokens(threadId: string): number {
    const thread = this.store.getThread(threadId);
    const modelId = thread?.modelId || this.store.getSettings().defaultModel || 'auto';
    const rt = this.runtimes.get(threadId);
    const rtModel = rt?.models.find((m) => m.id === modelId);
    if (rtModel?.contextWindowTokens && rtModel.contextWindowTokens > 0) {
      return rtModel.contextWindowTokens;
    }
    return this.modelMaxWindowMap.get(modelId) || 1_000_000;
  }

  private resolveEffectiveLimit(threadId: string, modelMax: number): number {
    const thread = this.store.getThread(threadId);
    const custom = thread?.contextLimitTokens ?? this.store.getSettings().defaultContextLimitTokens;
    if (custom && custom > 0) {
      return Math.max(32_000, Math.min(custom, modelMax));
    }
    return modelMax;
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

  isCompacting(threadId: string): boolean {
    return Boolean(this.runtimes.get(threadId)?.autoCompacting);
  }

  getContextUsage(threadId: string): ThreadContextUsage | null {
    const live = this.runtimes.get(threadId)?.contextUsage;
    if (live) return live;
    const thread = this.store.getThread(threadId);
    if (thread?.contextUsage) return thread.contextUsage;
    if (thread?.acpSessionId && !this.warmingContextThreads.has(threadId)) {
      void this.warmContextUsageFromSession(threadId);
    }
    return null;
  }

  private async warmContextUsageFromSession(threadId: string): Promise<void> {
    if (this.warmingContextThreads.has(threadId)) return;
    const thread = this.store.getThread(threadId);
    if (!thread?.acpSessionId) return;
    this.warmingContextThreads.add(threadId);
    try {
      const rt = await this.ensureRuntime(thread);
      if (rt.contextUsage) {
        this.store.saveThreadContextUsage(threadId, rt.contextUsage);
        this.emit({ threadId, type: 'context_usage', payload: rt.contextUsage });
      }
    } catch {
      // Best-effort background backfill for pre-existing threads
    } finally {
      this.warmingContextThreads.delete(threadId);
    }
  }

  getEffortState(threadId: string): { effortOptions: string[]; currentEffort?: string } {
    const rt = this.runtimes.get(threadId);
    return {
      effortOptions: rt?.effortOptions || [],
      currentEffort: rt?.currentEffort,
    };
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
        resumeSessionId: (this.store.getThread(thread.id) || thread).acpSessionId,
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
            if (rt && (rt.running || rt.autoCompacting)) {
              const wasRunning = rt.running;
              rt.running = false;
              rt.autoCompacting = false;
              if (wasRunning) {
                this.finalizeActiveAssistant(thread.id);
              }
              if (code && code !== 0) {
                const sysItem: TimelineItem = {
                  id: crypto.randomUUID(),
                  kind: 'system',
                  level: 'error',
                  text: wasRunning
                    ? `kiro-cli acp 异常退出（code=${code}），本轮已中断；直接再次发送即可自动重连。`
                    : `kiro-cli acp 在压缩上下文时异常退出（code=${code}），请重新发送消息以自动重连。`,
                  createdAt: Date.now(),
                };
                this.store.upsertTimelineItem(thread.id, sysItem);
                this.emit({ threadId: thread.id, type: 'timeline_upsert', payload: sysItem });
              }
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
      effortOptions: existing?.effortOptions || [],
      currentEffort: existing?.currentEffort,
      contextUsage: existing?.contextUsage || thread.contextUsage || null,
      autoCompacting: false,
      lastAutoCompactAt: 0,
      lastCompactionCountedAt: existing?.lastCompactionCountedAt || 0,
      initializingConfig: true,
      lastActivityAt: Date.now(),
    };

    this.runtimes.set(thread.id, runtime);
    try {
      await runtime.client.start();

      if (runtime.client.sessionId) {
        this.store.updateThread(thread.id, { acpSessionId: runtime.client.sessionId });
      }
      if (runtime.contextUsage) {
        this.store.saveThreadContextUsage(thread.id, runtime.contextUsage);
        this.emit({ threadId: thread.id, type: 'context_usage', payload: runtime.contextUsage });
      }

      // Parse advertised models from session/new (skip effort until desired model is selected)
      const sessionRes = runtime.client.sessionNewResult;
      if (Array.isArray(sessionRes?.configOptions)) {
        this.applyConfigOptions(
          thread.id,
          runtime,
          sessionRes.configOptions as Array<Record<string, unknown>>,
          { skipEffort: true }
        );
      }
      const modelsObj = sessionRes?.models as
        | { availableModels?: Array<{ modelId?: string; id?: string; name?: string; description?: string }>; currentModelId?: string }
        | undefined;
      if (modelsObj?.availableModels && Array.isArray(modelsObj.availableModels)) {
        runtime.models = modelsObj.availableModels
          .map((m) => {
            const id = m.modelId || m.id || '';
            return {
              id,
              name: m.name || m.modelId || m.id || '',
              description: m.description,
              effortLevels: CLAUDE_55_EFFORT_LEVELS,
              defaultEffortLevel: getDefaultClaude55Effort(id),
            };
          })
          .filter((m) => Boolean(m.id) && isAllowedClaude55Model(m.id));
        this.emit({
          threadId: thread.id,
          type: 'models_updated',
          payload: { models: runtime.models, currentModelId: modelsObj.currentModelId },
        });
      }

      const latestThread = this.store.getThread(thread.id) || thread;
      const desiredModel =
        latestThread.modelId && isAllowedClaude55Model(latestThread.modelId)
          ? latestThread.modelId
          : this.store.getSettings().defaultModel || 'claude-sonnet-5.5';
      const desiredEffort = latestThread.effortLevel;

      let finalConfigOptions: Array<Record<string, unknown>> | null = null;
      if (desiredModel) {
        const res = await runtime.client.setModel(desiredModel);
        if (res && Array.isArray(res.configOptions)) {
          finalConfigOptions = res.configOptions as Array<Record<string, unknown>>;
        }
      }
      if (desiredEffort) {
        const effRes = await runtime.client.setEffortLevel(desiredEffort);
        if (effRes && Array.isArray(effRes.configOptions)) {
          finalConfigOptions = effRes.configOptions as Array<Record<string, unknown>>;
        }
      }
      runtime.initializingConfig = false;
      if (finalConfigOptions) {
        this.applyConfigOptions(thread.id, runtime, finalConfigOptions);
      }
    } catch (err) {
      runtime.initializingConfig = false;
      throw err;
    }

    return runtime;
  }

  async sendPrompt(
    threadId: string,
    rawText: string,
    imageInputs?: ImageAttachmentInput[]
  ): Promise<{ queued: boolean }> {
    const text = rawText.trim();
    const thread = this.store.getThread(threadId);
    if (!thread) throw new Error('会话不存在');

    const savedImages =
      imageInputs && imageInputs.length > 0 ? this.store.saveThreadAttachments(threadId, imageInputs) : [];
    if (!text && savedImages.length === 0) return { queued: false };

    // Immediate short placeholder on first message so sidebar isn't blank while background auto-title runs
    const isDefaultTitle =
      thread.title === '新会话' || thread.title === '新线程' || thread.title === 'New Thread';
    const timeline = this.store.getTimeline(threadId);
    if (timeline.filter((i) => i.kind === 'user').length === 0 && isDefaultTitle && !thread.titleLocked) {
      const placeholder = text
        ? text.replace(/\s+/g, ' ').slice(0, 24)
        : (savedImages.length > 1 ? `图片分析 (${savedImages.length}张)` : savedImages[0]?.name || '图片分析').slice(0, 24);
      this.store.updateThread(threadId, { title: placeholder });
      this.emit({ threadId, type: 'title_updated', payload: { title: placeholder, autoTitled: false } });
    }

    // Trigger background semantic auto-naming (agy-title style, isolated 0.05x/0.06x model, effort=low)
    if (text) {
      this.maybeScheduleAutoTitle(threadId, text);
    }

    const existing = this.runtimes.get(threadId);
    if (existing?.running || existing?.autoCompacting) {
      const queuedItem: QueuedPrompt = {
        id: crypto.randomUUID(),
        threadId,
        text,
        ...(savedImages.length > 0 ? { images: savedImages } : {}),
        createdAt: Date.now(),
      };
      existing.queue.push(queuedItem);
      this.emitQueue(threadId, [...existing.queue]);
      return { queued: true };
    }

    void this.executePromptTurn(threadId, text, savedImages);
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
    // /clear must start a brand-new ACP session, not resume the old one
    const current = this.store.getThread(threadId);
    const shouldResetTitle = Boolean(current && !current.titleLocked);
    this.store.updateThread(threadId, {
      acpSessionId: undefined,
      compactionCount: 0,
      contextUsage: undefined,
      lastTurnCredits: undefined,
      lastTurnElapsedMs: undefined,
      ...(shouldResetTitle ? { title: '新会话', autoTitled: false } : {}),
    });
    this.store.clearTimeline(threadId);
    this.setThreadStatus(threadId, 'idle');
    this.emit({ threadId, type: 'compaction_updated', payload: { compactionCount: 0 } });
    if (shouldResetTitle) {
      this.emit({ threadId, type: 'title_updated', payload: { title: '新会话', autoTitled: false } });
    }
  }

  async switchAgent(threadId: string, agentName: string): Promise<void> {
    this.store.updateThread(threadId, { agentName, acpSessionId: undefined, compactionCount: 0, contextUsage: undefined });
    this.emit({ threadId, type: 'compaction_updated', payload: { compactionCount: 0 } });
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
      const savedEffort = this.store.getThread(threadId)?.effortLevel;
      const res = await rt.client.setModel(modelId);
      let configOptions =
        res && Array.isArray(res.configOptions)
          ? (res.configOptions as Array<Record<string, unknown>>)
          : null;
      if (savedEffort) {
        const effRes = await rt.client.setEffortLevel(savedEffort);
        if (effRes && Array.isArray(effRes.configOptions)) {
          configOptions = effRes.configOptions as Array<Record<string, unknown>>;
        }
      }
      if (configOptions) {
        this.applyConfigOptions(threadId, rt, configOptions);
      }
    }
  }

  async switchEffort(threadId: string, effortLevel: string): Promise<void> {
    this.store.updateThread(threadId, { effortLevel });
    const rt = this.runtimes.get(threadId);
    if (rt) {
      rt.currentEffort = effortLevel;
      if (rt.effortOptions.length === 0) {
        rt.effortOptions = [...CLAUDE_55_EFFORT_LEVELS];
      }
      if (rt.client.isAlive) {
        const res = await rt.client.setEffortLevel(effortLevel);
        if (res && Array.isArray(res.configOptions)) {
          this.applyConfigOptions(threadId, rt, res.configOptions as Array<Record<string, unknown>>);
          return;
        }
      }
      this.emit({
        threadId,
        type: 'effort_updated',
        payload: { effortOptions: rt.effortOptions, currentEffort: effortLevel },
      });
    }
  }

  private recordCompaction(threadId: string, rt?: ThreadRuntime): number {
    const now = Date.now();
    const current = this.store.getThread(threadId)?.compactionCount || 0;
    if (rt && now - rt.lastCompactionCountedAt < 3000) {
      return current;
    }
    if (rt) {
      rt.lastCompactionCountedAt = now;
    }
    const nextCount = current + 1;
    this.store.updateThread(threadId, { compactionCount: nextCount });
    if (rt?.contextUsage) {
      rt.contextUsage = { ...rt.contextUsage, compactionCount: nextCount, updatedAt: now };
      this.store.saveThreadContextUsage(threadId, rt.contextUsage);
      this.emit({ threadId, type: 'context_usage', payload: rt.contextUsage });
    }
    this.emit({ threadId, type: 'compaction_updated', payload: { compactionCount: nextCount } });
    return nextCount;
  }

  private drainPromptQueue(threadId: string, rt: ThreadRuntime): void {
    if (this.runtimes.get(threadId) !== rt) return;
    if (rt.running || rt.autoCompacting || !rt.client.isAlive || rt.queue.length === 0) return;
    const next = rt.queue.shift()!;
    this.emitQueue(threadId, [...rt.queue]);
    void this.executePromptTurn(threadId, next.text, next.images);
  }

  async compactSession(threadId: string): Promise<CompactSessionResult> {
    const rt = this.runtimes.get(threadId);
    if (!rt?.client.isAlive) {
      return { ok: false, reason: 'not_started' };
    }
    if (rt.autoCompacting) {
      return { ok: false, reason: 'already_compacting' };
    }
    if (rt.running || this.getPendingPermissions(threadId).length > 0) {
      return { ok: false, reason: 'busy' };
    }

    rt.autoCompacting = true;
    this.setThreadStatus(threadId, 'compacting');
    try {
      const ok = await rt.client.compactSession();
      if (!ok || this.runtimes.get(threadId) !== rt) {
        return { ok: false, reason: 'failed' };
      }
      rt.lastAutoCompactAt = Date.now();
      const count = this.recordCompaction(threadId, rt);
      const notice: TimelineItem = {
        id: crypto.randomUUID(),
        kind: 'system',
        level: 'info',
        text: `已完成上下文压缩（累计第 ${count} 次）。`,
        createdAt: Date.now(),
      };
      this.store.upsertTimelineItem(threadId, notice);
      this.emit({ threadId, type: 'timeline_upsert', payload: notice });
      return { ok: true, compactionCount: count };
    } finally {
      rt.autoCompacting = false;
      if (this.runtimes.get(threadId) === rt && !rt.running) {
        const currentStatus = this.store.getThread(threadId)?.status;
        if (currentStatus === 'compacting') {
          this.setThreadStatus(threadId, 'idle');
        }
        this.drainPromptQueue(threadId, rt);
      }
    }
  }

  private maybeScheduleAutoTitle(threadId: string, latestUserText: string): void {
    const thread = this.store.getThread(threadId);
    if (!thread) return;
    if (thread.titleLocked) return;
    if (thread.autoTitled && isCompliantTitle(thread.title)) return;
    if (this.titleGenerating.has(threadId)) return;
    if (!isMeaningfulForTitle(latestUserText)) return;

    void this.generateAutoTitle(threadId, latestUserText, false);
  }

  async generateAutoTitle(
    threadId: string,
    seedText?: string,
    force = false
  ): Promise<{ title?: string; modelId?: string }> {
    const thread = this.store.getThread(threadId);
    if (!thread) return {};
    if (!force && thread.titleLocked) return {};
    if (this.titleGenerating.has(threadId)) return {};

    const userMessages = this.store
      .getTimeline(threadId)
      .filter((i): i is Extract<TimelineItem, { kind: 'user' }> => i.kind === 'user')
      .map((i) => i.text);

    const contextSource = [
      ...(seedText && !userMessages.includes(seedText) ? [...userMessages.slice(-2), seedText] : userMessages.slice(-3)),
    ]
      .join('\n')
      .trim();

    if (!contextSource) return {};

    this.titleGenerating.add(threadId);
    try {
      const generated = await this.titleGenerator.generate(contextSource);
      if (!generated?.title) return {};

      // Re-check lock (and ensure session wasn't cleared) while generator was running
      const latest = this.store.getThread(threadId);
      if (!latest || (!force && latest.titleLocked)) return {};
      if (!force && this.store.getTimeline(threadId).filter((i) => i.kind === 'user').length === 0) return {};

      this.store.updateThread(threadId, {
        title: generated.title,
        autoTitled: true,
        ...(force ? { titleLocked: false } : {}),
      });

      if (generated.credits > 0) {
        this.store.recordCreditUsage({
          id: crypto.randomUUID(),
          threadId,
          threadTitle: generated.title,
          modelId: `${generated.modelId} (自动命名)`,
          credits: Number(generated.credits.toFixed(5)),
          timestamp: Date.now(),
        });
        this.emit({
          threadId,
          type: 'credit_usage',
          payload: {
            turnCredits: generated.credits,
            threadCredits: this.store.getThread(threadId)?.creditsUsed || generated.credits,
            usageSummary: this.store.getUsageSummary(),
          },
        });
      }

      this.emit({
        threadId,
        type: 'title_updated',
        payload: { title: generated.title, autoTitled: true, modelId: generated.modelId },
      });

      return { title: generated.title, modelId: generated.modelId };
    } finally {
      this.titleGenerating.delete(threadId);
    }
  }

  setThreadContextLimit(threadId: string, limitTokens: number | null): Thread | undefined {
    const modelMax = this.resolveModelMaxTokens(threadId);
    const normalized =
      limitTokens && limitTokens > 0 ? Math.max(32_000, Math.min(Math.round(limitTokens), modelMax)) : undefined;
    const updated = this.store.updateThread(threadId, { contextLimitTokens: normalized });
    const rt = this.runtimes.get(threadId);
    const baseUsage = rt?.contextUsage || updated?.contextUsage;
    if (baseUsage) {
      const effectiveLimit = this.resolveEffectiveLimit(threadId, modelMax);
      const usedTokens =
        baseUsage.usagePercentage > 0
          ? Math.round((baseUsage.usagePercentage / 100) * modelMax)
          : baseUsage.totalTokens;
      const effectivePct = effectiveLimit > 0 ? Number(((usedTokens / effectiveLimit) * 100).toFixed(2)) : 0;
      const nextUsage: ThreadContextUsage = {
        ...baseUsage,
        totalTokens: usedTokens,
        modelMaxTokens: modelMax,
        effectiveLimitTokens: effectiveLimit,
        effectivePercentage: effectivePct,
        autoCompactThreshold: this.store.getSettings().autoCompactThresholdPercent || 95,
        compactionCount: updated?.compactionCount || 0,
        updatedAt: Date.now(),
      };
      if (rt) {
        rt.contextUsage = nextUsage;
      }
      this.store.saveThreadContextUsage(threadId, nextUsage);
      this.emit({ threadId, type: 'context_usage', payload: nextUsage });
      if (rt) {
        void this.maybeAutoCompact(threadId, rt);
      }
    }
    return updated;
  }

  private async maybeAutoCompact(threadId: string, rt: ThreadRuntime): Promise<void> {
    if (!rt.client.isAlive || rt.running || rt.autoCompacting || !rt.contextUsage) return;
    const threshold = this.store.getSettings().autoCompactThresholdPercent || 95;
    if (threshold <= 0) return;
    if (rt.contextUsage.effectivePercentage < threshold) return;
    if (Date.now() - rt.lastAutoCompactAt < 60_000) return;

    rt.autoCompacting = true;
    rt.lastAutoCompactAt = Date.now();
    this.setThreadStatus(threadId, 'compacting');
    try {
      const ok = await rt.client.compactSession();
      if (ok && this.runtimes.get(threadId) === rt) {
        const count = this.recordCompaction(threadId, rt);
        const usedK = Math.round(rt.contextUsage.totalTokens / 1000);
        const limitK = Math.round(rt.contextUsage.effectiveLimitTokens / 1000);
        const notice: TimelineItem = {
          id: crypto.randomUUID(),
          kind: 'system',
          level: 'info',
          text: `上下文已达 ${rt.contextUsage.effectivePercentage.toFixed(1)}%（${usedK}K / ${limitK}K），达到 ${threshold}% 阈值，已自动触发 Kiro 上下文压缩（累计第 ${count} 次）。`,
          createdAt: Date.now(),
        };
        this.store.upsertTimelineItem(threadId, notice);
        this.emit({ threadId, type: 'timeline_upsert', payload: notice });
      }
    } finally {
      rt.autoCompacting = false;
      if (this.runtimes.get(threadId) === rt && !rt.running) {
        const currentStatus = this.store.getThread(threadId)?.status;
        if (currentStatus === 'compacting') {
          this.setThreadStatus(threadId, 'idle');
        }
        this.drainPromptQueue(threadId, rt);
      }
    }
  }

  private applyConfigOptions(
    threadId: string,
    rt: ThreadRuntime,
    configOptions: Array<Record<string, unknown>>,
    options?: { skipEffort?: boolean }
  ): void {
    const modelOpt = configOptions.find((c) => c.id === 'model' || c.category === 'model');
    if (modelOpt && Array.isArray(modelOpt.options)) {
      const parsedModels: KiroModelOption[] = (modelOpt.options as Array<Record<string, unknown>>)
        .map((opt) => {
          const id = String(opt.value || '');
          const meta = ((opt._meta as Record<string, unknown> | undefined)?.kiro || {}) as Record<string, unknown>;
          const parsed: KiroModelOption = {
            id,
            name: String(opt.name || opt.value || ''),
            effortLevels:
              Array.isArray(meta.effortLevels) && meta.effortLevels.length > 0
                ? meta.effortLevels.map(String)
                : CLAUDE_55_EFFORT_LEVELS,
            defaultEffortLevel:
              typeof meta.defaultEffortLevel === 'string'
                ? meta.defaultEffortLevel
                : getDefaultClaude55Effort(id),
          };
          if (typeof opt.description === 'string') parsed.description = opt.description;
          if (typeof meta.rateMultiplier === 'number') parsed.rateMultiplier = meta.rateMultiplier;
          if (typeof meta.rateUnit === 'string') parsed.rateUnit = meta.rateUnit;
          return parsed;
        })
        .filter((m) => Boolean(m.id) && isAllowedClaude55Model(m.id));
      if (parsedModels.length > 0) {
        rt.models = parsedModels;
        const rawCurrent = typeof modelOpt.currentValue === 'string' ? modelOpt.currentValue : undefined;
        const currentModelId =
          !rt.initializingConfig && rawCurrent && isAllowedClaude55Model(rawCurrent) ? rawCurrent : undefined;
        this.emit({
          threadId,
          type: 'models_updated',
          payload: { models: parsedModels, currentModelId },
        });
      }
    }

    if (options?.skipEffort || rt.initializingConfig) {
      return;
    }

    const effortOpt = configOptions.find((c) => c.id === 'effortLevel' || c.category === 'thought_level');
    if (effortOpt && Array.isArray(effortOpt.options)) {
      const levels = (effortOpt.options as Array<Record<string, unknown>>)
        .map((o) => String(o.value || ''))
        .filter(Boolean);
      const currentEffort = typeof effortOpt.currentValue === 'string' ? effortOpt.currentValue : undefined;
      rt.effortOptions = levels;
      rt.currentEffort = currentEffort;
      this.emit({
        threadId,
        type: 'effort_updated',
        payload: { effortOptions: levels, currentEffort },
      });
    } else if (modelOpt) {
      // Ignore transient config updates when Kiro CLI is still on 'auto' before switching to Claude 5.5
      const rawCurrent = typeof modelOpt.currentValue === 'string' ? modelOpt.currentValue : '';
      if (rawCurrent && isAllowedClaude55Model(rawCurrent)) {
        rt.effortOptions = [...CLAUDE_55_EFFORT_LEVELS];
        this.emit({
          threadId,
          type: 'effort_updated',
          payload: { effortOptions: rt.effortOptions, currentEffort: rt.currentEffort },
        });
      }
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

  getActiveRunningThreads(): ActiveRunningThreadSummary[] {
    const active: ActiveRunningThreadSummary[] = [];
    for (const [threadId, rt] of this.runtimes.entries()) {
      const hasPendingPerm = this.getPendingPermissions(threadId).length > 0;
      const isBusy = rt.running || rt.autoCompacting || hasPendingPerm || rt.queue.length > 0;
      if (!isBusy) continue;
      const thread = this.store.getThread(threadId);
      const status: ActiveRunningThreadSummary['status'] = hasPendingPerm
        ? 'waiting-approval'
        : rt.autoCompacting && !rt.running
          ? 'compacting'
          : 'running';
      active.push({
        threadId,
        title: thread?.title || '未命名会话',
        status,
        queuedCount: rt.queue.length,
      });
    }
    return active;
  }

  disposeAll(): void {
    for (const [id, rt] of this.runtimes.entries()) {
      rt.client.dispose();
      this.runtimes.delete(id);
    }
  }

  private async executePromptTurn(threadId: string, text: string, images?: ImageAttachment[]): Promise<void> {
    const thread = this.store.getThread(threadId);
    if (!thread) return;

    const userItem: TimelineItem = {
      id: crypto.randomUUID(),
      kind: 'user',
      text,
      ...(images && images.length > 0 ? { images } : {}),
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
    runtime.lastActivityAt = Date.now();

    try {
      const imagePayloads: AcpPromptImage[] = [];
      if (images && images.length > 0) {
        for (const img of images) {
          try {
            if (fs.existsSync(img.filePath)) {
              const dataBase64 = fs.readFileSync(img.filePath).toString('base64');
              imagePayloads.push({
                dataBase64,
                mimeType: img.mimeType,
                filePath: img.filePath,
                name: img.name,
              });
            }
          } catch {
            // Skip unreadable image file gracefully
          }
        }
      }
      await runtime.client.prompt(text, imagePayloads.length > 0 ? imagePayloads : undefined);
      this.finalizeActiveAssistant(threadId);
      runtime.running = false;
      runtime.lastActivityAt = Date.now();
      this.setThreadStatus(threadId, 'idle');
      this.emit({ threadId, type: 'turn_complete', payload: {} });
      await this.maybeAutoCompact(threadId, runtime);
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
    if (latestRt) {
      this.drainPromptQueue(threadId, latestRt);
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
      const now = Date.now();
      const thinkingDurationMs =
        found.thinkingDurationMs ??
        (found.thinkingStartedAt ? Math.max(100, now - found.thinkingStartedAt) : undefined);
      const updated = {
        ...found,
        isStreaming: false,
        ...(thinkingDurationMs !== undefined ? { thinkingDurationMs } : {}),
        updatedAt: now,
      };
      this.store.upsertTimelineItem(threadId, updated);
      this.emit({ threadId, type: 'timeline_upsert', payload: updated });
    }
    rt.activeAssistantId = null;
  }

  private appendToSubAgentStream(
    threadId: string,
    agentSubtaskId: string,
    field: 'subAgentText' | 'subAgentThinking',
    chunk: string
  ): boolean {
    const list = this.store.getTimeline(threadId);
    const parent = list.find(
      (i): i is Extract<TimelineItem, { kind: 'tool_call' }> =>
        i.kind === 'tool_call' && Boolean(i.isSubAgent) && i.agentSubtaskId === agentSubtaskId
    );
    if (!parent) return false;
    const updated: Extract<TimelineItem, { kind: 'tool_call' }> = {
      ...parent,
      [field]: `${parent[field] || ''}${chunk}`,
      updatedAt: Date.now(),
    };
    this.store.upsertTimelineItem(threadId, updated);
    this.emit({ threadId, type: 'timeline_upsert', payload: updated });
    return true;
  }

  private handleSessionUpdate(threadId: string, params: Record<string, unknown>): void {
    const update = (params.update || params) as Record<string, unknown>;
    const kind = String(update.sessionUpdate || update.type || '');
    const rt = this.runtimes.get(threadId);
    const updateKiroMeta = ((update._meta as Record<string, unknown> | undefined)?.kiro || {}) as Record<
      string,
      unknown
    >;
    const agentSubtaskId =
      typeof updateKiroMeta.agentSubtaskId === 'string' && updateKiroMeta.agentSubtaskId
        ? updateKiroMeta.agentSubtaskId
        : undefined;

    if (kind === 'agent_message_chunk') {
      const chunk = extractTextFromContent(update.content);
      if (!chunk) return;
      if (agentSubtaskId) {
        this.appendToSubAgentStream(threadId, agentSubtaskId, 'subAgentText', chunk);
        return;
      }
      const assistant = this.ensureActiveAssistant(threadId);
      const now = Date.now();
      if (assistant.thinkingStartedAt && assistant.thinkingDurationMs === undefined) {
        assistant.thinkingDurationMs = Math.max(100, now - assistant.thinkingStartedAt);
      }
      assistant.text += chunk;
      assistant.updatedAt = now;
      this.store.upsertTimelineItem(threadId, assistant);
      this.emit({
        threadId,
        type: 'timeline_append_text',
        payload: {
          id: assistant.id,
          chunk,
          thinkingDurationMs: assistant.thinkingDurationMs,
        },
      });
      return;
    }

    if (kind === 'agent_thought_chunk') {
      const chunk = extractTextFromContent(update.content);
      if (!chunk) return;
      if (agentSubtaskId) {
        this.appendToSubAgentStream(threadId, agentSubtaskId, 'subAgentThinking', chunk);
        return;
      }
      const assistant = this.ensureActiveAssistant(threadId);
      const now = Date.now();
      if (!assistant.thinkingStartedAt) {
        assistant.thinkingStartedAt = now;
      }
      assistant.thinking = (assistant.thinking || '') + chunk;
      assistant.updatedAt = now;
      this.store.upsertTimelineItem(threadId, assistant);
      this.emit({
        threadId,
        type: 'timeline_append_thinking',
        payload: {
          id: assistant.id,
          chunk,
          thinkingStartedAt: assistant.thinkingStartedAt,
        },
      });
      return;
    }

    if (kind === 'tool_call' || kind === 'tool_call_update') {
      const toolCallId = String(update.toolCallId || crypto.randomUUID());
      const list = this.store.getTimeline(threadId);
      const existing = list.find(
        (i): i is Extract<TimelineItem, { kind: 'tool_call' }> => i.kind === 'tool_call' && i.toolCallId === toolCallId
      );
      const title =
        typeof update.title === 'string' && update.title ? update.title : existing?.title || '工具调用';
      const isSubAgent = Boolean(
        existing?.isSubAgent ||
          updateKiroMeta.kind === 'agent-subtask' ||
          /^Sub-agent:\s*/i.test(title) ||
          toolCallId.startsWith('invoke_subagent_')
      );
      // Close current streaming main assistant bubble only for top-level tool cards (including sub-agent root card)
      if (kind === 'tool_call' && (!agentSubtaskId || isSubAgent)) {
        this.finalizeActiveAssistant(threadId);
      }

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

      const resolvedSubtaskId = agentSubtaskId ?? existing?.agentSubtaskId;
      const now = Date.now();
      const item: Extract<TimelineItem, { kind: 'tool_call' }> = {
        id: existing?.id || `tc-${toolCallId}`,
        kind: 'tool_call',
        toolCallId,
        title,
        toolKind: typeof update.kind === 'string' ? update.kind : existing?.toolKind,
        status,
        rawInput: rawIn ?? existing?.rawInput,
        rawOutput: rawOut ?? existing?.rawOutput,
        locations,
        diffs: diffs.length > 0 ? diffs : existing?.diffs,
        ...(isSubAgent ? { isSubAgent: true } : {}),
        ...(resolvedSubtaskId ? { agentSubtaskId: resolvedSubtaskId } : {}),
        ...(existing?.subAgentThinking ? { subAgentThinking: existing.subAgentThinking } : {}),
        ...(existing?.subAgentText ? { subAgentText: existing.subAgentText } : {}),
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
      const lastPlan = [...list]
        .reverse()
        .find((i): i is Extract<TimelineItem, { kind: 'plan' }> => i.kind === 'plan' && i.agentSubtaskId === agentSubtaskId);
      const now = Date.now();
      const item: Extract<TimelineItem, { kind: 'plan' }> = {
        id: lastPlan?.id || crypto.randomUUID(),
        kind: 'plan',
        entries,
        ...(agentSubtaskId ? { agentSubtaskId } : {}),
        createdAt: lastPlan?.createdAt || now,
        updatedAt: now,
      };
      this.store.upsertTimelineItem(threadId, item);
      this.emit({ threadId, type: 'timeline_upsert', payload: item });
      return;
    }

    if (kind === 'config_option_update') {
      if (rt && Array.isArray(update.configOptions)) {
        this.applyConfigOptions(threadId, rt, update.configOptions as Array<Record<string, unknown>>);
      }
      return;
    }

    if (kind === 'session_info_update') {
      const kiroMeta = ((update._meta as Record<string, unknown> | undefined)?.kiro || {}) as Record<string, unknown>;
      const metaKind = String(kiroMeta.kind || '');

      if (metaKind === 'context_usage' || kiroMeta.contextUsage) {
        const thread = this.store.getThread(threadId);
        const prev = rt?.contextUsage || thread?.contextUsage;
        const modelMax = this.resolveModelMaxTokens(threadId);
        const effectiveLimit = this.resolveEffectiveLimit(threadId, modelMax);
        const autoCompactThreshold = this.store.getSettings().autoCompactThresholdPercent || 95;

        const nextUsage = parseKiroContextUsageUpdate({
          kiroMeta,
          prev,
          modelMaxTokens: modelMax,
          effectiveLimitTokens: effectiveLimit,
          autoCompactThreshold,
          compactionCount: thread?.compactionCount || 0,
        });

        if (rt) {
          rt.contextUsage = nextUsage;
          if (rt.client.isReplayingHistory) {
            return;
          }
          if (!rt.running) {
            void this.maybeAutoCompact(threadId, rt);
          }
        }
        this.store.saveThreadContextUsage(threadId, nextUsage);
        this.emit({ threadId, type: 'context_usage', payload: nextUsage });
        return;
      }

      // Track Kiro CLI native automatic context summarization / compaction completion
      const compactionObj = (kiroMeta.compaction || kiroMeta.summarization) as Record<string, unknown> | undefined;
      const compactionStatus = String(compactionObj?.status || kiroMeta.compactionStatus || kiroMeta.status || '');
      if (
        (/compaction|summariz/i.test(metaKind) || Boolean(compactionObj)) &&
        (compactionStatus === 'completed' || compactionStatus === 'summarized' || metaKind === 'compaction_completed')
      ) {
        this.recordCompaction(threadId, rt);
        return;
      }

      if (metaKind === 'turn_completion' && Array.isArray(kiroMeta.promptTurnSummaries)) {
        if (rt?.client.isReplayingHistory) return;
        const summaries = kiroMeta.promptTurnSummaries as Array<Record<string, unknown>>;
        const creditEntry = summaries.find((s) => /credit/i.test(String(s.unit || s.unitPlural || '')));
        const turnCredits = typeof creditEntry?.usage === 'number' ? creditEntry.usage : 0;
        const elapsedMs =
          typeof kiroMeta.elapsedTime === 'number' && Number.isFinite(kiroMeta.elapsedTime) && kiroMeta.elapsedTime >= 0
            ? Math.round(kiroMeta.elapsedTime)
            : undefined;
        if (turnCredits > 0) {
          const thread = this.store.getThread(threadId);
          const record = {
            id: crypto.randomUUID(),
            threadId,
            threadTitle: thread?.title || '未命名会话',
            modelId: thread?.modelId || this.store.getSettings().defaultModel || 'auto',
            credits: Number(turnCredits.toFixed(5)),
            elapsedMs,
            timestamp: Date.now(),
          };
          this.store.recordCreditUsage(record);
          const updatedThread = this.store.getThread(threadId);
          this.emit({
            threadId,
            type: 'credit_usage',
            payload: {
              turnCredits: record.credits,
              elapsedMs,
              isConversationTurn: true,
              threadCredits: updatedThread?.creditsUsed || record.credits,
              usageSummary: this.store.getUsageSummary(),
            },
          });
        } else if (elapsedMs !== undefined) {
          this.store.updateThread(threadId, { lastTurnElapsedMs: elapsedMs });
          const updatedThread = this.store.getThread(threadId);
          this.emit({
            threadId,
            type: 'credit_usage',
            payload: {
              turnCredits: 0,
              elapsedMs,
              isConversationTurn: true,
              threadCredits: updatedThread?.creditsUsed || 0,
              usageSummary: this.store.getUsageSummary(),
            },
          });
        }
        return;
      }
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

    const permKiroMeta = ((params._meta as Record<string, unknown> | undefined)?.kiro || {}) as Record<
      string,
      unknown
    >;
    const requesterSubagent = (
      (permKiroMeta.requester as Record<string, unknown> | undefined)?.subagent as Record<string, unknown> | undefined
    );
    const subAgentId =
      typeof requesterSubagent?.agentSubtaskId === 'string' ? requesterSubagent.agentSubtaskId : undefined;
    const subAgentName =
      typeof requesterSubagent?.agentName === 'string' ? requesterSubagent.agentName : undefined;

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
      ...(subAgentId ? { subAgentId } : {}),
      ...(subAgentName ? { subAgentName } : {}),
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
