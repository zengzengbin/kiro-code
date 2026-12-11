import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { KiroAgent, KiroEnvironment, KiroModelOption, KiroSkill, SlashCommand } from '@shared/types';

const execFileAsync = promisify(execFile);

const BUILTIN_AGENTS: KiroAgent[] = [
  { name: 'kiro_default', description: 'Kiro 默认全能开发 Agent', scope: 'builtin' },
  { name: 'kiro_planner', description: 'Kiro 任务规划与架构设计 Agent', scope: 'builtin' },
  { name: 'kiro_help', description: 'Kiro CLI 帮助与使用说明 Agent', scope: 'builtin' },
];

export const BUILTIN_SLASH_COMMANDS: SlashCommand[] = [
  { name: 'clear', description: '清空当前会话对话并重置 ACP 状态', source: 'builtin' },
  { name: 'compact', description: '立即压缩当前会话上下文以释放窗口空间', source: 'builtin' },
  { name: 'diff', description: '打开/聚焦右侧 Git Diff 审查面板', source: 'builtin' },
  { name: 'subagents', description: '打开右侧子 Agent 工作视图面板', source: 'builtin' },
  { name: 'terminal', description: '打开/切换内嵌终端面板', source: 'builtin' },
  { name: 'files', description: '打开右侧工作区文件浏览面板', source: 'builtin' },
  { name: 'worktree', description: '基于当前项目新建一个 Git Worktree 隔离会话', source: 'builtin' },
  { name: 'settings', description: '打开 Kiro CLI 与界面设置', source: 'builtin' },
];

export function findKiroBinary(customPath?: string): string | null {
  const candidates: string[] = [];
  if (customPath && customPath.trim()) {
    candidates.push(customPath.trim());
  }

  if (process.platform === 'win32') {
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    candidates.push(
      path.join(localAppData, 'Kiro-Cli', 'kiro-cli.exe'),
      path.join(programFiles, 'Kiro-Cli', 'kiro-cli.exe'),
      path.join(programFiles, 'Kiro-Cli', 'bin', 'kiro-cli.exe'),
      path.join(localAppData, 'Programs', 'Kiro-Cli', 'kiro-cli.exe'),
      path.join(os.homedir(), '.local', 'bin', 'kiro-cli.exe')
    );
  } else {
    candidates.push(
      path.join(os.homedir(), '.local', 'bin', 'kiro-cli'),
      '/usr/local/bin/kiro-cli',
      '/opt/homebrew/bin/kiro-cli'
    );
  }

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // ignore
    }
  }

  // Search PATH
  const envPath = process.env.PATH || '';
  const pathExts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of envPath.split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of pathExts) {
      const full = path.join(dir, `kiro-cli${ext}`);
      try {
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          return full;
        }
      } catch {
        // ignore
      }
    }
  }

  return null;
}

async function runBinary(binary: string, args: string[], timeout = 8000): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(binary, args, {
      timeout,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    });
    return { ok: true, stdout: stdout.trim(), stderr: stderr.trim() };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: (e.stdout || '').trim(),
      stderr: (e.stderr || e.message || '').trim(),
    };
  }
}

/** Parse `kiro-cli whoami` plain output, e.g. "Logged in with Google\nEmail: a@b.com". */
export function parseWhoamiOutput(text: string): { email: string | null; provider: string | null } {
  const email = text.match(/^\s*Email:\s*(\S+@\S+)\s*$/im)?.[1] ?? null;
  const provider = text.match(/Logged in with\s+([^\r\n]+)/i)?.[1]?.trim() ?? null;
  return { email, provider };
}

export async function inspectKiroEnvironment(customPath?: string): Promise<KiroEnvironment> {
  const binaryPath = findKiroBinary(customPath);
  if (!binaryPath) {
    return {
      installed: false,
      binaryPath: null,
      version: null,
      authenticated: false,
      accountSummary: null,
      acpSupported: false,
      error: '未检测到 kiro-cli，请确认已安装或在设置中指定路径。',
    };
  }

  const [verRes, whoamiRes, acpHelpRes] = await Promise.all([
    runBinary(binaryPath, ['--version']),
    runBinary(binaryPath, ['whoami']),
    runBinary(binaryPath, ['acp', '--help']),
  ]);

  const version = verRes.ok ? verRes.stdout.split(/\r?\n/)[0] : null;
  const whoamiText = [whoamiRes.stdout, whoamiRes.stderr].filter(Boolean).join('\n').trim();
  const looksLoggedOut = /not logged in|unauthenticated|please log in|no active|login/i.test(whoamiText);
  const authenticated = whoamiRes.ok && Boolean(whoamiRes.stdout) && !looksLoggedOut;
  const account = parseWhoamiOutput(whoamiRes.stdout);

  return {
    installed: true,
    binaryPath,
    version,
    authenticated,
    accountSummary: authenticated ? account.email || whoamiRes.stdout.split(/\r?\n/)[0] : null,
    accountProvider: authenticated ? account.provider : null,
    acpSupported: acpHelpRes.ok,
    error: !verRes.ok ? verRes.stderr || '无法执行 kiro-cli --version' : undefined,
  };
}

