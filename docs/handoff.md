# Handoff

<!-- 严格仅三节；先删过时条目再写新条目，历史交给 Git。「已完成」最多 5 条、每条一行、必须带“证据：”；每条不超过 150 字、不以日期开头；全文 60 行内。 -->

## 已完成

- 全界面统一改称“会话 / 新建会话”并上线仿 `agy-title` 独立低耗模型自动命名与一键重命名 — 证据：提交 `b00610e`
- 修复 Claude 5.5 全系（含 Haiku 5.5）思考强度不可选问题并消除 ACP 初始化与切模型重置竞态 — 证据：提交 `d5b310d`
- 升级官方余额同步为默认后台隐藏窗口静默拉取（仅登录失效时弹窗）并接入启动 2.5s 自动校准与每 4h 定时静默对齐 — 证据：`electron/main.ts`、`src/components/UsageModal.tsx`
- 升级思考过程流式折叠体验：实时耗时计时、思考中单行滚动预览、正文到达自动收起并保留点击展开详情 — 证据：`src/components/ThreadView.tsx`、`electron/acp/manager.ts`、`src/store/useAppStore.ts`
- 完成全量校验、单测与 Windows 安装包/便携版重打包 — 证据：`npm run typecheck`、`npm test`（6/6 通过）、`npm run build` 与 `electron-builder` 通过

## 正在做

- 无（余额静默校准与思考过程流式折叠体验升级已完成，等待用户实机体验）
- 下一步：用户双击桌面 `Kiro Code` 验证无闪窗静默余额校准与思考过程单行预览/自动收起体验

## 待验证

- 实机重启 `Kiro Code` 验证启动后 2.5s 自动后台静默对齐 `app.kiro.dev` 余额且不弹窗
- 实机发起对话验证思考过程“正在思考 · Xs + 单行预览 → 正文输出自动收起为已思考 Xs”交互
- 【待决策】后续是否继续增强 Worktree 一键合并、Kiro MCP 可视化管理或左右分栏 Diff
