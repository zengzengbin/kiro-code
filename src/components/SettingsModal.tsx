import React, { useState } from 'react';
import { CheckCircle2, ExternalLink, RefreshCw, Sparkles, Terminal, X, XCircle } from 'lucide-react';
import type { PermissionMode, ThemeMode } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { useEscapeKey } from '@/utils/useEscapeKey';

export const SettingsModal: React.FC = () => {
  const {
    settings,
    kiroEnv,
    skills,
    agents,
    setSettingsOpen,
    setLoginModalOpen,
    updateSettings,
    refreshKiroEnv,
  } = useAppStore();
  useEscapeKey(() => setSettingsOpen(false));

  const [binaryInput, setBinaryInput] = useState(settings.kiroBinaryPath);
  const [checking, setChecking] = useState(false);

  const handleRecheck = async () => {
    setChecking(true);
    await updateSettings({ kiroBinaryPath: binaryInput.trim() });
    await refreshKiroEnv(binaryInput.trim());
    setChecking(false);
  };

  const handleLogin = () => {
    setSettingsOpen(false);
    setLoginModalOpen(true);
  };

  return (
    <div
      className="apple-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-xs dark:bg-black/55"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        className="apple-modal-panel flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-color)] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Kiro Code 设置与环境诊断</h2>
            <p className="text-[11.5px] text-[var(--text-muted)]">管理 Kiro CLI、ACP 连接、默认权限和已发现技能</p>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
          {/* Kiro CLI Environment Card */}
          <section className="space-y-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)]/50 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                <Terminal className="h-4 w-4" />
                <span>Kiro CLI 运行时状态</span>
              </div>
              <button
                type="button"
                onClick={() => void handleRecheck()}
                disabled={checking}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <RefreshCw className={`h-3 w-3 ${checking ? 'animate-spin' : ''}`} />
                <span>重新检测</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-2.5">
                <div className="text-[10.5px] text-[var(--text-muted)]">安装状态</div>
                <div className="mt-1 flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                  {kiroEnv?.installed ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-rose-500" />
                  )}
                  <span>{kiroEnv?.installed ? kiroEnv.version || '已安装' : '未检测到'}</span>
                </div>
              </div>

              <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-2.5">
                <div className="text-[10.5px] text-[var(--text-muted)]">ACP 协议</div>
                <div className="mt-1 flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                  {kiroEnv?.acpSupported ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-amber-500" />
                  )}
                  <span>{kiroEnv?.acpSupported ? '支持 kiro-cli acp' : '待验证'}</span>
                </div>
              </div>

              <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-2.5">
                <div className="text-[10.5px] text-[var(--text-muted)]">账号认证</div>
                <div className="mt-1 flex items-center justify-between gap-1">
                  <span className="truncate font-medium text-[var(--text-primary)]">
                    {kiroEnv?.authenticated ? kiroEnv.accountSummary || '已登录' : '未登录'}
                  </span>
                  {kiroEnv?.installed && !kiroEnv?.authenticated && (
                    <button
                      type="button"
                      onClick={() => void handleLogin()}
                      className="inline-flex shrink-0 items-center gap-1 rounded bg-[var(--accent-bg)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent-fg)]"
                    >
                      <span>去登录</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {kiroEnv?.binaryPath && (
              <div className="font-mono text-[11px] text-[var(--text-muted)]">
                当前路径：{kiroEnv.binaryPath}
              </div>
            )}

            <div className="space-y-1.5 pt-1">
              <label className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
                自定义 kiro-cli 路径（留空则自动检测 PATH 与默认安装目录）
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={binaryInput}
                  onChange={(e) => setBinaryInput(e.target.value)}
                  placeholder="例如：C:\Users\<你>\AppData\Local\Kiro-Cli\kiro-cli.exe"
                  className="flex-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleRecheck()}
                  className="rounded-lg bg-[var(--accent-bg)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)]"
                >
                  保存
                </button>
              </div>
            </div>
          </section>

          {/* Preferences */}
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block font-medium text-[var(--text-primary)]">外观主题</label>
              <select
                value={settings.theme}
                onChange={(e) => void updateSettings({ theme: e.target.value as ThemeMode })}
                className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)]"
              >
                <option value="light">浅色（Codex 经典白）</option>
                <option value="dark">深色（Codex 暗黑）</option>
                <option value="system">跟随系统</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block font-medium text-[var(--text-primary)]">新建会话默认权限模式</label>
              <select
                value={settings.defaultPermissionMode}
                onChange={(e) =>
                  void updateSettings({ defaultPermissionMode: e.target.value as PermissionMode })
                }
                className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)]"
              >
                <option value="ask">询问审批（所有操作弹窗确认）</option>
                <option value="auto-edit">自动编辑（读写文件自动放行，执行命令确认）</option>
                <option value="full-auto">全自动（全部自动放行，推荐配合 Worktree）</option>
              </select>
            </div>
          </section>

          {/* Desktop Toast Notifications */}
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)]/50 px-3.5 py-3">
            <label className="flex cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                checked={settings.desktopNotifications !== false}
                onChange={(e) => void updateSettings({ desktopNotifications: e.target.checked })}
                className="h-4 w-4 accent-[var(--accent-tint)]"
              />
              <div>
                <div className="font-medium text-[var(--text-primary)]">系统右下角桌面通知</div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  窗口在后台时，任务完成、Kiro 提问或需要审批均自动弹窗提醒，点击直达对应会话
                </div>
              </div>
            </label>
            <button
              type="button"
              onClick={() => void window.kiroApi.testDesktopNotification()}
              className="apple-press rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              测试通知
            </button>
          </section>

          {/* Discovered Kiro Skills & Agents */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <Sparkles className="h-4 w-4" />
              <span>已发现的 Kiro Skills ({skills.length}) 与 Agents ({agents.length})</span>
            </div>
            {skills.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-color)] p-3 text-[11.5px] text-[var(--text-muted)]">
                暂未在 <code className="font-mono">~/.kiro/skills</code> 或当前项目的 <code className="font-mono">.kiro/skills</code> 发现自定义 Skill。添加后即可在输入框直接输入 <code className="font-mono">/技能名</code> 调用。
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {skills.map((s) => (
                  <div
                    key={s.filePath}
                    className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-subtle)]/50 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[var(--text-primary)]">/{s.name}</span>
                      <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                        {s.scope === 'project' ? '项目级' : '全局'}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                      {s.description}
                    </p>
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
