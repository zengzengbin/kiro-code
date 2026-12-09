import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: number | string;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface AcpClientCallbacks {
  onSessionUpdate: (params: Record<string, unknown>) => void;
  onPermissionRequest: (
    params: Record<string, unknown>
  ) => Promise<{ outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' } }>;
  onStderr?: (text: string) => void;
  onExit?: (code: number | null, signal: NodeJS.Signals | null) => void;
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  method: string;
}

interface ManagedTerminal {
  proc: ChildProcessWithoutNullStreams;
  output: string;
  exited: boolean;
  exitCode: number | null;
  exitPromise: Promise<{ exitCode: number | null }>;
}

/** session/update kinds that session/load replays from history (dropped to avoid duplicating the timeline) */
const REPLAYED_HISTORY_UPDATES = new Set([
  'user_message_chunk',
  'agent_message_chunk',
  'agent_thought_chunk',
  'tool_call',
  'tool_call_update',
  'plan',
]);

export interface AcpPromptImage {
  dataBase64: string;
  mimeType: string;
  filePath?: string;
  name?: string;
}

/** Build ACP session/prompt content blocks, using native image blocks when supported and falling back to file paths otherwise. */
export function buildAcpPromptBlocks(
  text: string,
  images?: AcpPromptImage[],
  supportsImage = true
): Array<Record<string, unknown>> {
  const blocks: Array<Record<string, unknown>> = [];
  const fallbackNotes: string[] = [];

  if (images && images.length > 0) {
    for (const img of images) {
      if (supportsImage && img.dataBase64) {
        blocks.push({
          type: 'image',
          data: img.dataBase64,
          mimeType: img.mimeType || 'image/png',
        });
      } else if (img.filePath) {
        fallbackNotes.push(`[附带图片: ${img.filePath}]`);
      }
    }
  }

  const trimmed = text.trim();
  const combinedText = [trimmed, ...fallbackNotes].filter(Boolean).join('\n');
  if (combinedText) {
    blocks.push({
      type: 'text',
      text: combinedText,
    });
  } else if (blocks.length > 0) {
    blocks.push({
      type: 'text',
      text: '请查看我发送的图片。',
    });
  }

  return blocks;
}

export class AcpProcessClient {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private readonly pending = new Map<number | string, PendingRpc>();
  private readonly terminals = new Map<string, ManagedTerminal>();
  private terminalCounter = 1;
  private readonly binaryPath: string;
  private readonly cwd: string;
  private readonly agentName?: string;
  private readonly customArgs?: string[];
  private readonly callbacks: AcpClientCallbacks;
  /** Previous ACP session to resume via session/load (keeps conversation context across respawns) */
  private resumeSessionId?: string;
  /** True while session/load replays history; replayed turns are already in our own timeline */
  public isReplayingHistory = false;
  public resumedSession = false;
  public sessionId: string | null = null;
  public initializeResult: Record<string, unknown> | null = null;
  public sessionNewResult: Record<string, unknown> | null = null;
  public supportsImagePrompt = false;

  constructor(options: {
    binaryPath: string;
    cwd: string;
    agentName?: string;
    customArgs?: string[];
    resumeSessionId?: string;
    callbacks: AcpClientCallbacks;
  }) {
    this.binaryPath = options.binaryPath;
    this.cwd = options.cwd;
    this.agentName = options.agentName;
    this.customArgs = options.customArgs;
    this.resumeSessionId = options.resumeSessionId;
    this.callbacks = options.callbacks;
  }

  get isAlive(): boolean {
    return this.proc !== null && this.proc.exitCode === null && !this.proc.killed;
  }

  async start(): Promise<void> {
    if (this.isAlive) return;

    const args = this.customArgs ? [...this.customArgs] : ['acp'];
    if (!this.customArgs) {
      if (this.agentName && this.agentName !== 'kiro_default') {
        args.push('--agent', this.agentName);
      } else {
        // kiro-cli 3.10 no longer defaults to the v3 engine and rejects --workspace-trust without it
        args.push('--agent-engine', 'v3', '--workspace-trust', 'trusted');
      }
    }

    const proc = spawn(this.binaryPath, args, {
      cwd: this.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: {
        ...process.env,
        NO_COLOR: '1',
      },
    });
    this.proc = proc;

    const rl = readline.createInterface({ input: proc.stdout });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed) as Record<string, unknown>;
        this.handleIncoming(msg);
      } catch {
        // Ignore non-JSON log lines on stdout if any
        this.callbacks.onStderr?.(`[stdout] ${trimmed}`);
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      if (text.trim()) {
        this.callbacks.onStderr?.(text);
      }
    });

    proc.on('error', (err) => {
      this.rejectAllPending(new Error(`启动 kiro-cli acp 失败: ${err.message}`));
    });

    proc.on('exit', (code, signal) => {
      this.proc = null;
      this.rejectAllPending(new Error(`kiro-cli acp 进程已退出 (code=${code}, signal=${signal})`));
      this.cleanupTerminals();
      this.callbacks.onExit?.(code, signal);
    });

    // Step 1: ACP initialize handshake
    const initRes = (await this.sendRequest('initialize', {
      protocolVersion: 1,
      clientCapabilities: {
        fs: {
          readTextFile: true,
          writeTextFile: true,
        },
        terminal: true,
      },
      clientInfo: {
        name: 'kiro-code-gui',
        title: 'Kiro Code',
        version: '0.1.0',
      },
    })) as Record<string, unknown>;
    this.initializeResult = initRes;

    // Step 2a: Resume the previous session when the agent supports it (context survives respawn/restart)
    const caps = initRes?.agentCapabilities as
      | { loadSession?: boolean; promptCapabilities?: { image?: boolean } }
      | undefined;
    this.supportsImagePrompt = Boolean(caps?.promptCapabilities?.image);
    const resumeId = this.resumeSessionId;
    this.resumeSessionId = undefined;
    if (resumeId && caps?.loadSession) {
      this.isReplayingHistory = true;
      try {
        const loadRes = (await this.sendRequest('session/load', {
          sessionId: resumeId,
          cwd: this.cwd,
          mcpServers: [],
        })) as Record<string, unknown>;
        this.sessionNewResult = loadRes || {};
        this.sessionId = resumeId;
        this.resumedSession = true;
        return;
      } catch {
        // Session no longer exists on the agent side: fall back to a fresh session
      } finally {
        this.isReplayingHistory = false;
      }
    }

    // Step 2b: Create session
    const sessionRes = (await this.sendRequest('session/new', {
      cwd: this.cwd,
      mcpServers: [],
    })) as Record<string, unknown>;
    this.sessionNewResult = sessionRes;
    this.sessionId = typeof sessionRes?.sessionId === 'string' ? sessionRes.sessionId : null;
    if (!this.sessionId) {
      throw new Error('ACP session/new 未返回有效的 sessionId');
    }
  }

  async prompt(text: string, images?: AcpPromptImage[]): Promise<Record<string, unknown>> {
    if (!this.isAlive || !this.sessionId) {
      await this.start();
    }
    const promptBlocks = buildAcpPromptBlocks(text, images, this.supportsImagePrompt);
    const res = await this.sendRequest('session/prompt', {
      sessionId: this.sessionId,
      prompt: promptBlocks,
    });
    return (res || {}) as Record<string, unknown>;
  }

  async setConfigOption(configId: string, value: string): Promise<Record<string, unknown> | null> {
    if (!this.isAlive || !this.sessionId) return null;
    try {
      const res = await this.sendRequest('session/set_config_option', {
        sessionId: this.sessionId,
        configId,
        value,
      });
      return (res || null) as Record<string, unknown> | null;
    } catch {
      return null;
    }
  }

  async setModel(modelId: string): Promise<Record<string, unknown> | null> {
    if (!this.isAlive || !this.sessionId) return null;
    // Kiro CLI v3 uses ACP session/set_config_option(configId: "model")
    const v3Res = await this.setConfigOption('model', modelId);
    if (v3Res) return v3Res;
    // Fallback for Kiro CLI v2 or other ACP servers
    try {
      const res = await this.sendRequest('session/set_model', {
        sessionId: this.sessionId,
        modelId,
      });
      return (res || null) as Record<string, unknown> | null;
    } catch {
      return null;
    }
  }

  async setEffortLevel(effort: string): Promise<Record<string, unknown> | null> {
    return this.setConfigOption('effortLevel', effort);
  }

  async compactSession(): Promise<boolean> {
    if (!this.isAlive || !this.sessionId) return false;
    try {
      await this.sendRequest('_kiro/session/compact', {
        sessionId: this.sessionId,
      });
      return true;
    } catch {
      return false;
    }
  }

  async setMode(modeId: string): Promise<void> {
    if (!this.isAlive || !this.sessionId) return;
    const v3Res = await this.setConfigOption('mode', modeId);
    if (v3Res) return;
    try {
      await this.sendRequest('session/set_mode', {
        sessionId: this.sessionId,
        modeId,
      });
    } catch {
      // Optional ACP method
    }
  }

  cancel(): void {
    if (!this.isAlive || !this.sessionId) return;
    this.sendNotification('session/cancel', {
      sessionId: this.sessionId,
    });
  }

  dispose(): void {
    this.cleanupTerminals();
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
    this.sessionId = null;
  }

  private sendRaw(payload: object): void {
    if (!this.proc || !this.proc.stdin.writable) {
      throw new Error('ACP stdin 不可写，进程未运行');
    }
    this.proc.stdin.write(`${JSON.stringify(payload)}\n`, 'utf8');
  }

  private sendNotification(method: string, params?: Record<string, unknown>): void {
    const msg: JsonRpcNotification = { jsonrpc: '2.0', method, ...(params ? { params } : {}) };
    this.sendRaw(msg);
  }

  private sendRequest(method: string, params?: Record<string, unknown>): Promise<unknown> {
    const id = this.nextId++;
    const msg: JsonRpcRequest = { jsonrpc: '2.0', id, method, ...(params ? { params } : {}) };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      try {
        this.sendRaw(msg);
      } catch (err) {
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private sendResponse(id: number | string, result?: unknown, error?: { code: number; message: string }): void {
    const msg: JsonRpcResponse = error
      ? { jsonrpc: '2.0', id, error }
      : { jsonrpc: '2.0', id, result: result ?? null };
    try {
      this.sendRaw(msg);
    } catch {
      // ignore write errors if process exited
    }
  }

  private rejectAllPending(err: Error): void {
    for (const [id, item] of this.pending.entries()) {
      this.pending.delete(id);
      item.reject(err);
    }
  }

  private handleIncoming(msg: Record<string, unknown>): void {
    const hasId = msg.id !== undefined && msg.id !== null;
    const hasMethod = typeof msg.method === 'string';

    // Response to our request
    if (hasId && !hasMethod) {
      const id = msg.id as number | string;
      const pending = this.pending.get(id);
      if (!pending) return;
      this.pending.delete(id);
      if (msg.error && typeof msg.error === 'object') {
        const errObj = msg.error as { message?: string; code?: number };
        pending.reject(new Error(errObj.message || `ACP error (${errObj.code ?? -1}) in ${pending.method}`));
      } else {
        pending.resolve(msg.result);
      }
      return;
    }

    // Notification from agent
    if (!hasId && hasMethod) {
      const method = msg.method as string;
      const params = (msg.params || {}) as Record<string, unknown>;
      if (method === 'session/update') {
        const updateObj = params.update as Record<string, unknown> | undefined;
        const kind = (updateObj?.sessionUpdate as string | undefined) || '';
        if (this.isReplayingHistory) {
          if (REPLAYED_HISTORY_UPDATES.has(kind)) return;
          if (kind === 'session_info_update') {
            const kiroMeta = (updateObj?._meta as { kiro?: Record<string, unknown> } | undefined)?.kiro;
            // Only replay context_usage so resumed threads restore exact occupancy without double-counting credits/compactions
            if (kiroMeta?.kind !== 'context_usage' && !kiroMeta?.contextUsage) return;
          }
        }
        this.callbacks.onSessionUpdate(params);
      }
      return;
    }

    // Bidirectional request from agent to client
    if (hasId && hasMethod) {
      const id = msg.id as number | string;
      const method = msg.method as string;
      const params = (msg.params || {}) as Record<string, unknown>;
      void this.handleAgentRequest(id, method, params);
    }
  }

  private async handleAgentRequest(
    id: number | string,
    method: string,
    params: Record<string, unknown>
  ): Promise<void> {
    try {
      // Kiro CLI v3 asks client for terminal shell type during session initialization
      if (method === '_kiro/terminal/shell_type') {
        this.sendResponse(id, {
          shellType: process.platform === 'win32' ? 'powershell' : 'bash',
        });
        return;
      }

      if (method === 'session/request_permission') {
        const result = await this.callbacks.onPermissionRequest(params);
        this.sendResponse(id, result);
        return;
      }

      if (method === 'fs/read_text_file') {
        const targetPath = String(params.path || '');
        const resolved = path.isAbsolute(targetPath) ? targetPath : path.resolve(this.cwd, targetPath);
        const content = fs.readFileSync(resolved, 'utf8');
        const line = typeof params.line === 'number' ? params.line : undefined;
        const limit = typeof params.limit === 'number' ? params.limit : undefined;
        if (line !== undefined || limit !== undefined) {
          const lines = content.split(/\r?\n/);
          const startIdx = Math.max(0, (line ?? 1) - 1);
          const sliced = limit ? lines.slice(startIdx, startIdx + limit) : lines.slice(startIdx);
          this.sendResponse(id, { content: sliced.join('\n') });
        } else {
          this.sendResponse(id, { content });
        }
        return;
      }

      if (method === 'fs/write_text_file') {
        const targetPath = String(params.path || '');
        const content = String(params.content ?? '');
        const resolved = path.isAbsolute(targetPath) ? targetPath : path.resolve(this.cwd, targetPath);
        fs.mkdirSync(path.dirname(resolved), { recursive: true });
        fs.writeFileSync(resolved, content, 'utf8');
        this.sendResponse(id, {});
        return;
      }

      if (method === 'terminal/create') {
        const terminalId = `term-${this.terminalCounter++}`;
        const command = String(params.command || '');
        const args = Array.isArray(params.args) ? params.args.map(String) : [];
        const cwd = typeof params.cwd === 'string' && params.cwd ? params.cwd : this.cwd;
        const proc = spawn(command, args, {
          cwd,
          shell: args.length === 0,
          windowsHide: true,
          env: { ...process.env },
        });
        let output = '';
        let exited = false;
        let exitCode: number | null = null;
        let resolveExit!: (val: { exitCode: number | null }) => void;
        const exitPromise = new Promise<{ exitCode: number | null }>((r) => {
          resolveExit = r;
        });

        proc.stdout.on('data', (d: Buffer) => {
          output += d.toString('utf8');
          if (output.length > 512 * 1024) output = output.slice(-512 * 1024);
        });
        proc.stderr.on('data', (d: Buffer) => {
          output += d.toString('utf8');
          if (output.length > 512 * 1024) output = output.slice(-512 * 1024);
        });
        proc.on('exit', (code) => {
          exited = true;
          exitCode = code ?? 0;
          resolveExit({ exitCode });
        });

        this.terminals.set(terminalId, {
          proc,
          get output() {
            return output;
          },
          get exited() {
            return exited;
          },
          get exitCode() {
            return exitCode;
          },
          exitPromise,
        });
        this.sendResponse(id, { terminalId });
        return;
      }

      if (method === 'terminal/output') {
        const term = this.terminals.get(String(params.terminalId || ''));
        if (!term) {
          this.sendResponse(id, undefined, { code: -32602, message: 'Unknown terminalId' });
          return;
        }
        this.sendResponse(id, {
          output: term.output,
          truncated: false,
          ...(term.exited ? { exitStatus: { exitCode: term.exitCode ?? 0 } } : {}),
        });
        return;
      }

      if (method === 'terminal/wait_for_exit') {
        const term = this.terminals.get(String(params.terminalId || ''));
        if (!term) {
          this.sendResponse(id, undefined, { code: -32602, message: 'Unknown terminalId' });
          return;
        }
        const { exitCode } = await term.exitPromise;
        this.sendResponse(id, { exitCode: exitCode ?? 0 });
        return;
      }

      if (method === 'terminal/kill') {
        const term = this.terminals.get(String(params.terminalId || ''));
        if (term) {
          try {
            term.proc.kill();
          } catch {
            // ignore
          }
        }
        this.sendResponse(id, {});
        return;
      }

      if (method === 'terminal/release') {
        const termId = String(params.terminalId || '');
        const term = this.terminals.get(termId);
        if (term) {
          try {
            term.proc.kill();
          } catch {
            // ignore
          }
          this.terminals.delete(termId);
        }
        this.sendResponse(id, {});
        return;
      }

      this.sendResponse(id, undefined, {
        code: -32601,
        message: `Method not implemented: ${method}`,
      });
    } catch (err) {
      this.sendResponse(id, undefined, {
        code: -32000,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private cleanupTerminals(): void {
    for (const [, term] of this.terminals.entries()) {
      try {
        term.proc.kill();
      } catch {
        // ignore
      }
    }
    this.terminals.clear();
  }
}
