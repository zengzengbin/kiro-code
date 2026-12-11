import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { isCompliantTitle, isMeaningfulForTitle, sanitizeGeneratedTitle } from '../electron/acp/titleGenerator';
import {
  CLAUDE_55_EFFORT_LEVELS,
  discoverKiroResources,
  getDefaultClaude55Effort,
  isAllowedClaude55Model,
  listKiroModels,
  parseWhoamiOutput,
} from '../electron/kiro/discovery';
import { parseUnifiedDiff } from '../src/utils/diffParser';
import { formatTurnCredits, formatTurnElapsed } from '../src/components/Composer';

vi.mock('electron', () => ({
  app: { getPath: () => os.tmpdir() },
}));

import { AppStore } from '../electron/storage/store';
import { AcpSessionManager } from '../electron/acp/manager';

describe('parseUnifiedDiff', () => {
  it('parses hunks, additions, deletions, and line numbers accurately', () => {
    const sample = [
      'diff --git a/src/foo.ts b/src/foo.ts',
      '--- a/src/foo.ts',
      '+++ b/src/foo.ts',
      '@@ -10,3 +10,4 @@',
      ' const a = 1;',
      '-const b = 2;',
      '+const b = 3;',
      '+const c = 4;',
      ' export { a, b };',
    ].join('\n');

    const lines = parseUnifiedDiff(sample);
    const adds = lines.filter((l) => l.type === 'add');
    const dels = lines.filter((l) => l.type === 'del');
    const ctx = lines.filter((l) => l.type === 'context');

    expect(adds).toHaveLength(2);
    expect(adds[0].newLine).toBe(11);
    expect(adds[1].newLine).toBe(12);
    expect(dels).toHaveLength(1);
    expect(dels[0].oldLine).toBe(11);
    expect(ctx[0].oldLine).toBe(10);
    expect(ctx[0].newLine).toBe(10);
  });
});

