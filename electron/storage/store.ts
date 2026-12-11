import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type {
  AppSettings,
  CreditUsageRecord,
  ImageAttachment,
  ImageAttachmentInput,
  PersistedState,
  Project,
  Thread,
  ThreadContextUsage,
  TimelineItem,
  UsageSummary,
} from '@shared/types';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  kiroBinaryPath: '',
  defaultAgent: 'kiro_default',
  defaultModel: 'claude-sonnet-5.5',
  defaultContextLimitTokens: undefined,
  autoCompactThresholdPercent: 95,
  defaultPermissionMode: 'ask',
  fontSize: 14,
  autoRefreshDiff: true,
  desktopNotifications: true,
  autoArchiveDays: 14,
  autoCleanLogsDays: 14,
  quotaPlan: {
    planName: '未同步套餐',
    monthlyCreditLimit: 0,
    planUsedAtSync: 0,
    billingCycleStartDay: 1,
    bonusPools: [],
    manualBaselineUsed: 0,
  },
};

function createEmptyState(): PersistedState {
  return {
    projects: [],
    threads: [],
    timelines: {},
    usageRecords: [],
    settings: {
      ...DEFAULT_SETTINGS,
      quotaPlan: { ...DEFAULT_SETTINGS.quotaPlan, bonusPools: [] },
    },
  };
}

export class AppStore {
  private readonly dataDir: string;
  private readonly filePath: string;
  private state: PersistedState;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(customDir?: string) {
    const dir = customDir || path.join(app.getPath('userData'), 'kiro-code-data');
    fs.mkdirSync(dir, { recursive: true });
    this.dataDir = dir;
    this.filePath = path.join(dir, 'state.json');
    this.state = this.load();
  }

  private load(): PersistedState {
    try {
      if (!fs.existsSync(this.filePath)) {
        return createEmptyState();
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      const threads = (parsed.threads || []).map((t) => ({
        ...t,
        // Never restore stale running/compacting state across restarts
        status:
          t.status === 'running' || t.status === 'waiting-approval' || t.status === 'compacting'
            ? 'idle'
            : t.status,
      }));
      const loadedQuota = parsed.settings?.quotaPlan;
      const isLegacyUnsyncedFree =
        loadedQuota &&
        !loadedQuota.syncedAt &&
        loadedQuota.planName === 'Free 免费版' &&
        loadedQuota.monthlyCreditLimit === 50 &&
        (!loadedQuota.bonusPools || loadedQuota.bonusPools.length === 0);

      const loadedDefaultModel = parsed.settings?.defaultModel;
      const normalizedDefaultModel =
        loadedDefaultModel && /^claude-(opus|sonnet|haiku)-5\.5$/i.test(loadedDefaultModel)
          ? loadedDefaultModel
          : DEFAULT_SETTINGS.defaultModel;

      return {
        projects: parsed.projects || [],
        threads,
        timelines: parsed.timelines || {},
        usageRecords: parsed.usageRecords || [],
        settings: {
          ...DEFAULT_SETTINGS,
          ...(parsed.settings || {}),
          defaultModel: normalizedDefaultModel,
          quotaPlan: isLegacyUnsyncedFree
            ? { ...DEFAULT_SETTINGS.quotaPlan, bonusPools: [] }
            : {
                ...DEFAULT_SETTINGS.quotaPlan,
                ...(loadedQuota || {}),
                bonusPools: Array.isArray(loadedQuota?.bonusPools) ? loadedQuota!.bonusPools : [],
              },
        },
      };
    } catch {
      return createEmptyState();
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.flush();
    }, 250);
  }

