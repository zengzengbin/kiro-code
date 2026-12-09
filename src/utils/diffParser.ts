export interface ParsedDiffLine {
  type: 'meta' | 'hunk' | 'add' | 'del' | 'context';
  content: string;
  oldLine?: number;
  newLine?: number;
}

export function parseUnifiedDiff(diffText: string): ParsedDiffLine[] {
  if (!diffText.trim()) return [];
  const lines = diffText.split(/\r?\n/);
  const result: ParsedDiffLine[] = [];
  let oldNum = 0;
  let newNum = 0;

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
      result.push({ type: 'hunk', content: line });
      continue;
    }

    if (line.startsWith('+')) {
      result.push({ type: 'add', content: line.slice(1), newLine: newNum++ });
      continue;
    }

    if (line.startsWith('-')) {
      result.push({ type: 'del', content: line.slice(1), oldLine: oldNum++ });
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
    });
  }

  return result;
}
