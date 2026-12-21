# ACP 适配器实测能力矩阵

> 记录原则：仅记录通过真实代码构建与只读 `pnpm probe` 实际观测到的结果；未实测项明确标注“待实测”。

## 首要协同阵容（2026-12-11 本机实测通过）

| Agent ID | CLI 来源 | 启动命令（无阉割） | 实测状态 | Protocol Version | `agentInfo` | 关键 Capabilities / Modes / Models / Commands | 备注 / 已知边界 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `dsh` | DeepSeek Harness (`0.2.2-rc.5`) | `DeepSeek Harness.exe --expose-internals .../cli.js --profile acp` (`ELECTRON_RUN_AS_NODE=1`) | **通过** (`3802ms`) | `1` | `deepseek-harness-acp 0.0.1` | `sessionCapabilities`: `close, list, resume`; `mcpCapabilities`: `{http: true}`; `configOptions`: `model` (`deepseek-official`/`deepseek-account`), `reasoning_effort` (`off/low/high/max`) | 通过直调 Electron 宿主 + `ELECTRON_RUN_AS_NODE=1` 绕开 `dsh.cmd` 引号与路径空格问题；未通告 `loadSession`/`modes` |
| `qoder` | Qoder CLI CN (`1.1.110`) | `qoderclicn.exe --acp` | **通过** (`5547ms`) | `1` | `qoder-cli-cn 1.1.110` | `loadSession: true`; `sessionCapabilities`: `additionalDirectories, close, delete, fork, list, resume`; `promptCapabilities`: `image, embeddedContext`; `mcpCapabilities`: `http, sse`; `modes`: `default, acceptEdits, auto, dontAsk, yolo`; `models`: 16 个模型; 原生命令正常发现 | 未传 `--tools ""`，未调用 `set_config_option`（避免修改用户持久化默认模型） |
| `antigravity` | Antigravity CLI (`agy.exe`) | `agy.exe acp --stdio` (`AGY_CLI_DISABLE_AUTO_UPDATE=true`) | **通过** (`4605ms`) | `1` | `Antigravity ACP Server 1.5.28` | `loadSession: true`; `sessionCapabilities`: `resume, close, load, list, additionalDirectories, fork`; `promptCapabilities`: `image, audio, embeddedContext`; `mcpCapabilities`: `http`; `modes`: `default, accept-edits, auto, plan`; `models`: 20 个模型 (`gemini-4-*`, `claude-*-5-5`); `tier`: `Google AI Pro`; 原生 Skills 正常发现 | 使用真实 `HOME` 与默认自定义配置，保留全部用户原生 Skills |

## 官方 ACP 适配器扩展

| Agent ID | 推荐官方 ACP 入口 | 状态 | 说明 |
| :--- | :--- | :--- | :--- |
| `codex` | `@agentclientprotocol/codex-acp`（本地 `codex-acp`） | 本机已安装适配器（`2.14.0`）；**真实 Swarm 协作已实测**（维护者，见下方 2026-12-21 记录） | 支持 PATH 与标准全局目录兜底发现 |
| `claude` | `@agentclientprotocol/claude-agent-acp`（本地 `claude-agent-acp`） | 本机已安装适配器（`0.117.1`）；**真实 Swarm 协作已实测**（维护者，见下方 2026-12-21 记录） | 支持 PATH 与标准全局目录兜底发现 |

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
## `.agents/skills` 原生发现实测与同步去重（2026-12-13，零推理探针）

> 方法：在 `~/.agents/skills/` 放一个只在共享源里存在的探针技能 `zz-agent-mesh-probe2`（极简内容，不触发模型），逐家跑 `pnpm probe <id> --json`，看 `available_commands_update` 里是否出现该名字，测完立即删除（源目录回到 15 个技能）。全程不调用 `session/prompt`、不改任何 CLI 配置。

