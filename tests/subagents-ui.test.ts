import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import type { TimelineItem } from '@shared/types';
import { Composer } from '@/components/Composer';
import { SubAgentsPanel } from '@/components/SubAgentsPanel';
import { ThreadView } from '@/components/ThreadView';
import { TitleBar } from '@/components/TitleBar';
import { useAppStore } from '@/store/useAppStore';
import { deriveSubAgents, isHiddenSubAgentChildItem, isSubAgentToolCall } from '@/utils/subAgents';
import { parseKiroContextUsageUpdate } from '../electron/acp/contextUsage';

const baselineState = { ...useAppStore.getInitialState() };

function seedStore(patch: Partial<ReturnType<typeof useAppStore.getState>>) {
  Object.assign(useAppStore.getInitialState(), patch);
  useAppStore.setState(patch);
}

afterEach(() => {
  Object.assign(useAppStore.getInitialState(), baselineState);
  useAppStore.setState(baselineState);
});

describe('Sub-agent timeline derivation & UI views', () => {
  const sampleTimeline: TimelineItem[] = [
    { id: 'u1', kind: 'user', text: '核对两版方案清单', createdAt: 1000 },
    {
      id: 'tc-parent-live',
      kind: 'tool_call',
      toolCallId: 'invoke_subagent_toolu_1',
      title: 'Sub-agent: ruijie-bom-reviewer',
      toolKind: 'other',
      status: 'completed',
      isSubAgent: true,
      agentSubtaskId: 'subtask-uuid-1',
      rawInput: JSON.stringify({
        name: 'ruijie-bom-reviewer',
        prompt: '只读审查方案2配置器报价单读回结果',
        explanation: '委派子代理独立核对 BOM 套数与目录价',
        contextFiles: ['plan.json'],
      }),
      rawOutput: '## 审查通过\n\n所有型号套数与 `plan.json` 一致。',
      createdAt: 2000,
      updatedAt: 6500,
    },
    {
      id: 'tc-child-1',
      kind: 'tool_call',
      toolCallId: 'read_file_toolu_1',
      title: '读取 plan.json',
      toolKind: 'read',
      status: 'completed',
      agentSubtaskId: 'subtask-uuid-1',
      rawInput: '{"path":"plan.json"}',
      rawOutput: '{"status":"passed"}',
      createdAt: 2500,
      updatedAt: 3200,
    },
    {
      id: 'tc-top-level',
      kind: 'tool_call',
      toolCallId: 'execute_top_1',
      title: '顶层命令检查',
      toolKind: 'execute',
      status: 'completed',
      createdAt: 7000,
      updatedAt: 7500,
    },
    {
      id: 'tc-legacy-parent',
      kind: 'tool_call',
      toolCallId: 'legacy_tc_2',
      title: 'Sub-agent: ruijie-ppt-reviewer',
      toolKind: 'other',
      status: 'in_progress',
      rawInput: JSON.stringify({
        name: 'ruijie-ppt-reviewer',
        prompt: '审查拓扑图版式',
      }),
      createdAt: 8000,
      updatedAt: 9500,
    },
  ];

  it('groups child steps under parent sub-agent and hides child steps from main stream', () => {
    const derived = deriveSubAgents(sampleTimeline);
    expect(derived).toHaveLength(2);

    expect(derived[0].name).toBe('ruijie-bom-reviewer');
    expect(derived[0].explanation).toBe('委派子代理独立核对 BOM 套数与目录价');
    expect(derived[0].steps).toHaveLength(1);
    expect(derived[0].steps[0].title).toBe('读取 plan.json');
    expect(derived[0].output).toContain('审查通过');

    expect(derived[1].name).toBe('ruijie-ppt-reviewer');
    expect(derived[1].status).toBe('in_progress');

    expect(isSubAgentToolCall(sampleTimeline[1])).toBe(true);
    expect(isHiddenSubAgentChildItem(sampleTimeline[2])).toBe(true);
    expect(isHiddenSubAgentChildItem(sampleTimeline[3])).toBe(false);
  });

  it('renders TitleBar running/completed capsule, clean ThreadView card, and SubAgentsPanel details', () => {
    seedStore({
      projects: [
        {
          id: 'p1',
          name: '中鼎项目',
          path: 'D:/projects/zhongding',
          isGitRepo: true,
          addedAt: 1,
          lastOpenedAt: 1,
        },
      ],
      threads: [
        {
          id: 't1',
          projectId: 'p1',
          title: '核对清单',
          cwd: 'D:/projects/zhongding',
          mode: 'local',
          permissionMode: 'full-auto',
          status: 'running',
          createdAt: 1,
          updatedAt: 2,
        },
      ],
      activeProjectId: 'p1',
      activeThreadId: 't1',
      selectedSubAgentId: 'subtask-uuid-1',
      timelines: { t1: sampleTimeline },
    });

    const titleHtml = renderToStaticMarkup(React.createElement(TitleBar));
    expect(titleHtml).toContain('1 个子 Agent 运行中');
    expect(titleHtml).toContain('子 Agent');

    const threadHtml = renderToStaticMarkup(React.createElement(ThreadView));
    expect(threadHtml).toContain('子 Agent · ruijie-bom-reviewer');
    expect(threadHtml).toContain('顶层命令检查');
    // Internal child tool call must not scatter in the main conversation
    expect(threadHtml).not.toContain('读取 plan.json');

    const panelHtml = renderToStaticMarkup(React.createElement(SubAgentsPanel));
    expect(panelHtml).toContain('ruijie-bom-reviewer');
    expect(panelHtml).toContain('读取 plan.json');
    expect(panelHtml).toContain('审查通过');
  });
});

