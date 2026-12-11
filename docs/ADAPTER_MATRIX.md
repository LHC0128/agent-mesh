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
| `codex` | `@agentclientprotocol/codex-acp`（或本地 `codex-acp`） | 预留 | 官方/ACP Registry 适配器 |
| `claude` | `@agentclientprotocol/claude-agent-acp` | 预留 | 基于官方 Claude Agent SDK |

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
