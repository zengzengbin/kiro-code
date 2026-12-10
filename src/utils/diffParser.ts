export interface ParsedDiffLine {
  type: 'meta' | 'hunk' | 'add' | 'del' | 'context';
  content: string;
  oldLine?: number;
  newLine?: number;
  /** 所属 hunk 序号（hunk 头行及其后的内容行才有） */
  hunkIndex?: number;
}

export type SplitRow =
  | { kind: 'meta' | 'hunk'; line: ParsedDiffLine }
  | { kind: 'code'; left?: ParsedDiffLine; right?: ParsedDiffLine; hunkIndex?: number };

/** 把统一视图的行转换为左右分栏行：连续的删除/新增块按行配对。 */
export function buildSplitRows(lines: ParsedDiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let dels: ParsedDiffLine[] = [];
  let adds: ParsedDiffLine[] = [];
  const flush = () => {
    const n = Math.max(dels.length, adds.length);
    for (let i = 0; i < n; i++) {
      rows.push({ kind: 'code', left: dels[i], right: adds[i], hunkIndex: (dels[i] || adds[i]).hunkIndex });
    }
    dels = [];
    adds = [];
  };
  for (const line of lines) {
    if (line.type === 'del') dels.push(line);
    else if (line.type === 'add') adds.push(line);
    else {
      flush();
      if (line.type === 'context') {
        rows.push({ kind: 'code', left: line, right: line, hunkIndex: line.hunkIndex });
      } else {
        rows.push({ kind: line.type, line });
      }
    }
  }
  flush();
  return rows;
}

export function parseUnifiedDiff(diffText: string): ParsedDiffLine[] {
  if (!diffText.trim()) return [];
  const lines = diffText.split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  const result: ParsedDiffLine[] = [];
  let oldNum = 0;
  let newNum = 0;
  let hunkIdx = -1;

  for (const line of lines) {
    if (
      line.startsWith('diff --git ') ||
      line.startsWith('index ') ||
      line.startsWith('--- ') ||
      line.startsWith('+++ ') ||
      line.startsWith('new file mode') ||
      line.startsWith('deleted file mode')
    ) {
      result.push({ type: 'meta', content: line });
      continue;
    }

    if (line.startsWith('@@')) {
      const m = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (m) {
        oldNum = Number.parseInt(m[1], 10);
        newNum = Number.parseInt(m[2], 10);
      }
      hunkIdx++;
      result.push({ type: 'hunk', content: line, hunkIndex: hunkIdx });
      continue;
    }

    if (line.startsWith('+')) {
      result.push({ type: 'add', content: line.slice(1), newLine: newNum++, hunkIndex: hunkIdx });
      continue;
    }

    if (line.startsWith('-')) {
      result.push({ type: 'del', content: line.slice(1), oldLine: oldNum++, hunkIndex: hunkIdx });
      continue;
    }

    if (line.startsWith('\\')) {
      result.push({ type: 'meta', content: line });
      continue;
    }

    result.push({
      type: 'context',
      content: line.startsWith(' ') ? line.slice(1) : line,
      oldLine: oldNum > 0 ? oldNum++ : undefined,
      newLine: newNum > 0 ? newNum++ : undefined,
      hunkIndex: hunkIdx >= 0 ? hunkIdx : undefined,
    });
  }

  return result;
}
