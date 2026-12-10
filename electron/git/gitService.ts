import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { extractHunkPatch } from '@shared/diffPatch';
import type { GitFileChange, GitStatusSummary, GitWorktreeInfo, WorkspaceFileEntry } from '@shared/types';

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[], timeout = 12000): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      timeout,
      windowsHide: true,
      maxBuffer: 10 * 1024 * 1024,
    });
    return { ok: true, stdout, stderr };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: e.stdout || '',
      stderr: e.stderr || e.message || '',
    };
  }
}

export async function isGitRepository(cwd: string): Promise<{ isGitRepo: boolean; branch?: string }> {
  const res = await git(cwd, ['rev-parse', '--is-inside-work-tree']);
  if (!res.ok || res.stdout.trim() !== 'true') {
    return { isGitRepo: false };
  }
  const branchRes = await git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
  return {
    isGitRepo: true,
    branch: branchRes.ok ? branchRes.stdout.trim() : 'HEAD',
  };
}

function parseNumstat(output: string): Map<string, { additions: number; deletions: number }> {
  const map = new Map<string, { additions: number; deletions: number }>();
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    const add = parts[0] === '-' ? 0 : Number.parseInt(parts[0], 10) || 0;
    const del = parts[1] === '-' ? 0 : Number.parseInt(parts[1], 10) || 0;
    const filePath = parts.slice(2).join('\t').trim();
    const prev = map.get(filePath) || { additions: 0, deletions: 0 };
    map.set(filePath, { additions: prev.additions + add, deletions: prev.deletions + del });
  }
  return map;
}

export async function getGitStatusSummary(cwd: string): Promise<GitStatusSummary> {
  const repo = await isGitRepository(cwd);
  if (!repo.isGitRepo) {
    return {
      isGitRepo: false,
      branch: '',
      ahead: 0,
      behind: 0,
      files: [],
      totalAdditions: 0,
      totalDeletions: 0,
    };
  }

  const [statusRes, unstagedStatRes, stagedStatRes] = await Promise.all([
    git(cwd, ['status', '--porcelain=v1', '-b', '-uall']),
    git(cwd, ['diff', '--numstat']),
    git(cwd, ['diff', '--cached', '--numstat']),
  ]);

  let branch = repo.branch || 'HEAD';
  let ahead = 0;
  let behind = 0;
  const unstagedStats = parseNumstat(unstagedStatRes.stdout);
  const stagedStats = parseNumstat(stagedStatRes.stdout);

  const files: GitFileChange[] = [];
  const lines = statusRes.stdout.split(/\r?\n/).filter(Boolean);

  for (const line of lines) {
    if (line.startsWith('## ')) {
      const header = line.slice(3).trim();
      const branchMatch = header.match(/^([^.\s]+)/);
      if (branchMatch) branch = branchMatch[1];
      const aheadMatch = header.match(/ahead (\d+)/);
      const behindMatch = header.match(/behind (\d+)/);
      if (aheadMatch) ahead = Number.parseInt(aheadMatch[1], 10);
      if (behindMatch) behind = Number.parseInt(behindMatch[1], 10);
      continue;
    }

    if (line.length < 4) continue;
    const x = line[0];
    const y = line[1];
    let rawPath = line.slice(3).trim();
    let oldPath: string | undefined;
    if (rawPath.includes(' -> ')) {
      const [from, to] = rawPath.split(' -> ');
      oldPath = from;
      rawPath = to;
    }
    rawPath = rawPath.replace(/^"|"$/g, '');

    if (x === '?' && y === '?') {
      let lineCount = 0;
      try {
        const full = path.join(cwd, rawPath);
        if (fs.existsSync(full) && fs.statSync(full).size < 512 * 1024) {
          lineCount = fs.readFileSync(full, 'utf8').split(/\r?\n/).length;
        }
      } catch {
        // ignore binary/unreadable
      }
      files.push({
        path: rawPath,
        status: '?',
        staged: false,
        additions: lineCount,
        deletions: 0,
      });
      continue;
    }

    const staged = x !== ' ' && x !== '?';
    const statusChar = (y !== ' ' ? y : x) as GitFileChange['status'];
    const s1 = stagedStats.get(rawPath) || { additions: 0, deletions: 0 };
    const s2 = unstagedStats.get(rawPath) || { additions: 0, deletions: 0 };
    files.push({
      path: rawPath,
      oldPath,
      status: ['M', 'A', 'D', 'R', 'U'].includes(statusChar) ? statusChar : 'M',
      staged,
      additions: s1.additions + s2.additions,
      deletions: s1.deletions + s2.deletions,
    });
  }

  let totalAdditions = 0;
  let totalDeletions = 0;
  for (const f of files) {
    totalAdditions += f.additions;
    totalDeletions += f.deletions;
  }

  return {
    isGitRepo: true,
    branch,
    ahead,
    behind,
    files,
    totalAdditions,
    totalDeletions,
  };
}