export function isAllowedClaude55Model(modelId: string): boolean {
  return /^claude-(opus|sonnet|haiku)-5\.5$/i.test(modelId.trim());
}

export const CLAUDE_55_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];

export function getDefaultClaude55Effort(modelId: string): string {
  return /^claude-sonnet-5\.5$/i.test(modelId.trim()) ? 'high' : 'medium';
}

const FALLBACK_CLAUDE_55_MODELS: KiroModelOption[] = [
  {
    id: 'claude-opus-5.5',
    name: 'claude-opus-5.5',
    description: 'Claude Opus 5.5 model with 1M context window',
    contextWindowTokens: 1_000_000,
    rateMultiplier: 2.0,
    rateUnit: 'Credit',
    effortLevels: CLAUDE_55_EFFORT_LEVELS,
    defaultEffortLevel: 'medium',
  },
  {
    id: 'claude-sonnet-5.5',
    name: 'claude-sonnet-5.5',
    description: 'Claude Sonnet 5.5 model with 1M context window',
    contextWindowTokens: 1_000_000,
    rateMultiplier: 1.3,
    rateUnit: 'Credit',
    effortLevels: CLAUDE_55_EFFORT_LEVELS,
    defaultEffortLevel: 'high',
  },
  {
    id: 'claude-haiku-5.5',
    name: 'claude-haiku-5.5',
    description: 'Claude Haiku 5.5 model with 1M context window',
    contextWindowTokens: 1_000_000,
    rateMultiplier: 0.06,
    rateUnit: 'Credit',
    effortLevels: CLAUDE_55_EFFORT_LEVELS,
    defaultEffortLevel: 'medium',
  },
];

export async function listKiroModels(customPath?: string): Promise<{
  models: KiroModelOption[];
  defaultModel: string;
}> {
  const binaryPath = findKiroBinary(customPath);
  if (!binaryPath) {
    return { models: FALLBACK_CLAUDE_55_MODELS, defaultModel: 'claude-sonnet-5.5' };
  }
  const res = await runBinary(binaryPath, ['chat', '--list-models', '--format', 'json'], 12000);
  if (!res.ok || !res.stdout) {
    return { models: FALLBACK_CLAUDE_55_MODELS, defaultModel: 'claude-sonnet-5.5' };
  }
  try {
    const jsonStart = res.stdout.indexOf('{');
    const parsed = JSON.parse(jsonStart >= 0 ? res.stdout.slice(jsonStart) : res.stdout) as {
      models?: Array<{
        model_id?: string;
        model_name?: string;
        description?: string;
        context_window_tokens?: number;
        rate_multiplier?: number;
        rate_unit?: string;
      }>;
      default_model?: string;
    };
    const models: KiroModelOption[] = (parsed.models || [])
      .map((m) => {
        const id = m.model_id || m.model_name || '';
        const supportsEffort = isAllowedClaude55Model(id);
        return {
          id,
          name: m.model_name || m.model_id || '',
          description: m.description,
          contextWindowTokens: m.context_window_tokens,
          rateMultiplier: m.rate_multiplier,
          rateUnit: m.rate_unit,
          ...(supportsEffort
            ? { effortLevels: CLAUDE_55_EFFORT_LEVELS, defaultEffortLevel: getDefaultClaude55Effort(id) }
            : {}),
        };
      })
      .filter((m) => Boolean(m.id) && isAllowedClaude55Model(m.id));
    return {
      models: models.length > 0 ? models : FALLBACK_CLAUDE_55_MODELS,
      defaultModel: 'claude-sonnet-5.5',
    };
  } catch {
    return { models: FALLBACK_CLAUDE_55_MODELS, defaultModel: 'claude-sonnet-5.5' };
  }
}

function parseFrontmatter(content: string): { name?: string; description?: string; model?: string } {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const result: { name?: string; description?: string; model?: string } = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/);
    if (!kv) continue;
    const key = kv[1].trim().toLowerCase();
    const val = kv[2].trim().replace(/^['"]|['"]$/g, '');
    if (key === 'name') result.name = val;
    if (key === 'description') result.description = val;
    if (key === 'model') result.model = val;
  }
  return result;
}

