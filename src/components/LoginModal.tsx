import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  RefreshCw,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import type { KiroLoginEvent, KiroLoginMethod } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { useEscapeKey } from '@/utils/useEscapeKey';

const LOGIN_OPTIONS: Array<{
  method: KiroLoginMethod;
  title: string;
  desc: string;
  badge?: string;
}> = [
  {
    method: 'google',
    title: '使用 Google 账号登录',
    desc: '直接拉起系统默认浏览器完成 Google OAuth 授权',
    badge: '推荐',
  },
  {
    method: 'github',
    title: '使用 GitHub 账号登录',
    desc: '直接拉起系统默认浏览器完成 GitHub OAuth 授权',
  },
  {
    method: 'builder-id',
    title: '使用 AWS Builder ID 登录',
    desc: '免费版账号（kiro-cli login --license free）',
  },
  {
    method: 'terminal',
    title: '打开可见终端手动登录',
    desc: '弹出 PowerShell 窗口运行 kiro-cli login（支持 Pro / 企业 Identity Center）',
  },
];

export const LoginModal: React.FC = () => {
  const { setLoginModalOpen, refreshKiroEnv, showToast } = useAppStore();
  const [activeMethod, setActiveMethod] = useState<KiroLoginMethod | null>(null);
  const [loginEvent, setLoginEvent] = useState<KiroLoginEvent | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const off = window.kiroApi.onLoginEvent((ev) => {
      setLoginEvent(ev);
      if (ev.status === 'success') {
        void refreshKiroEnv().then(() => {
          showToast('Kiro 账号登录成功！');
          setTimeout(() => setLoginModalOpen(false), 900);
        });
      }
    });
    return () => {
      off();
    };
  }, [refreshKiroEnv, setLoginModalOpen, showToast]);

  const startLogin = async (method: KiroLoginMethod) => {
    setActiveMethod(method);
    setLoginEvent({ status: 'running', message: '正在启动登录流程...' });
    const res = await window.kiroApi.launchKiroLogin(method);
    if (!res.started) {
      setLoginEvent({ status: 'error', message: res.message });
    }
  };

  const handleClose = () => {
    if (loginEvent?.status === 'running') {
      void window.kiroApi.cancelKiroLogin();
    }
    setLoginModalOpen(false);
  };
  useEscapeKey(handleClose);

  const handleManualCheck = async () => {
    setChecking(true);
    await refreshKiroEnv();
    setChecking(false);
    const env = useAppStore.getState().kiroEnv;
    if (env?.authenticated) {
      showToast('已检测到 Kiro 登录成功！');
      setLoginModalOpen(false);
    } else {
      showToast('暂未检测到登录凭证，请在浏览器完成授权后再试', 'error');
    }
  };

  return (
    <div
      className="apple-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-xs dark:bg-black/55"
      onClick={handleClose}
    >
      <div
        className="apple-modal-panel flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-color)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[var(--text-primary)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">登录 Kiro 账号</h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5 text-xs">
          <p className="text-[var(--text-secondary)] leading-relaxed">
            选择你的 Kiro 登录方式，应用会直接调用 <code className="rounded bg-[var(--bg-subtle)] px-1 py-0.5 font-mono">kiro-cli login</code> 拉起浏览器完成授权；若系统浏览器未自动弹出，下方会直接展示授权链接供一键打开。
          </p>

          <div className="space-y-2">
            {LOGIN_OPTIONS.map((opt) => {
              const isSelected = activeMethod === opt.method && loginEvent?.status === 'running';
              return (
                <button
                  key={opt.method}
                  type="button"
                  onClick={() => void startLogin(opt.method)}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left transition ${
                    isSelected
                      ? 'border-[var(--border-strong)] bg-[var(--bg-active)]'
                      : 'border-[var(--border-color)] bg-[var(--bg-subtle)]/40 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {opt.method === 'terminal' ? (
                      <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                    ) : (
                      <Globe className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                    )}
                    <div>
                      <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                        <span>{opt.title}</span>
                        {opt.badge && (
                          <span className="rounded-full bg-[var(--accent-bg)] px-1.5 py-0.5 text-[10px] text-[var(--accent-fg)]">
                            {opt.badge}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{opt.desc}</div>
                    </div>
                  </div>
                  {isSelected ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-500" />
                  ) : (
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Live Login Progress / URL / Device Code */}
          {loginEvent && (
            <div className="space-y-2.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)]/70 p-3.5">
              <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                {loginEvent.status === 'running' ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-500" />
                ) : loginEvent.status === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0 text-rose-500" />
                )}
                <span>{loginEvent.message}</span>
              </div>

              {loginEvent.userCode && (
                <div className="flex items-center justify-between rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2">
                  <div>
                    <div className="text-[10.5px] text-[var(--text-muted)]">设备验证码</div>
                    <div className="font-mono text-sm font-bold tracking-widest text-[var(--text-primary)]">
                      {loginEvent.userCode}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(loginEvent.userCode!);
                      showToast('已复制验证码');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-color)] px-2.5 py-1 text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Copy className="h-3 w-3" />
                    <span>复制</span>
                  </button>
                </div>
              )}

              {loginEvent.authUrl && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void window.kiroApi.openExternalUrl(loginEvent.authUrl!)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-bg)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>在浏览器中打开授权页</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(loginEvent.authUrl!);
                      showToast('已复制授权链接，可粘贴到任意浏览器打开');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>复制链接</span>
                  </button>
                </div>
              )}

              {loginEvent.output && (
                <pre className="max-h-28 overflow-auto rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-2 font-mono text-[10.5px] whitespace-pre-wrap text-[var(--text-secondary)]">
                  {loginEvent.output}
                </pre>
              )}
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={handleClose}
              className="rounded-lg px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              关闭
            </button>
            <button
              type="button"
              onClick={() => void handleManualCheck()}
              disabled={checking}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>已完成浏览器授权，检测登录状态</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
