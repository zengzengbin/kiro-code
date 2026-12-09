import React, { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { RotateCw, Terminal as TerminalIcon, X } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';

export const TerminalPanel: React.FC = () => {
  const { threads, projects, activeThreadId, activeProjectId, settings, setTerminalOpen } = useAppStore();
  const activeThread = threads.find((t) => t.id === activeThreadId) || null;
  const activeProject = projects.find((p) => p.id === (activeThread?.projectId || activeProjectId)) || null;
  const cwd = activeThread?.cwd || activeProject?.path || '';

  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const termIdRef = useRef<string | null>(null);

  const isDark =
    settings.theme === 'dark' ||
    (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  const spawnTerminal = async () => {
    if (!cwd || !containerRef.current) return;

    if (termIdRef.current) {
      void window.kiroApi.disposeTerminal(termIdRef.current);
      termIdRef.current = null;
    }
    termRef.current?.dispose();

    const term = new Terminal({
      fontSize: 12.5,
      fontFamily: 'Cascadia Code, Consolas, Menlo, monospace',
      cursorBlink: true,
      theme: isDark
        ? {
            background: '#111216',
            foreground: '#e5e7eb',
            cursor: '#f3f4f6',
          }
        : {
            background: '#fafafa',
            foreground: '#18181b',
            cursor: '#18181b',
          },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(containerRef.current);
    fit.fit();

    termRef.current = term;
    fitRef.current = fit;

    const id = await window.kiroApi.createTerminal(cwd, term.cols, term.rows);
    termIdRef.current = id;

    term.onData((data) => {
      if (termIdRef.current) {
        void window.kiroApi.writeTerminal(termIdRef.current, data);
      }
    });
  };

  useEffect(() => {
    void spawnTerminal();

    const off = window.kiroApi.onTerminalEvent((ev) => {
      if (ev.terminalId !== termIdRef.current) return;
      if (ev.type === 'data' && ev.data) {
        termRef.current?.write(ev.data);
      } else if (ev.type === 'exit') {
        termRef.current?.writeln(`\r\n\x1b[90m[进程已退出 code=${ev.exitCode ?? 0}]\x1b[0m`);
      }
    });

    const observer = new ResizeObserver(() => {
      if (fitRef.current && termRef.current) {
        fitRef.current.fit();
        if (termIdRef.current) {
          void window.kiroApi.resizeTerminal(termIdRef.current, termRef.current.cols, termRef.current.rows);
        }
      }
    });
    if (containerRef.current) observer.observe(containerRef.current);

    return () => {
      off();
      observer.disconnect();
      if (termIdRef.current) {
        void window.kiroApi.disposeTerminal(termIdRef.current);
        termIdRef.current = null;
      }
      termRef.current?.dispose();
    };
  }, [cwd, isDark]);

  return (
    <div className="flex h-56 shrink-0 flex-col border-t border-[var(--border-color)] bg-[var(--bg-sidebar)]">
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-[var(--border-color)] px-3 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <TerminalIcon className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span className="font-medium text-[var(--text-primary)]">终端</span>
          <span className="truncate font-mono text-[11px] text-[var(--text-muted)]">{cwd}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void spawnTerminal()}
            title="重启终端"
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setTerminalOpen(false)}
            title="关闭终端面板"
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div ref={containerRef} className="flex-1 overflow-hidden p-1.5" />
    </div>
  );
};
