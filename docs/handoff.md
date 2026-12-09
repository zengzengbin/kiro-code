# Handoff

<!-- 严格仅三节；先删过时条目再写新条目，历史交给 Git。「已完成」最多 5 条、每条一行、必须带“证据：”；每条不超过 150 字、不以日期开头；全文 60 行内。 -->

## 已完成

- 完成阶段 4 修复（浮层防遮挡、Junction 25 技能识别、仅留 Claude 5.5、单实例防多开、托盘常驻、官方赠送积分同步） — 证据：提交 `83fa8ff`
- 全界面统一将“线程 / 新建线程”改为更直观的“会话 / 新建会话” — 证据：`src/components/Sidebar.tsx` 等 8 个前端组件与 `electron/` 同步更新
- 实现仿 `agy-title` 后台低耗自动命名（`qwen3-coder-next` 0.05x 优先、`effort=low`、手动改名锁） — 证据：`electron/acp/titleGenerator.ts`
- 侧边栏新增一键「✨ 智能重命名」并补充自动命名清洗单测 — 证据：`tests/core.test.ts`（5/5 通过）与 `npm run typecheck` / `npm run build` 通过

## 正在做

- 阶段 5 收尾：已通过全部代码与文档校验，正在打包新版 `.exe` 并提交 Git
- 下一步：用户双击桌面 `Kiro Code` 体验“新建会话”与后台低耗自动命名

## 待验证

- 实机发起新会话验证后台自动命名刷新速度与左侧栏 `emoji 对象｜目标` 展示效果
- 【待决策】后续是否继续增强 Worktree 一键合并、Kiro MCP 可视化管理或左右分栏 Diff
