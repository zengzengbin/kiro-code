# AGENTS.md

<!-- 只放顶层约定与索引，严禁写入开发流水或日志。保持约 100 行内。 -->

## 项目简介

Kiro Code 是基于 Kiro CLI 原生 ACP 协议打造的高仿 Codex 风格 Windows 桌面端 GUI（Electron + React + TypeScript），交付物为源码及可双击运行的 Windows `.exe` 安装包/便携版。项目类型：代码。

## 文档索引

| 文件 | 用途 |
|---|---|
| `docs/handoff.md` | 当前状态：已完成 / 正在做 / 待验证 |
| `docs/requirements.md` | 需求、范围、阶段计划与验收标准 |
| `docs/tech-spec.md` | 架构选型、ACP 协议策略、登录与打包决策 |
| `docs/design-spec.md` | Codex 风格 UI 布局、双主题色板与中文汉化规范 |

## 会话开始

1. 先读本文件和 `docs/handoff.md`，其他文档按需查阅。
2. 运行 `git status` 与 `git log --oneline -5`，核对 handoff 与实际状态；不一致时以实际为准并修正 handoff。
3. 从 handoff「正在做」的下一步继续；待确认需求未解决时先查上下文，查不到再问用户。

## 阶段收尾

每完成一个小阶段（粒度：值得单独提交一次 Git）：
1. 执行测试/校验：`npm run typecheck`、`npm test`、`npm run build`（涉及打包时追加 `npm run package:win` 与 `.exe` 启动冒烟）。
2. 更新 `docs/handoff.md`：**先删过时条目，再写新条目**（写法见「文档规则」）；需求或方案变化时同步更新对应文档。
3. 运行 `python scripts/check_handoff.py docs/handoff.md`，不通过先精简，不提交；不得改脚本放宽标准。
4. 按明确路径暂存并提交：`阶段N: 做了什么`。

## Git 规则

- 严禁 `git add .` / `git add -A`，按明确路径暂存。
- 提交前看 `git status`，只提交本任务改动，保留用户及其他任务的未提交改动。
- 只清理本任务创建且确认无用的临时文件。
- 未经明确授权不 push、不改写历史（amend / rebase / reset --hard / force push）。

## 文档规则

- 文档精简、状态真实、代码/交付物与文档同步。
- 每类文档只保留一份；新文档英文文件名、中文内容、UTF-8（无 BOM）。
- `handoff.md` 写当前状态，不写过程：
  - 仅「已完成 / 正在做 / 待验证」三节，就地替换更新，全文 60 行内，历史交给 Git。
  - 「已完成」最多 5 条，每条一行，写“结果 — 证据：…”（缺“证据：”校验不通过；尚无完成项写“无”），只留影响下一步的；超出时删最旧或最不相关的。
  - 证据写校验命令与结果、文件路径；提交号只用于以前阶段，本阶段不得编造，也不得为补号多提交一次或 amend。
  - 每条不超过 150 字，不以日期开头；不写尝试过程。失败的尝试若影响决策，把结论写进 `tech-spec.md`。
- 本文件只保留顶层约定与索引。

## 项目特有约定

- 常用命令：`npm run dev`（开发热重载）、`npm run typecheck`、`npm test`、`npm run build`、`npm run package:win`。
- 国内网络执行 Electron 安装或打包时，设置 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` 与 `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`。
- 本机 Kiro CLI 默认路径：`%LOCALAPPDATA%\Kiro-Cli\kiro-cli.exe`；桌面快捷方式指向 `release\win-unpacked\Kiro Code.exe`，重打包后自动生效。
- 文本文件一律 UTF-8（无 BOM），PowerShell 5.1 读写注意编码，避免污染 `package.json`。
