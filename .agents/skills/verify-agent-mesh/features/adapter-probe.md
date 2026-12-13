# 适配器发现与探测

Agent Mesh 在本机发现 DSH、Qoder、Antigravity 和官方 ACP 适配器，并把「可执行文件 + 无阉割参数 + 能力快照」展示给用户；探测会真实启动 CLI 完成 `initialize` 与 `session/new`，但不发送 prompt。

## Sub-features

- `adapter-list`：`api/state` 返回每个适配器的 `found`、`enabled`、`command`、`args` 与缓存能力。
- `adapter-probe`：`POST api/adapters/:id/probe` 启动真实 CLI，返回协议版本、agentInfo、模式/模型/配置项。
- `adapter-capabilities`：探测结果写能力缓存，面板显示 `N 模型`、`N 运行模式` 等徽标。
- `adapter-reprobe`：面板「智能体」卡片上的「重新探测」按钮重跑探测。

## How to get to it (user POV)

- DSH 工作台 → Agent Mesh 面板 →「智能体」页签，查看每张适配器卡片并点「重新探测」。
- 诊断页 `/agent-mesh/` 的原始 state 里也能看到同一份适配器列表。
- API：`GET /agent-mesh/api/state?lite=1`、`POST /agent-mesh/api/adapters/<id>/probe`。

## Driving it with verify.mjs

Preconditions:

- `verify.mjs doctor` 全 PASS；本机至少装了 DSH CLI。

- **发现**：运行 `verify.mjs http GET /agent-mesh/api/state?lite=1 --out state.json`。状态 200；`adapters` 里 `dsh.found === true`，`command` 指向真实安装路径；未安装的 CLI 为 `found: false` 而不是报错。
- **探测（零推理）**：运行 `verify.mjs probe dsh --out probe-dsh.json`。`ok === true`，`protocolVersion === 1`，`agentInfo.name === 'deepseek-harness-acp'`，`durationMs` 约 1–8 秒，带 `sessionId`；`probe-dsh.json` 同时含模型/模式列表。
- **面板**：`verify.mjs ui` 只覆盖诊断页；面板「重新探测」需要完整 DSH 工作台，用 ego-browser 打开 `<origin>/`，进入 Agent Mesh →「智能体」，点按钮后卡片出现模型徽标。
- **Proof**：`state.json` + `probe-<id>.json` + 面板截图（若走了面板）。

## Gotchas

- probe 不是离线操作：CLI 可能访问模型列表接口（实测 dsh 会拉 `api.deepseek.com/models`），但不发 prompt、不计推理费。
- Qoder 的探测绝不能调用 `session/set_config_option` / 切模型：那会改写用户持久化默认模型。
- 能力缓存有 60s 级寿命；刚升级 CLI 时先 `重新探测` 再信旧快照。
- `enabled: false` 只是禁用，适配器仍可能 `found: true`；不要把 found 当启用。
- 官方适配器（codex/claude）只验证了静态发现时，证据档位写「静态」，不要写成真实调用。