| Agent | 通告命令数 | 探针技能出现 | 结论 | 证据档位 |
| :--- | :--- | :--- | :--- | :--- |
| `qoder` | 43 | 是 | 原生读 `~/.agents/skills` | 零推理 probe 实测 |
| `codex` | 55 | 是 | 原生读 `~/.agents/skills` | 零推理 probe 实测 |
| `antigravity` | 47 | 是 | 原生读 `~/.agents/skills` | 零推理 probe 实测 |
| `claude` | 71 | **否** | 不读，必须靠 `~/.claude/skills` 链接 | 零推理 probe 实测（负例） |
| `dsh` | 0 | 不适用 | ACP 会话不通告命令，此法无法判定；旁证：`~/.dsh/skills` 为空而 DSH 会话列全 15 个共享技能 | **未实测** |

- 落地：`packages/adapters` 中 `dsh` / `qoder` / `codex` / `antigravity` 声明 `nativeSkillSourceScopes: ['global']`；`claude` 故意不声明。
- `skill-sync` 对 native 目标：不建链接、不建目录；已有指向源的链接标为 `redundant`，**只有显式 `--prune` 才删除**，且只删「本身是符号链接/junction 且 realpath 落在源目录内」的条目。
- 项目作用域（`<project>/.agents/skills`）四家**均未实测**，因此项目作用域仍按链接处理。
- 已知边界：`~/.claude/skills` 下现有的 15 个 junction 是**必需**的，不是重复，不要删除。


## 共享 Skill 来源实测（2026-12-13，零推理）

> 方法：在探针专用的 `.agents/skills` 源目录里放一个只存在于该源的临时技能，观察 ACP `available_commands_update` 是否通告它，探测后立即删除。全局与项目作用域各测一轮；项目作用域用临时 Git 仓库作为 `cwd`。

| Agent ID | 全局作用域 | 项目作用域 | 声明 `nativeSkillSourceScopes` | 结论 |
| :--- | :--- | :--- | :--- | :--- |
| `qoder` | 43 条，**含**探针技能 | 44 条，**含**探针技能 | `['global', 'project']` | 原生读共享源，链接只会造成重复 |
| `codex` | 55 条，**含**探针技能 | 55 条，**含**探针技能 | `['global', 'project']` | 同上 |
| `antigravity` | 47 条，**含**探针技能 | 47 条，**含**探针技能 | `['global', 'project']` | 同上 |
| `claude` | 71 条，**不含** | 71 条，**不含** | 未声明 | 不读共享源，`~/.claude/skills` 与 `<project>/.claude/skills` 链接是刚需 |
| `dsh` | 通告 0 条命令，无法判定 | 同上 | `['global']` | 全局按 `~/.dsh/skills` 为空而技能可用旁证判定；**项目作用域未实测**，仍走链接 |

- 后果：`pnpm skills:sync` 对声明为原生的作用域不再建链接、不再建目录，已存在的指向源目录的链接标 `redundant`，只有显式 `--prune` 才删除；`.claude/skills` 下的链接保持原样。
- 未实测项：`dsh` 的项目作用域；`claude`/`codex` 等对 `SKILL.md` frontmatter 的兼容性差异（例如 `disable-model-invocation` 是否被忽略）。

## SKILL.md frontmatter 兼容性对照（2026-12-13，零推理）

> 方法：在 `~/.agents/skills` 造 4 个只在该源存在的变体技能（改字段、不改行为），用 `pnpm probe` 观察 `available_commands_update` 里**列不列、名字叫什么、description 是什么**；测完已删除。claude 需要软链才能读，临时建了 4 个 junction 并已移除。

