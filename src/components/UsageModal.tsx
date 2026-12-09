import React, { useState } from 'react';
import {
  BarChart3,
  Coins,
  ExternalLink,
  Gift,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { BonusCreditPool } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { useEscapeKey } from '@/utils/useEscapeKey';

function fmtCredits(val: number): string {
  if (val >= 1000) return val.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (val >= 10) return val.toFixed(2);
  return val.toFixed(3);
}

function fmtTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const UsageModal: React.FC = () => {
  const {
    settings,
    usageSummary,
    threads,
    activeThreadId,
    kiroEnv,
    setUsageModalOpen,
    updateSettings,
    refreshUsageSummary,
    showToast,
  } = useAppStore();
  useEscapeKey(() => setUsageModalOpen(false));

  const plan = settings.quotaPlan;
  const [syncing, setSyncing] = useState(false);
  const [editingPlan, setEditingPlan] = useState(false);
  const [planName, setPlanName] = useState(plan.planName || 'Kiro Pro');
  const [planLimit, setPlanLimit] = useState(String(plan.monthlyCreditLimit || 1000));
  const [planUsed, setPlanUsed] = useState(String(plan.planUsedAtSync || 0));
  const [bonusPools, setBonusPools] = useState<BonusCreditPool[]>(
    plan.bonusPools && plan.bonusPools.length > 0 ? plan.bonusPools : []
  );

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;
  const synced = Boolean(usageSummary?.synced);
  const totalLimit = usageSummary?.monthlyLimit || 0;
  const totalRemaining = usageSummary?.remainingCredits || 0;
  const totalUsed = Math.max(0, totalLimit - totalRemaining);
  const totalPct = totalLimit > 0 ? Math.min(100, (totalUsed / totalLimit) * 100) : 0;

  const planPct =
    usageSummary && usageSummary.planLimit > 0
      ? Math.min(100, (usageSummary.planUsed / usageSummary.planLimit) * 100)
      : 0;

  const handleSyncOfficial = async () => {
    setSyncing(true);
    try {
      const res = await window.kiroApi.syncOfficialQuota();
      if (res.synced) {
        await refreshUsageSummary();
        const latest = useAppStore.getState().settings.quotaPlan;
        setPlanName(latest.planName);
        setPlanLimit(String(latest.monthlyCreditLimit));
        setPlanUsed(String(latest.planUsedAtSync));
        setBonusPools(latest.bonusPools || []);
        showToast(res.message);
      } else {
        showToast(res.message);
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleAddBonusPool = () => {
    setBonusPools((prev) => [
      ...prev,
      { name: 'Kiro 赠送积分包 (Bonus)', used: 0, limit: 10000 },
    ]);
  };

  const saveManualCalibration = async () => {
    await updateSettings({
      quotaPlan: {
        planName: planName.trim() || 'Kiro Plan',
        monthlyCreditLimit: Math.max(0, Number.parseFloat(planLimit) || 0),
        planUsedAtSync: Math.max(0, Number.parseFloat(planUsed) || 0),
        billingCycleStartDay: plan.billingCycleStartDay || 1,
        resetsOnLabel: plan.resetsOnLabel,
        bonusPools: bonusPools.map((b) => ({
          name: b.name.trim() || 'Bonus credits',
          used: Math.max(0, Number(b.used) || 0),
          limit: Math.max(0, Number(b.limit) || 0),
          daysLeft: b.daysLeft,
        })),
        manualBaselineUsed: 0,
        syncedAt: Date.now(),
      },
    });
    setEditingPlan(false);
    showToast('已保存套餐与赠送积分余额');
  };

  return (
    <div
      className="apple-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-xs dark:bg-black/55"
      onClick={() => setUsageModalOpen(false)}
    >
      <div
        className="apple-modal-panel flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-color)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Coins className="h-4 w-4 text-amber-500" />
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">额度与积分消耗中心</h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                账号：{kiroEnv?.accountSummary || '未登录'}
                {usageSummary?.syncedAt
                  ? ` · 上次官方同步 ${fmtTime(usageSummary.syncedAt)}（启动自动静默校准）`
                  : ' · 尚未同步官方余额'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSyncOfficial()}
              title="后台静默拉取 app.kiro.dev 余额，仅首次或登录过期时弹出登录窗口"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-bg)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? '静默同步中...' : '同步官方实时余额'}</span>
            </button>
            <button
              type="button"
              onClick={() => void window.kiroApi.openExternalUrl('https://app.kiro.dev')}
              title="在外部浏览器打开 app.kiro.dev"
              className="rounded-lg border border-[var(--border-color)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setUsageModalOpen(false)}
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {/* Overview Card */}
          <section className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)]/50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[var(--text-primary)]">
                  {synced ? usageSummary?.planName || plan.planName : '尚未同步官方套餐与赠送积分'}
                </span>
                {usageSummary?.resetsOnLabel && (
                  <span className="rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)]">
                    重置日 {usageSummary.resetsOnLabel}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  const latest = settings.quotaPlan;
                  setPlanName(latest.planName === '未同步套餐' ? 'Kiro Pro' : latest.planName);
                  setPlanLimit(String(latest.monthlyCreditLimit || 995));
                  setPlanUsed(String(latest.planUsedAtSync || 0));
                  setBonusPools(latest.bonusPools || []);
                  setEditingPlan((v) => !v);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span>{editingPlan ? '收起手动编辑' : '手动校准 / 添加赠送积分'}</span>
              </button>
            </div>

            {!synced ? (
              <div className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                `kiro-cli` 本地协议仅回传单轮消耗，不直接返回云端赠送积分（如 10,000 Bonus Credits）。
                点击右上角 <strong>「同步官方实时余额」</strong> 会弹出官方 <code className="font-mono">app.kiro.dev</code> 窗口（首次登录一次后持久化免登），自动同步你的 <strong>套餐额度 + 所有 Bonus 赠送积分</strong>，之后每轮对话自动实时扣减。
              </div>
            ) : (
              <div className="space-y-3">
                {/* Total Combined Available Credits */}
                <div>
                  <div className="mb-1.5 flex items-baseline justify-between">
                    <div>
                      <span className="font-mono text-2xl font-bold text-[var(--text-primary)]">
                        {fmtCredits(totalRemaining)}
                      </span>
                      <span className="ml-1.5 text-[11.5px] text-[var(--text-secondary)]">
                        总可用剩余积分（含赠送包 / 总额 {fmtCredits(totalLimit)}）
                      </span>
                    </div>
                    <span className="font-mono text-xs text-[var(--text-secondary)]">
                      总已用 {fmtCredits(totalUsed)} ({totalPct.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-active)]">
                    <div
                      className={`h-full rounded-full transition-all ${
                        totalPct >= 85 ? 'bg-rose-500' : totalPct >= 60 ? 'bg-amber-500' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${totalPct}%` }}
                    />
                  </div>
                </div>

                {/* Base Plan Credits */}
                <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-3">
                  <div className="mb-1 flex items-center justify-between text-[11.5px]">
                    <span className="font-medium text-[var(--text-primary)]">
                      基础套餐额度（{usageSummary?.planName}）
                    </span>
                    <span className="font-mono text-[var(--text-secondary)]">
                      {fmtCredits(usageSummary?.planUsed || 0)} / {fmtCredits(usageSummary?.planLimit || 0)} 已用（{planPct.toFixed(0)}%）
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                    <div
                      className={`h-full rounded-full ${planPct >= 99 ? 'bg-violet-500' : 'bg-blue-500'}`}
                      style={{ width: `${planPct}%` }}
                    />
                  </div>
                </div>

                {/* Bonus / Add-on Credits Pools */}
                {usageSummary && usageSummary.bonusPools.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-primary)]">
                      <Gift className="h-3.5 w-3.5 text-emerald-500" />
                      <span>赠送 / 附加积分包（Bonus Credits）</span>
                    </div>
                    {usageSummary.bonusPools.map((pool, idx) => {
                      const bpct = pool.limit > 0 ? Math.min(100, (pool.used / pool.limit) * 100) : 0;
                      return (
                        <div
                          key={`${pool.name}-${idx}`}
                          className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3"
                        >
                          <div className="mb-1 flex items-center justify-between gap-2 text-[11.5px]">
                            <span className="truncate font-medium text-[var(--text-primary)]">
                              {pool.name}
                              {pool.daysLeft !== undefined && (
                                <span className="ml-1.5 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                                  剩余 {pool.daysLeft} 天
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 font-mono text-[var(--text-primary)]">
                              余 <strong>{fmtCredits(pool.remaining)}</strong> / {fmtCredits(pool.limit)}
                            </span>
                          </div>
                          <div className="mb-1 flex justify-between font-mono text-[10.5px] text-[var(--text-muted)]">
                            <span>已消耗 {fmtCredits(pool.used)}</span>
                            <span>{bpct.toFixed(2)}%</span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                            <div
                              className="h-full rounded-full bg-emerald-500"
                              style={{ width: `${bpct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Manual Editor */}
            {editingPlan && (
              <div className="space-y-3 border-t border-[var(--border-color)] pt-3">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">套餐名称</label>
                    <input
                      type="text"
                      value={planName}
                      onChange={(e) => setPlanName(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">基础套餐总额</label>
                    <input
                      type="number"
                      value={planLimit}
                      onChange={(e) => setPlanLimit(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">基础套餐已用</label>
                    <input
                      type="number"
                      step="0.01"
                      value={planUsed}
                      onChange={(e) => setPlanUsed(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[var(--text-secondary)]">赠送 / 附加积分包</span>
                    <button
                      type="button"
                      onClick={handleAddBonusPool}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <Plus className="h-3 w-3" />
                      <span>添加赠送积分包</span>
                    </button>
                  </div>
                  {bonusPools.map((b, idx) => (
                    <div key={idx} className="grid grid-cols-12 items-center gap-1.5">
                      <input
                        type="text"
                        value={b.name}
                        onChange={(e) =>
                          setBonusPools((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                          )
                        }
                        placeholder="赠送包名称"
                        className="col-span-5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1 text-xs text-[var(--text-primary)]"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={b.used}
                        onChange={(e) =>
                          setBonusPools((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, used: Number(e.target.value) || 0 } : x))
                          )
                        }
                        placeholder="已用"
                        className="col-span-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-xs text-[var(--text-primary)]"
                      />
                      <input
                        type="number"
                        value={b.limit}
                        onChange={(e) =>
                          setBonusPools((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, limit: Number(e.target.value) || 0 } : x))
                          )
                        }
                        placeholder="总额"
                        className="col-span-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-xs text-[var(--text-primary)]"
                      />
                      <button
                        type="button"
                        onClick={() => setBonusPools((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 flex justify-center rounded p-1 text-[var(--text-muted)] hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void saveManualCalibration()}
                    className="rounded-lg bg-[var(--accent-bg)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)]"
                  >
                    保存余额校准
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* 4 Metric Cards */}
          <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">当前会话消耗</div>
              <div className="mt-1 font-mono text-base font-bold text-[var(--text-primary)]">
                {fmtCredits(activeThread?.creditsUsed || 0)}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">今日 CLI 消耗</div>
              <div className="mt-1 font-mono text-base font-bold text-[var(--text-primary)]">
                {fmtCredits(usageSummary?.todayCredits || 0)}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">赠送积分剩余</div>
              <div className="mt-1 font-mono text-base font-bold text-emerald-600 dark:text-emerald-400">
                {fmtCredits(usageSummary?.bonusTotalRemaining || 0)}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">本地累计记录</div>
              <div className="mt-1 font-mono text-base font-bold text-[var(--text-primary)]">
                {fmtCredits(usageSummary?.totalCredits || 0)}
              </div>
            </div>
          </section>

          {/* By Model Breakdown */}
          <section className="space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <BarChart3 className="h-3.5 w-3.5" />
              <span>按模型消耗分布</span>
            </div>
            {!usageSummary || usageSummary.byModel.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-color)] p-3 text-center text-[11.5px] text-[var(--text-muted)]">
                完成一轮 Kiro 对话后，这里会自动按模型统计每轮真实积分消耗。
              </div>
            ) : (
              <div className="space-y-1.5">
                {usageSummary.byModel.map((m) => (
                  <div
                    key={m.modelId}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-color)] bg-[var(--bg-subtle)]/40 px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      <Zap className="h-3.5 w-3.5 text-amber-500" />
                      <span className="font-mono font-medium text-[var(--text-primary)]">{m.modelId}</span>
                      <span className="text-[11px] text-[var(--text-muted)]">{m.turns} 轮</span>
                    </div>
                    <span className="font-mono font-semibold text-[var(--text-primary)]">
                      {fmtCredits(m.credits)} 积分
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Recent Turn Ledger */}
          {usageSummary && usageSummary.recentRecords.length > 0 && (
            <section className="space-y-2">
              <div className="font-semibold text-[var(--text-primary)]">近期轮次消耗明细</div>
              <div className="max-h-44 overflow-y-auto rounded-xl border border-[var(--border-color)] divide-y divide-[var(--border-color)]">
                {usageSummary.recentRecords.slice(0, 20).map((rec) => (
                  <div key={rec.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[11.5px]">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-[var(--text-primary)]">{rec.threadTitle}</div>
                      <div className="font-mono text-[10.5px] text-[var(--text-muted)]">
                        {fmtTime(rec.timestamp)} · {rec.modelId}
                        {rec.elapsedMs ? ` · ${(rec.elapsedMs / 1000).toFixed(1)}s` : ''}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono font-medium text-[var(--text-primary)]">
                      -{fmtCredits(rec.credits)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
