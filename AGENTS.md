# Agent 互联（Agent Mesh）工程准则

## 1. 仓库定位与边界
- 本仓库开发用于 **DeepSeek Harness（DSH）** 的多 Agent 原生互联插件套件（`@agent-mesh/*`），核心协议为 **ACP v1（Agent Client Protocol）**，面向本机已安装的官方 CLI（首要阵容：**DSH + Qoder CLI CN + Antigravity (`agy`)**，预留 `codex` / `claude` 适配器槽位）。
- 所有修改只在本目录（`D:\Code\Agent 互联`）进行；不要去修改历史参考仓库（如 `d:\Code\crossnode`）。
- 挂载测试优先使用隔离 DSH Profile（`~/.dsh/profiles/agent-mesh`）；未获用户明确批准前，严禁改动用户全局 `~/.dsh/profiles/desktop/` 配置。
- 配置文件持久化位置为 `~/.dsh/agent-mesh/config.json`，不得写入凭据或用户个人对话历史。

## 2. 7 条不可逾越的架构红线
1. **绝不代理编码工具**：不实现文件读写/命令执行代工层，100% 使用各 CLI 原生工具。
2. **绝不阉割目标 Agent 能力**：不传递 `--tools ""`，不在 Worktree 中禁用 `Edit`/`Write`/`Bash`。
3. **绝不伪造环境与 `cwd`**：Agent 进程 `cwd` 必须是真实项目或 Worktree 根目录；完整继承用户真实 `HOME`/`USERPROFILE`/`APPDATA`/`LOCALAPPDATA` 与原生配置（`--strict-mcp-config`、`--include-default-customizations=false` 均禁止）。
4. **绝不强迫中心化导入 Skill/MCP**：Skill 与 MCP 配置由各 CLI 原生发现；跨工具复用 Skill 仅靠文件系统原生目录或符号链接/目录联接（`@agent-mesh/skill-sync`）。
5. **绝不使用磁盘信箱轮询或独立 ESBuild 打包外壳**：直接通过 stdio JSON-RPC 管道通信。
6. **绝不伪造成功或静默降级**：未通过的能力必须在启动/协商阶段明确报错或降级标注，进程清理必须杀净子进程树；权限审批通过 `auto_allow` / `read_only` / `deny_all` / `ask_user` 队列显式处理。
7. **绝不把实机验证混同于静态声明**：[docs/ADAPTER_MATRIX.md](docs/ADAPTER_MATRIX.md) 与 [ROADMAP.md](ROADMAP.md) 严格区分「文档/源码预期」「Fake ACP 测试」与「本机实机实测结果」；零推理只读探针不能代替真实模型推理验收。

## 3. Monorepo 结构与模块导航（8 个包）

| 包路径 | 包名 | 职责与关键模块 |
|---|---|---|
| `packages/acp-core` | `@agent-mesh/acp-core` | 纯 ACP v1 Client 与进程树管理：`src/types.ts`、`src/process.ts`（唯一 spawn 入口，红线守卫在此）、`src/client.ts`、`src/events.ts`、`src/session-manager.ts`、`src/probe.ts`、`src/pool.ts`（进程预热池）、`src/ring-buffer.ts`、`src/launch-guard.ts` |
| `packages/adapters` | `@agent-mesh/adapters` | 本机官方 CLI 发现与只读探针：`src/discover.ts`（进程级缓存 + `invalidateAdapterCache()`）、`src/cli-probe.ts`（`pnpm probe`） |
| `packages/worktree-manager` | `@agent-mesh/worktree-manager` | 零运行时依赖的本地 Git Worktree 生命周期：`src/worktree.ts`（`inspectRepo` / `createWorktree` / `listWorktrees` / `diffWorktree` / `mergeWorktree` / `removeWorktree`） |
| `packages/collab-mcp` | `@agent-mesh/collab-mcp` | 零运行时依赖的极薄协作 MCP stdio server：`src/store.ts`（读走无锁快照 + mtime 缓存）、`src/server.ts`、`src/cli.ts`、`src/launcher.ts`（**严格只暴露 5 个协作工具**：`board_post`、`board_read`、`handoff_write`、`handoff_read`、`task_status_update`） |
| `packages/swarm` | `@agent-mesh/swarm` | Swarm 编排内核：成员名册与角色/深度、**append-only 留言板**（`<file>.board.jsonl` + 归档，状态文件 v2 只存 swarm/members/edges）、唤醒路由、三层防循环、幂等键、窄读接口（`readBudget` / `readRoster` / `readMemberState` / `readBoardStats`）：`src/store.ts`、`src/router.ts`、`src/contracts.ts` |
| `packages/swarm-mcp` | `@agent-mesh/swarm-mcp` | 成员侧 HTTP MCP 工具（`swarm_status` / `swarm_post` / `swarm_read_board` / `swarm_spawn`）；工具列表必须是常量，成员身份由每成员 Bearer 令牌在服务端判定：`src/server.ts` |
| `packages/skill-sync` | `@agent-mesh/skill-sync` | 原生 Skill 目录软链/NTFS Junction 同步助手：`src/targets.ts`、`src/sync.ts`、`src/cli.ts`（`pnpm skills:sync`） |
| `packages/dsh-plugin-agent-mesh` | `@agent-mesh/dsh-plugin-agent-mesh` | DSH Cordis 插件入口：`cordis.patch.yml`、`src/index.ts`、`src/service.ts`、`src/swarm-service.ts`、`src/swarm-mcp-gateway.ts`（进程内单跳 dispatch）、`src/dsh-bridge.ts`、`src/web-panel.ts`、`src/config-store.ts`、`ui/{client.js,index.html,styles.css}`；`ui/app.js` 已降级为只读诊断页 |

