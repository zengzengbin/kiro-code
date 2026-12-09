import React, { useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useEscapeKey } from '@/utils/useEscapeKey';

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fmtDate(ts?: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const StorageModal: React.FC = () => {
  const {
    settings,
    threads,
    storageSummary,
    setStorageModalOpen,
    updateSettings,
    refreshStorageSummary,
    runAutoArchiveNow,
    restoreThread,
    cleanStorage,
    showToast,
  } = useAppStore();
  useEscapeKey(() => setStorageModalOpen(false));

  const [purgeArchived, setPurgeArchived] = useState(true);
  const [cleanSessions, setCleanSessions] = useState(true);
  const [cleanLogs, setCleanLogs] = useState(true);
  const [busy, setBusy] = useState(false);

  const archivedThreads = threads
    .filter((t) => Boolean(t.archivedAt))
    .sort((a, b) => (b.archivedAt || 0) - (a.archivedAt || 0));

  const handleSetArchiveDays = async (days: 0 | 7 | 14 | 30) => {
    await updateSettings({ autoArchiveDays: days, autoCleanLogsDays: days });
    showToast(days === 0 ? '已关闭自动归档' : `已设为超过 ${days} 天自动归档`);
  };

  const handleRunArchiveNow = async () => {
    setBusy(true);
    const count = await runAutoArchiveNow(settings.autoArchiveDays || 7);
    setBusy(false);
    showToast(count > 0 ? `本次共归档 ${count} 条过期会话` : '暂无达到归档天数的活跃会话');
  };

  const handleCleanNow = async () => {
    if (!purgeArchived && !cleanSessions && !cleanLogs) {
      showToast('请至少勾选一项清理范围', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await cleanStorage({
        purgeArchivedThreads: purgeArchived,
        cleanOldKiroSessions: cleanSessions,
        cleanOldKiroLogs: cleanLogs,
        olderThanDays: settings.autoArchiveDays || 14,
      });
      showToast(
        `清理完成：移除 ${res.removedArchivedThreads} 条已归档对话、${res.removedKiroSessionFiles} 个会话缓存、${res.removedKiroLogFiles} 份旧日志，共释放 ${fmtBytes(res.freedBytes)}`
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="apple-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-xs dark:bg-black/55"
      onClick={() => setStorageModalOpen(false)}
    >
      <div
        className="apple-modal-panel flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-color)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-[var(--text-primary)]" />
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">自动归档与磁盘空间清理</h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                定期归档沉睡会话并释放对话缓存与日志磁盘占用
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void refreshStorageSummary()}
              className="rounded-lg border border-[var(--border-color)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              title="刷新占用统计"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setStorageModalOpen(false)}
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
          {/* Safety Guarantee Banner */}
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/8 px-3.5 py-2.5 text-emerald-800 dark:text-emerald-300">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="leading-relaxed">
              <strong>绝不删除业务产出：</strong>
              清理范围严格限定在应用自身的已归档聊天记录以及 <code className="font-mono">~/.kiro/sessions</code>、<code className="font-mono">~/.kiro/logs</code> 缓存日志，<strong>绝对不会触碰任何项目目录、代码文件、Git 仓库或业务文档</strong>。
            </div>
          </div>

          {/* Auto-Archive Policy */}
          <section className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)]/50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold text-[var(--text-primary)]">自动归档周期</div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  超过指定天数无新对话的空闲会话将自动移入归档区（启动与后台定时巡检）
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRunArchiveNow()}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <Archive className="h-3.5 w-3.5" />
                <span>立即巡检归档</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {([
                { days: 0 as const, label: '关闭自动归档' },
                { days: 7 as const, label: '7 天自动归档' },
                { days: 14 as const, label: '14 天自动归档（推荐）' },
                { days: 30 as const, label: '30 天自动归档' },
              ]).map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => void handleSetArchiveDays(opt.days)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    settings.autoArchiveDays === opt.days
                      ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)]'
                      : 'border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>

          {/* Disk Breakdown & One-Click Clean */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--text-primary)]">对话与缓存磁盘占用</span>
              <span className="font-mono text-[11.5px] text-[var(--text-secondary)]">
                预计可释放：{fmtBytes(storageSummary?.totalCleanableBytes || 0)}
              </span>
            </div>

            <div className="space-y-2">
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3 hover:bg-[var(--bg-subtle)]/50">
                <div className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={purgeArchived}
                    onChange={(e) => setPurgeArchived(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--accent-bg)]"
                  />
                  <div>
                    <div className="font-medium text-[var(--text-primary)]">
                      已归档对话记录（{storageSummary?.archivedThreadCount || 0} 条）
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      从本地 state.json 移除已归档的聊天消息并同步清理对应 Kiro 会话 ID
                    </div>
                  </div>
                </div>
                <span className="font-mono font-medium text-[var(--text-primary)]">
                  {fmtBytes(storageSummary?.archivedTimelineBytes || 0)}
                </span>
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3 hover:bg-[var(--bg-subtle)]/50">
                <div className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={cleanSessions}
                    onChange={(e) => setCleanSessions(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--accent-bg)]"
                  />
                  <div>
                    <div className="font-medium text-[var(--text-primary)]">
                      超期 Kiro CLI 会话缓存（{storageSummary?.oldKiroSessionsCount || 0} 项过期 / 总计 {fmtBytes(storageSummary?.kiroSessionsBytes || 0)}）
                    </div>
                    <div className="font-mono text-[10.5px] text-[var(--text-muted)]">
                      ~/.kiro/sessions（超过 {settings.autoArchiveDays || 14} 天）
                    </div>
                  </div>
                </div>
                <span className="font-mono font-medium text-[var(--text-primary)]">
                  {fmtBytes(storageSummary?.oldKiroSessionsBytes || 0)}
                </span>
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3 hover:bg-[var(--bg-subtle)]/50">
                <div className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={cleanLogs}
                    onChange={(e) => setCleanLogs(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--accent-bg)]"
                  />
                  <div>
                    <div className="font-medium text-[var(--text-primary)]">
                      超期 Kiro CLI 运行日志（{storageSummary?.oldKiroLogsCount || 0} 项过期 / 总计 {fmtBytes(storageSummary?.kiroLogsBytes || 0)}）
                    </div>
                    <div className="font-mono text-[10.5px] text-[var(--text-muted)]">
                      ~/.kiro/logs（超过 {settings.autoArchiveDays || 14} 天）
                    </div>
                  </div>
                </div>
                <span className="font-mono font-medium text-[var(--text-primary)]">
                  {fmtBytes(storageSummary?.oldKiroLogsBytes || 0)}
                </span>
              </label>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCleanNow()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-bg)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>一键安全清理所选缓存与归档</span>
              </button>
            </div>
          </section>

          {/* Archived Threads List */}
          <section className="space-y-2">
            <div className="font-semibold text-[var(--text-primary)]">
              已归档会话（{archivedThreads.length}）
            </div>
            {archivedThreads.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-color)] p-3 text-center text-[11.5px] text-[var(--text-muted)]">
                暂无已归档会话。可在左侧会话栏悬停点击归档图标，或等待自动归档巡检。
              </div>
            ) : (
              <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--border-color)] divide-y divide-[var(--border-color)]">
                {archivedThreads.map((t) => (
                  <div key={t.id} className="flex items-center justify-between gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-[var(--text-primary)]">{t.title}</div>
                      <div className="font-mono text-[10.5px] text-[var(--text-muted)]">
                        归档于 {fmtDate(t.archivedAt)} · 累计 {((t.creditsUsed || 0)).toFixed(3)} 积分
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void restoreThread(t.id)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <ArchiveRestore className="h-3 w-3" />
                      <span>恢复</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
