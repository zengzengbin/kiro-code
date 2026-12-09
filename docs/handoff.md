# Handoff

<!-- 严格仅三节；先删过时条目再写新条目，历史交给 Git。「已完成」最多 5 条、每条一行、必须带“证据：”；每条不超过 150 字、不以日期开头；全文 60 行内。 -->

## 已完成

- 完成阶段 4 修复（浮层防遮挡、Junction 25 技能识别、仅留 Claude 5.5、单实例防多开、托盘常驻、官方赠送积分同步） — 证据：提交 `83fa8ff`
- 全界面统一改称“会话 / 新建会话”并上线仿 `agy-title` 独立低耗模型自动命名与一键重命名 — 证据：提交 `b00610e`
- 修复 Claude 5.5 全系（含 Haiku 5.5）思考强度不可选问题并消除 ACP 初始化与切模型重置竞态 — 证据：`discovery.ts`、`manager.ts`、`Composer.tsx`、`useAppStore.ts`
- 补充 Claude 5.5 全系 5 档思考强度单测并完成校验与重新打包 — 证据：`npm run typecheck`、`npm test`（6/6 通过）、`npm run build` 与 `electron-builder` 通过

## 正在做

- 无（阶段 5 思考强度热修已完成，等待用户实机验收新版 `Kiro Code`）
- 下一步：用户双击桌面 `Kiro Code` 验证 Opus / Sonnet / Haiku 5.5 思考强度切换、自动命名与赠送积分同步

## 待验证

- 实机切换 `claude-opus-5.5` / `claude-sonnet-5.5` / `claude-haiku-5.5` 验证 5 档思考强度持久生效
- 实机发起新会话验证后台自动命名刷新速度与左侧栏 `emoji 对象｜目标` 展示效果
- 【待决策】后续是否继续增强 Worktree 一键合并、Kiro MCP 可视化管理或左右分栏 Diff
