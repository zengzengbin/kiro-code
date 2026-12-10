import { describe, expect, it } from 'vitest';
import { extractHunkPatch } from '../shared/diffPatch';
import { buildSplitRows, parseUnifiedDiff } from '../src/utils/diffParser';

const DIFF = [
  'diff --git a/a.txt b/a.txt',
  'index 111..222 100644',
  '--- a/a.txt',
  '+++ b/a.txt',
  '@@ -1,2 +1,2 @@',
  ' keep',
  '-old1',
  '+new1',
  '@@ -10,2 +10,3 @@',
  ' ctx',
  '-old2',
  '+new2a',
  '+new2b',
  '',
].join('\n');

describe('diff 分栏与代码块', () => {
  it('extractHunkPatch 截取文件头与指定代码块', () => {
    const p = extractHunkPatch(DIFF, 1, '@@ -10,2 +10,3 @@');
    expect(p.startsWith('diff --git a/a.txt')).toBe(true);
    expect(p).toContain('+new2b');
    expect(p).not.toContain('old1');
    expect(p.endsWith('\n')).toBe(true);
  });

  it('extractHunkPatch 在 diff 变化时报错', () => {
    expect(() => extractHunkPatch(DIFF, 1, '@@ -9,2 +9,3 @@')).toThrow();
    expect(() => extractHunkPatch(DIFF, 5)).toThrow();
  });

  it('buildSplitRows 将删除/新增块按行配对', () => {
    const rows = buildSplitRows(parseUnifiedDiff(DIFF));
    const code = rows.filter((r) => r.kind === 'code');
    // keep, old1|new1, ctx, old2|new2a, -|new2b
    expect(code).toHaveLength(5);
    const last = code[4] as { left?: unknown; right?: { content: string } };
    expect(last.left).toBeUndefined();
    expect(last.right?.content).toBe('new2b');
  });
});

describe('applyHunk 真实 git 仓库', () => {
  it('按代码块暂存、取消暂存、撤销与撤回', async () => {
    const { applyHunk, undoRevert, getFileDiffSections, revertFile } = await import('../electron/git/gitService');
    const { execFileSync } = await import('node:child_process');
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kiro-hunk-'));
    const g = (...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
    const read = () => fs.readFileSync(path.join(dir, 'f.txt'), 'utf8').replace(/\r\n/g, '\n');
    const hunkHeaders = (d: string) => d.split('\n').filter((l) => l.startsWith('@@'));
    try {
      g('init', '-q');
      g('config', 'user.email', 't@t');
      g('config', 'user.name', 't');
      const base = Array.from({ length: 30 }, (_, i) => `line${i + 1}`);
      fs.writeFileSync(path.join(dir, 'f.txt'), base.join('\n') + '\n');
      g('add', '.');
      g('commit', '-qm', 'init');
      const mod = [...base];
      mod[1] = 'CHANGED2';
      mod[27] = 'CHANGED28';
      fs.writeFileSync(path.join(dir, 'f.txt'), mod.join('\n') + '\n');

      // 暂存第 2 块 → 分区：已暂存 1 块，未暂存剩 1 块
      let sec = await getFileDiffSections(dir, 'f.txt', 'M');
      const unstagedHeaders = hunkHeaders(sec.unstaged);
      expect(unstagedHeaders).toHaveLength(2);
      await applyHunk(dir, 'f.txt', 1, unstagedHeaders[1], 'stage');
      sec = await getFileDiffSections(dir, 'f.txt', 'M');
      expect(sec.staged).toContain('CHANGED28');
      expect(sec.unstaged).toContain('CHANGED2\n');
      expect(sec.unstaged).not.toContain('CHANGED28');

      // 取消暂存 → 回到两块都未暂存
      await applyHunk(dir, 'f.txt', 0, hunkHeaders(sec.staged)[0], 'unstage');
      sec = await getFileDiffSections(dir, 'f.txt', 'M');
      expect(sec.staged.trim()).toBe('');
      expect(hunkHeaders(sec.unstaged)).toHaveLength(2);

      // 撤销第 1 块并撤回
      const id = await applyHunk(dir, 'f.txt', 0, hunkHeaders(sec.unstaged)[0], 'revert');
      expect(id).toBeTruthy();
      expect(read()).toContain('line2\n');
      expect(read()).toContain('CHANGED28');
      await undoRevert(id as string);
      expect(read()).toContain('CHANGED2\n');

      // 整文件撤销并撤回
      const fid = await revertFile(dir, 'f.txt', 'M');
      expect(read()).toBe(base.join('\n') + '\n');
      await undoRevert(fid as string);
      expect(read()).toContain('CHANGED28');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});