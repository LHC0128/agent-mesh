# ACP 适配器实测能力矩阵

> 记录原则：仅记录通过真实代码构建与只读 `pnpm probe` 实际观测到的结果；未实测项明确标注“待实测”。

## 首要协同阵容（2026-12-11 本机实测通过）

| Agent ID | CLI 来源 | 启动命令（无阉割） | 实测状态 | Protocol Version | `agentInfo` | 关键 Capabilities / Modes / Models / Commands | 备注 / 已知边界 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `dsh` | DeepSeek Harness (`0.2.2-rc.5`) | `DeepSeek Harness.exe --expose-internals .../cli.js --profile acp` (`ELECTRON_RUN_AS_NODE=1`) | **通过** (`3802ms`) | `1` | `deepseek-harness-acp 0.0.1` | `sessionCapabilities`: `close, list, resume`; `mcpCapabilities`: `{http: true}`; `configOptions`: `model` (`deepseek-official`/`deepseek-account`), `reasoning_effort` (`off/low/high/max`) | 通过直调 Electron 宿主 + `ELECTRON_RUN_AS_NODE=1` 绕开 `dsh.cmd` 引号与路径空格问题；未通告 `loadSession`/`modes` |
| `qoder` | Qoder CLI CN (`1.1.110`) | `qoderclicn.exe --acp` | **通过** (`5547ms`) | `1` | `qoder-cli-cn 1.1.110` | `loadSession: true`; `sessionCapabilities`: `additionalDirectories, close, delete, fork, list, resume`; `promptCapabilities`: `image, embeddedContext`; `mcpCapabilities`: `http, sse`; `modes`: `default, acceptEdits, auto, dontAsk, yolo`; `models`: 16 个模型; 原生命令正常发现 | 未传 `--tools ""`，未调用 `set_config_option`（避免修改用户持久化默认模型） |
| `antigravity` | Antigravity CLI (`agy.exe`) | `agy.exe acp --stdio` (`AGY_CLI_DISABLE_AUTO_UPDATE=true`) | **通过** (`4605ms`) | `1` | `Antigravity ACP Server 1.5.28` | `loadSession: true`; `sessionCapabilities`: `resume, close, load, list, additionalDirectories, fork`; `promptCapabilities`: `image, audio, embeddedContext`; `mcpCapabilities`: `http`; `modes`: `default, accept-edits, auto, plan`; `models`: 20 个模型 (`gemini-4-*`, `claude-*-5-5`); `tier`: `Google AI Pro`; 原生 Skills 正常发现 | 使用真实 `HOME` 与默认自定义配置，保留全部用户原生 Skills |

## 预留扩展槽（后续阶段按需启用）

| Agent ID | 推荐官方 ACP 入口 | 状态 | 说明 |
| :--- | :--- | :--- | :--- |
| `codex` | `@agentclientprotocol/codex-acp`（本地 `codex-acp`） | 本机已安装适配器（`2.14.0`），静态发现就绪；**未实机探针/未推理调用** | 按用户要求不调用个人订阅账号；支持 PATH 与标准全局目录兜底发现 |
| `claude` | `@agentclientprotocol/claude-agent-acp`（本地 `claude-agent-acp`） | 本机已安装适配器（`0.117.1`），静态发现就绪；**未实机探针/未推理调用** | 按用户要求不调用个人订阅账号；支持 PATH 与标准全局目录兜底发现 |

## 隔离 DSH Profile 真机挂载验证（2026-12-11，零推理）

- **测试环境**：`~/.dsh/profiles/agent-mesh`（以 `dsh-base` + `dsh-web-app` + `@agent-mesh/dsh-plugin-agent-mesh` 组合启动，未修改 `~/.dsh/profiles/desktop/` 与 `~/.dsh/profiles/web/`）。
- **启动与客户端加载**：`DeepSeek Harness.exe --expose-internals .../cli.js --profile agent-mesh --no-open --port 0`（`ELECTRON_RUN_AS_NODE=1`）零警告/零报错激活插件；认证后首页 `/` 自动注入 `@agent-mesh/dsh-plugin-agent-mesh/client.js`，`/agent-mesh/`、`/agent-mesh/app.js`、`/agent-mesh/styles.css`、`/agent-mesh/api/state`、`/agent-mesh/api/skills/status` 均返回 `200`。
- **插件内实机只读探针（`POST /agent-mesh/api/adapters/:id/probe`）**：
  - `dsh`：`200`，`ok=true`（`deepseek-harness-acp`，`3560ms`；修复了 Electron ASAR 环境下 `fs.statSync(app.asar).isFile()` 返回 `false` 导致的路径回退问题）。
  - `qoder`：`200`，`ok=true`（`qoder-cli-cn`，`6724ms`）。
  - `antigravity`：`200`，`ok=true`（`Antigravity ACP Server`，`5584ms`）。
