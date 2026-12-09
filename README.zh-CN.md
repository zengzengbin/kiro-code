# Kiro Code

[English](README.md) | **简体中文**

基于 **Kiro CLI** 原生 **ACP（Agent Client Protocol）** 打造的 **Codex 风格桌面端 GUI**（Electron + React + TypeScript）。

## 核心特性

- **Codex 风格三栏布局**：左侧项目与多线程管理、中间流式对话与工具执行卡片、右侧实时 Git Diff 审查与工作区文件浏览，支持浅色 / 深色主题。
- **原生 ACP 协议直连**：通过 JSON-RPC 2.0 over `stdio` 驱动 `kiro-cli acp`，结构化展示思考过程、工具调用、执行计划与交互式权限审批卡片。
- **`/技能名` 与 `@文件` 补全**：自动扫描全局 `~/.kiro/skills`、项目级 `.kiro/skills`、Steering 规范以及 ACP 上报命令；输入 `/` 检索技能，输入 `@` 模糊引用项目文件。
- **Prompt 发送队列**：Kiro 执行期间可继续输入并排队，上一轮结束后自动顺序执行。
- **Git Worktree 隔离线程**：基于当前仓库一键创建隔离 Worktree 分支线程，并行开发互不冲突。
- **实时审查 + 内嵌终端**：行级 Diff 支持 Stage / Unstage / Revert 以及“针对此改动向 Kiro 提建议”；底部可呼出绑定线程目录的 `xterm.js` 终端（`Ctrl+\``）。

## 前置要求

1. 已安装 Node.js 与 npm。
2. 已安装 Windows 原生 `kiro-cli`（在 `PATH` 中，或在设置里指定路径）。
3. 已执行 `kiro-cli login` 登录（也可在应用中点击状态胶囊 → 设置 → 一键登录）。

## 启动与打包

```bash
npm install
npm run dev        # 开发模式（热重载 + Electron 窗口）
npm run start      # 生产构建并启动
npm run typecheck
npm test
npm run package:win   # 打包 Windows 安装包与便携版到 release/
```

国内网络安装 / 打包时，请先设置 `ELECTRON_MIRROR` 与 `ELECTRON_BUILDER_BINARIES_MIRROR` 为 npmmirror 镜像。

## 目录结构

- `electron/` – 主进程（ACP 客户端、Git、Kiro 探测、存储、终端）
- `src/` – React 渲染进程
- `shared/` – 共享类型
- `tests/` – Vitest 测试
- `docs/` – 需求、技术方案、设计规范

## 许可证

[MIT](LICENSE)
