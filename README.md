# Kiro Code

基于 **Kiro CLI** 原生 **ACP（Agent Client Protocol）** 打造的 **Codex 风格桌面端 GUI**（Electron + React + TypeScript）。

## 核心特性

- **原汁原味 Codex 三栏布局**：左侧项目与多线程管理、中间流式对话与工具执行卡片、右侧实时 Git Diff 审查与工作区文件浏览，支持浅色 / 深色主题切换。
- **原生 Kiro CLI ACP 协议直连**：通过标准 JSON-RPC 2.0 over `stdio` 驱动 `kiro-cli acp`，结构化展示思考过程、工具调用、执行计划（Plan）与交互式权限审批卡片。
- **`/技能名` 与 `@文件` 智能补全**：自动扫描全局 `~/.kiro/skills`、项目级 `.kiro/skills`、Steering 规范以及 ACP 上报命令，输入 `/` 即可键盘检索调用；输入 `@` 模糊搜索并引用项目文件。
- **Prompt Queue 发送队列**：Kiro 执行过程中可继续输入并排队，上一轮结束后自动顺序执行。
- **Git Worktree 隔离线程**：一键基于当前 Git 仓库创建隔离 Worktree 分支线程，多线程并行开发互不冲突。
- **实时代码审查 + 内嵌终端**：右侧行级 Diff 视图支持 Stage / Unstage / Revert 以及“针对此改动向 Kiro 提建议”；底部可随时呼出绑定当前线程目录的 `xterm.js` 终端（`Ctrl+\``）。

## 启动与打包

```bash
# 安装依赖
npm install

# 开发模式启动（热重载 + Electron 窗口）
npm run dev

# 生产构建并启动
npm run start

# 类型检查与测试
npm run typecheck
npm test

# 打包 Windows 安装包与便携版（输出到 release/）
#   - release/Kiro-Code-Setup-0.1.0.exe（中文安装向导，含桌面与开始菜单快捷方式）
#   - release/Kiro-Code-Portable-0.1.0.exe（单文件免安装便携版）
npm run package:win
```

## 前置要求

1. 已安装 Windows 原生 `kiro-cli`（默认位于 `C:\Program Files\Kiro-Cli\kiro-cli.exe` 或系统 `PATH`）。
2. 已执行 `kiro-cli login` 完成登录（也可在应用右上角点击状态胶囊 -> 设置 -> 一键启动登录）。