- **待实测项**：真实 LLM 多轮并发编码与 Worktree 合并闭环（需用户显式授权后执行真实 `session/prompt` 推理调用），以及正式挂入 `~/.dsh/profiles/desktop/`。

## 统一对话工作台实机验收（2026-12-11，真实推理）

- **环境**：`dsh --profile agent-mesh --no-open --port 7891 --host 127.0.0.1`（隔离 Profile；未改动 `~/.dsh/profiles/desktop/`）。被测适配器：`qoder`（`promptCapabilities`: `image, embeddedContext`）。
- **真实 `session/prompt` 推理结果**：
  - 纯文本回合：回复 `OK`。
  - 图片附件（`image` 内容块，64×64 纯绿 PNG）：回复「绿色」，证明内容块真实送达 Agent。
  - 排队与插队：长任务进行中入队，第二条以「插队」取消当前回合并立即发送，回复 `STEERED`。
- **工作台功能实测通过**：像素形象（合成器顶边、切换器、助手消息）、`@` 文件菜单（`GET /agent-mesh/api/files`）、`/` 命令菜单（Agent `available_commands_update`）、用量条、右侧并排面板（`sidebarRight.openTab`）。
- **第二轮调整实测（重启隔离宿主后）**：能力快照写入 `~/.dsh/agent-mesh/capabilities.json` 后模型列表秒开（不再每次探测）；默认工作区模式改为「当前目录」；模式/思考强度选项汉化；用量条与模型选择都在合成器下方；「结束外部会话」移入切换器菜单并实测可关闭进程、清理绑定。
- **未实测项**：`plan` / `notice` / 工具 `diff` 渲染（被测 Agent 本轮未发出对应事件）；浏览器端无本机路径时的内嵌上下文分支；`dsh` 与 `antigravity` 适配器的新内容块路径。

## Swarm 前置探针实测（2026-12-11，零推理）

> 目的：确认 swarm 成员工具能否由「插件进程内 HTTP MCP + 每成员令牌」承载，以及给成员切模型是否会改写用户持久化偏好。两次探针均未调用 `session/prompt`。

### 1. 三方 `session/new` 接受 HTTP MCP server（实机通过）

| Agent ID | `mcpCapabilities` | 传入 `mcpServers: [{ type: 'http', name, url, headers }]` | 观察到的 MCP 请求 | `Authorization` 头转发 |
| :--- | :--- | :--- | :--- | :--- |
| `dsh` | `{ http: true }` | 会话创建成功（`6865ms`） | `server/discover` → `initialize` → `notifications/initialized` → `tools/list` | 是 |
| `qoder` | `{ http: true, sse: true }` | 会话创建成功（`5575ms`） | 同上 | 是 |
| `antigravity` | `{ http: true }` | 会话创建成功（`22023ms`） | 同上 | 是 |

- 探针 MCP server 仅实现 `initialize` / `tools/list`（单个 `agent_mesh_probe_echo`）/ `tools/call` / `ping`；`server/discover` 未实现（返回 `-32601`），三方均未受影响。
- 结论：成员工具可由插件进程内的 HTTP MCP 承载，成员身份可由每成员 Bearer 令牌在服务端判定。
- **未实测**：模型是否真的会调用这些工具（需真实推理验收）；`type: 'sse'` 传输；工具调用的审批策略。

### 2. Qoder `session/set_model` 会改写持久化默认模型（实机确认，已恢复）

- 基线：`models.currentModelId = dfmodel`（DeepSeek-Flash），`configOptions[model] = dfmodel`。
- 经 `acp-core` 的 `setModel`（依次尝试 `unstable_setSessionModel` 与 `session/set_model` 扩展方法，命中哪一条未记录；**全程未调用 `session/set_config_option`**）切到 `mmodel_latest`（MiniMax-M4）：同进程新会话读回为 `mmodel_latest`，**重启 Qoder 进程后仍为 `mmodel_latest`**。
- 已恢复为 `dfmodel`，并在再次重启后复核为 `dfmodel`。
- 结论：`session/set_model` 与 `session/set_config_option` 一样会改写 Qoder 的持久化默认模型。swarm 给成员切模型必须记录原值、在 swarm 结束时恢复，并在面板明示。