  flush(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  getFilePath(): string {
    return this.filePath;
  }

  getAttachmentsDir(): string {
    return path.join(this.dataDir, 'attachments');
  }

  saveThreadAttachments(threadId: string, inputs: ImageAttachmentInput[]): ImageAttachment[] {
    if (!inputs || inputs.length === 0) return [];
    const safeThreadId = threadId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dir = path.join(this.getAttachmentsDir(), safeThreadId);
    fs.mkdirSync(dir, { recursive: true });

    const mimeToExt = (mime: string, fallbackName: string): string => {
      const m = mime.toLowerCase();
      if (m === 'image/png') return 'png';
      if (m === 'image/jpeg' || m === 'image/jpg') return 'jpg';
      if (m === 'image/webp') return 'webp';
      if (m === 'image/gif') return 'gif';
      if (m === 'image/bmp') return 'bmp';
      const ext = path.extname(fallbackName).replace(/^\./, '').toLowerCase();
      return /^[a-z0-9]{1,5}$/.test(ext) ? ext : 'png';
    };

    const saved: ImageAttachment[] = [];
    for (const item of inputs) {
      if (!item?.dataBase64) continue;
      const buf = Buffer.from(item.dataBase64, 'base64');
      if (buf.length === 0) continue;
      const id = item.id || crypto.randomUUID();
      const ext = mimeToExt(item.mimeType || 'image/png', item.name || 'image.png');
      const shortId = id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || crypto.randomBytes(4).toString('hex');
      const fileName = `${Date.now()}-${shortId}.${ext}`;
      const filePath = path.join(dir, fileName);
      fs.writeFileSync(filePath, buf);
      saved.push({
        id,
        name: item.name || fileName,
        mimeType: item.mimeType || 'image/png',
        filePath,
        sizeBytes: buf.length,
      });
    }
    return saved;
  }

  private removeThreadAttachmentsDir(threadId: string): void {
    try {
      const safeThreadId = threadId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const dir = path.join(this.getAttachmentsDir(), safeThreadId);
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    } catch {
      // non-critical cleanup
    }
  }

  getState(): PersistedState {
    return this.state;
  }

  getSettings(): AppSettings {
    return this.state.settings;
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    this.state.settings = {
      ...this.state.settings,
      ...patch,
      quotaPlan: patch.quotaPlan
        ? { ...this.state.settings.quotaPlan, ...patch.quotaPlan }
        : this.state.settings.quotaPlan,
    };
    this.scheduleSave();
    return this.state.settings;
  }

  getProjects(): Project[] {
    return this.state.projects;
  }

  upsertProject(project: Project): Project {
    const idx = this.state.projects.findIndex((p) => p.id === project.id || p.path.toLowerCase() === project.path.toLowerCase());
    if (idx >= 0) {
      this.state.projects[idx] = { ...this.state.projects[idx], ...project };
      this.scheduleSave();
      return this.state.projects[idx];
    }
    this.state.projects.unshift(project);
    this.scheduleSave();
    return project;
  }

  deleteProject(projectId: string): void {
    this.state.projects = this.state.projects.filter((p) => p.id !== projectId);
    const removedThreadIds = new Set(this.state.threads.filter((t) => t.projectId === projectId).map((t) => t.id));
    this.state.threads = this.state.threads.filter((t) => t.projectId !== projectId);
    for (const id of removedThreadIds) {
      delete this.state.timelines[id];
      this.removeThreadAttachmentsDir(id);
    }
    this.scheduleSave();
  }

  getThreads(): Thread[] {
    return this.state.threads;
  }

  getThread(threadId: string): Thread | undefined {
    return this.state.threads.find((t) => t.id === threadId);
  }

  upsertThread(thread: Thread): Thread {
    const idx = this.state.threads.findIndex((t) => t.id === thread.id);
    if (idx >= 0) {
      this.state.threads[idx] = { ...this.state.threads[idx], ...thread };
      this.scheduleSave();
      return this.state.threads[idx];
    }
    this.state.threads.unshift(thread);
    if (!this.state.timelines[thread.id]) {
      this.state.timelines[thread.id] = [];
    }
    this.scheduleSave();
    return thread;
  }

  updateThread(threadId: string, patch: Partial<Thread>): Thread | undefined {
    const existing = this.getThread(threadId);
    if (!existing) return undefined;
    const updated: Thread = { ...existing, ...patch, updatedAt: Date.now() };
    return this.upsertThread(updated);
  }

  /** Persist latest context occupancy snapshot without bumping thread.updatedAt sort order */
  saveThreadContextUsage(threadId: string, contextUsage: ThreadContextUsage | undefined): void {
    const idx = this.state.threads.findIndex((t) => t.id === threadId);
    if (idx < 0) return;
    this.state.threads[idx] = {
      ...this.state.threads[idx],
      contextUsage,
    };
    this.scheduleSave();
  }

  deleteThread(threadId: string): void {
    this.state.threads = this.state.threads.filter((t) => t.id !== threadId);
    delete this.state.timelines[threadId];
    this.removeThreadAttachmentsDir(threadId);
    this.scheduleSave();
  }

  getTimeline(threadId: string): TimelineItem[] {
    return this.state.timelines[threadId] || [];
  }

  setTimeline(threadId: string, items: TimelineItem[]): void {
    this.state.timelines[threadId] = items;
    this.scheduleSave();
  }

  upsertTimelineItem(threadId: string, item: TimelineItem): TimelineItem[] {
    const list = this.state.timelines[threadId] || [];
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx >= 0) {
      list[idx] = item;
    } else {
      list.push(item);
    }
    this.state.timelines[threadId] = list;
    this.scheduleSave();
    return list;
  }

