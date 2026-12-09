import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AcpProcessClient, buildAcpPromptBlocks } from '../electron/acp/client';

describe('AcpProcessClient (NDJSON JSON-RPC 2.0 over stdio)', () => {
  it('handles initialize, session/new, streaming updates, fs/read_text_file, and session/request_permission', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kiro-acp-mock-'));
    const sampleFile = path.join(tmpDir, 'hello.txt');
    fs.writeFileSync(sampleFile, 'hello from kiro workspace', 'utf8');

    const mockServerScript = path.join(tmpDir, 'mock-kiro-acp.cjs');
    fs.writeFileSync(
      mockServerScript,
      `
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
let nextReqId = 100;
let pendingPromptId = null;
let readFileContent = '';

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\\n');
}

rl.on('line', (line) => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentInfo: { name: 'Kiro CLI Agent', version: '3.10.0' } } });
    return;
  }
  if (msg.method === 'session/new') {
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        sessionId: 'sess-001',
        models: { availableModels: [{ modelId: 'claude-sonnet', name: 'Claude Sonnet' }], currentModelId: 'claude-sonnet' }
      }
    });
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 'sess-001',
        update: {
          sessionUpdate: 'available_commands_update',
          availableCommands: [{ name: 'review', description: 'Code review skill' }]
        }
      }
    });
    return;
  }
  if (msg.method === 'session/prompt') {
    pendingPromptId = msg.id;
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 'sess-001',
        update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Inspecting file...' } }
      }
    });
    send({
      jsonrpc: '2.0',
      id: nextReqId++,
      method: 'fs/read_text_file',
      params: { sessionId: 'sess-001', path: 'hello.txt' }
    });
    return;
  }
  if (msg.id === 100 && msg.result) {
    readFileContent = msg.result.content;
    send({
      jsonrpc: '2.0',
      id: nextReqId++,
      method: 'session/request_permission',
      params: {
        sessionId: 'sess-001',
        toolCall: { toolCallId: 'tc-1', title: 'Run tests', kind: 'execute' },
        options: [
          { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'reject_once', name: 'Reject', kind: 'reject_once' }
        ]
      }
    });
    return;
  }
  if (msg.id === 101 && msg.result) {
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 'sess-001',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'File=' + readFileContent + ' Decision=' + msg.result.outcome.optionId }
        }
      }
    });
    send({ jsonrpc: '2.0', id: pendingPromptId, result: { stopReason: 'end_turn' } });
  }
});
`,
      'utf8'
    );

    const updates: Array<Record<string, unknown>> = [];
    let permissionTitle = '';

    const client = new AcpProcessClient({
      binaryPath: process.execPath,
      customArgs: [mockServerScript],
      cwd: tmpDir,
      callbacks: {
        onSessionUpdate: (p) => updates.push(p),
        onPermissionRequest: async (params) => {
          const tc = params.toolCall as { title?: string } | undefined;
          permissionTitle = tc?.title || '';
          return { outcome: { outcome: 'selected', optionId: 'allow_once' } };
        },
      },
    });

    try {
      await client.start();
      expect(client.sessionId).toBe('sess-001');
      const res = await client.prompt('Check hello.txt');
      expect(res.stopReason).toBe('end_turn');
      expect(permissionTitle).toBe('Run tests');
      const msgUpdate = updates.find(
        (u) => (u.update as Record<string, unknown> | undefined)?.sessionUpdate === 'agent_message_chunk'
      );
      const content = (msgUpdate?.update as { content?: { text?: string } } | undefined)?.content?.text;
      expect(content).toBe('File=hello from kiro workspace Decision=allow_once');
    } finally {
      client.dispose();
      await new Promise((r) => setTimeout(r, 100));
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });

  it('resumes via session/load without re-emitting replayed history, and falls back to session/new', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kiro-acp-load-'));
    const mockServerScript = path.join(tmpDir, 'mock-kiro-acp-load.cjs');
    fs.writeFileSync(
      mockServerScript,
      `
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
function send(obj) { process.stdout.write(JSON.stringify(obj) + '\\n'); }
function update(u) { send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'sess-old', update: u } }); }
rl.on('line', (line) => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } });
  } else if (msg.method === 'session/load') {
    if (msg.params.sessionId !== 'sess-old') {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'unknown session' } });
      return;
    }
    update({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'old question' } });
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'old answer' } });
    update({ sessionUpdate: 'available_commands_update', availableCommands: [] });
    send({ jsonrpc: '2.0', id: msg.id, result: {} });
  } else if (msg.method === 'session/new') {
    send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'sess-new' } });
  }
});
`,
      'utf8'
    );

    const make = (resumeSessionId: string, updates: Array<Record<string, unknown>>) =>
      new AcpProcessClient({
        binaryPath: process.execPath,
        customArgs: [mockServerScript],
        cwd: tmpDir,
        resumeSessionId,
        callbacks: {
          onSessionUpdate: (p) => updates.push(p),
          onPermissionRequest: async () => ({ outcome: { outcome: 'cancelled' } }),
        },
      });

    const kinds = (list: Array<Record<string, unknown>>) =>
      list.map((u) => (u.update as { sessionUpdate?: string }).sessionUpdate);

    const resumedUpdates: Array<Record<string, unknown>> = [];
    const resumed = make('sess-old', resumedUpdates);
    const missingUpdates: Array<Record<string, unknown>> = [];
    const missing = make('sess-gone', missingUpdates);
    try {
      await resumed.start();
      expect(resumed.sessionId).toBe('sess-old');
      expect(resumed.resumedSession).toBe(true);
      expect(kinds(resumedUpdates)).toEqual(['available_commands_update']);

      await missing.start();
      expect(missing.sessionId).toBe('sess-new');
      expect(missing.resumedSession).toBe(false);
    } finally {
      resumed.dispose();
      missing.dispose();
      await new Promise((r) => setTimeout(r, 100));
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });

  it('builds native ACP image blocks when supported and falls back to file path notes otherwise', () => {
    const img = {
      dataBase64: 'iVBORw0KGgo=',
      mimeType: 'image/png',
      filePath: 'C:\\Users\\demo\\AppData\\Roaming\\kiro-code-gui\\kiro-code-data\\attachments\\t1\\a.png',
    };
    expect(buildAcpPromptBlocks('请分析截图', [img], true)).toEqual([
      { type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' },
      { type: 'text', text: '请分析截图' },
    ]);
    expect(buildAcpPromptBlocks('', [img], true)).toEqual([
      { type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' },
      { type: 'text', text: '请查看我发送的图片。' },
    ]);
    expect(buildAcpPromptBlocks('帮我看下', [img], false)).toEqual([
      { type: 'text', text: `帮我看下\n[附带图片: ${img.filePath}]` },
    ]);
  });
});
