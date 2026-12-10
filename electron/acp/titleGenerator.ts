import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const TITLE_PROMPT_TEMPLATE = `你是一个极简会话标题生成器。请根据用户的提问内容，生成一个精炼的会话标题。

严格规则（必须全部遵守）：
1. 格式必须为：emoji 对象｜目标（例如：🧩 插件｜适配开发、🐛 托盘｜修复最小化、🎨 登录页｜样式优化）。
2. emoji 后空一格，有且仅有一个全角竖线「｜」，且「｜」两侧不能有任何空格。
3. 中文总长度严格不超过 20 个字符（纯英文不超过 36 个字符），越短越好。
4. 对象：具体模块/主题/工具名，不以动作开头，省去外层项目名。
5. 目标：只写一件事，2～6 字，不用“XX与XX”，不写进度词（完成/今日）。
6. 类别 emoji 参考：🧩插件/Skill 🛠️脚本/工具 🤖Agent/提示词 🐛排错 🚀部署发布 🧪测试评测 🎬视频 🖼️图片 🎵音频 ✍️文案 📝文档/规则 📑PPT/方案 💼售前/报价 📈数据分析 🔎调研对比 📚学习/知识库 🎨页面设计 ⚙️环境配置 📅日程 💬讨论。
7. 禁止输出引号、换行、文件路径、密钥、邮箱、电话或任何解释文字。只输出标题本身这一行。

用户内容：
`;

const GREETING_ONLY = /^(你好|您好|hi|hello|hey|在吗|在不在|测试|test|ok|好的|谢谢|嗯|哈喽|早上好|晚上好)[!！。.?？\s]*$/i;

export function isMeaningfulForTitle(text: string): boolean {
  const cleaned = text.trim();
  if (cleaned.length < 4) return false;
  if (GREETING_ONLY.test(cleaned)) return false;
  return true;
}

export function isCompliantTitle(title: string): boolean {
  const t = title.trim();
  if (!t || t.length > 36 || /[\r\n]/.test(t)) return false;
  // Must have one fullwidth ｜ with non-empty left and right parts, and no spaces adjacent to ｜
  const parts = t.split('｜');
  if (parts.length !== 2) return false;
  const [left, right] = parts;
  if (!left || !right) return false;
  if (left !== left.trimEnd() || right !== right.trim()) return false;
  // Expect leading emoji + space + subject (internal spaces allowed in subject/target)
  return /^[^\s\w\u4e00-\u9fa5]+\s+\S(?:.*\S)?$/.test(left);
}