## Swarm 三方真实协同实机验收（2026-12-11，真实推理）

> 环境：一次性无头脚本直接驱动 `AgentMeshService` + `SwarmService`（与 DSH 插件同一套代码），在临时 scratch Git 仓库中运行；未改动用户仓库，未触碰 `~/.dsh/profiles/desktop`。

| 角色 | 成员名 | 适配器 / 模型 | 工作区 | 结果 |
| :--- | :--- | :--- | :--- | :--- |
| 统筹者（depth 0） | `coordinator` | `antigravity` / 会话默认 `gemini-4-neon` | `inherit`（仓库根） | 拆活、交叉 review、合流 |
| Worker（depth 1） | `frontend` | `qoder` / `mmodel_latest`（MiniMax-M4） | 独立 worktree `agent-mesh/swarm-frontend-098fa9` | 实现卡片组件并提交 |
| Worker（depth 1） | `refactor` | `dsh` / 会话默认 | 独立 worktree `agent-mesh/swarm-refactor-76c4d9` | 合并重复格式化函数并提交 |

- **回合**：5 个回合全部 `succeeded`，且 `hadExternalEvidence=true`（每个成员都用了自己的原生工具）。
- **自主唤醒**：预算消耗 `4/36`；两个 worker 各自在板上发 `result` 点名统筹者，统筹者被唤醒后继续。
- **合流**：统筹者用 `git -C <worktreePath> diff main` 交叉 review 后 `git merge` 两个分支回 `main`（`a1d5f45`），工作区干净。
- **权限**：全程无 `session/request_permission` 审批请求（worker 走 `read_only` / `auto_allow`，不打断用户）。
- **模型恢复**：`frontend` 的模型由 `dfmodel` 切到 `mmodel_latest`；关闭 swarm 时恢复成功（`restored=1, restoreFailures=[]`），随后 `pnpm probe qoder` 只读复核当前模型为 `dfmodel`。
- **关键修复（首次运行失败）**：首轮统筹者看不到 `swarm_*` 工具——会话创建时工具列表为空、CLI 在连接时缓存了空列表，且不响应 `tools/list_changed`。改为网关**始终列出** swarm 工具、未绑定 swarm 时调用返回明确错误后通过。
- **未实测**：桌面端挂载；Web 面板的 Swarm 视图；`coordinator` 会话缺少网关条目时的 `session/load` 重挂路径（本次会话自带网关条目，未走该路径）。

### 桌面端挂载与实机复验（2026-12-11）

- **挂载方式**：`~/.dsh/profiles/desktop/package.json` 增加 `link:` 依赖与 `dsh.profile.bundles` 条目；`node_modules/@agent-mesh/dsh-plugin-agent-mesh` 为指向仓库插件包的目录联接；`pnpm-lock.yaml` 仅新增 3 行。备份见该 profile 下的 `.agent-mesh-backup-20261211-1940/`。
- **注意**：该 profile 的 `node_modules` 缺少 `.modules.yaml`（非 pnpm 创建），用 pnpm v12 直接 `pnpm install` 会尝试整体清空并因拒绝访问失败；DSH 插件管理器自带的 pnpm v11.28.5 可正常安装。仓库提供受控入口 `pnpm dsh:profile-install --profile <name> --apply`（DSH 运行态三态探测：`running`/`unknown` 默认拒绝安装，确认后需显式 `--assume-dsh-closed`；必须用 DSH 自带 pnpm；装后校验每个 bundle 可解析）与只读校验 `pnpm dsh:profile-install --profile <name> --verify`；不带 `--apply` 只打印计划。
- **挂载核验（桌面端实例，端口 `61751`）**：`/agent-mesh/` → `200 text/html`；`/agent-mesh/app.js` → `200`；`/agent-mesh/api/swarms` → `200`；三方只读探针 `dsh` / `qoder` / `antigravity` 全部 `ok`。
- **桌面端真实 swarm 复验**：经面板 API 创建 Antigravity 统筹会话并启动 swarm，两个 worker（`qoder` / `mmodel_latest`、`dsh`）各自独立 worktree 完成并提交，统筹者交叉 review 后合流回 `main`（`26f6efd`，工作区干净）；预算 `4/36`；关闭时 `restored=1, restoreFailures=[]`，随后 `pnpm probe qoder` 复核当前模型为 `dfmodel`。
