import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Minus, Plus, RotateCcw } from 'lucide-react';
import { buildSplitRows, type ParsedDiffLine } from '@/utils/diffParser';

export type DiffViewMode = 'unified' | 'split';
export type HunkOp = 'stage' | 'unstage' | 'revert';

/** 变更行总数超过该值时，默认折叠除第一个以外的所有代码块 */
export const LARGE_DIFF_THRESHOLD = 400;

interface Props {
  lines: ParsedDiffLine[];
  mode: DiffViewMode;
  /** 该分区允许的代码块操作（空数组则不显示按钮） */
  ops: HunkOp[];
  onHunkAction: (hunkIndex: number, header: string, action: HunkOp) => void;
}

const numCls = 'w-9 shrink-0 select-none pr-2 text-right text-[10.5px] text-[var(--text-muted)] opacity-60';

function rowTone(type?: ParsedDiffLine['type']): string {
  if (type === 'add') return 'bg-[var(--diff-add-bg)] text-[var(--diff-add-text)]';
  if (type === 'del') return 'bg-[var(--diff-del-bg)] text-[var(--diff-del-text)]';
  if (type === 'context') return 'text-[var(--text-primary)]';
  return 'bg-[var(--bg-subtle)] opacity-40';
}

export const DiffViewer: React.FC<Props> = ({ lines, mode, ops, onHunkAction }) => {
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());

  const hunkCount = useMemo(() => lines.filter((l) => l.type === 'hunk').length, [lines]);
  const hunkSizes = useMemo(() => {
    const m = new Map<number, number>();
    for (const l of lines) {
      if (l.hunkIndex !== undefined && (l.type === 'add' || l.type === 'del')) {
        m.set(l.hunkIndex, (m.get(l.hunkIndex) || 0) + 1);
      }
    }
    return m;
  }, [lines]);

  useEffect(() => {
    const changed = lines.filter((l) => l.type === 'add' || l.type === 'del').length;
    if (changed > LARGE_DIFF_THRESHOLD && hunkCount > 1) {
      setCollapsed(new Set(Array.from({ length: hunkCount - 1 }, (_, i) => i + 1)));
    } else {
      setCollapsed(new Set());
    }
  }, [lines, hunkCount]);

  const toggle = (idx: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });

  const renderHunkHeader = (line: ParsedDiffLine, key: string | number) => {
    const idx = line.hunkIndex ?? 0;
    const isCollapsed = collapsed.has(idx);
    return (
      <div
        key={key}
        className="sticky left-0 my-1 flex items-center gap-2 bg-[var(--diff-hunk-bg)] px-2 py-0.5 text-[11px] text-[var(--diff-hunk-text)]"
      >
        <button type="button" onClick={() => toggle(idx)} title={isCollapsed ? '展开代码块' : '折叠代码块'} className="shrink-0">
          {isCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
        <span className="min-w-0 flex-1 truncate">{line.content}</span>
        {isCollapsed && <span className="shrink-0 text-[10.5px] opacity-70">{hunkSizes.get(idx) || 0} 行改动</span>}
        {ops.length > 0 && (
          <span className="flex shrink-0 items-center gap-0.5">
            {ops.includes('stage') && (
              <button
                type="button"
                onClick={() => onHunkAction(idx, line.content, 'stage')}
                title="暂存此代码块"
                className="flex items-center gap-0.5 rounded px-1 py-0.5 hover:bg-[var(--bg-hover)]"
              >
                <Plus className="h-3 w-3" />
                暂存
              </button>
            )}
            {ops.includes('unstage') && (
              <button
                type="button"
                onClick={() => onHunkAction(idx, line.content, 'unstage')}
                title="取消暂存此代码块"
                className="flex items-center gap-0.5 rounded px-1 py-0.5 hover:bg-[var(--bg-hover)]"
              >
                <Minus className="h-3 w-3" />
                取消暂存
              </button>
            )}
            {ops.includes('revert') && (
              <button
                type="button"
                onClick={() => onHunkAction(idx, line.content, 'revert')}
                title="撤销此代码块（可撤回）"
                className="flex items-center gap-0.5 rounded px-1 py-0.5 hover:bg-rose-500/10 hover:text-rose-500"
              >
                <RotateCcw className="h-3 w-3" />
                撤销
              </button>
            )}
          </span>
        )}
      </div>
    );
  };

  const metaRow = (line: ParsedDiffLine, key: string | number) => (
    <div key={key} className="px-3 py-0.5 text-[10.5px] text-[var(--text-muted)]">
      {line.content}
    </div>
  );

  const toolbar = hunkCount > 1 && (
    <div className="sticky left-0 flex items-center justify-end gap-2 px-2 py-0.5 text-[10.5px] text-[var(--text-muted)]">
      <button type="button" className="hover:text-[var(--text-primary)]" onClick={() => setCollapsed(new Set())}>
        全部展开
      </button>
      <button
        type="button"
        className="hover:text-[var(--text-primary)]"
        onClick={() => setCollapsed(new Set(Array.from({ length: hunkCount }, (_, i) => i)))}
      >
        全部折叠
      </button>
    </div>
  );

  if (mode === 'unified') {
    return (
      <div className="min-w-max py-1">
        {toolbar}
        {lines.map((line, idx) => {
          if (line.type === 'meta') return metaRow(line, idx);
          if (line.type === 'hunk') return renderHunkHeader(line, idx);
          if (line.hunkIndex !== undefined && collapsed.has(line.hunkIndex)) return null;
          const sign = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
          return (
            <div key={idx} className={`flex whitespace-pre ${rowTone(line.type)}`}>
              <span className={numCls}>{line.oldLine ?? ''}</span>
              <span className={numCls}>{line.newLine ?? ''}</span>
              <span className="w-4 shrink-0 select-none text-center opacity-80">{sign}</span>
              <span className="pr-4">{line.content}</span>
            </div>
          );
        })}
      </div>
    );
  }

  const rows = buildSplitRows(lines);
  const cell = (l: ParsedDiffLine | undefined, side: 'l' | 'r') => (
    <div className={`flex min-w-[340px] whitespace-pre ${rowTone(l?.type)} ${side === 'l' ? 'border-r border-[var(--border-color)]' : ''}`}>
      <span className={numCls}>{(side === 'l' ? l?.oldLine : l?.newLine) ?? ''}</span>
      <span className="w-4 shrink-0 select-none text-center opacity-80">
        {l ? (l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' ') : ''}
      </span>
      <span className="pr-4">{l?.content ?? ''}</span>
    </div>
  );

  return (
    <div className="min-w-max py-1">
      {toolbar}
      {rows.map((row, idx) => {
        if (row.kind !== 'code') {
          return row.kind === 'meta' ? metaRow(row.line, idx) : renderHunkHeader(row.line, idx);
        }
        if (row.hunkIndex !== undefined && collapsed.has(row.hunkIndex)) return null;
        return (
          <div key={idx} className="grid grid-cols-2">
            {cell(row.left, 'l')}
            {cell(row.right, 'r')}
          </div>
        );
      })}
    </div>
  );
};