| 变体 | `qoder` (47→) | `codex` (57→) | `antigravity` (50→) | `claude` (75→) |
| :--- | :--- | :--- | :--- | :--- |
| `v1-full`（name+description+`allowed-tools`+`disable-model-invocation: true`） | 列出 | 列出（名字前缀 `$`） | 列出 | 列出 |
| `v2-unknown`（含 `x-custom-flag`、`model` 等未知键） | 列出 | 列出 | 列出 | 列出 |
| `v3-nodesc`（无 description） | 列出，description 回退为正文首行 | **不列出** | 列出，description 为空串 | 列出，description 回退为正文首行 |
| `v4-mismatch`（目录名 ≠ frontmatter `name`） | **不列出** | 列出，名字用 frontmatter name 并加 `$` 前缀 | 列出，名字用 frontmatter name | 列出，名字用 frontmatter name |

- 结论：**缺 `description` 会让 Codex 完全看不见该技能**；**目录名与 `name` 不一致会让 Qoder 完全看不见该技能**。这两类问题以前只会表现为「某个 agent 里没有这个技能」，现在由 `skill-sync` 扫描出 `issues`（`missing-description` / `name-mismatch`）并在面板里直接点名。
- Codex 的 `$` 前缀是它的 skill 调用语法（`$skill-name`），不是解析异常。
- `allowed-tools`、`disable-model-invocation` 等字段在四家都能被解析且不妨碍列出；**是否真的阻止模型自动调用未实测**（需要真实推理调用，本轮不做）。
- 未实测：`dsh` 在 ACP profile 下的 frontmatter 规则（它不通告命令，无法用同一方法观测）。

## MiniMax Code CLI (`minimax`) 零推理实机探针（2026-12-14）

- **CLI 来源与启动**：全局安装 `@minimax-ai/code@0.8.8`，通过 `%APPDATA%\npm\mcode.cmd` 以 `mcode acp` 启动（原生 `native-acp`，未传任何禁用工具的参数，完整继承真实 `HOME` 与 `~/.minimax` 配置）。
- **探针结果（`pnpm probe minimax --json`）**：**通过**（`2535ms`），`protocolVersion: 1`，`agentInfo`: `minimax-code 0.8.8`（`MiniMax Code`）。
- **已观测能力**：
  - `loadSession: true`
  - `sessionCapabilities`: `list, fork, resume, close`
  - `promptCapabilities`: `{ image: true, audio: false, embeddedContext: false }`
  - `mcpCapabilities`: `{ http: true, sse: true }`
  - `modes`: `default, plan`（当前 `default`）
  - `models`: 5 个模型（默认 `minimax/MiniMax-M4`，含 `minimax/DeepSeek-Flash`、`minimax/MiniMax-M3.1-Flash`、`minimax/MiniMax-M3#none-thinking`、`minimax/MiniMax-M3#thinking`）
  - `configOptions`: `permissionMode`（`default`/`auto`/`bypassPermissions`）、`model`、`thinkingEffort`（`low`/`medium`/`high`/`xhigh`/`max`/`default`）、`contextWindow`（`400000`/`1000000`）
  - `availableCommands`: 11 条内置斜杠命令（`help`, `new`, `model`, `status`, `doctor`, `context`, `skills`, `mcp`, `usage`, `compact`, `btw`）
  - `initMeta`: 声明 `promptQueueing.supported: true`、`sideQuestion.supported: true` 及 `mcode/session/*` 扩展列表
- **共享 Skill 来源探针（零推理）**：在 `~/.agents/skills` 与临时 Git 仓库 `<tmp>/.agents/skills` 放置临时探针技能 `zz-agent-mesh-probe-minimax` 后实测，两轮 `available_commands_update` 均仅返回上述 11 条内置命令、**不含**探针技能（因此 `minimax` 未声明 `nativeSkillSourceScopes`，`skillDirs` 指向 `~/.minimax/skills` 与 `<project>/.minimax/skills` 且 `optional: true`）。
- **未实测项**：HTTP MCP 网关工具实际调用的单独记录、`session/set_model` / `session/set_config_option` 是否持久化修改用户默认配置。真实推理与 Swarm 协同见下方 2026-12-21 记录。

## Codex / Claude / MiniMax 真实 Swarm 协作（2026-12-21 记录，真实推理）