function readSkillsFromDir(dir: string, scope: 'user' | 'project'): KiroSkill[] {
  const skills: KiroSkill[] = [];
  if (!fs.existsSync(dir)) return skills;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return skills;
  }
  for (const entry of entries) {
    try {
      const fullPath = path.join(dir, entry.name);
      let isDir = entry.isDirectory();
      if (!isDir && entry.isSymbolicLink()) {
        try {
          isDir = fs.statSync(fullPath).isDirectory();
        } catch {
          isDir = false;
        }
      }
      if (isDir) {
        const skillFile = path.join(fullPath, 'SKILL.md');
        if (fs.existsSync(skillFile)) {
          const content = fs.readFileSync(skillFile, 'utf8');
          const fm = parseFrontmatter(content);
          skills.push({
            name: fm.name || entry.name,
            description: fm.description || `Kiro Skill (${scope})`,
            scope,
            filePath: skillFile,
          });
        }
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        const content = fs.readFileSync(fullPath, 'utf8');
        const fm = parseFrontmatter(content);
        const baseName = entry.name.replace(/\.md$/i, '');
        skills.push({
          name: fm.name || baseName,
          description: fm.description || `Kiro Skill (${scope})`,
          scope,
          filePath: fullPath,
        });
      }
    } catch {
      // Skip unreadable entry / broken symlink without dropping the rest of the skills
    }
  }
  return skills;
}

function readSteeringFromDir(dir: string, scope: 'user' | 'project'): SlashCommand[] {
  const items: SlashCommand[] = [];
  if (!fs.existsSync(dir)) return items;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return items;
  }
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    try {
      const fullPath = path.join(dir, entry.name);
      const content = fs.readFileSync(fullPath, 'utf8');
      const fm = parseFrontmatter(content);
      const name = entry.name.replace(/\.md$/i, '');
      items.push({
        name,
        description: fm.description || `Steering 规范 (${scope})`,
        source: 'steering',
        filePath: fullPath,
      });
    } catch {
      // ignore single unreadable file
    }
  }
  return items;
}

function readAgentsFromDir(dir: string, scope: 'user' | 'project'): KiroAgent[] {
  const agents: KiroAgent[] = [];
  if (!fs.existsSync(dir)) return agents;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const fullPath = path.join(dir, entry.name);
      try {
        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as {
          name?: string;
          description?: string;
          model?: string;
        };
        const name = parsed.name || entry.name.replace(/\.json$/i, '');
        agents.push({
          name,
          description: parsed.description || `自定义 Kiro Agent (${scope})`,
          scope,
          filePath: fullPath,
          model: parsed.model,
        });
      } catch {
        // ignore invalid json
      }
    }
  } catch {
    // ignore
  }
  return agents;
}

export function discoverKiroResources(projectCwd?: string): {
  skills: KiroSkill[];
  agents: KiroAgent[];
  slashCommands: SlashCommand[];
} {
  const userKiro = path.join(os.homedir(), '.kiro');
  const userAgentsSkills = path.join(os.homedir(), '.agents', 'skills');
  const skills: KiroSkill[] = [
    ...readSkillsFromDir(userAgentsSkills, 'user'),
    ...readSkillsFromDir(path.join(userKiro, 'skills'), 'user'),
  ];
  const steering: SlashCommand[] = [
    ...readSteeringFromDir(path.join(userKiro, 'steering'), 'user'),
  ];
  const agents: KiroAgent[] = [
    ...BUILTIN_AGENTS,
    ...readAgentsFromDir(path.join(userKiro, 'agents'), 'user'),
  ];

  if (projectCwd) {
    const projKiro = path.join(projectCwd, '.kiro');
    skills.push(
      ...readSkillsFromDir(path.join(projectCwd, '.agents', 'skills'), 'project'),
      ...readSkillsFromDir(path.join(projKiro, 'skills'), 'project')
    );
    steering.push(...readSteeringFromDir(path.join(projKiro, 'steering'), 'project'));
    agents.push(...readAgentsFromDir(path.join(projKiro, 'agents'), 'project'));
  }

  // Deduplicate by name (project overrides user)
  const skillMap = new Map<string, KiroSkill>();
  for (const s of skills) skillMap.set(s.name, s);
  const uniqueSkills = Array.from(skillMap.values());

  const agentMap = new Map<string, KiroAgent>();
  for (const a of agents) agentMap.set(a.name, a);
  const uniqueAgents = Array.from(agentMap.values());

  const slashMap = new Map<string, SlashCommand>();
  for (const cmd of BUILTIN_SLASH_COMMANDS) {
    slashMap.set(cmd.name, cmd);
  }
  for (const s of uniqueSkills) {
    slashMap.set(s.name, {
      name: s.name,
      description: s.description,
      source: 'skill',
      filePath: s.filePath,
      argumentHint: '[参数/上下文]',
    });
  }
  for (const st of steering) {
    if (!slashMap.has(st.name)) {
      slashMap.set(st.name, st);
    }
  }

  return {
    skills: uniqueSkills,
    agents: uniqueAgents,
    slashCommands: Array.from(slashMap.values()),
  };
}
