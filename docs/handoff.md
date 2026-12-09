# Handoff

<!-- 严格仅三节；先删过时条目再写新条目，历史交给 Git。「已完成」最多 5 条、每条一行、必须带“证据：”；每条不超过 150 字、不以日期开头；全文 60 行内。 -->

## 已完成

- 安装 Windows 原生 Kiro CLI 3.10.0 并卸载干净 Kiro IDE，实测 ACP 握手通过 — 证据：`kiro-cli.exe --version` 输出 `3.10.0` 且 `kiro-cli acp` 返回 `protocolVersion: 1`
- 完成高仿 Codex 简体中文桌面端（ACP 多线程、`/技能名`、`@文件`、队列、Diff 审查、Worktree、终端） — 证据：`npm run typecheck`、`npm test`（3/3）、`npm run build` 全部通过
- 修复登录不弹浏览器问题，上线 Google/GitHub/Builder ID 直连浏览器授权与可见终端兜底弹窗 — 证据：`src/components/LoginModal.tsx` 与 `electron/main.ts` 已构建并通过测试
- 打包 Windows 安装包与便携版 EXE 并创建桌面快捷方式 — 证据：`release/Kiro-Code-Setup-0.1.0.exe`、`release/Kiro-Code-Portable-0.1.0.exe` 及启动冒烟 `PACKAGED_EXE_OK`
- 完成 project-init 规范落地（`AGENTS.md`、`docs/` 四件套、`scripts/check_handoff.py`） — 证据：`python scripts/check_handoff.py docs/handoff.md` 通过

## 正在做

- 准备进入阶段 3：等待用户完成 Kiro 账号登录后进行真实 `kiro-cli acp` 端到端对话联调
- 下一步：用户点击桌面 `Kiro Code` 图标完成登录后，验证真实流式对话、`/技能名` 触发、工具权限审批卡片与右侧 Diff 自动刷新

## 待验证

- 真实登录后 `kiro-cli acp` v3 引擎的实际 `session/update`、模型列表及权限回调载荷格式是否完全契合当前解析逻辑
- 【待决策】阶段 4 优先级：是否需要 Worktree 一键合并回主分支、Kiro MCP 可视化管理或左右分栏 Diff 视图
