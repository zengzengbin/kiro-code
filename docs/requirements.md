# Requirements

## 目标

基于 Windows 原生 `kiro-cli`（ACP 协议）打造一款高仿 OpenAI Codex Desktop 的简体中文桌面端 GUI（Kiro Code），替代 Kiro IDE 作为日常主力 AI 编程工作台，并交付可直接双击运行的 Windows `.exe`。

## 来源

- 用户对话需求（2026-12-09），参考项目 `msk-labs/grok-build-gui` 与 OpenAI Codex Desktop 交互范式。

## 范围

- 做：
  - 从零精简自研 Electron + React + TypeScript 桌面应用（全界面简体中文）
  - 通过标准 ACP（`kiro-cli acp`）实现多线程流式对话、思考过程折叠、工具调用卡片、执行计划清单与交互式权限审批
  - `/` 技能与斜杠命令模糊补全（聚合全局/项目 Kiro Skills、Steering、ACP 命令与内置命令）与 `@` 文件引用
  - Prompt Queue 发送队列、右侧实时 Git Diff 审查（含提建议与 Stage/Unstage/Revert）、工作区文件预览、底部内嵌终端、Git Worktree 隔离并行线程
  - 内置可视化 Kiro 账号登录弹窗（直连 Google / GitHub / AWS Builder ID 浏览器授权 + 可见终端兜底）
  - Windows 安装包与便携版 `.exe` 打包及桌面快捷方式
- 不做：
  - 不做完整代码编辑器（不替代 VS Code/Cursor 编辑体验，聚焦 Codex 指挥台与代码审查）
  - 不依赖 WSL 运行 `kiro-cli`（以 Windows 原生 `kiro-cli.exe` 为主）
  - 暂不做云端同步、多端账号云存储或自动更新服务器

## 需求

### 已确认

- 架构路线：从零精简自研，Electron + React + TypeScript。
- 界面语言：全界面简体中文（含安装向导、权限选项与内置智能体文案）。
- 交互复刻：Codex 三栏布局、`/` 调用技能、`@` 引用文件、Prompt 队列、实时 Diff 审查、内嵌终端、Git Worktree 隔离线程。
- 环境约束：本机已卸载 Kiro IDE，仅保留 Windows 原生 `kiro-cli`（3.10.0）。
- 交付形态：Windows `.exe`（NSIS 安装包 + Portable 便携版）及桌面快捷方式。

- 已确认（二期增强）：
  - 全量真实模型选择（启动即拉取 Kiro CLI 24 个模型含倍率与上下文窗口，支持推理深度切换）
  - 线程上下文占用可视化（圆形进度环 + 分项 token 明细 + 一键压缩上下文 + 累计压缩次数标记）
  - 子 Agent 专属工作视图（基于 `_meta.kiro.agentSubtaskId` 收敛子 Agent 内部步骤与思考、对话流子 Agent 卡片、顶栏运行/完成状态胶囊、右侧栏「子 Agent」步骤与结论面板、权限请求来源标识）
  - 会话与项目右键快捷菜单（一键打开项目/Worktree 本地文件夹、智能重命名、归档与删除）
  - 集成式额度与积分中心（每轮 ACP 精确积分统计、套餐剩余计算、校准与 `app.kiro.dev` 官方账单入口）
  - 7 天 / 14 天 / 30 天自动归档 + 安全磁盘占用清理（严格不触碰项目代码与业务产出）

### 假设

- 用户日常使用 Windows 11 x64，登录方式以 Google / GitHub / AWS Builder ID 或 Pro Identity Center 为主。
- Kiro CLI 3.x 的 v3 ACP 引擎（显式 `--agent-engine v3`）可持续兼容标准 JSON-RPC 2.0 `session/update`、`session/load` 与 `session/request_permission`。

### 待确认

- 登录后实测真实 `kiro-cli acp` 多轮对话与工具审批字段是否需要针对 Kiro v3 特定扩展字段做额外适配 — 影响阶段：3
- 是否需要新增二期高阶能力（Worktree 一键合并回主分支、Kiro MCP 可视化管理、分栏 Diff、右键菜单/全局快捷键） — 影响阶段：4

## 阶段计划

| 阶段 | 内容 | 验收标准 |
|---|---|---|
| 1 | 完成 Windows `kiro-cli` 安装、卸载 Kiro IDE、搭建 Electron+React+ACP 核心架构与 Codex 三栏 UI、打包首个 `.exe` | `typecheck` / `vitest` / `build` / `package:win` 全通过，打包 EXE 实机启动无报错 |
| 2 | 完善全界面简体中文汉化、修复登录弹窗拉起浏览器问题、交付新版 `.exe` 与桌面快捷方式 | 登录弹窗支持 4 种方式直拉浏览器/可见终端，新版 EXE 通过冒烟校验，桌面快捷方式可用 |
| 3 | 实测登录后 V3 ACP 协议联调，上线真实模型/思考深度选择、实时上下文占用与压缩、积分额度中心、7/14天自动归档与安全磁盘清理 | `typecheck` / `vitest`（4/4） / `build` / `package:win` 与 EXE 冒烟全通过 |
| 4 | 按实测反馈迭代高阶 Codex 体验（Worktree 交接/合并、MCP/Steering 管理面板、分栏 Diff、窗口状态记忆与性能优化） | 每项新增功能具备单元测试或实机验证并通过全量校验 |
| 19 | Diff 统一/分栏切换、大 Diff 折叠、按代码块暂存/撤销（用户确认仅做此项，Worktree 合并/MCP 管理/命令面板暂无需求） | 单测覆盖补丁截取、分栏配对与真实 git 仓库 hunk 操作，全量校验通过 |
| 20 | Diff 已暂存/未暂存分区、块级取消暂存、撤销可撤回；未跟踪行数异步统计、自动刷新防抖 | 单测覆盖真实 git 仓库分区/暂存/取消暂存/撤销/撤回全流程，全量校验与 exe 冒烟通过 |
