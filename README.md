# Kiro Code

**English** | [简体中文](README.zh-CN.md)

A **Codex-style desktop GUI** for **Kiro CLI**, built on its native **ACP (Agent Client Protocol)** (Electron + React + TypeScript).

## Features

- **Codex-like three-pane layout**: projects and multi-thread management on the left, streaming chat with tool-execution cards in the middle, live Git diff review and workspace file browser on the right. Light and dark themes.
- **Native ACP integration**: drives `kiro-cli acp` via JSON-RPC 2.0 over `stdio`, with structured rendering of reasoning, tool calls, plans and interactive permission-approval cards.
- **`/skill` and `@file` completion**: scans global `~/.kiro/skills`, project-level `.kiro/skills`, steering rules and ACP-reported commands; type `/` to search skills, `@` to fuzzy-reference project files.
- **Prompt queue**: keep typing while Kiro is running; queued prompts run in order.
- **Git worktree threads**: create an isolated worktree branch per thread for conflict-free parallel work.
- **Live review + embedded terminal**: line-level diff with Stage / Unstage / Revert and "send feedback on this change to Kiro"; an `xterm.js` terminal bound to the thread directory (`Ctrl+\``).

> The UI is currently in Chinese.

## Prerequisites

1. Node.js and npm.
2. Native Windows `kiro-cli` installed (on your `PATH` or at a custom path set in Settings).
3. Logged in via `kiro-cli login` (or from the app: status pill → Settings → Login).

## Getting started

```bash
npm install
npm run dev        # dev mode (hot reload + Electron window)
npm run start      # production build and launch
npm run typecheck
npm test
npm run package:win   # Windows installer + portable build into release/
```

In mainland China, set `ELECTRON_MIRROR` and `ELECTRON_BUILDER_BINARIES_MIRROR` to npmmirror before installing/packaging.

## Project layout

- `electron/` – main process (ACP client, Git, Kiro discovery, storage, terminal)
- `src/` – React renderer
- `shared/` – shared types
- `tests/` – Vitest tests
- `docs/` – requirements, tech spec, design spec

## License

[MIT](LICENSE)
