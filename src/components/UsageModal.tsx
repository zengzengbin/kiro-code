import React, { useState } from 'react';
import { BarChart3, Coins, ExternalLink, RefreshCw, SlidersHorizontal, X, Zap } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';

const PLAN_PRESETS = [
  { name: 'Free 免费版', limit: 50 },
  { name: 'Kiro Pro', limit: 1000 },
  { name: 'Kiro Pro+', limit: 2000 },
  { name: 'Kiro Power', limit: 10000 },
];

function fmtCredits(val: number): string {
  if (val >= 100) return val.toFixed(1);
  if (val >= 1) return val.toFixed(2);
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

  const plan = settings.quotaPlan;
  const [planName, setPlanName] = useState(plan.planName);
  const [monthlyLimit, setMonthlyLimit] = useState(String(plan.monthlyCreditLimit));
  const [cycleDay, setCycleDay] = useState(String(plan.billingCycleStartDay));
  const [baselineUsed, setBaselineUsed] = useState(String(plan.manualBaselineUsed || 0));
  const [editingPlan, setEditingPlan] = useState(false);

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;
  const used = usageSummary?.cycleCredits || 0;
  const limit = usageSummary?.monthlyLimit || plan.monthlyCreditLimit || 50;
  const remaining = Math.max(0, limit - used);
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;

  const savePlan = async () => {
    const parsedLimit = Math.max(1, Number.parseFloat(monthlyLimit) || 50);
    const parsedDay = Math.max(1, Math.min(28, Number.parseInt(cycleDay, 10) || 1));
    const parsedBaseline = Math.max(0, Number.parseFloat(baselineUsed) || 0);
    await updateSettings({
      quotaPlan: {
        planName: planName.trim() || '自定义套餐',
        monthlyCreditLimit: parsedLimit,
        billingCycleStartDay: parsedDay,
        manualBaselineUsed: parsedBaseline,
        calibratedAt: Date.now(),
      },
    });
    setEditingPlan(false);
    showToast('已更新套餐额度与校准基准');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={() => setUsageModalOpen(false)}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-color)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Coins className="h-4 w-4 text-[var(--text-primary)]" />
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">额度与积分消耗中心</h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                实时采集 Kiro CLI ACP 每轮积分回传 · 账号：{kiroEnv?.accountSummary || '未登录'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void window.kiroApi.openExternalUrl('https://app.kiro.dev')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-bg)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)] transition hover:opacity-90"
            >
              <span>打开 Kiro 官方账单面板</span>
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
        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
          {/* Quota Progress Card */}
          <section className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)]/50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[var(--text-primary)]">{plan.planName}</span>
                <span className="rounded-full bg-[var(--bg-surface)] border border-[var(--border-color)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)]">
                  每月 {plan.billingCycleStartDay} 日重置
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void refreshUsageSummary()}
                  className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  title="刷新统计"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingPlan((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span>{editingPlan ? '收起校准' : '设置套餐 / 校准余额'}</span>
                </button>
              </div>
            </div>

            {/* Big Progress Bar */}
            <div>
              <div className="mb-1.5 flex items-baseline justify-between">
                <div>
                  <span className="text-lg font-bold font-mono text-[var(--text-primary)]">
                    {fmtCredits(remaining)}
                  </span>
                  <span className="ml-1 text-[11.5px] text-[var(--text-secondary)]">
                    积分剩余 / 总额度 {limit} 积分
                  </span>
                </div>
                <span className="font-mono text-xs font-medium text-[var(--text-secondary)]">
                  已消耗 {fmtCredits(used)} ({pct.toFixed(1)}%)
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-active)]">
                <div
                  className={`h-full rounded-full transition-all ${
                    pct >= 85 ? 'bg-rose-500' : pct >= 60 ? 'bg-amber-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                注：Kiro CLI 每次对话会自动回传精确积分消耗；若你也在终端或网页端消耗过积分，可点右上角打开官方账单核对并在下方填入校准基准。
              </p>
            </div>

            {editingPlan && (
              <div className="space-y-3 border-t border-[var(--border-color)] pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {PLAN_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => {
                        setPlanName(preset.name);
                        setMonthlyLimit(String(preset.limit));
                      }}
                      className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      {preset.name} ({preset.limit})
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">月总额度（积分）</label>
                    <input
                      type="number"
                      value={monthlyLimit}
                      onChange={(e) => setMonthlyLimit(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">账单重置日 (1-28)</label>
                    <input
                      type="number"
                      min={1}
                      max={28}
                      value={cycleDay}
                      onChange={(e) => setCycleDay(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">历史外部已用校准</label>
                    <input
                      type="number"
                      step="0.1"
                      value={baselineUsed}
                      onChange={(e) => setBaselineUsed(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void savePlan()}
                    className="rounded-lg bg-[var(--accent-bg)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)]"
                  >
                    保存额度配置
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* 4 Metric Cards */}
          <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">当前线程消耗</div>
              <div className="mt-1 font-mono text-base font-bold text-[var(--text-primary)]">
                {fmtCredits(activeThread?.creditsUsed || 0)}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">今日消耗</div>
              <div className="mt-1 font-mono text-base font-bold text-[var(--text-primary)]">
                {fmtCredits(usageSummary?.todayCredits || 0)}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">本周期累计</div>
              <div className="mt-1 font-mono text-base font-bold text-[var(--text-primary)]">
                {fmtCredits(usageSummary?.cycleCredits || 0)}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">历史总计</div>
              <div className="mt-1 font-mono text-base font-bold text-[var(--text-primary)]">
                {fmtCredits(usageSummary?.totalCredits || 0)}
              </div>
            </div>
          </section>

          {/* By Model Breakdown */}
          <section className="space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <BarChart3 className="h-3.5 w-3.5" />
              <span>本周期按模型积分分布</span>
            </div>
            {!usageSummary || usageSummary.byModel.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-color)] p-3 text-center text-[11.5px] text-[var(--text-muted)]">
                暂未采集到本周期对话消耗记录，完成一轮 Kiro 对话后这里会自动更新。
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
              <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--border-color)] divide-y divide-[var(--border-color)]">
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
