import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AcpProcessClient } from '../electron/acp/client';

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
});
