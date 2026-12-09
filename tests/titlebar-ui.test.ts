import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { extractClipboardImageFiles } from '@/components/Composer';
import { TitleBar } from '@/components/TitleBar';
import { useAppStore } from '@/store/useAppStore';

const baselineState = { ...useAppStore.getInitialState() };

function seedStoreForSsr(patch: Partial<ReturnType<typeof useAppStore.getState>>) {
  Object.assign(useAppStore.getInitialState(), patch);
  useAppStore.setState(patch);
}

afterEach(() => {
  Object.assign(useAppStore.getInitialState(), baselineState);
  useAppStore.setState(baselineState);
});

describe('TitleBar Apple layout & frameless window drag invariants', () => {
  it('keeps non-interactive titlebar regions draggable, compacts large diff stats, and removes redundant pills', () => {
    seedStoreForSsr({
      projects: [
        {
          id: 'p1',
          name: '中鼎-128台PRO6000D项目',
          path: 'D:/projects/zhongding',
          isGitRepo: true,
          defaultBranch: 'main',
          addedAt: 1,
          lastOpenedAt: 1,
        },
      ],
      threads: [
        {
          id: 't1',
          projectId: 'p1',
          title: '🧩 智算 | 双方案组网设计',
          cwd: 'D:/projects/zhongding',
          mode: 'local',
          permissionMode: 'full-auto',
          status: 'idle',
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      activeProjectId: 'p1',
      activeThreadId: 't1',
      gitStatus: {
        isGitRepo: true,
        branch: 'main',
        files: [{ path: 'plan.md', status: 'M', staged: false, additions: 85966, deletions: 0 }],
        totalAdditions: 85966,
        totalDeletions: 0,
      },
      kiroEnv: {
        installed: true,
        authenticated: true,
        acpSupported: true,
        version: 'kiro-cli 3.10.0',
        accountSummary: 'user@example.com',
        accountProvider: 'Google',
      },
      usageSummary: {
        synced: true,
        planName: 'Kiro Pro',
        monthlyLimit: 10995,
        remainingCredits: 9974,
        planLimit: 995,
        planUsed: 995,
        bonusPools: [],
        threadsCreditsTotal: 0,
      },
    });

    const html = renderToStaticMarkup(React.createElement(TitleBar));

    // Header exposes native frameless drag region without wrapping layout groups in titlebar-no-drag
    expect(html).toContain('titlebar-drag');
    expect(html).not.toContain('titlebar-no-drag');
    expect(html).toContain('min-w-[48px]');

    // Large diff counts compact cleanly (+86k without noisy -0) and redundant healthy CLI / archive pills stay out of header
    expect(html).toContain('+86k');
    expect(html).not.toContain('>-0<');
    expect(html).not.toContain('归档清理');
    expect(html).not.toContain('CLI 3.10.0');
    expect(html).toContain('9,974');
  });

  it('surfaces actionable login pill only when Kiro CLI is unauthenticated', () => {
    seedStoreForSsr({
      kiroEnv: {
        installed: true,
        authenticated: false,
        acpSupported: true,
        version: 'kiro-cli 3.10.0',
      },
    });
    const html = renderToStaticMarkup(React.createElement(TitleBar));
    expect(html).toContain('登录 Kiro');
  });

  it('extractClipboardImageFiles returns one image even when Chromium populates both files and items', () => {
    const fileFromFiles = { name: 'image.png', size: 1234, type: 'image/png', lastModified: 1000 } as File;
    const fileFromItems = { name: 'image.png', size: 1234, type: 'image/png', lastModified: 1005 } as File;
    const dualClipboard = {
      files: [fileFromFiles],
      items: [{ kind: 'file', type: 'image/png', getAsFile: () => fileFromItems }],
    } as unknown as DataTransfer;

    const extracted = extractClipboardImageFiles(dualClipboard);
    expect(extracted).toHaveLength(1);
    expect(extracted[0]).toBe(fileFromFiles);

    const itemsOnlyClipboard = {
      files: [],
      items: [{ kind: 'file', type: 'image/png', getAsFile: () => fileFromItems }],
    } as unknown as DataTransfer;
    expect(extractClipboardImageFiles(itemsOnlyClipboard)).toEqual([fileFromItems]);
  });
});