- **来源**：维护者在本机实际运行 Swarm，确认 `codex`、`claude`、`minimax` 均能作为成员参与真实协作。
- **证据边界**：本条为维护者实测结论，未附回合数、角色、模型、分支与提交；补录时按上方「Swarm 三方真实协同实机验收」的格式写明。
- **仍未实测**：三家切模型是否持久化修改用户默认配置；`opencode`、`pi` 的 Swarm 协作。

## OpenCode (`opencode`) 零推理实机探针（2026-12-18）

- **CLI 来源与启动**：全局安装 `@opencode/cli@2.6.3`，通过 `%APPDATA%\npm\opencode.cmd` 以 `opencode acp` 启动（原生 `native-acp`，未传 `--auto` 等任何改权限或禁用工具的参数，完整继承真实 `HOME` 与 OpenCode 配置）。`opencode-ai@1.15.11` 的 `opencode acp --help` 也存在该子命令，但未做探针。
- **探针结果（`pnpm probe opencode --json`）**：**通过**（`2210ms`），`protocolVersion: 1`，`agentInfo`: `OpenCode 2.6.3`；探针结束后无残留 `opencode.exe` 进程。
- **已观测能力**：
  - `loadSession: true`
  - `sessionCapabilities`: `additionalDirectories, close, delete, fork, list, resume`
  - `promptCapabilities`: `{ image: true, embeddedContext: true }`
  - `mcpCapabilities`: `{ http: true, sse: false }`
  - `modes` / `models`: 均为 `null`；模型、推理档位与模式只经 `configOptions` 暴露：`model`（13 个，当前 `opencode-go/deepseek-v4.1-flash`）、`effort`（`low/high/max/default`）、`mode`（`build/plan`）
  - `availableCommands`: 38 条，含 `~/.agents/skills` 下的全部 15 个用户 Skill（`~/.claude/skills` 同名，无法区分来源）
- **Skill 同步**：因 OpenCode 已自行列出共享 Skill，未声明 `skillDirs`，避免重复链接；未做临时探针技能实验，故也未声明 `nativeSkillSourceScopes`。
- **未实测项**：真实 `session/prompt` 推理、ACP 权限请求形态、经 `session/set_config_option` 切模型是否持久化修改用户默认、插件面板内会话与 Swarm 协同；OpenCode 后台服务未运行时 `opencode api` 的额度查询行为。

## Pi (`pi`) 零推理实机探针（2026-12-18）

- **接入方式**：pi（`@earendil-works/pi-coding-agent@1.10.0`）只有 `--mode text/json/rpc`，无原生 ACP；经社区适配器 `pi-acp@0.0.36`（npm `pi-acp`，源码 `svkozak/pi-acp`）以 `pi --mode rpc` 桥接，通过 `%APPDATA%\npm\pi-acp.cmd` 无参数启动，`tier` 记为 `official-acp-adapter`（缺失时面板显示「未装 ACP 适配器」）。
- **探针结果（`pnpm probe pi --json`）**：**通过**（`1446ms`），`protocolVersion: 1`，`agentInfo`: `pi-acp 0.0.36`（`pi ACP adapter`）；`sessionMeta.piAcp.startupInfo` 报告 `pi v1.10.0`；探针结束后无残留 `pi-acp` / `pi --mode rpc` 进程。
- **已观测能力**：
  - `loadSession: true`；`sessionCapabilities`: `list, close, delete`
  - `promptCapabilities`: `{ image: true, audio: false, embeddedContext: false }`
  - `mcpCapabilities`: `{ http: false, sse: false }`
  - `modes`: 6 档思考强度（`minimal/low/medium/high/xhigh/max`，当前 `max`）；`models`: 48 个（来自用户 pi 配置的各 provider）；`configOptions`: `model`、`thought_level`
  - `availableCommands`: 57 条，含 `skill:<name>` 形式的 `~/.agents/skills` 全部 15 个用户 Skill、`~/.pi/agent/skills`，以及 pi 扩展注册的命令；`initMeta.steering.supported: true`
