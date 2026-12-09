# Handoff

<!-- 严格仅三节；先删过时条目再写新条目，历史交给 Git。「已完成」最多 5 条、每条一行、必须带“证据：”；每条不超过 150 字、不以日期开头；全文 60 行内。 -->

## 已完成

- 打通 V3 真实模型（24 模型）、思考深度选择与 `shell_type` 响应 — 证据：`electron/kiro/discovery.ts`、`electron/acp/client.ts`、`src/components/Composer.tsx`
- 上线线程上下文占用环、自定义上限（256K/512K/1M 及任意数值）与 95% 自动压缩 — 证据：`electron/acp/manager.ts`、`src/components/Composer.tsx`
- 上线集成式额度/积分中心、7/14/30 天自动归档与安全磁盘清理（不删业务产出） — 证据：`src/components/UsageModal.tsx`、`src/components/StorageModal.tsx`、`npm test` 4/4 通过
- 实现右侧面板快捷缩回/展开（含 `Ctrl+Shift+B` 与边缘展开条） — 证据：`src/App.tsx`、`src/components/TitleBar.tsx`、`npm run typecheck` 与 `npm run build` 通过
- 迁移全局 `AGENTS.md`、25 个 ZCode Skills 及 2 个继承父级模型的 Kiro 子 Agent — 证据：实测 `kiro-cli acp` 识别 `AGENTS(global)` 与 25 个技能

## 正在做

- 阶段 3 已交付，等待用户双击桌面 `Kiro Code` 实测全部新增能力并反馈体验
- 下一步：根据用户实机反馈进入阶段 4 高阶增强

## 待验证

- 用户实机验证新版 `.exe` 的模型/思考深度切换、自定义上下文 95% 自动压缩、积分中心、归档清理与右侧栏收展
- 【待决策】阶段 4 优先级：Worktree 一键合并回主分支、Kiro MCP/Steering 管理或分栏 Diff 视图
