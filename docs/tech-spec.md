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
| 本地持久化 | `electron/storage/store.ts` | 原子写入保存项目、线程、时间线、积分消耗台账与设置，提供 7/14/30 天自动归档与已归档清理 |
| 磁盘维护服务 | `electron/storage/maintenance.ts` | 白名单扫描并清理已归档对话、`~/.kiro/sessions` 与 `~/.kiro/logs` 过期缓存，严格不触碰项目目录 |

## 3. 关键技术决策与踩坑结论

1. **自研轻量 ACP 客户端与 V3 实机适配**：
   - `kiro-cli 3.10.0` V3 引擎在 `session/new` 时会反向请求 `_kiro/terminal/shell_type`，客户端必须响应 `{ shellType: 'powershell' }`，否则建会话阻塞。
   - V3 不支持 `session/set_model`，切换模型与思考深度必须走 `session/set_config_option`（`configId: 'model' | 'effortLevel'`）；启动阶段通过 `kiro-cli chat --list-models --format json` 预载 24 个模型。
   - V3 通过 `session/update`（`session_info_update`）实时上报 `context_usage`（占比 + 分项 token）、`turn_completion`（每轮精确 `credits`），并支持 `_kiro/session/compact` 一键压缩上下文。
2. **Kiro CLI Windows 登录机制**：
   - 无参运行 `kiro-cli login` 会在终端等待交互选择登录方式；在 Electron GUI 进程直接 `spawn('powershell.exe')` 会隐藏控制台导致卡死无法弹浏览器。
   - 解决方案：GUI 提供 Google（`--social google`）、GitHub（`--social github`）、AWS Builder ID（`--license free`）直连参数，同时解析输出中的 OAuth URL 并由 `shell.openExternal` 兜底打开；手动登录模式通过 `cmd.exe /c start` 强制弹出可见前台终端。
3. **无 `node_modules` 精简打包**：
   - Vite 与 esbuild 已完成全量打包，`electron-builder.yml` 通过 `!node_modules/**/*` 排除依赖目录，显著缩小安装包（~87 MB）并消除 native rebuild 故障。
4. **Windows 编码与 npm 安全策略**：
   - PowerShell 5.1 的 `Set-Content -Encoding UTF8` 会写 UTF-8 BOM 导致 PostCSS/Vite 读取 `package.json` 报语法错；写文件统一保证 UTF-8 无 BOM。
   - Node 24 / npm 11 默认拦截未声明的 postinstall 脚本，已在 `package.json` 声明 `allowScripts` 并配合 `npmmirror` 镜像加速 Electron 二进制下载。
5. **桌面级驻留与官方余额同步**：
   - 启动通过 `app.requestSingleInstanceLock()` 强制单实例，重复双击自动唤起已有窗口。
   - 右上角关闭按钮默认 `hide()` 静默最小化至 Windows 系统托盘（不弹通知），仅托盘右键「退出 Kiro Code」真正退出；退出前若存在运行中/待审批/排队/压缩中的任务则拦截并唤起窗口弹出二次确认（主窗口不可用时降级原生警告框）。
   - 主窗口首次按主屏工作区约 72%×80% 居中打开（1000–1360 × 660–860 区间），之后读取 `userData/window-state.json` 恢复上次大小/位置/最大化（不在任何屏幕内则回退默认）；`ready-to-show` 后再显示避免白屏闪烁。
   - 新会话的模型、思考强度、权限模式取自 `settings.defaultModel / defaultEffortLevel / defaultPermissionMode`，用户在会话或首页切换时自动回写，即“记住上次选择”。
   - 模型列表按用户约定仅保留 Claude 5.5 系列（`opus`/`sonnet`/`haiku`）；额度同步通过持久化 `persist:kiro-billing` 窗口抓取 `app.kiro.dev` 基础套餐与 Bonus Credits 赠送包，并与 ACP 每轮消耗联动扣减。
6. **低耗三方模型会话自动命名（仿 `agy-title`）**：
   - 独立后台进程在空临时目录启动 `kiro-cli acp --agent-engine v3 --workspace-trust untrusted`，优先使用最低倍率三方模型 `qwen3-coder-next`（0.05x）并降级至 `claude-haiku-5.5`（0.06x），强制 `effortLevel: low`，不污染主会话上下文。
   - 严格清洗为 `emoji 对象｜目标`（≤22 字，支持对象/目标内部空格），过滤寒暄、单会话首次达标即止避免重复冷启动扣费，手动重命名加 `titleLocked` 锁，`/clear` 重置未锁定会话时恢复首次自动命名。
7. **ACP 引擎固定 v3 与会话续接**：
   - kiro-cli 3.10.0 起默认不再是 v3 引擎，且 `--workspace-trust` 仅 v3 支持，裸传会直接退出码 2；主会话与命名进程一律显式传 `--agent-engine v3`。
   - 进程重启（应用重开、异常退出、空闲回收）时用线程保存的 `acpSessionId` 调 `session/load` 续接上下文，失败回退 `session/new`；加载期间丢弃回放的历史消息、工具更新及 `turn_completion`（仅放行 `context_usage` 以还原最新上下文占用），避免时间线重复与历史积分重算。`/clear` 会清空 `acpSessionId`、压缩计数与上下文快照以开新会话。
   - 空闲 20 分钟、无运行/排队/待审批/压缩的会话自动结束 kiro-cli 进程，下次发送约 10s 冷启动后续接。
8. **子 Agent 事件归属与上下文占用权威校准**：
   - 子 Agent 委派在 V3 ACP 中以父级 `tool_call`（`_meta.kiro.kind: "agent-subtask"` + `agentSubtaskId`）发起，其内部工具调用、思考与中间文本流均携带同一 `agentSubtaskId`，权限请求携带 `_meta.kiro.requester.subagent`；主进程将其统一收敛归组，防止污染主对话气泡。
   - Kiro `context_usage` 中 `usagePercentage` 来自模型 API 真实 `input_tokens`（含工具输出与思考块），而 `breakdown.*.tokens` 仅统计部分纯文本且在流式工具调用中途缺省；客户端统一以 `usagePercentage × modelMaxTokens` 为总占用权威基准（差额归入 `toolResults` 明细），并将最新快照静默持久化至 `Thread`（不改动 `updatedAt`），旧会话首次打开自动通过 `session/load` 按需回填。
   - 实测 `kiro-cli 3.10.0` ACP 协议在 `context_usage`、`turn_completion` 与 `session/prompt` 响应中均未透出 `cachedReadTokens` / `cacheReadInputTokens` 等缓存 Token 数（仅在后端生效并反映于单轮 `credits` 折减）；客户端改为在上下文弹窗补充展示「最近一轮积分与耗时」（排除后台自动命名消耗），不做不可靠的反推估算。
