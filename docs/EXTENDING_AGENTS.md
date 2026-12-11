# 接入新 Agent 与工作台约定

> 面向后续扩展：新增一家本机 CLI 需要改哪里、UI 有哪些不可破坏的约定、已踩过的坑。
> 实测能力数据见 [ADAPTER_MATRIX.md](ADAPTER_MATRIX.md)，本文件只讲「怎么做」和「为什么」。

## 1. 接入一家新 Agent 的步骤

1. **发现（`packages/adapters/src/discover.ts`）**
   - 写一个 `discoverXxxAdapter(): DiscoveredAcpAdapter`，返回 `id / title / tier / primary / found / searchedPaths / spec`。
   - `spec` 只允许 `command` + `args` + 可选 `env`；**不得**传 `--tools ""`、`--strict-mcp-config`、`--include-default-customizations=false`，**不得**覆盖 `HOME`/`USERPROFILE`/`APPDATA`/`LOCALAPPDATA`。
   - Windows 优先找 `.exe` 真实路径（避免 `cmd.exe` 包装层吞引号和空格），再退到 `PATH` 查找。
   - 把新发现函数加进 `discoverAllAdapters()`；预留槽用 `discoverOptionalAdapter(id, title, binNames)`。
   - 若 CLI 有后台自动更新/弹窗，用 `env` 注入官方关闭开关（例：Antigravity 的 `AGY_CLI_DISABLE_AUTO_UPDATE=true`）。

2. **只读探针验收（`pnpm probe <id>`）**
   - 只做 `initialize` + `session/new` + `session/close`；**禁止**调用 `session/prompt` 与 `session/set_config_option`（后者会改写某些 CLI 的本机持久化默认模型）。
   - 把实测结果写进 `ADAPTER_MATRIX.md` 的「实测」列，没测的写「待实测」。

3. **档案与默认值（UI → Agent 协同 → 成员档案）**
   - 每家可单独设置：默认模型 / 思考强度 / 运行模式 / 权限策略 / 工作区模式 / 可执行文件覆盖。
   - 首次探测或首次建会话后，能力快照会写入 `~/.dsh/agent-mesh/capabilities.json`，之后打开界面不再重新探测；升级 CLI 后点「重新探测」刷新。

4. **图标与像素形象（`packages/dsh-plugin-agent-mesh/ui/client.js`）**
   - 官方标记放 `MARKS`（24 网格 SVG path 或 data URI）；像素形象放 `SPRITES`（`paint` / `fromMask` 画网格，渲染成 PNG data URL）。
   - 没有形象时 `AgentFace` 自动回退到官方标记。

5. **文案汉化（`MODE_LABELS` / `EFFORT_LABELS`）**
   - Agent 上报的模式/强度 id 各家不同，未命中映射时回退到 Agent 自己的 label；新增 id 时补映射即可，模型名保持原样。

6. **能力门控**
   - 图片附件看 `promptCapabilities.image`，内嵌文本看 `promptCapabilities.embeddedContext`。
   - 能力**明确为 false** 时直接报错拒绝；能力**未知**（还没建会话）时照发，Agent 自己的报错会显示在对话里——不允许静默丢弃。

## 2. 工作台 UI 约定（改动时不要破坏）

- **只有一个合成器**：外部 Agent 会话通过 `conversation.composer` 链接管，原生合成器被隐藏；不要另起一个输入框。
- **只有一处 Agent 切换器**：`AgentSwitch` 同时用于原生合成器（`conversation.input.left`）和接管合成器；不要在别处再放一排 Agent。
- **新会话落在左侧工作区列表**：绑定记录 `bindings.json` 决定行的图标与标题；行消失时自动关闭对应 ACP 进程并清理工作树。
- **结束外部会话放在切换器菜单里**（破坏性操作不占头部）；头部只保留工作树动作（Diff / 预检 / 合并）和「右侧并排」。
- **右侧并排只在点击时打开**：`sidebarRightTabs` 注册 tab 类型，`sidebarRight.openTab(kind)` 打开；不要自动弹右栏。
- **用量条在合成器下方**（与 DSH 原生一致）：有 `usage_update` 显示真实上下文占用，没有就显示「用量未上报」+ 本地真实轮数/字数，绝不编造数字。
- **排队与插队**：忙时 Enter 入队；「插队」= 取消当前回合后立即发送；回合结束自动发下一条。
- **默认工作区模式是「当前目录」**：独立工作树改为按需勾选（切换器菜单 / 档案里的工作区模式）。

## 3. 已验证的环境坑

| 坑 | 处理 |
| :--- | :--- |
| 含空格/中文路径（`D:\Code\Agent 互联`） | PowerShell 里路径必须双引号；不要经 `cmd.exe` 传参 |
| Electron ASAR 路径 | `fs.statSync(app.asar).isFile()` 在 Electron 下与普通 Node 不一致，发现逻辑已做兼容，改动需回归 |
| 空白 DSH 会话不出现在左栏 | 用 `sessions.handleSessionStatus(id, true)` + `(id, false)` 标记为已参与；标题用 `sessions.using(id, …, ref => ref.binding.session.rename(title))` |
| 链选举不会因 store 变化重跑 | 绑定集合变化时 dispose + 重新注册 `conversation.composer` 链条目 |
| 右栏 tab 类型注册时机 | `ctx.get('sidebarRightTabs')` 在 apply 时可能还不存在，必须用 `ctx.inject(['sidebarRightTabs'], …)` |
| Qoder 模型偏好持久化 | 只读探针与无人值守检测里禁止 `session/set_config_option` |
| Antigravity 自动更新弹窗 | 注入 `AGY_CLI_DISABLE_AUTO_UPDATE=true`（小写 `'true'`） |
| 网页端拿不到本机路径 | 桌面端有 `globalThis.__DSH_HOST_PATHS__?.pathFor(file)`；网页端非图片附件只能走内嵌上下文或 `@` 引用 |

## 4. 本机数据文件（`~/.dsh/agent-mesh/`）

| 文件 | 内容 | 说明 |
| :--- | :--- | :--- |
| `config.json` | 全局默认 + 每家档案覆盖 | 不含凭据 |
| `bindings.json` | DSH 会话 ↔ 外部 Agent 会话绑定与最近消息 | 会话被删时自动清理 |
| `capabilities.json` | 每家探测到的 modes/models/configOptions 快照 | 避免每次打开都重新探测 |

## 5. 什么算「实机验证」

- 只读探针（`pnpm probe`）**不等于**功能验收。
- 功能验收必须在隔离 Profile 的网页宿主里跑真实 `session/prompt`（`dsh --profile agent-mesh --no-open --port <p> --host 127.0.0.1`），并记录 Agent 的真实回复。
- 未实测项要写进 `ADAPTER_MATRIX.md` 的「未实测项」，不要用静态声明冒充。