  clearTimeline(threadId: string): void {
    this.state.timelines[threadId] = [];
    this.scheduleSave();
  }

  recordCreditUsage(record: CreditUsageRecord): void {
    this.state.usageRecords.unshift(record);
    if (this.state.usageRecords.length > 2000) {
      this.state.usageRecords = this.state.usageRecords.slice(0, 2000);
    }
    const thread = this.getThread(record.threadId);
    if (thread) {
      thread.creditsUsed = Number(((thread.creditsUsed || 0) + record.credits).toFixed(4));
      if (!record.modelId.includes('(自动命名)')) {
        thread.lastTurnCredits = Number(record.credits.toFixed(5));
        if (typeof record.elapsedMs === 'number' && Number.isFinite(record.elapsedMs) && record.elapsedMs >= 0) {
          thread.lastTurnElapsedMs = Math.round(record.elapsedMs);
        }
      }
      thread.updatedAt = Date.now();
    }
    this.scheduleSave();
  }

  getUsageSummary(): UsageSummary {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const plan = this.state.settings.quotaPlan;
    const cycleDay = Math.max(1, Math.min(28, plan.billingCycleStartDay || 1));
    let cycleStart = new Date(now.getFullYear(), now.getMonth(), cycleDay).getTime();
    if (cycleStart > now.getTime()) {
      cycleStart = new Date(now.getFullYear(), now.getMonth() - 1, cycleDay).getTime();
    }

    let todayCredits = 0;
    let cycleTracked = 0;
    let sinceSyncTracked = 0;
    let totalCredits = 0;
    const byModelMap = new Map<string, { credits: number; turns: number }>();

    for (const rec of this.state.usageRecords) {
      totalCredits += rec.credits;
      if (rec.timestamp >= todayStart) todayCredits += rec.credits;
      if (plan.syncedAt && rec.timestamp > plan.syncedAt) {
        sinceSyncTracked += rec.credits;
      }
      if (rec.timestamp >= cycleStart) {
        cycleTracked += rec.credits;
        const prev = byModelMap.get(rec.modelId) || { credits: 0, turns: 0 };
        byModelMap.set(rec.modelId, {
          credits: prev.credits + rec.credits,
          turns: prev.turns + 1,
        });
      }
    }

    const synced = Boolean(plan.syncedAt) || plan.monthlyCreditLimit > 0 || (plan.bonusPools?.length || 0) > 0;
    const planLimit = Math.max(0, plan.monthlyCreditLimit || 0);
    // Distribute post-sync credits: first consume remaining plan credits, then overflow into bonus pools
    let deltaToConsume = plan.syncedAt ? sinceSyncTracked : cycleTracked + (plan.manualBaselineUsed || 0);

    const baseUsedStart = plan.syncedAt ? plan.planUsedAtSync || 0 : 0;
    const planHeadroom = Math.max(0, planLimit - baseUsedStart);
    const planExtra = Math.min(planHeadroom, deltaToConsume);
    const planUsed = baseUsedStart + planExtra;
    deltaToConsume = Math.max(0, deltaToConsume - planExtra);

    const bonusPools = (plan.bonusPools || []).map((pool) => {
      const poolHeadroom = Math.max(0, pool.limit - pool.used);
      const poolExtra = Math.min(poolHeadroom, deltaToConsume);
      deltaToConsume = Math.max(0, deltaToConsume - poolExtra);
      const nextUsed = Number((pool.used + poolExtra).toFixed(4));
      const remaining = Number(Math.max(0, pool.limit - nextUsed).toFixed(4));
      return {
        ...pool,
        used: nextUsed,
        remaining,
      };
    });

    const bonusTotalLimit = bonusPools.reduce((sum, p) => sum + p.limit, 0);
    const bonusTotalUsed = bonusPools.reduce((sum, p) => sum + p.used, 0);
    const bonusTotalRemaining = bonusPools.reduce((sum, p) => sum + p.remaining, 0);
    const planRemaining = Math.max(0, planLimit - planUsed);
    const remainingCredits = planRemaining + bonusTotalRemaining;
    const monthlyLimit = planLimit + bonusTotalLimit;
    const cycleCredits = planUsed + bonusTotalUsed + (plan.syncedAt ? 0 : deltaToConsume);

    const byModel = Array.from(byModelMap.entries())
      .map(([modelId, info]) => ({
        modelId,
        credits: Number(info.credits.toFixed(4)),
        turns: info.turns,
      }))
      .sort((a, b) => b.credits - a.credits);

    return {
      synced,
      planName: plan.planName,
      resetsOnLabel: plan.resetsOnLabel,
      todayCredits: Number(todayCredits.toFixed(4)),
      cycleCredits: Number(cycleCredits.toFixed(4)),
      totalCredits: Number(totalCredits.toFixed(4)),
      planUsed: Number(planUsed.toFixed(4)),
      planLimit: Number(planLimit.toFixed(4)),
      bonusPools,
      bonusTotalLimit: Number(bonusTotalLimit.toFixed(4)),
      bonusTotalUsed: Number(bonusTotalUsed.toFixed(4)),
      bonusTotalRemaining: Number(bonusTotalRemaining.toFixed(4)),
      remainingCredits: Number(remainingCredits.toFixed(4)),
      monthlyLimit: Number(monthlyLimit.toFixed(4)),
      syncedAt: plan.syncedAt,
      byModel,
      recentRecords: this.state.usageRecords.slice(0, 50),
    };
  }

