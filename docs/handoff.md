# Handoff

<!-- 严格仅三节；先删过时条目再写新条目，历史交给 Git。「已完成」最多 5 条、每条一行、必须带“证据：”；每条不超过 150 字、不以日期开头；全文 60 行内。 -->

## 已完成

- 启动进首页、右栏收起、窗口适中并记忆、静默托盘、左下角账号、新会话记住模型/思考/权限 — 证据：提交 `41da72a`、`54023f1`
- 修复 kiro-cli 3.10 下对话无法启动：主会话与命名进程显式 `--agent-engine v3`（裸传 `--workspace-trust` 退出码 2） — 证据：`electron/acp/client.ts`、`titleGenerator.ts`，打包版实测发送与自动命名正常
- 进程重启后用 `session/load` 续接上下文并丢弃历史回放；空闲 20 分钟自动回收 kiro-cli 进程 — 证据：`electron/acp/manager.ts`，打包版重启后追问答出暗号且时间线 4 条无重复
- 接入 `remark-cjk-friendly`，中文标点旁 `**加粗**` 正常渲染 — 证据：`src/utils/markdown.tsx`、`tests/markdown.test.ts`，实机历史会话 0 处残留星号
- 完成全量校验与重打包 — 证据：`npm run typecheck`、`npm test` 9/9、`npm run package:win` 通过

## 正在做

- 无（本轮修复已完成，等待用户实机体验）
- 下一步：用户实机对话，留意空闲 20 分钟后再发消息约 10s 冷启动是否可接受

## 待验证

- 实机中文输入法回车（首页、会话、重命名、审查意见）不误发送；上滑阅读时不被拉回底部
- 空闲回收后续接实测（单测与重启场景已覆盖同一路径，未实等 20 分钟）
- 【待决策】后续是否继续增强 Worktree 一键合并、Kiro MCP 可视化管理或左右分栏 Diff
