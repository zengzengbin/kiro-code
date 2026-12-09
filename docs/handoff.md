# Handoff

<!-- 严格仅三节；先删过时条目再写新条目，历史交给 Git。「已完成」最多 5 条、每条一行、必须带“证据：”；每条不超过 150 字、不以日期开头；全文 60 行内。 -->

## 已完成

- 完成阶段 3 核心交付（自定义上下文 95% 自动压缩、归档清理、右侧栏收展与 25 技能迁移） — 证据：提交 `0166635`
- 修复上下文浮层被左侧栏遮挡（改用视口安全 `fixed` 定位）并修复 Windows Junction 技能统计 — 证据：`src/components/Composer.tsx`、`electron/kiro/discovery.ts`
- 模型选择器精简为仅展示 Claude 5.5 系列（Opus/Sonnet/Haiku 5.5） — 证据：`electron/kiro/discovery.ts`、`tests/core.test.ts` 4/4 通过
- 上线单实例防多开、关闭默认最小化至系统托盘（托盘菜单真退出） — 证据：`electron/main.ts`、`npm run typecheck` 与 `npm run build` 通过
- 上线官方余额同步（支持基础套餐 + Bonus Credits 赠送积分自动解析与手动校准） — 证据：`electron/main.ts`、`src/components/UsageModal.tsx`、`tests/core.test.ts` 通过

## 正在做

- 阶段 4 体验修复收尾：校验文档、重新打包 Windows `.exe` 并提交 Git
- 下一步：用户双击桌面 `Kiro Code` 验证无遮挡浮层、托盘常驻、防多开与官方余额同步（含 10,000 赠送积分）

## 待验证

- 实机点击额度面板「同步官方实时余额」验证 `app.kiro.dev` 自动解析 `Kiro Pro` + `10000 Bonus Credits` 的完整链路
- 【待决策】后续是否增加 Worktree 一键合并回主分支、Kiro MCP 管理或左右分栏 Diff