  archiveThread(threadId: string): Thread | undefined {
    return this.updateThread(threadId, { archivedAt: Date.now(), status: 'idle' });
  }

  restoreThread(threadId: string): Thread | undefined {
    const idx = this.state.threads.findIndex((t) => t.id === threadId);
    if (idx < 0) return undefined;
    const { archivedAt: _removed, ...rest } = this.state.threads[idx];
    const restored: Thread = { ...rest, updatedAt: Date.now() };
    this.state.threads[idx] = restored;
    this.scheduleSave();
    return restored;
  }

  runAutoArchive(days: number): Thread[] {
    if (!days || days <= 0) return [];
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const archived: Thread[] = [];
    for (const t of this.state.threads) {
      if (t.archivedAt) continue;
      if (t.status === 'running' || t.status === 'waiting-approval' || t.status === 'compacting') continue;
      if (t.updatedAt < cutoff) {
        t.archivedAt = Date.now();
        archived.push(t);
      }
    }
    if (archived.length > 0) {
      this.scheduleSave();
    }
    return archived;
  }

  purgeArchivedThreads(threadIds?: string[]): { removedCount: number; freedBytes: number; sessionIds: string[] } {
    const idFilter = threadIds ? new Set(threadIds) : null;
    const targets = this.state.threads.filter(
      (t) => Boolean(t.archivedAt) && (!idFilter || idFilter.has(t.id))
    );
    if (targets.length === 0) return { removedCount: 0, freedBytes: 0, sessionIds: [] };

    let freedBytes = 0;
    const sessionIds: string[] = [];
    const removedSet = new Set<string>();

    for (const t of targets) {
      removedSet.add(t.id);
      if (t.acpSessionId) sessionIds.push(t.acpSessionId);
      const timeline = this.state.timelines[t.id];
      if (timeline) {
        freedBytes += Buffer.byteLength(JSON.stringify(timeline), 'utf8');
        delete this.state.timelines[t.id];
      }
      freedBytes += Buffer.byteLength(JSON.stringify(t), 'utf8');
    }

    this.state.threads = this.state.threads.filter((t) => !removedSet.has(t.id));
    this.flush();
    return { removedCount: targets.length, freedBytes, sessionIds };
  }
}