describe('Context Monitor compaction count indicator', () => {
  const baseProject = {
    id: 'p1',
    name: 'Demo',
    path: 'D:/demo',
    isGitRepo: false,
    addedAt: 1,
    lastOpenedAt: 1,
  };

  it('hides compaction badge when session has never been compacted and displays count once compacted', () => {
    seedStore({
      projects: [baseProject],
      threads: [
        {
          id: 't-fresh',
          projectId: 'p1',
          title: '未压缩会话',
          cwd: 'D:/demo',
          mode: 'local',
          permissionMode: 'full-auto',
          status: 'idle',
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      activeProjectId: 'p1',
      activeThreadId: 't-fresh',
    });

    const freshHtml = renderToStaticMarkup(React.createElement(Composer));
    expect(freshHtml).not.toContain('已压缩');

    seedStore({
      projects: [baseProject],
      threads: [
        {
          id: 't-compacted',
          projectId: 'p1',
          title: '已压缩会话',
          cwd: 'D:/demo',
          mode: 'local',
          permissionMode: 'full-auto',
          status: 'idle',
          compactionCount: 3,
          createdAt: 1,
          updatedAt: 2,
        },
      ],
      activeProjectId: 'p1',
      activeThreadId: 't-compacted',
    });

    const compactedHtml = renderToStaticMarkup(React.createElement(Composer));
    expect(compactedHtml).toContain('已压缩 3 次');
  });

  it('calibrates totalTokens from usagePercentage, reconciles toolResults delta, updates mid-stream, and restores persisted snapshot', () => {
    // 1. Real multi-turn session payload where raw breakdown.tokens (89,255) omits ~176K tool outputs
    const calibrated = parseKiroContextUsageUpdate({
      kiroMeta: {
        usagePercentage: 26.5068,
        summarizationThreshold: 80,
        contextUsage: { usagePercentage: 26.5068, summarizationThreshold: 80 },
        breakdown: {
          contextFiles: { tokens: 863, percent: 0.1, items: [] },
          tools: { tokens: 5293, percent: 0.5, builtin: { tokens: 5293 }, mcp: { tokens: 0 } },
          memory: { tokens: 0, percent: 0 },
          kiroResponses: { tokens: 83007, percent: 25.9 },
          yourPrompts: { tokens: 92, percent: 0 },
          sessionFiles: { tokens: 0, percent: 0 },
        },
      },
      prev: null,
      modelMaxTokens: 1_000_000,
      effectiveLimitTokens: 256_000,
      autoCompactThreshold: 95,
      compactionCount: 1,
    });

    expect(calibrated.totalTokens).toBe(265_068);
    expect(calibrated.usagePercentage).toBe(26.51);
    expect(calibrated.effectivePercentage).toBe(103.54);
    expect(calibrated.breakdown.toolResults?.tokens).toBe(175_813);
    const sum1 =
      calibrated.breakdown.contextFiles.tokens +
      calibrated.breakdown.tools.tokens +
      calibrated.breakdown.memory.tokens +
      calibrated.breakdown.kiroResponses.tokens +
      calibrated.breakdown.yourPrompts.tokens +
      calibrated.breakdown.sessionFiles.tokens +
      (calibrated.breakdown.toolResults?.tokens || 0);
    expect(sum1).toBe(calibrated.totalTokens);

    // 2. Mid-turn streaming update carrying ONLY usagePercentage (no breakdown) refreshes live
    const midStream = parseKiroContextUsageUpdate({
      kiroMeta: {
        usagePercentage: 27.106,
        contextUsage: { usagePercentage: 27.106 },
      },
      prev: calibrated,
      modelMaxTokens: 1_000_000,
      effectiveLimitTokens: 1_000_000,
      autoCompactThreshold: 95,
      compactionCount: 1,
    });
    expect(midStream.totalTokens).toBe(271_060);
    expect(midStream.effectivePercentage).toBe(27.11);

    // 3. Mid-turn zero-token category with non-zero percent + post-compaction drop
    const zeroTokenPrompt = parseKiroContextUsageUpdate({
      kiroMeta: {
        usagePercentage: 1.2544,
        breakdown: {
          contextFiles: { tokens: 402, percent: 0, items: [] },
          tools: { tokens: 6549, percent: 0.7 },
          memory: { tokens: 0, percent: 0 },
          kiroResponses: { tokens: 0, percent: 0 },
          yourPrompts: { tokens: 0, percent: 0.6 },
          sessionFiles: { tokens: 0, percent: 0 },
        },
      },
      prev: null,
      modelMaxTokens: 1_000_000,
      effectiveLimitTokens: 1_000_000,
      autoCompactThreshold: 95,
      compactionCount: 0,
    });
    expect(zeroTokenPrompt.totalTokens).toBe(12_544);
    expect(zeroTokenPrompt.breakdown.yourPrompts.tokens).toBe(5593);

    const postCompactDrop = parseKiroContextUsageUpdate({
      kiroMeta: { usagePercentage: 8.5 },
      prev: midStream,
      modelMaxTokens: 1_000_000,
      effectiveLimitTokens: 1_000_000,
      autoCompactThreshold: 95,
      compactionCount: 2,
    });
    expect(postCompactDrop.totalTokens).toBe(85_000);
    const sumPost =
      postCompactDrop.breakdown.contextFiles.tokens +
      postCompactDrop.breakdown.tools.tokens +
      postCompactDrop.breakdown.memory.tokens +
      postCompactDrop.breakdown.kiroResponses.tokens +
      postCompactDrop.breakdown.yourPrompts.tokens +
      postCompactDrop.breakdown.sessionFiles.tokens +
      (postCompactDrop.breakdown.toolResults?.tokens || 0);
    expect(sumPost).toBe(85_000);

    // 4. Persisted thread.contextUsage renders immediately after restart (even with empty threadContextUsage map)
    seedStore({
      projects: [baseProject],
      threadContextUsage: {},
      threads: [
        {
          id: 't-persisted',
          projectId: 'p1',
          title: '持久化会话',
          cwd: 'D:/demo',
          mode: 'local',
          permissionMode: 'full-auto',
          status: 'idle',
          contextUsage: midStream,
          compactionCount: 1,
          createdAt: 1,
          updatedAt: 2,
        },
      ],
      activeProjectId: 'p1',
      activeThreadId: 't-persisted',
    });
    const persistedHtml = renderToStaticMarkup(React.createElement(Composer));
    expect(persistedHtml).toContain('27% · 1M');
    expect(persistedHtml).toContain('已压缩 1 次');
  });

  it('shows compacting progress feedback in Composer and ThreadView and prevents duplicate compactSession IPC calls', async () => {
    seedStore({
      projects: [baseProject],
      threads: [
        {
          id: 't-compacting',
          projectId: 'p1',
          title: '压缩中会话',
          cwd: 'D:/demo',
          mode: 'local',
          permissionMode: 'full-auto',
          status: 'compacting',
          compactionCount: 1,
          createdAt: 1,
          updatedAt: 2,
        },
      ],
      timelines: {
        't-compacting': [{ id: 'u1', kind: 'user', text: '测试上下文压缩提示', createdAt: 1 }],
      },
      compactingThreads: { 't-compacting': true },
      activeProjectId: 'p1',
      activeThreadId: 't-compacting',
    });

    const composerHtml = renderToStaticMarkup(React.createElement(Composer));
    expect(composerHtml).toContain('正在压缩…');
    expect(composerHtml).toContain('正在压缩上下文，请稍等');

    const threadHtml = renderToStaticMarkup(React.createElement(ThreadView));
    expect(threadHtml).toContain('正在压缩上下文，请稍等…');

    // Reset to idle and verify store-level duplicate click guard
    seedStore({
      projects: [baseProject],
      threads: [
        {
          id: 't-idle',
          projectId: 'p1',
          title: '空闲会话',
          cwd: 'D:/demo',
          mode: 'local',
          permissionMode: 'full-auto',
          status: 'idle',
          createdAt: 1,
          updatedAt: 2,
        },
      ],
      compactingThreads: {},
      activeProjectId: 'p1',
      activeThreadId: 't-idle',
    });

    let ipcCalls = 0;
    let resolveIpc!: (val: { ok: boolean; compactionCount?: number }) => void;
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      kiroApi: {
        compactSession: () => {
          ipcCalls += 1;
          return new Promise((resolve) => {
            resolveIpc = resolve;
          });
        },
      },
    };

    try {
      const first = useAppStore.getState().compactSession('t-idle');
      expect(useAppStore.getState().compactingThreads['t-idle']).toBe(true);
      expect(useAppStore.getState().toast?.message).toBe('正在压缩上下文，请稍等…');

      // Second immediate click must be blocked synchronously
      await useAppStore.getState().compactSession('t-idle');
      expect(ipcCalls).toBe(1);
      expect(useAppStore.getState().toast?.message).toBe('上下文正在压缩中，请稍候…');

      resolveIpc({ ok: true, compactionCount: 2 });
      await first;
      expect(useAppStore.getState().compactingThreads['t-idle']).toBeUndefined();
      expect(useAppStore.getState().toast?.message).toBe('上下文压缩完成（累计第 2 次）');
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });
});