export async function getFileDiff(cwd: string, filePath: string, status?: string): Promise<string> {
  if (status === '?') {
    const full = path.join(cwd, filePath);
    if (!fs.existsSync(full)) return '';
    const stat = fs.statSync(full);
    if (stat.size > 512 * 1024) {
      return `--- /dev/null\n+++ b/${filePath}\n@@ -0,0 +1,1 @@\n+[File too large to preview (${Math.round(stat.size / 1024)} KB)]`;
    }
    const content = fs.readFileSync(full, 'utf8');
    const lines = content.split(/\r?\n/);
    const body = lines.map((l) => `+${l}`).join('\n');
    return `--- /dev/null\n+++ b/${filePath}\n@@ -0,0 +1,${lines.length} @@\n${body}`;
  }

  // Try unified diff against HEAD first so both staged & unstaged changes are shown like Codex
  const headDiff = await git(cwd, ['diff', 'HEAD', '--', filePath]);
  if (headDiff.ok && headDiff.stdout.trim()) {
    return headDiff.stdout;
  }
  const stagedDiff = await git(cwd, ['diff', '--cached', '--', filePath]);
  if (stagedDiff.ok && stagedDiff.stdout.trim()) {
    return stagedDiff.stdout;
  }
  const workingDiff = await git(cwd, ['diff', '--', filePath]);
  return workingDiff.stdout;
}

export async function stageFile(cwd: string, filePath: string): Promise<void> {
  const res = await git(cwd, ['add', '--', filePath]);
  if (!res.ok) throw new Error(res.stderr || '暂存文件失败');
}

export async function unstageFile(cwd: string, filePath: string): Promise<void> {
  const res = await git(cwd, ['reset', 'HEAD', '--', filePath]);
  if (!res.ok) throw new Error(res.stderr || '取消暂存失败');
}

export async function revertFile(cwd: string, filePath: string, status?: string): Promise<void> {
  if (status === '?') {
    const full = path.join(cwd, filePath);
    if (fs.existsSync(full)) {
      fs.rmSync(full, { recursive: true, force: true });
    }
    return;
  }
  const res = await git(cwd, ['checkout', 'HEAD', '--', filePath]);
  if (!res.ok) throw new Error(res.stderr || '撤销更改失败');
}

async function gitApply(cwd: string, args: string[], patch: string): Promise<{ ok: boolean; stderr: string }> {
  try {
    const p = execFileAsync('git', ['apply', '--recount', ...args], {
      cwd,
      timeout: 12000,
      windowsHide: true,
      maxBuffer: 10 * 1024 * 1024,
    });
    p.child.stdin?.end(patch);
    await p;
    return { ok: true, stderr: '' };
  } catch (err: unknown) {
    const e = err as { stderr?: string; message?: string };
    return { ok: false, stderr: e.stderr || e.message || '' };
  }
}

/** 按 hunk 暂存或撤销。基于与界面一致的 `git diff HEAD` 截取补丁。 */
export async function applyHunk(
  cwd: string,
  filePath: string,
  hunkIndex: number,
  hunkHeader: string,
  action: 'stage' | 'revert'
): Promise<void> {
  const diff = await git(cwd, ['diff', 'HEAD', '--', filePath]);
  if (!diff.ok || !diff.stdout.trim()) throw new Error('该文件没有可操作的差异（未跟踪文件请按整文件操作）');
  const patch = extractHunkPatch(diff.stdout, hunkIndex, hunkHeader);
  const res =
    action === 'stage'
      ? await gitApply(cwd, ['--cached'], patch)
      : await gitApply(cwd, ['-R'], patch);
  if (!res.ok) {
    throw new Error(
      action === 'stage'
        ? `暂存代码块失败（可能已暂存或与索引冲突）：${res.stderr.trim()}`
        : `撤销代码块失败：${res.stderr.trim()}`
    );
  }
}

