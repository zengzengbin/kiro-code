import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverKiroResources } from '../electron/kiro/discovery';
import { parseUnifiedDiff } from '../src/utils/diffParser';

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

      const res = discoverKiroResources(tmp);
      expect(res.skills.some((s) => s.name === 'code-review' && s.description === '执行严格代码审查')).toBe(true);
      expect(res.agents.some((a) => a.name === 'architect')).toBe(true);
      expect(res.slashCommands.some((c) => c.name === 'code-review' && c.source === 'skill')).toBe(true);
      expect(res.slashCommands.some((c) => c.name === 'ts-rules' && c.source === 'steering')).toBe(true);
      expect(res.slashCommands.some((c) => c.name === 'clear' && c.source === 'builtin')).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
