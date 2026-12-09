# Tech Spec

## 1. 总体架构

- **桌面壳**：Electron 35（无边框自定义标题栏，`contextIsolation: true`、`nodeIntegration: false`），通过 `electron/preload.ts` 暴露强类型 `window.kiroApi`。
- **渲染层**：React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Zustand，全部静态资源打包至 `dist/`。
- **主进程构建**：esbuild 独立将 `electron/main.ts` 与 `electron/preload.ts` 打包为 `dist-electron/main.cjs` 和 `dist-electron/preload.cjs`（`format: 'cjs'`），避免 ESM/CJS 桥接问题与冗余 `node_modules` 打包。

## 2. 核心模块划分

| 模块 | 路径 | 职责 |
|---|---|---|
| 共享类型 | `shared/types.ts` | 主进程与渲染进程共享的数据模型与事件协议 |
| ACP 客户端 | `electron/acp/client.ts` | 零依赖 JSON-RPC 2.0 over `stdio`（NDJSON），处理握手、流式更新与双向回调（权限、`fs/*`、`terminal/*`） |
| 会话管理器 | `electron/acp/manager.ts` | 多线程 ACP 进程隔离、Prompt Queue 排队派发、权限策略（`ask`/`auto-edit`/`full-auto`） |
| Kiro 资源发现 | `electron/kiro/discovery.ts` | 自动定位 `kiro-cli.exe`、检测版本/登录/ACP 支持、扫描 `~/.kiro` 与项目 `.kiro` 的 Skills / Steering / Agents |
| Git 与文件服务 | `electron/git/gitService.ts` | Git 状态与 numstat 统计、Unified Diff、Stage/Unstage/Revert、Worktree 创建与清理、文件树与模糊搜索 |
| 内嵌终端 | `electron/terminal/ptyManager.ts` | 优先加载可选 `node-pty`，缺省自动降级为 PowerShell 子进程流式交互，避免 Windows 无 C++ 编译工具链导致安装失败 |
| 本地持久化 | `electron/storage/store.ts` | 原子写入（`.tmp` + rename）保存项目、线程、时间线与设置到 `userData/kiro-code-data/state.json` |

## 3. 关键技术决策与踩坑结论

1. **自研轻量 ACP 客户端替代强校验 SDK**：
   - `kiro-cli 3.10.0` 默认启用 v3 ACP 引擎（需传 `--workspace-trust trusted`，仅选择非默认 Agent 时传 `--agent <name>`）。自研客户端对扩展字段宽容度更高，且零额外运行时依赖。
2. **Kiro CLI Windows 登录机制**：
   - 无参运行 `kiro-cli login` 会在终端等待交互选择登录方式；在 Electron GUI 进程直接 `spawn('powershell.exe')` 会隐藏控制台导致卡死无法弹浏览器。
   - 解决方案：GUI 提供 Google（`--social google`）、GitHub（`--social github`）、AWS Builder ID（`--license free`）直连参数，同时解析输出中的 OAuth URL 并由 `shell.openExternal` 兜底打开；手动登录模式通过 `cmd.exe /c start` 强制弹出可见前台终端。
3. **无 `node_modules` 精简打包**：
   - Vite 与 esbuild 已完成全量打包，`electron-builder.yml` 通过 `!node_modules/**/*` 排除依赖目录，显著缩小安装包（~87 MB）并消除 native rebuild 故障。
4. **Windows 编码与 npm 安全策略**：
   - PowerShell 5.1 的 `Set-Content -Encoding UTF8` 会写 UTF-8 BOM 导致 PostCSS/Vite 读取 `package.json` 报语法错；写文件统一保证 UTF-8 无 BOM。
   - Node 24 / npm 11 默认拦截未声明的 postinstall 脚本，已在 `package.json` 声明 `allowScripts` 并配合 `npmmirror` 镜像加速 Electron 二进制下载。