export function sanitizeGeneratedTitle(raw: string): string | null {
  if (!raw) return null;
  // Take first non-empty line
  const firstLine = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!firstLine) return null;

  let t = firstLine
    .replace(/^[-*•>\d.)\s]+/, '')
    .replace(/^[「『"“'`]+|[」』"”'`]+$/g, '')
    .replace(/^(?:标题|Title)\s*[:：]\s*/i, '')
    .trim();

  // Strip emails / paths / long tokens for hygiene
  if (/[A-Za-z]:\\|\/Users\/|@[\w.-]+\.\w+/.test(t)) {
    t = t.replace(/[A-Za-z]:\\[^\s｜]+/g, '').replace(/\S+@\S+/g, '').trim();
  }

  // Normalize ASCII pipe to fullwidth ｜ and strip spaces around ｜
  t = t.replace(/\s*[|｜]\s*/g, '｜');

  // If multiple ｜ exist, keep first two segments
  const segs = t.split('｜').filter(Boolean);
  if (segs.length >= 2) {
    t = `${segs[0].trim()}｜${segs[1].trim()}`;
  } else {
    return null;
  }

  // Ensure a single space after leading emoji if present, else prepend 💬
  const emojiMatch = t.match(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*(.+)$/u);
  if (emojiMatch) {
    t = `${emojiMatch[1]} ${emojiMatch[2].trim()}`;
  } else {
    t = `💬 ${t}`;
  }

  // Enforce concise length (<= 22 chars for CJK, <= 36 for ASCII)
  const hasCjk = /[\u4e00-\u9fa5]/.test(t);
  const maxLen = hasCjk ? 22 : 36;
  if (t.length > maxLen) {
    const [left, right] = t.split('｜');
    const keepLeft = left.slice(0, Math.min(left.length, 13)).trimEnd();
    const budgetRight = Math.max(3, maxLen - keepLeft.length - 1);
    const keepRight = right.slice(0, budgetRight).trim();
    t = `${keepLeft}｜${keepRight}`;
  }

  return t.includes('｜') ? t : null;
}

/**
 * Runs an isolated, zero-tool, lowest-credit third-party Kiro CLI model (`qwen3-coder-next` 0.05x,
 * fallback `claude-haiku-5.5` 0.06x) with effort=low in a blank temp dir so it never pollutes the
 * main session context or consumes main-model credits.
 */
export class SessionTitleGenerator {
  private readonly getBinaryPath: () => string | null;
  private readonly preferredModels = ['qwen3-coder-next', 'claude-haiku-5.5'];
  private readonly scratchDir: string;

  constructor(getBinaryPath: () => string | null) {
    this.getBinaryPath = getBinaryPath;
    this.scratchDir = path.join(os.tmpdir(), 'kiro-code-title-worker');
    fs.mkdirSync(this.scratchDir, { recursive: true });
  }

  async generate(userContext: string): Promise<{ title: string; modelId: string; credits: number } | null> {
    const bin = this.getBinaryPath();
    if (!bin) return null;

    const snippet = userContext.trim().slice(0, 600);
    if (!snippet) return null;

    for (const modelId of this.preferredModels) {
      const res = await this.invokeOnce(bin, modelId, `${TITLE_PROMPT_TEMPLATE}${snippet}`);
      if (res && res.title) {
        return { title: res.title, modelId, credits: res.credits };
      }
    }
    return null;
  }

  private invokeOnce(
    binaryPath: string,
    modelId: string,
    promptText: string
  ): Promise<{ title: string | null; credits: number } | null> {
    return new Promise((resolve) => {
      let settled = false;
      let proc: ChildProcessWithoutNullStreams | null = null;
      let rl: readline.Interface | null = null;
      const done = (val: { title: string | null; credits: number } | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        rl?.close();
        if (proc) {
          try {
            proc.stdin.end();
          } catch {
            // ignore
          }
          if (!proc.killed) {
            try {
              proc.kill();
            } catch {
              // ignore
            }
          }
        }
        resolve(val);
      };

      const timer = setTimeout(() => done(null), 16_000);

      let child: ChildProcessWithoutNullStreams;
      try {
        // --workspace-trust is v3-only; kiro-cli 3.10 no longer defaults to v3, so pin it explicitly
        child = spawn(binaryPath, ['acp', '--agent-engine', 'v3', '--workspace-trust', 'untrusted'], {
          cwd: this.scratchDir,
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
          env: { ...process.env, NO_COLOR: '1' },
        });
        proc = child;
      } catch {
        done(null);
        return;
      }

      const send = (payload: object) => {
        if (child.stdin.writable) {
          child.stdin.write(`${JSON.stringify(payload)}\n`, 'utf8');
        }
      };

      let sid: string | null = null;
      let outputText = '';
      let credits = 0;

      rl = readline.createInterface({ input: child.stdout });
      rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(trimmed) as Record<string, unknown>;
        } catch {
          return;
        }

        // Answer V3 shell type check
        if (msg.method === '_kiro/terminal/shell_type' && msg.id !== undefined) {
          send({
            jsonrpc: '2.0',
            id: msg.id,
            result: { shellType: process.platform === 'win32' ? 'powershell' : 'bash' },
          });
          return;
        }

        // Reject any unexpected permission request (naming must stay purely read-only text)
        if (msg.method === 'session/request_permission' && msg.id !== undefined) {
          send({ jsonrpc: '2.0', id: msg.id, result: { outcome: { outcome: 'cancelled' } } });
          return;
        }

        if (msg.id === 1) {
          send({
            jsonrpc: '2.0',
            id: 2,
            method: 'session/new',
            params: { cwd: this.scratchDir, mcpServers: [] },
          });
          return;
        }

        if (msg.id === 2) {
          const result = (msg.result || {}) as Record<string, unknown>;
          sid = typeof result.sessionId === 'string' ? result.sessionId : null;
          if (!sid) {
            done(null);
            return;
          }
          send({
            jsonrpc: '2.0',
            id: 3,
            method: 'session/set_config_option',
            params: { sessionId: sid, configId: 'model', value: modelId },
          });
          return;
        }

        if (msg.id === 3) {
          // Force effortLevel=low if model exposes effort levels, then prompt
          send({
            jsonrpc: '2.0',
            id: 4,
            method: 'session/set_config_option',
            params: { sessionId: sid, configId: 'effortLevel', value: 'low' },
          });
          return;
        }

        if (msg.id === 4) {
          send({
            jsonrpc: '2.0',
            id: 5,
            method: 'session/prompt',
            params: { sessionId: sid, prompt: [{ type: 'text', text: promptText }] },
          });
          return;
        }

        if (msg.id === 5) {
          done({ title: sanitizeGeneratedTitle(outputText), credits });
          return;
        }

        if (msg.method === 'session/update') {
          const params = (msg.params || {}) as Record<string, unknown>;
          const u = (params.update || params) as Record<string, unknown>;
          if (u.sessionUpdate === 'agent_message_chunk') {
            const content = u.content as { text?: string } | undefined;
            if (typeof content?.text === 'string') {
              outputText += content.text;
            }
          } else if (u.sessionUpdate === 'session_info_update') {
            const kiro = ((u._meta as Record<string, unknown> | undefined)?.kiro || {}) as Record<string, unknown>;
            if (Array.isArray(kiro.promptTurnSummaries)) {
              const first = kiro.promptTurnSummaries[0] as { usage?: number } | undefined;
              if (typeof first?.usage === 'number') credits = first.usage;
            }
          }
        }
      });

      child.on('error', () => done(null));
      child.on('exit', () => done(null));

      send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: 1,
          clientCapabilities: {},
          clientInfo: { name: 'kiro-code-title', version: '0.1.0' },
        },
      });
    });
  }
}
