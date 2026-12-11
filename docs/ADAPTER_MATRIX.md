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
