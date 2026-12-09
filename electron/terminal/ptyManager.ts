import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import type { TerminalEvent } from '@shared/types';

interface PtyInstance {
  write: (data: string) => void;
  resize: (cols: number, rows: number) => void;
  kill: () => void;
}

type NodePtyModule = {
  spawn: (
    file: string,
    args: string[],
    options: { name?: string; cols?: number; rows?: number; cwd?: string; env?: Record<string, string | undefined> }
  ) => {
    onData: (cb: (data: string) => void) => void;
    onExit: (cb: (e: { exitCode: number }) => void) => void;
    write: (data: string) => void;
    resize: (cols: number, rows: number) => void;
    kill: () => void;
  };
};

let cachedNodePty: NodePtyModule | null | undefined;

function tryLoadNodePty(): NodePtyModule | null {
  if (cachedNodePty !== undefined) return cachedNodePty;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedNodePty = require('node-pty') as NodePtyModule;
  } catch {
    cachedNodePty = null;
  }
  return cachedNodePty;
}

export class TerminalManager {
  private readonly sessions = new Map<string, PtyInstance>();
  private readonly emit: (event: TerminalEvent) => void;

  constructor(emit: (event: TerminalEvent) => void) {
    this.emit = emit;
  }

  create(cwd: string, cols = 100, rows = 24): string {
    const id = crypto.randomUUID();
    const shell =
      process.platform === 'win32'
        ? process.env.ComSpec?.toLowerCase().includes('cmd')
          ? 'powershell.exe'
          : 'powershell.exe'
        : process.env.SHELL || '/bin/bash';
    const args = process.platform === 'win32' ? ['-NoLogo'] : [];

    const nodePty = tryLoadNodePty();
    if (nodePty) {
      try {
        const ptyProc = nodePty.spawn(shell, args, {
          name: 'xterm-256color',
          cols,
          rows,
          cwd,
          env: { ...process.env },
        });
        ptyProc.onData((data) => this.emit({ terminalId: id, type: 'data', data }));
        ptyProc.onExit(({ exitCode }) => {
          this.sessions.delete(id);
          this.emit({ terminalId: id, type: 'exit', exitCode });
        });
        this.sessions.set(id, {
          write: (data) => ptyProc.write(data),
          resize: (c, r) => ptyProc.resize(c, r),
          kill: () => ptyProc.kill(),
        });
        return id;
      } catch {
        // fallback to child_process below
      }
    }

    // Graceful fallback when native node-pty binary isn't built for current Electron ABI
    const proc: ChildProcessWithoutNullStreams = spawn(shell, args, {
      cwd,
      env: { ...process.env },
      windowsHide: true,
    });

    const send = (chunk: Buffer) => {
      const text = chunk.toString('utf8').replace(/\r?\n/g, '\r\n');
      this.emit({ terminalId: id, type: 'data', data: text });
    };

    proc.stdout.on('data', send);
    proc.stderr.on('data', send);
    proc.on('exit', (code) => {
      this.sessions.delete(id);
      this.emit({ terminalId: id, type: 'exit', exitCode: code ?? 0 });
    });

    this.emit({
      terminalId: id,
      type: 'data',
      data: `\x1b[90m[Kiro Code Terminal — ${cwd}]\x1b[0m\r\n`,
    });

    this.sessions.set(id, {
      write: (data) => {
        if (data === '\r') {
          proc.stdin.write('\r\n');
          this.emit({ terminalId: id, type: 'data', data: '\r\n' });
        } else {
          proc.stdin.write(data);
        }
      },
      resize: () => {
        // no-op for non-pty fallback
      },
      kill: () => {
        proc.kill();
      },
    });

    return id;
  }

  write(terminalId: string, data: string): void {
    this.sessions.get(terminalId)?.write(data);
  }

  resize(terminalId: string, cols: number, rows: number): void {
    this.sessions.get(terminalId)?.resize(cols, rows);
  }

  dispose(terminalId: string): void {
    const s = this.sessions.get(terminalId);
    if (s) {
      s.kill();
      this.sessions.delete(terminalId);
    }
  }

  disposeAll(): void {
    for (const [id, s] of this.sessions.entries()) {
      s.kill();
      this.sessions.delete(id);
    }
  }
}
