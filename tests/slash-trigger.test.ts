import { describe, expect, it } from 'vitest';
import type { SlashCommand } from '../shared/types';
import {
  applySlashTrigger,
  filterSlashCommands,
  findSlashTrigger,
  insertSlashAtCursor,
  mergeDraftInjection,
} from '../src/utils/slashTrigger';

describe('slashTrigger helpers (multi-skill & cursor-aware)', () => {
  it('detects leading `/` and `/` after whitespace, including multiple skills in one prompt', () => {
    expect(findSlashTrigger('/', 1)).toEqual({ start: 0, end: 1, query: '', atStart: true });
    expect(findSlashTrigger('/zkb', 4)).toEqual({ start: 0, end: 4, query: 'zkb', atStart: true });
    expect(findSlashTrigger('  /ppt', 6)).toEqual({ start: 2, end: 6, query: 'ppt', atStart: true });

    // Second skill invocation after first skill
    expect(findSlashTrigger('/zkb /', 6)).toEqual({ start: 5, end: 6, query: '', atStart: false });
    expect(findSlashTrigger('/zkb /lark', 10)).toEqual({ start: 5, end: 10, query: 'lark', atStart: false });

    // Inserting a second skill in the middle before trailing text
    expect(findSlashTrigger('/zkb /la 帮我总结', 8)).toEqual({ start: 5, end: 8, query: 'la', atStart: false });

    // Multiline prompt
    expect(findSlashTrigger('先查资料\n/ppt', 9)).toEqual({ start: 5, end: 9, query: 'ppt', atStart: false });
  });

  it('avoids false positives on URLs, paths, Chinese inline slashes, and mid-word cursors', () => {
    const url = '请看 https://example.feishu.cn/docx/abc';
    expect(findSlashTrigger(url, url.length)).toBeNull();
    expect(findSlashTrigger('src/components/Composer.tsx', 27)).toBeNull();
    expect(findSlashTrigger('请检查 /usr/local', 14)).toBeNull();
    expect(findSlashTrigger('前端/后端联调', 5)).toBeNull();
    expect(findSlashTrigger('/skill-a 帮我处理', 3)).toBeNull();
  });

  it('replaces only the active `/query` token while preserving earlier skills and trailing text', () => {
    const text = '/zkb /lar 帮我整理会议纪要';
    const match = findSlashTrigger(text, 9)!;
    const next = applySlashTrigger(text, match, 'lark-assistant');
    expect(next.text).toBe('/zkb /lark-assistant 帮我整理会议纪要');
    expect(next.cursor).toBe('/zkb /lark-assistant '.length);

    const endText = '/zkb /';
    const endMatch = findSlashTrigger(endText, endText.length)!;
    const endNext = applySlashTrigger(endText, endMatch, 'ppt-master');
    expect(endNext.text).toBe('/zkb /ppt-master ');
    expect(endNext.cursor).toBe('/zkb /ppt-master '.length);
  });

  it('inserts `/` cleanly at cursor via toolbar button without wiping existing draft', () => {
    expect(insertSlashAtCursor('', 0)).toEqual({ text: '/', cursor: 1 });
    expect(insertSlashAtCursor('/zkb ', 5)).toEqual({ text: '/zkb /', cursor: 6 });
    expect(insertSlashAtCursor('/zkb', 4)).toEqual({ text: '/zkb /', cursor: 6 });
  });

  it('prioritizes skills over builtins, keeps all matches without a 12-item cap, and hides builtins mid-message', () => {
    const cmds: SlashCommand[] = [
      { name: 'clear', description: '清空会话', source: 'builtin' },
      { name: 'diff', description: '代码审查', source: 'builtin' },
      ...Array.from({ length: 18 }, (_, i) => ({
        name: `skill-${String(i + 1).padStart(2, '0')}`,
        description: `技能 ${i + 1}`,
        source: 'skill' as const,
      })),
    ];

    const atStart = filterSlashCommands(cmds, '', { allowBuiltin: true });
    expect(atStart).toHaveLength(20);
    expect(atStart[0].source).toBe('skill');
    expect(atStart[atStart.length - 1].source).toBe('builtin');

    const secondSkill = filterSlashCommands(cmds, '', { allowBuiltin: false });
    expect(secondSkill).toHaveLength(18);
    expect(secondSkill.every((c) => c.source !== 'builtin')).toBe(true);
  });

  it('appends multiple skill pill injections instead of overwriting earlier skills', () => {
    const first = mergeDraftInjection('', '/zkb ');
    const second = mergeDraftInjection(first, '/lark-assistant ');
    expect(second).toBe('/zkb /lark-assistant ');
    const withPrompt = mergeDraftInjection(second, '帮我整理本周文档');
    expect(withPrompt).toBe('/zkb /lark-assistant 帮我整理本周文档');
  });
});
