import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { CleanupResult, StorageDiskSummary } from '@shared/types';
import { findKiroBinary } from '../kiro/discovery';
import type { AppStore } from './store';

const execFileAsync = promisify(execFile);

/**
 * Strictly whitelisted metadata directories belonging ONLY to Kiro CLI cache/logs.
 * NEVER touches user project folders, git repos, worktrees, or business outputs.
 */
function getKiroMetadataDirs(): { sessionsDir: string; logsDir: string } {
  const kiroHome = path.join(os.homedir(), '.kiro');
  return {
    sessionsDir: path.join(kiroHome, 'sessions'),
    logsDir: path.join(kiroHome, 'logs'),
  };
}

function measureDir(dirPath: string, olderThanMs?: number): { totalBytes: number; oldBytes: number; oldEntries: string[] } {
  if (!fs.existsSync(dirPath)) return { totalBytes: 0, oldBytes: 0, oldEntries: [] };
  const now = Date.now();
  let totalBytes = 0;
  let oldBytes = 0;
  const oldEntries: string[] = [];

  const getSizeRecursive = (target: string): number => {
    try {
      const st = fs.statSync(target);
      if (st.isFile()) return st.size;
      if (st.isDirectory()) {
        let sum = 0;
        for (const child of fs.readdirSync(target)) {
          sum += getSizeRecursive(path.join(target, child));
        }
        return sum;
      }
    } catch {
      // ignore unreadable
    }
    return 0;
  };

  try {
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      const full = path.join(dirPath, entry.name);
      const size = getSizeRecursive(full);
      totalBytes += size;
      if (olderThanMs !== undefined) {
        try {
          const st = fs.statSync(full);
          if (now - st.mtimeMs >= olderThanMs) {
            oldBytes += size;
            oldEntries.push(full);
          }
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }

  return { totalBytes, oldBytes, oldEntries };
}

export function inspectStorageDiskUsage(store: AppStore, retentionDays?: number): StorageDiskSummary {
  const days = retentionDays ?? (store.getSettings().autoArchiveDays || 14);
  const olderThanMs = Math.max(1, days) * 24 * 60 * 60 * 1000;
  const state = store.getState();

  const archivedThreads = state.threads.filter((t) => Boolean(t.archivedAt));
  const activeThreadCount = state.threads.length - archivedThreads.length;

  let archivedTimelineBytes = 0;
  for (const t of archivedThreads) {
    const tl = state.timelines[t.id];
    if (tl) {
      archivedTimelineBytes += Buffer.byteLength(JSON.stringify(tl), 'utf8');
    }
    archivedTimelineBytes += Buffer.byteLength(JSON.stringify(t), 'utf8');
  }

  let stateFileBytes = 0;
  try {
    if (fs.existsSync(store.getFilePath())) {
      stateFileBytes = fs.statSync(store.getFilePath()).size;
    }
  } catch {
    // ignore
  }

  const { sessionsDir, logsDir } = getKiroMetadataDirs();
  const sessStat = measureDir(sessionsDir, olderThanMs);
  const logStat = measureDir(logsDir, olderThanMs);

  return {
    archivedThreadCount: archivedThreads.length,
    activeThreadCount,
    archivedTimelineBytes,
    stateFileBytes,
    kiroSessionsBytes: sessStat.totalBytes,
    kiroLogsBytes: logStat.totalBytes,
    oldKiroSessionsCount: sessStat.oldEntries.length,
    oldKiroSessionsBytes: sessStat.oldBytes,
    oldKiroLogsCount: logStat.oldEntries.length,
    oldKiroLogsBytes: logStat.oldBytes,
    totalCleanableBytes: archivedTimelineBytes + sessStat.oldBytes + logStat.oldBytes,
  };
}

export async function cleanArchivedAndOldCaches(
  store: AppStore,
  options: {
    purgeArchivedThreads?: boolean;
    cleanOldKiroSessions?: boolean;
    cleanOldKiroLogs?: boolean;
    olderThanDays?: number;
  }
): Promise<CleanupResult> {
  const days = options.olderThanDays ?? (store.getSettings().autoArchiveDays || 14);
  const olderThanMs = Math.max(1, days) * 24 * 60 * 60 * 1000;
  const { sessionsDir, logsDir } = getKiroMetadataDirs();

  let removedArchivedThreads = 0;
  let removedKiroSessionFiles = 0;
  let removedKiroLogFiles = 0;
  let freedBytes = 0;

  // 1. Purge archived conversation timelines in Kiro Code state.json + ask kiro-cli to delete linked sessions
  if (options.purgeArchivedThreads) {
    const purged = store.purgeArchivedThreads();
    removedArchivedThreads = purged.removedCount;
    freedBytes += purged.freedBytes;

    const bin = findKiroBinary(store.getSettings().kiroBinaryPath);
    if (bin && purged.sessionIds.length > 0) {
      for (const sid of purged.sessionIds) {
        try {
          await execFileAsync(bin, ['chat', '--delete-session', sid], {
            timeout: 5000,
            windowsHide: true,
          });
        } catch {
          // Best-effort; session may already be deleted or v3-only
        }
      }
    }
  }

  // 2. Clean expired raw session cache entries ONLY inside ~/.kiro/sessions
  if (options.cleanOldKiroSessions) {
    const sessStat = measureDir(sessionsDir, olderThanMs);
    for (const full of sessStat.oldEntries) {
      const resolved = path.resolve(full);
      if (!resolved.startsWith(path.resolve(sessionsDir) + path.sep)) continue;
      try {
        const sizeBefore = measureDir(resolved).totalBytes || (fs.statSync(resolved).isFile() ? fs.statSync(resolved).size : 0);
        fs.rmSync(resolved, { recursive: true, force: true });
        removedKiroSessionFiles += 1;
        freedBytes += sizeBefore;
      } catch {
        // ignore locked files
      }
    }
  }

  // 3. Clean expired CLI logs ONLY inside ~/.kiro/logs
  if (options.cleanOldKiroLogs) {
    const logStat = measureDir(logsDir, olderThanMs);
    for (const full of logStat.oldEntries) {
      const resolved = path.resolve(full);
      if (!resolved.startsWith(path.resolve(logsDir) + path.sep)) continue;
      try {
        const sizeBefore = measureDir(resolved).totalBytes || (fs.statSync(resolved).isFile() ? fs.statSync(resolved).size : 0);
        fs.rmSync(resolved, { recursive: true, force: true });
        removedKiroLogFiles += 1;
        freedBytes += sizeBefore;
      } catch {
        // ignore locked files
      }
    }
  }

  return {
    removedArchivedThreads,
    removedKiroSessionFiles,
    removedKiroLogFiles,
    freedBytes,
  };
}
