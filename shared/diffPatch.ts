/** 从单文件 unified diff 中截取文件头 + 第 N 个 hunk，生成可交给 `git apply` 的补丁。 */
export function extractHunkPatch(diffText: string, hunkIndex: number, expectedHeader?: string): string {
  const lines = diffText.split('\n');
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const starts: number[] = [];
  lines.forEach((l, i) => {
    if (l.startsWith('@@')) starts.push(i);
  });
  if (hunkIndex < 0 || hunkIndex >= starts.length) {
    throw new Error('Diff 已变化，未找到对应代码块，请刷新后重试');
  }
  const begin = starts[hunkIndex];
  const end = hunkIndex + 1 < starts.length ? starts[hunkIndex + 1] : lines.length;
  if (expectedHeader !== undefined && lines[begin].replace(/\r$/, '') !== expectedHeader.replace(/\r$/, '')) {
    throw new Error('Diff 已变化，代码块不匹配，请刷新后重试');
  }
  return [...lines.slice(0, starts[0]), ...lines.slice(begin, end)].join('\n') + '\n';
}