describe('discoverKiroResources', () => {
  it('discovers project-level skills, steering, and agents for slash commands', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kiro-code-test-'));
    try {
      const skillDir = path.join(tmp, '.kiro', 'skills', 'code-review');
      fs.mkdirSync(skillDir, { recursive: true });
      fs.writeFileSync(
        path.join(skillDir, 'SKILL.md'),
        '---\nname: code-review\ndescription: 执行严格代码审查\n---\n# Code Review\n',
        'utf8'
      );

      const steeringDir = path.join(tmp, '.kiro', 'steering');
      fs.mkdirSync(steeringDir, { recursive: true });
      fs.writeFileSync(
        path.join(steeringDir, 'ts-rules.md'),
        '---\ndescription: TypeScript 编码规范\n---\nUse strict mode.\n',
        'utf8'
      );

      const agentsDir = path.join(tmp, '.kiro', 'agents');
      fs.mkdirSync(agentsDir, { recursive: true });
      fs.writeFileSync(
        path.join(agentsDir, 'architect.json'),
        JSON.stringify({ name: 'architect', description: '架构师 Agent' }),
        'utf8'
      );

      const agentsSkillDir = path.join(tmp, '.agents', 'skills', 'doc-sync');
      fs.mkdirSync(agentsSkillDir, { recursive: true });
      fs.writeFileSync(
        path.join(agentsSkillDir, 'SKILL.md'),
        '---\nname: doc-sync\ndescription: 同步文档\n---\n# Doc Sync\n',
        'utf8'
      );

      const res = discoverKiroResources(tmp);
      expect(res.skills.some((s) => s.name === 'code-review' && s.description === '执行严格代码审查')).toBe(true);
      expect(res.skills.some((s) => s.name === 'doc-sync' && s.description === '同步文档')).toBe(true);
      expect(res.agents.some((a) => a.name === 'architect')).toBe(true);
      expect(res.slashCommands.some((c) => c.name === 'code-review' && c.source === 'skill')).toBe(true);
      expect(res.slashCommands.some((c) => c.name === 'doc-sync' && c.source === 'skill')).toBe(true);
      expect(res.slashCommands.some((c) => c.name === 'ts-rules' && c.source === 'steering')).toBe(true);
      expect(res.slashCommands.some((c) => c.name === 'clear' && c.source === 'builtin')).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('AppStore credit ledger and auto-archive/purge maintenance', () => {
  it('tracks credit usage, computes remaining quota, auto-archives stale threads, and purges safely', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kiro-store-test-'));
    const businessDir = path.join(tmp, 'business-project');
    fs.mkdirSync(businessDir, { recursive: true });
    const businessFile = path.join(businessDir, 'report.txt');
    fs.writeFileSync(businessFile, 'important business output', 'utf8');

    try {
      const store = new AppStore(path.join(tmp, 'app-data'));
      const syncTs = Date.now() - 5000;
      store.updateSettings({
        quotaPlan: {
          planName: 'Kiro Pro',
          monthlyCreditLimit: 995,
          planUsedAtSync: 995,
          billingCycleStartDay: 1,
          bonusPools: [{ name: 'Kiro re:Invent bonus credits', used: 14.47, limit: 10000, daysLeft: 54 }],
          manualBaselineUsed: 0,
          syncedAt: syncTs,
        },
      });

      const oldTs = Date.now() - 10 * 24 * 60 * 60 * 1000;
      const now = Date.now();

      store.upsertThread({
        id: 't-old',
        projectId: 'p1',
        title: 'Old Thread',
        cwd: businessDir,
        mode: 'local',
        permissionMode: 'ask',
        status: 'idle',
        createdAt: oldTs,
        updatedAt: oldTs,
      });
      store.upsertTimelineItem('t-old', { id: 'm1', kind: 'user', text: 'old message', createdAt: oldTs });

      store.upsertThread({
        id: 't-active',
        projectId: 'p1',
        title: 'Fresh Thread',
        cwd: businessDir,
        mode: 'local',
        permissionMode: 'ask',
        status: 'idle',
        createdAt: now,
        updatedAt: now,
      });

      store.recordCreditUsage({
        id: 'u1',
        threadId: 't-active',
        threadTitle: 'Fresh Thread',
        modelId: 'claude-sonnet-5.5',
        credits: 2.5,
        timestamp: now,
      });

      const summary = store.getUsageSummary();
      expect(summary.synced).toBe(true);
      expect(summary.todayCredits).toBeCloseTo(2.5, 4);
      expect(summary.planUsed).toBeCloseTo(995, 4);
      expect(summary.bonusPools[0]?.used).toBeCloseTo(16.97, 2);
      expect(summary.bonusTotalRemaining).toBeCloseTo(9983.03, 2);
      expect(summary.remainingCredits).toBeCloseTo(9983.03, 2);
      expect(summary.byModel[0]?.modelId).toBe('claude-sonnet-5.5');
      expect(isAllowedClaude55Model('claude-opus-5.5')).toBe(true);
      expect(isAllowedClaude55Model('claude-sonnet-5.5')).toBe(true);
      expect(isAllowedClaude55Model('claude-haiku-5.5')).toBe(true);
      expect(isAllowedClaude55Model('gpt-5.6-sol')).toBe(false);
      expect(isAllowedClaude55Model('auto')).toBe(false);

      const archived = store.runAutoArchive(7);
      expect(archived.map((t) => t.id)).toEqual(['t-old']);
      expect(store.getThread('t-active')?.archivedAt).toBeUndefined();

      const purged = store.purgeArchivedThreads();
      expect(purged.removedCount).toBe(1);
      expect(purged.freedBytes).toBeGreaterThan(0);
      expect(store.getThread('t-old')).toBeUndefined();
      expect(store.getThread('t-active')).toBeDefined();
      // Business file in project folder MUST remain untouched
      expect(fs.readFileSync(businessFile, 'utf8')).toBe('important business output');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('restores archived threads cleanly and deletes both active and archived threads when deleting a project', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kiro-archive-restore-test-'));
    const dataDir = path.join(tmp, 'app-data');
    const projectDir = path.join(tmp, 'my-project');
    fs.mkdirSync(projectDir, { recursive: true });
    const sourceFile = path.join(projectDir, 'index.ts');
    fs.writeFileSync(sourceFile, 'export const ok = true;\n', 'utf8');

    try {
      const store = new AppStore(dataDir);
      const now = Date.now();
      store.upsertProject({
        id: 'p-del',
        name: 'my-project',
        path: projectDir,
        isGitRepo: false,
        addedAt: now,
      });
      store.upsertProject({
        id: 'p-keep',
        name: 'keep-project',
        path: path.join(tmp, 'keep-project'),
        isGitRepo: false,
        addedAt: now,
      });

      store.upsertThread({
        id: 't-restore',
        projectId: 'p-del',
        title: 'Restore Me',
        cwd: projectDir,
        mode: 'local',
        permissionMode: 'ask',
        status: 'idle',
        createdAt: now - 1000,
        updatedAt: now - 1000,
      });
      store.upsertThread({
        id: 't-archived-del',
        projectId: 'p-del',
        title: 'Archived In Deleted Project',
        cwd: projectDir,
        mode: 'local',
        permissionMode: 'ask',
        status: 'idle',
        createdAt: now - 2000,
        updatedAt: now - 2000,
      });
      store.upsertTimelineItem('t-archived-del', {
        id: 'msg-1',
        kind: 'user',
        text: 'hello',
        createdAt: now - 2000,
      });
      store.upsertThread({
        id: 't-other',
        projectId: 'p-keep',
        title: 'Other Project Thread',
        cwd: path.join(tmp, 'keep-project'),
        mode: 'local',
        permissionMode: 'ask',
        status: 'idle',
        createdAt: now,
        updatedAt: now,
      });

      const archived = store.archiveThread('t-restore');
      expect(archived?.archivedAt).toBeTypeOf('number');
      store.archiveThread('t-archived-del');

      const restored = store.restoreThread('t-restore');
      expect(restored).toBeDefined();
      expect(restored?.archivedAt).toBeUndefined();
      expect('archivedAt' in (restored || {})).toBe(false);
      expect(store.getThread('t-restore')?.archivedAt).toBeUndefined();

      store.flush();
      const reloaded = new AppStore(dataDir);
      expect(reloaded.getThread('t-restore')?.archivedAt).toBeUndefined();
      expect(reloaded.getThread('t-archived-del')?.archivedAt).toBeTypeOf('number');

      reloaded.deleteProject('p-del');
      reloaded.flush();
      expect(reloaded.getProjects().map((p) => p.id)).toEqual(['p-keep']);
      expect(reloaded.getThread('t-restore')).toBeUndefined();
      expect(reloaded.getThread('t-archived-del')).toBeUndefined();
      expect(reloaded.getTimeline('t-archived-del')).toEqual([]);
      expect(reloaded.getThread('t-other')).toBeDefined();
      expect(fs.readFileSync(sourceFile, 'utf8')).toBe('export const ok = true;\n');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('agy-title style session auto-naming helpers', () => {
  it('filters greetings and sanitizes generated titles into strict emoji 对象｜目标 format', () => {
    expect(isMeaningfulForTitle('你好')).toBe(false);
    expect(isMeaningfulForTitle('hi!')).toBe(false);
    expect(isMeaningfulForTitle('帮我排查系统托盘最小化失效的问题')).toBe(true);

    expect(sanitizeGeneratedTitle('「🐛 Electron托盘 | 修复最小化」')).toBe('🐛 Electron托盘｜修复最小化');
    expect(sanitizeGeneratedTitle('标题：🛠️Kiro CLI | 适配自动命名')).toBe('🛠️ Kiro CLI｜适配自动命名');
    expect(isCompliantTitle('🐛 Electron托盘｜修复最小化')).toBe(true);
    expect(isCompliantTitle('🛠️ Kiro CLI｜适配自动命名')).toBe(true);
    expect(isCompliantTitle('💬 Auth Service｜Fix Login Bug')).toBe(true);
    expect(isCompliantTitle('🐛 Electron托盘 ｜ 修复最小化')).toBe(false);
    expect(isCompliantTitle('普通无分隔符标题')).toBe(false);
  });
});

describe('Claude 5.5 reasoning effort metadata', () => {
  it('exposes full 5-level effort options for opus, sonnet, and haiku', async () => {
    const res = await listKiroModels('__nonexistent_binary__');
    const ids = res.models.map((m) => m.id);
    expect(ids).toEqual(['claude-opus-5.5', 'claude-sonnet-5.5', 'claude-haiku-5.5']);
    for (const m of res.models) {
      expect(m.effortLevels).toEqual(CLAUDE_55_EFFORT_LEVELS);
      expect(m.defaultEffortLevel).toBe(getDefaultClaude55Effort(m.id));
    }
  });
});

describe('parseWhoamiOutput', () => {
  it('extracts login email and provider from kiro-cli whoami plain output', () => {
    expect(parseWhoamiOutput('Logged in with Google\r\nEmail: someone@example.com\r\n')).toEqual({
      email: 'someone@example.com',
      provider: 'Google',
    });
    expect(parseWhoamiOutput('Logged in with Builder ID')).toEqual({ email: null, provider: 'Builder ID' });
  });
});

describe('AcpSessionManager active running thread detection for quit guard', () => {
  it('returns empty when idle and summarizes running/waiting-approval/queued threads accurately', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kiro-quit-guard-'));
    try {
      const store = new AppStore(tmp);
      const now = Date.now();
      store.upsertThread({
        id: 't1',
        projectId: 'p1',
        title: '🚀 桌面客户端｜打包构建',
        cwd: tmp,
        mode: 'local',
        permissionMode: 'ask',
        status: 'running',
        createdAt: now,
        updatedAt: now,
      });
      store.upsertThread({
        id: 't2',
        projectId: 'p1',
        title: '💬 闲置会话｜已完成',
        cwd: tmp,
        mode: 'local',
        permissionMode: 'ask',
        status: 'idle',
        createdAt: now,
        updatedAt: now,
      });

      const mgr = new AcpSessionManager(store, () => {});
      expect(mgr.getActiveRunningThreads()).toEqual([]);

      const runtimes = (mgr as unknown as { runtimes: Map<string, Record<string, unknown>> }).runtimes;
      runtimes.set('t1', {
        client: { dispose: () => {}, isAlive: true },
        running: true,
        autoCompacting: false,
        queue: [{ id: 'q1', threadId: 't1', text: '继续', createdAt: now }],
      });
      runtimes.set('t2', {
        client: { dispose: () => {}, isAlive: true },
        running: false,
        autoCompacting: false,
        queue: [],
      });

      expect(mgr.getActiveRunningThreads()).toEqual([
        {
          threadId: 't1',
          title: '🚀 桌面客户端｜打包构建',
          status: 'running',
          queuedCount: 1,
        },
      ]);

      mgr.disposeAll();
      expect(mgr.getActiveRunningThreads()).toEqual([]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('AcpSessionManager compaction concurrency guard and status flow', () => {
  it('blocks duplicate concurrent compaction, rejects busy turns, emits compacting status, and queues prompts during compaction', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kiro-compact-guard-'));
    try {
      const store = new AppStore(tmp);
      const now = Date.now();
      store.upsertThread({
        id: 't-cmp',
        projectId: 'p1',
        title: '压缩测试会话',
        cwd: tmp,
        mode: 'local',
        permissionMode: 'ask',
        status: 'idle',
        createdAt: now,
        updatedAt: now,
      });

      const events: Array<{ type: string; payload: unknown }> = [];
      const mgr = new AcpSessionManager(store, (ev) => events.push({ type: ev.type, payload: ev.payload }));

      // Not started yet
      expect(await mgr.compactSession('t-cmp')).toEqual({ ok: false, reason: 'not_started' });

      let resolveCompact!: (ok: boolean) => void;
      let compactCallCount = 0;
      const runtimes = (mgr as unknown as { runtimes: Map<string, Record<string, unknown>> }).runtimes;
      const rt: Record<string, unknown> = {
        client: {
          dispose: () => {},
          isAlive: true,
          compactSession: () => {
            compactCallCount += 1;
            return new Promise<boolean>((resolve) => {
              resolveCompact = resolve;
            });
          },
        },
        running: false,
        autoCompacting: false,
        lastAutoCompactAt: 0,
        lastCompactionCountedAt: 0,
        queue: [],
      };
      runtimes.set('t-cmp', rt);

      // Start first compaction
      const firstPromise = mgr.compactSession('t-cmp');
      expect(mgr.isCompacting('t-cmp')).toBe(true);
      expect(store.getThread('t-cmp')?.status).toBe('compacting');
      expect(mgr.getActiveRunningThreads()).toEqual([
        { threadId: 't-cmp', title: '压缩测试会话', status: 'compacting', queuedCount: 0 },
      ]);

      // Second concurrent click must be rejected without calling client.compactSession again
      expect(await mgr.compactSession('t-cmp')).toEqual({ ok: false, reason: 'already_compacting' });
      expect(compactCallCount).toBe(1);

      // Prompts submitted while compacting must be queued instead of racing with RPC
      const sendRes = await mgr.sendPrompt('t-cmp', '压缩完成后继续');
      expect(sendRes.queued).toBe(true);
      expect(mgr.getQueue('t-cmp')).toHaveLength(1);

      // Prevent drainPromptQueue from actually spawning kiro-cli during unit test by clearing queue before resolve
      (rt.queue as unknown[]).length = 0;

      // Finish compaction
      resolveCompact(true);
      expect(await firstPromise).toEqual({ ok: true, compactionCount: 1 });
      expect(mgr.isCompacting('t-cmp')).toBe(false);
      expect(store.getThread('t-cmp')?.status).toBe('idle');
      expect(store.getThread('t-cmp')?.compactionCount).toBe(1);
      expect(events.some((e) => e.type === 'status' && (e.payload as { status: string }).status === 'compacting')).toBe(true);
      expect(events.some((e) => e.type === 'status' && (e.payload as { status: string }).status === 'idle')).toBe(true);

      // Busy turn must reject manual compaction
      rt.running = true;
      expect(await mgr.compactSession('t-cmp')).toEqual({ ok: false, reason: 'busy' });
      expect(compactCallCount).toBe(1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('last-turn credits and elapsed time tracking', () => {
  it('persists lastTurnCredits and lastTurnElapsedMs for conversation turns while ignoring auto-title calls', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kiro-last-turn-test-'));
    try {
      const store = new AppStore(tmp);
      const now = Date.now();
      store.upsertThread({
        id: 't-turn',
        projectId: 'p1',
        title: '缓存感知测试',
        cwd: tmp,
        mode: 'local',
        permissionMode: 'ask',
        status: 'idle',
        createdAt: now,
        updatedAt: now,
      });

      store.recordCreditUsage({
        id: 'r1',
        threadId: 't-turn',
        threadTitle: '缓存感知测试',
        modelId: 'claude-sonnet-5.5',
        credits: 0.01407,
        elapsedMs: 7100,
        timestamp: now,
      });
      expect(store.getThread('t-turn')?.lastTurnCredits).toBeCloseTo(0.01407, 5);
      expect(store.getThread('t-turn')?.lastTurnElapsedMs).toBe(7100);

      // Background auto-title credit record must NOT overwrite conversation turn stats
      store.recordCreditUsage({
        id: 'r2',
        threadId: 't-turn',
        threadTitle: '缓存感知测试',
        modelId: 'claude-haiku-5.5 (自动命名)',
        credits: 0.0004,
        timestamp: now + 100,
      });
      expect(store.getThread('t-turn')?.lastTurnCredits).toBeCloseTo(0.01407, 5);
      expect(store.getThread('t-turn')?.lastTurnElapsedMs).toBe(7100);

      // Subsequent cached turn updates both values
      store.recordCreditUsage({
        id: 'r3',
        threadId: 't-turn',
        threadTitle: '缓存感知测试',
        modelId: 'claude-sonnet-5.5',
        credits: 0.00145,
        elapsedMs: 2813,
        timestamp: now + 200,
      });
      expect(store.getThread('t-turn')?.lastTurnCredits).toBeCloseTo(0.00145, 5);
      expect(store.getThread('t-turn')?.lastTurnElapsedMs).toBe(2813);

      expect(formatTurnCredits(0)).toBe('0');
      expect(formatTurnCredits(0.00146)).toBe('0.0015');
      expect(formatTurnCredits(0.01407)).toBe('0.014');
      expect(formatTurnElapsed(850)).toBe('850ms');
      expect(formatTurnElapsed(2813)).toBe('2.8s');
      expect(formatTurnElapsed(75_200)).toBe('1m 15s');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