export async function listWorktrees(cwd: string): Promise<GitWorktreeInfo[]> {
  const res = await git(cwd, ['worktree', 'list', '--porcelain']);
  if (!res.ok) return [];
  const list: GitWorktreeInfo[] = [];
  let current: Partial<GitWorktreeInfo> = {};

  for (const line of res.stdout.split(/\r?\n/)) {
    if (!line.trim()) {
      if (current.path) {
        list.push({
          path: current.path,
          head: current.head || '',
          branch: current.branch,
          isMain: list.length === 0,
        });
      }
      current = {};
      continue;
    }
    if (line.startsWith('worktree ')) current.path = line.slice(9).trim();
    if (line.startsWith('HEAD ')) current.head = line.slice(5).trim();
    if (line.startsWith('branch ')) current.branch = line.slice(7).trim().replace(/^refs\/heads\//, '');
  }
  if (current.path) {
    list.push({
      path: current.path,
      head: current.head || '',
      branch: current.branch,
      isMain: list.length === 0,
    });
  }
  return list;
}

export async function createWorktree(
  repoPath: string,
  nameHint?: string
): Promise<{ worktreePath: string; branch: string }> {
  const repo = await isGitRepository(repoPath);
  if (!repo.isGitRepo) {
    throw new Error('当前目录不是 Git 仓库，无法创建 Worktree');
  }
  const slug = (nameHint || 'task')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24) || 'task';
  const suffix = Math.random().toString(36).slice(2, 6);
  const branch = `kiro/${slug}-${suffix}`;
  const worktreesRoot = path.join(path.dirname(repoPath), `.${path.basename(repoPath)}-worktrees`);
  fs.mkdirSync(worktreesRoot, { recursive: true });
  const worktreePath = path.join(worktreesRoot, `${slug}-${suffix}`);

  const res = await git(repoPath, ['worktree', 'add', '-b', branch, worktreePath]);
  if (!res.ok) {
    throw new Error(res.stderr || '创建 Git Worktree 失败（请确认仓库至少有一次提交）');
  }
  return { worktreePath, branch };
}

export async function removeWorktree(repoPath: string, worktreePath: string): Promise<void> {
  const res = await git(repoPath, ['worktree', 'remove', '--force', worktreePath]);
  if (!res.ok) {
    throw new Error(res.stderr || '删除 Git Worktree 失败');
  }
}

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-electron',
  '.next',
  '.turbo',
  'target',
  '__pycache__',
  '.venv',
  'venv',
]);

export function listDirectoryEntries(rootDir: string, relDir = ''): WorkspaceFileEntry[] {
  const target = path.resolve(rootDir, relDir);
  if (!target.startsWith(path.resolve(rootDir))) return [];
  if (!fs.existsSync(target)) return [];
  const entries = fs.readdirSync(target, { withFileTypes: true });
  const results: WorkspaceFileEntry[] = [];
  for (const entry of entries) {
    if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) continue;
    const fullPath = path.join(target, entry.name);
    const relativePath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
    let size: number | undefined;
    if (entry.isFile()) {
      try {
        size = fs.statSync(fullPath).size;
      } catch {
        // ignore
      }
    }
    results.push({
      name: entry.name,
      relativePath,
      fullPath,
      isDirectory: entry.isDirectory(),
      size,
    });
  }
  return results.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function searchWorkspaceFiles(rootDir: string, query: string, limit = 30): string[] {
  const results: string[] = [];
  const q = query.trim().toLowerCase();

  function walk(dir: string, depth: number) {
    if (results.length >= limit || depth > 5) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= limit) break;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        walk(path.join(dir, entry.name), depth + 1);
      } else {
        const rel = path.relative(rootDir, path.join(dir, entry.name)).replace(/\\/g, '/');
        if (!q || rel.toLowerCase().includes(q)) {
          results.push(rel);
        }
      }
    }
  }

  walk(rootDir, 0);
  return results;
}

export function readWorkspaceFilePreview(rootDir: string, relativePath: string): { content: string; truncated: boolean } {
  const full = path.resolve(rootDir, relativePath);
  if (!full.startsWith(path.resolve(rootDir))) {
    throw new Error('无效的文件路径');
  }
  const stat = fs.statSync(full);
  const maxBytes = 256 * 1024;
  if (stat.size > maxBytes) {
    const buf = Buffer.alloc(maxBytes);
    const fd = fs.openSync(full, 'r');
    try {
      fs.readSync(fd, buf, 0, maxBytes, 0);
    } finally {
      fs.closeSync(fd);
    }
    return { content: buf.toString('utf8'), truncated: true };
  }
  return { content: fs.readFileSync(full, 'utf8'), truncated: false };
}