### DSH 插件接入面速查
- **模型侧工具（`ctx.tools`）**：`agent_list`、`agent_ask`、`agent_spawn`、`agent_send`、`agent_cancel`、`agent_diff`、`agent_merge`、`agent_close`。
- **子任务后端（`ctx.subagents`）**：为已发现可用适配器注册一次性 `acp:<id>` Provider。
- **Web / Desktop 面板路由（`ctx.webServer`）**：
  - 静态页面：`/agent-mesh/`（诊断页）、`/agent-mesh/app.js`、`/agent-mesh/styles.css`（及 DSH 客户端入口 `ui/client.js`）
  - JSON / SSE API：`/agent-mesh/api/state`（`?lite=1` 去掉 `recentEvents` 与绑定消息，默认形状不变）、`GET/POST /agent-mesh/api/config`、`/agent-mesh/api/ask`、`/agent-mesh/api/bindings`、`/agent-mesh/api/events`（SSE，会话与 swarm 事件带增量 `view` / `members` / `boardHeadSeq`）、`/agent-mesh/api/sessions`、`/agent-mesh/api/swarms`（内联 detail，无 N+1）、`/agent-mesh/api/board`、`/agent-mesh/api/skills/status`、`/agent-mesh/api/skills/sync`

## 4. 开发、验证与报告规范

### 常用命令（均在 `D:\Code\Agent 互联` 下执行）
- 安装依赖：`pnpm install`
- 全量构建：`pnpm build`
- 类型检查：`pnpm typecheck`
- 全量测试：`pnpm test`
- 只读实机握手探针：`pnpm probe dsh` / `pnpm probe qoder` / `pnpm probe antigravity` / `pnpm probe primary`
  - **注意**：`probe` 仅做 `initialize` + `session/new` + `session/close`，严禁调用 `session/prompt` 或 `session/set_config_option`。
- Skill 软链同步：`pnpm skills:sync`
- 性能基线（零推理、不改任何用户状态）：`node bench/run-all.mjs`（加 `--with-b2` 含真实 CLI 冷启动，约 8 分钟）
  - `b1` 发现缓存 / `b2` 真实 CLI 冷启动拆解 / `b3` 存储写放大 / `b4` 编排开销（假 Agent）/ `b5` 协调者重开已消除 / `b6` 池可行性
  - `node bench/b7-real-swarm.mjs` 是**真实推理**三方协同验收，会消耗模型用量，只在用户明确授权后运行
  - 产物写入 `bench/results/`（含真实会话内容与本机路径，**不提交**）

### 状态区分与提交纪律
- 报告工作成果时必须明确区分：**源码改动 / 构建产物（`dist/`）/ 隔离 Profile 挂载 / 用户桌面端正在运行的应用** 四种状态。
- 并行协作或有未提交改动时不使用 `git stash`。
- 绝不提交凭据文件、本机配置（`~/.dsh/`）、会话记录、`node_modules/` 或构建产物（`dist/`）。

## 5. 已验证的 Windows 环境陷阱
1. **含空格与中文路径（`D:\Code\Agent 互联`）**：PowerShell 中路径必须双引号包裹；不要未经引号转义经 `cmd.exe` 传递命令或参数。
2. **Electron ASAR 路径检测**：在 Electron `ELECTRON_RUN_AS_NODE=1` 环境中对 `app.asar` 文件调用 `fs.statSync(app.asar).isFile()` 与普通 Node 行为存在差异，`packages/adapters/src/discover.ts` 已做 ASAR 兼容处理，修改发现逻辑时务必保留并回归验证。
3. **Antigravity 自动更新弹窗**：启动 `agy.exe` 必须注入环境变量 `AGY_CLI_DISABLE_AUTO_UPDATE=true`（小写 `'true'`），禁止传 `--include-default-customizations=false` 或覆盖 `HOME`/`APPDATA`。
4. **Qoder 持久化模型偏好**：`session/set_config_option` 会改写 Qoder 本地持久化的默认模型，只读探针与无人值守检测中禁止调用。
5. **进程拆除的固定开销**：Qoder / Antigravity 不会因 stdin EOF 退出，必须升级到 `taskkill /PID /T /F` 整树强杀，而该命令在本机有 **380–450ms 固定开销**（`child.kill()` 只要 1ms）。因为整树强杀是不依赖宿主行为的唯一保证，保留它；**关闭会话必须并行**，否则 N 个进程串行就是 N × 400ms。
6. **冷启动只在进程第一次 `session/new` 时贵**：实测 DSH 2475ms / Qoder 2623ms / Antigravity 4152ms，同一进程内第 2、3 个会话只要 25–129ms。进程预热池（`acp-core/src/pool.ts`）就是基于这个事实；预热只做 `spawn → initialize → session/new`，**绝不调用 `session/prompt` / `set_model` / `set_config_option`**。
7. **协调者会话必须自带 swarm MCP 端点**：`session/load` 在热进程上仍要 0.9–2.2s，DSH 根本不支持，所以「杀掉协调者进程再重开」这条路已被删除——没有端点的会话在 `swarm.start()` 时直接报错。
