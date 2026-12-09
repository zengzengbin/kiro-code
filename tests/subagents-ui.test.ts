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
});