- **Skill 同步**：`startupInfo` 显示 pi 直接从 `~/.agents/skills` 加载 Skill，故未声明 `skillDirs`。
- **已知边界（来自 `pi-acp` README 与已安装源码，非推理实测）**：
  - ACP `mcpServers` 只被保存、**不转发给 pi**，因此 Swarm 的 HTTP MCP 工具（看板等）不会出现在 pi 会话里。
  - `session/request_permission` 只用于 pi 扩展的 `select`/`confirm` 对话框；pi 内置工具（读写文件、执行命令）**不经 ACP 权限请求**，直接在本地执行，Agent Mesh 的权限上限对 pi 不生效。
  - 无 ACP `fs/*`、`terminal/*` 委托；助手输出只走 `agent_message_chunk`，无独立思考流。
- **未实测项**：真实 `session/prompt` 推理、切模型是否持久化修改用户默认、插件面板内会话与 Swarm 协同。

## 订阅额度只读查询能力对照（2026-12-14，零推理）

> 原则：仅通过官方原版 CLI 公开提供的只读子命令或本地 JSON-RPC 接口手动刷新，绝不提取或复用厂商 OAuth token，不触发任何模型推理，且持久化快照（`~/.dsh/agent-mesh/quotas.json`）严格剔除邮箱、账号 ID 等个人标识信息。

| Agent ID | 采集方式 | 支持档位 | 实测返回能力（2026-12-14 本机零推理） | 证据档位 |
| :--- | :--- | :--- | :--- | :--- |
| `antigravity` | `agy usage --json`（套餐名来自 ACP `sessionMeta.antigravity.tier.name`） | `full` | 套餐（`Google AI Pro`）+ 分组窗口（`Gemini Models` / `Claude and GPT models` 的 `5h` / `weekly` 剩余百分比与重置时间） | 零推理 CLI 实测 + Fake 单测 |
| `codex` | `codex app-server --stdio`（`account/read` + `account/rateLimits/read`） | `full` | 套餐（`ChatGPT Plus`）+ `5h` / `weekly` 已用与剩余百分比、重置时间、Credits 状态及触顶标记（`limited`） | 零推理协议实测 + Fake 单测 |
| `qoder` | `qoderclicn status -o json` | `account-only` | 账号登录态与套餐类型（如 `Qoder Teams`）；官方 CLI 暂未暴露独立只读剩余积分接口 | 零推理 CLI 实测 + Fake 单测 |
| `claude` | `claude auth status --json` | `account-only` | 账号登录态（本机实测 `loggedIn: false` -> `unauthenticated`）与订阅类型；官方无独立只读额度命令 | 零推理 CLI 实测（未登录态）+ Fake 单测（已登录解析） |
| `minimax` | 无独立只读额度子命令 | `unsupported` | `mcode` 顶层无 `usage`/`quota` 子命令（`/usage` 为单会话用量）；卡片提示不支持 | `--help` + 零推理 probe 实测 + Fake 单测 |
| `opencode` | `opencode api experimental.usage.limits`（OpenCode 本机后台服务的只读路由，经官方 CLI 调用；Agent Mesh 不读取、不发送任何凭据） | `full` | 2026-12-18：套餐 `OpenCode Go` + `5h`（`rolling`）/ 周 / 月三档已用百分比、`limited` 与重置时间（`550ms`）；丢弃工作区 id/名称/链接与 Console 预算 | 零推理 CLI 实测 + Fake 单测 |
| `pi` | 无只读额度入口（额度属于 pi 所配各 provider） | `unsupported` | 卡片提示不支持 | 代码核查 |
| `dsh` | 宿主未暴露公开账户额度接口 | `unsupported` | 卡片如实提示不支持 | 代码核查 + Fake 单测 |
