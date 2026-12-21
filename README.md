# Agent 互联（Agent Mesh）

Agent Mesh 是 DeepSeek Harness（DSH）的多 Agent 协作插件。它通过 ACP v1 连接本机的原生编程助手，让不同工具在同一个项目中分工、交付和独立验收。各 Agent 仍使用自己的登录状态、工具和工作目录。

[安装与更新](#快速开始) · [适配器支持](#适配器支持与验证状态) · [架构总览](#架构总览)

## 从一次协作开始

在 DSH 的 Agent Mesh 工作台检查可用的智能体，选择项目和协调者，打开「协同」。第一次使用建议选择只读权限和「派发需审批」，先用一个可以核对结果的任务试跑：

> 请安排一名执行者，再找另一名 Agent 独立验收。将 `[8,3,8,1,3,7]` 按首次出现顺序去重并求和。执行者交付后，验收者按原题复算；确认无误再向我汇报。不要修改文件或执行命令。

在看板中，应能看到派发、交付和验收结论，最终答案是 `[8,3,1,7]`，总和 `19`。这是一种协作示例，不是固定的团队编制。**真实任务会调用模型，可能计费**；只想检查连接时请使用下方的 `pnpm probe`。

### 0.3.0 更新重点

- **默认独立工作树**：会改文件的成员默认各用一个 Git Worktree，从最近一次提交开始，交付时写明分支和提交，由协调者检查、合并并清理。只读成员、非 Git 项目和明确指定当前目录的成员仍在项目目录工作。派发时项目若有未提交的改动，协调者会收到提醒。
- **上下文隔离**：共享看板保留历史，成员默认只接收相关增量。
- **验收就是再派一个 Agent**：直接告诉协调者找人验收即可。它会派没写过这段代码的新成员，给出标准和要检查的提交；验收者需写明检查了哪个提交并给出证据。
- **按需唤醒**：仅需先确定角色时可用 `standby: true`。成员先建立会话，等任务到达后再进行首次推理。
- **协作效率**：在工作台展开「协作效率」，查看成员回合、提示字符、分阶段耗时和工具失败。字符数不是 Token；未上报或全零用量不代表免费。

> **升级前**：本版读取 v3 协作状态，不自动迁移旧格式。请先结束运行中的协作并备份需保留的状态和看板。

---

## 架构总览

Agent Mesh 分为四层：**宿主与交互层 → 编排与预热层 → 协议/存储/隔离内核层 → 原生 Agent 运行时层**。核心原则是「**只做标准 ACP 控制面与协作编排，绝不接管编码工具**」——所有文件读写、命令执行、Skill 加载与用户自有 MCP 均由各 CLI 原生完成。

```mermaid
flowchart TB
    subgraph Host["1. DSH 宿主与交互层 (dsh-plugin-agent-mesh)"]
        UI["DSH 统一工作台 & Swarm 协同视图 (ui/client.js)<br/>+ 只读诊断页 (/agent-mesh/)"]
        API["Web / SSE 增量 API (/agent-mesh/api/*)"]
        Bridge["DSH 能力桥接<br/>ctx.tools (agent_*) · ctx.subagents (acp:*)"]
    end

    subgraph Orchestration["2. 编排、预热与验证层"]
        MeshSvc["AgentMeshService<br/>会话/绑定/能力快照/审批队列"]
        SwarmSvc["SwarmService<br/>成员调度 · 唤醒队列 · 生命周期(retire/restart)"]
        Pool["AcpWarmPool 进程预热池<br/>槽位令牌预热 + 领用重绑定"]
        Gate["WorktreeGate<br/>宿主侧 0-Token 验证闸门"]
        Gw["SwarmMcpGateway<br/>进程内单跳 HTTP MCP 分发"]
    end

    subgraph Core["3. 协议、协作与隔离内核"]
        AcpCore["@agent-mesh/acp-core<br/>ACP v1 Client · LaunchGuard · 进程树清理"]
        Adapters["@agent-mesh/adapters<br/>适配器注册表 · 发现缓存 · 只读探针"]
        SwarmCore["@agent-mesh/swarm + swarm-mcp<br/>append-only 留言板 · 防循环 · 逐个/成批唤醒"]
        WT["@agent-mesh/worktree-manager<br/>Git Worktree 隔离 · Diff · 冲突预检 · 合并"]
        SkillSync["@agent-mesh/skill-sync<br/>原生 Skill 目录软链 / Junction 同步"]
    end

    subgraph Agents["4. 原生官方 Agent 运行时 (JSON-RPC over stdio)"]
        A1["DSH ACP<br/>(dsh --profile acp)"]
        A2["Qoder CLI CN<br/>(qoderclicn --acp)"]
        A3["Antigravity<br/>(agy acp --stdio)"]
        A4["官方 ACP 适配器扩展<br/>codex-acp / claude-agent-acp / 自定义"]
        A5["MiniMax Code<br/>(mcode acp)"]
        A6["OpenCode<br/>(opencode acp)"]
        A7["Pi（社区适配器）<br/>(pi-acp → pi --mode rpc)<br/>不转发 MCP"]
    end

    UI <--> API
    API & Bridge --> MeshSvc & SwarmSvc
    SwarmSvc --> MeshSvc & Pool & Gate & Gw & SwarmCore & WT
    MeshSvc --> AcpCore & Adapters & WT & SkillSync
    AcpCore <-->|"ACP v1: initialize / session/new / prompt / update / cancel / permission"| A1 & A2 & A3 & A4 & A5 & A6 & A7
    Gw -.->|"每成员 Bearer 令牌 HTTP MCP (增量挂载)"| A1 & A2 & A3 & A4 & A5 & A6
    A1 & A2 & A3 & A4 & A5 & A6 & A7 -->|"100% 原生工具直连真实目录"| Repo["本机 Git 仓库 / 独立 Worktree"]
```

---

## 核心机制拆解

### 1. 标准 ACP v1 控制面与安全守卫（`@agent-mesh/acp-core`）
- **唯一启动入口与红线守卫**：所有 Agent 子进程均经 `spawnAcpProcess` 启动，并由 `launch-guard` 强制校验——拒绝 `--tools ""`、`--strict-mcp-config`、`--include-default-customizations=false` 以及覆盖 `HOME` / `USERPROFILE` / `APPDATA` / `LOCALAPPDATA` 等破坏原生环境的配置。
- **事件归一化与显式审批**：统一将各家 `session/update` 转为思考、正文、工具调用、计划与用量事件；权限审批通过 `auto_allow` / `read_only` / `deny_all` / `ask_user` 队列显式处理。
- **可靠进程清理**：兼容 Windows 下不响应 stdin EOF 的 CLI，关闭时并行执行进程树清理（`taskkill /PID /T /F`），避免串行 N × 400ms 延迟与孤儿进程残留。

### 2. 可扩展适配器注册表（`@agent-mesh/adapters`）
- **声明式适配器描述**：每个适配器集中在 `packages/adapters/src/agents/<id>.ts`，统一声明本地发现逻辑、无阉割启动参数、原生 Skill 目录与宿主侧 quirks（如 Qoder 模型偏好持久化、Antigravity 自动更新弹窗抑制）。
- **三种扩展方式**：内置适配器、运行时 `registerAdapterDefinition()` 动态注册、`~/.dsh/agent-mesh/config.json` 零代码声明自定义 ACP Agent；发现结果默认带 60s 进程级缓存，并自动联动 `@agent-mesh/skill-sync`。

### 3. Swarm 自主多 Agent 协同（`@agent-mesh/swarm` + `@agent-mesh/swarm-mcp` + `SwarmService`）
- **分工**：协调者可复用入口会话，成员可以继承项目目录或使用独立 Git Worktree。只有协调者能派发成员，受权限和并发配额约束；成员可以使用自己 CLI 自带的子 Agent。
- **共享看板与定向投递**：v3 状态文件记录目标、成员及协作关系，消息保存在追加式 JSONL 看板中。成员可按需查阅历史；消息过滤减少无关上下文，不等于访问控制。
- **成员侧 HTTP MCP 网关**：用每个成员的独立令牌识别身份。`swarm_status`、`swarm_read_board`、`swarm_post`、`swarm_spawn` 和 `swarm_update_goal` 按角色与权限提供，调用时再次校验。
- **并发协调与防死循环**：
  - **逐个 / 成批唤醒（`wake`）**：默认 `wake="each"`，成员每次回报都会唤醒派发者；同一轮外派里在 spawn/post 上标 `wake="all"`，运行时自动归为一批，全部结束后一次性唤醒，避免多次无效打断；阻塞、提问、紧急帖可立即穿透。协调者不需要自己维护组名。
  - **三层防循环**：纯文本互 @ 连续计数熔断、单对（pair）最大跳数硬顶、epoch 唤醒预算上限。
  - **工作树准备**：成员新建独立 Worktree 后，宿主先按锁文件装好依赖（pnpm、npm、yarn、bun、uv、poetry）再让它开工，不用配置，也不消耗模型额度；失败会如实告诉成员和面板，不拦住任务。在设置页可按项目改成自己的准备命令、关闭自动安装，或添加要复制的本地文件（仅限被 Git 忽略的，如 `.env`）。
  - **指定起点（`base_ref`）**：派活时可让成员的 Worktree 从某个提交或分支开始，例如直接从待验收的提交开始，或接着别人的分支继续改。
  - **验证闸门**：在设置页按项目填写验证命令后，成员交付时先在其独立 Worktree 中执行。检查失败时反馈给执行者，不提前唤醒其他人。检查超过 30 秒会转到后台，期间成员保持工作中，通过后才算交付。共用项目目录（`inherit`）的成员不经过闸门。
  - **生命周期**：支持成员退场（`retire`）和重新启用（`restart`）。退场默认保留 Worktree；加 `remove_worktree: true` 会连同分支一起删除，但有未提交的改动，或有提交不在其他分支上时会拒绝并说明原因。休眠或中断的协同会随对话自动载入，载入时不启动任何 Agent；发消息后，消息发给谁就唤醒谁，原会话接不回时会明确提示。暂停的成员和待批准的提案保持原样。关闭协作后请检查 `restoreFailures`，确认临时修改的模型偏好已恢复。

### 4. 低延迟与高性能设计
- **外部协调者（`agent-mesh-mcp`）**：Claude Code、Codex 等外部 CLI 可经 MCP 派活。默认只能派只读成员；要派会改文件的成员，先在设置页的「外部调用」（DSH 设置中位于「主机」页签）改成「可写工作区」。长任务在后台 shell 运行派活结果里的 `waitCommand`，有结果、成员没做成、提问、待批准、成员 15 分钟无动静、休眠或超时才退出（各有退出码）并只打印一行，再用 `swarm_wait` 领取；成员交付一段结论，完整报告存在状态目录的 `swarms/<id>.reports/`。断开或闲置的协作组只休眠不关闭，重连后用 `swarm_status` 查到、`swarm_resume` 接回，成员尽量恢复原会话，恢复不了会明确说明。
- **进程预热池（`AcpWarmPool`）**：利用实测特征（CLI 首次 `session/new` 需 2.5–4.2s，热进程复用仅需 25–129ms），在 Swarm 启动与交互切换时提前并行完成 `spawn → initialize → session/new`（零推理、零配置写入），并以槽位令牌保证 `mcpServers` 签名一致，领用时原地重绑定成员身份。
- **增量传输与轻量接口**：`/agent-mesh/api/state?lite=1`、内联详情的 `/agent-mesh/api/swarms` 与携带增量 `view` / `members` / `boardHeadSeq` 的 SSE 推送，避免事件风暴引发的全量重拉。

### 5. 工程红线与判断底线
可机械检查的部分已落地为强制规则：跨包边界、阉割启动参数、伪造身份环境变量、子进程入口、软链接归属、破坏性操作安全默认、AI 文档预算。`pnpm check` 会拦住违规并给出修复处方；其余为人工判断底线，见 [AGENTS.md](AGENTS.md)，此处不再维护第二份副本。

---

## Monorepo 包结构（7 个包）

| 包路径 | 包名 | 核心职责 |
| :--- | :--- | :--- |
| `packages/acp-core` | `@agent-mesh/acp-core` | 纯 ACP v1 Client、唯一进程启动与红线守卫（`process.ts` / `launch-guard.ts`）、多轮会话管理、只读探针与进程预热池（`pool.ts`） |
| `packages/adapters` | `@agent-mesh/adapters` | 声明式适配器注册表（`agents/*`、`registry.ts`）、带缓存的本地发现（`discover.ts`）、`pnpm probe` 诊断与受控 Profile 安装工具 |
| `packages/worktree-manager` | `@agent-mesh/worktree-manager` | 零运行时依赖的本地 Git Worktree 生命周期（创建、Diff、干跑冲突检测、安全合并与清理） |
| `packages/swarm` | `@agent-mesh/swarm` | Swarm 状态机内核：成员名册、append-only 留言板 + 归档、唤醒路由、成批唤醒、三层防循环与幂等存储 |
| `packages/swarm-mcp` | `@agent-mesh/swarm-mcp` | 协作工具定义、参数校验与按角色分派 |
| `packages/skill-sync` | `@agent-mesh/skill-sync` | 将 `~/.agents/skills` / `.agents/skills` 以符号链接 / NTFS Junction 同步至各已注册适配器的原生 Skill 目录 |
| `packages/dsh-plugin-agent-mesh` | `dsh-plugin-agent-mesh` | DSH Cordis 插件入口：`AgentMeshService`、`SwarmService`、`SwarmMcpGateway`、`WorktreeGate`、`ctx.tools` / `ctx.subagents` 桥接、Web/SSE API 与前端统一工作台（`ui/client.js`） |

---

## 适配器支持与验证状态

> 详细能力矩阵与实机记录见 [docs/ADAPTER_MATRIX.md](docs/ADAPTER_MATRIX.md)。

| Agent ID | 接入方式 | 验证状态 |
| :--- | :--- | :--- |
| `dsh` | 原生 ACP（`dsh --profile acp`） | 已完成本机只读探针、统一工作台与真实三方 Swarm 协同验收 |
| `qoder` | 原生 ACP（`qoderclicn --acp`） | 已完成本机只读探针、多模态对话与真实三方 Swarm 协同验收（含模型偏好自动恢复） |
| `antigravity` | 原生 ACP（`agy acp --stdio`） | 已完成本机只读探针与真实三方 Swarm 统筹验收 |
| `codex` | 官方 ACP 适配器（`@agentclientprotocol/codex-acp`） | 已完成本机真实 Swarm 协作验收（维护者实测）；静态发现支持 PATH + 全局目录兜底 |
| `claude` | 官方 ACP 适配器（`@agentclientprotocol/claude-agent-acp`） | 已完成本机真实 Swarm 协作验收（维护者实测）；静态发现支持 PATH + 全局目录兜底 |
| `minimax` | MiniMax Code CLI（`mcode acp`） | 已通过本机零推理探针与真实 Swarm 协作验收（维护者实测） |
| `opencode` | OpenCode CLI 原生 ACP（`opencode acp`） | 已通过本机零推理探针；真实模型协作未实测 |
| `pi` | 社区 ACP 适配器（`pi-acp`，驱动 `pi --mode rpc`） | 已通过本机零推理探针；`pi-acp` 不转发 MCP、内置工具不走 ACP 权限请求，Swarm 协作未实测 |

---

## 快速开始

### 安装 Agent CLI

Agent Mesh 不自带任何 Agent，只连接本机已安装并登录的官方 CLI。插件的「智能体」页会列出缺失的 Agent、官方安装命令、文档链接和首次登录命令。通过 npm 分发的 Agent 还提供「一键安装」：确认后在本机执行 `npm install --global <官方包>`，完成后自动重新检测。原生安装脚本只展示，不代为执行。

| Agent | 官方安装（Windows PowerShell / macOS·Linux） | 一键安装 | 首次登录 |
| :--- | :--- | :--- | :--- |
| `dsh` | `npm install -g @deepseek-ai/dsh`（宿主本身；用 `npx` 启动的 DSH 会被直接复用） | — | DSH 设置页 |
| `qoder` | `irm https://qoder.com.cn/install.ps1 \| iex` / `curl -fsSL https://qoder.com.cn/install \| bash`，或 `npm install -g @qodercn-ai/qoderclicn` | ✓ | `qoderclicn` 后输入 `/login` |
| `antigravity` | `irm https://antigravity.google/cli/install.ps1 \| iex` / `curl -fsSL https://antigravity.google/cli/install.sh \| bash` | — | `agy login` |
| `codex` | `npm install -g @agentclientprotocol/codex-acp` | ✓ | `npx @openai/codex login` 或 `OPENAI_API_KEY` |
| `claude` | `npm install -g @agentclientprotocol/claude-agent-acp` | ✓ | 在 Claude Code 里 `/login`，或 `ANTHROPIC_API_KEY` |
| `minimax` | `npm install -g @minimax-ai/code` | ✓ | `mcode` |
| `opencode` | `npm install -g @opencode/cli`（macOS/Linux 也可 `curl -fsSL https://opencode.ai/v2/install \| bash`） | ✓ | `opencode` 后用 `/connect` |
| `pi` | `npm install -g @earendil-works/pi-coding-agent pi-acp` | ✓ | `pi` |

检测会查找 PATH，以及 npm/pnpm/Bun/Volta 全局目录、`~/.npmrc` 的 `prefix`、nvm/fnm、Scoop、WinGet、Homebrew 和各家安装脚本的默认目录，所以从开始菜单或 Dock 启动的宿主也能找到 CLI。仍未识别时，在卡片「配置 → 高级设置与启动路径」里指定可执行文件。

### 安装与一键校验

准备 Git、Node.js 22 或更高版本、pnpm（CI 使用 12.3.4）和 DSH。先安装并登录至少一个支持 ACP 的原生 CLI。以下示例使用 PowerShell，进入仓库后均在根目录执行。

```powershell
git clone <本仓库的 Git 地址> agent-mesh
cd agent-mesh
pnpm install --frozen-lockfile
pnpm check
```

首次使用时，在 DSH 的插件管理中添加本地插件目录 `packages/dsh-plugin-agent-mesh`。日常联调用 dsh web（`~/.dsh/profiles/web`）；`agent-mesh` 是隔离验证用的示例配置名。

```powershell
$plugin = (Resolve-Path "./packages/dsh-plugin-agent-mesh").Path
dsh plugin --profile web add "link:$plugin"
```

包名在 0.3.0 从 `@agent-mesh/dsh-plugin-agent-mesh` 改成了 `dsh-plugin-agent-mesh`。按旧名添加过的 profile 要先执行 `dsh plugin --profile web remove @agent-mesh/dsh-plugin-agent-mesh`，再按上面重新添加；`pnpm web --check` 发现旧名时会给出这两条命令。

### 改完插件后在 dsh web 里生效

先确认当前工作树没有未保存的改动。`link:` 指向源码目录，更新时不需要删除插件或重复注册。

```powershell
git pull --ff-only
pnpm install --frozen-lockfile
pnpm web
pnpm web --check
```

`pnpm web` 增量构建，并分别核对安装态、产物、磁盘加载和 dsh web 运行态，最后给出最短生效步骤，不会自动重启。运行态只认 profile 为 `web` 的 `dsh web` 进程，不会和桌面版或隔离验证实例混淆。

- 只改了 UI：刷新浏览器页面。
- 只改了插件包自身：在插件页把 Agent Mesh 关闭再启用（热重载）。
- 提示依赖包比进程新：在运行 dsh web 的终端按 Ctrl+C，用输出里给出的原命令重启，再执行 `pnpm web --check`。切换插件开关无法替换进程已缓存的依赖。

如果 web 配置已声明插件但缺少依赖，先停掉 dsh web。用 `pnpm dsh:profile-install --dir "<web 配置绝对路径>"` 预览，确认后再加 `--apply`。此命令修复已声明依赖，不负责首次注册插件。

桌面版用 `pnpm desktop` / `pnpm desktop --check`，判定规则相同，只是核对 `~/.dsh/profiles/desktop` 和桌面进程。

### 打包内测版（不公开仓库）

```powershell
pnpm pack:beta                                    # 版本默认为下一个次版本的 -beta.1
pnpm pack:beta --version 0.4.0-beta.1             # 或显式指定
```

产物在 `dist-beta/`：`agent-mesh-beta-<version>.zip`（附 `.sha256`）解压后是自包含插件目录（已内置全部运行依赖并做过仓库外加载自检，含 `INSTALL-beta.txt`）。内测者不需要 Git 或构建，只需 Node.js 22+、pnpm、DSH 和一个已登录的 ACP CLI：

```powershell
$plugin = (Resolve-Path ".\agent-mesh-dsh-plugin-<version>").Path
dsh plugin --profile web add "link:$plugin"
```

私有分发用 GitHub 私有仓库即可：把 zip 传到私有仓库的 GitHub Release（加 `--prerelease`），只有拥有仓库读权限的人能查看和下载附件。若不想让内测者看到源码，单独建一个只放 Release 附件的私有仓库并邀请只读协作者（Collaborators → Read）；也可以在仓库 Collaborators 里直接邀请内测者只读访问源码。GitHub Packages 私有 npm 源也能用，但需要给每个内测者配置 `.npmrc` 和 token，不如 zip 直接。

### 发布到 npm（DSH 官方安装方式）

`dsh plugin --profile <name> add <包名>` 会在该 profile 目录执行 `pnpm add`，成功后自动登记到 `dsh.profile.bundles`；插件市场的 npm 来源走同一流程。源码里的包是 `private` 且依赖 `workspace:*`，不能直接发布，要先生成自包含的 tarball：

```powershell
pnpm pack:npm                     # 默认用 package.json 里的版本
pnpm pack:npm --version 0.3.1
```

脚本会去掉 `private`，把 7 个内部包和外部运行依赖以精确版本打进 `bundleDependencies`，再用 pnpm 把 tarball 装进临时目录并加载入口，验证通过后才保留 `dist-beta/dsh-plugin-agent-mesh-<version>.tgz`。打包前还会扫描包内每个文件，出现本机 git 用户名或邮箱、origin 远程的 GitHub 所有者、家目录或本仓库绝对路径就直接失败；这些词在打包时从本机读取，不写进仓库。用 `AGENT_MESH_PACK_DENY`（逗号分隔）可以再加词，比如私有域名。注意 npm 会公开发布账号的用户名和邮箱，不想暴露身份就用单独的 npm 账号发布。发布后用户执行：

```powershell
dsh plugin --profile web add dsh-plugin-agent-mesh
```

开发者可执行 `pnpm run hooks:install` 启用提交前护栏。CI 配置见 [check.yml](.github/workflows/check.yml)。

### 只读检测主力 ACP CLI（零模型推理）

```powershell
pnpm probe primary
# 或单项检测：
pnpm probe dsh
pnpm probe qoder
pnpm probe antigravity
```

### 同步本机原生 Skill 目录（默认只预演）

```powershell
pnpm skills:sync              # 状态检查，不写盘
pnpm skills:sync sync         # 预演同步（dry-run）
pnpm skills:sync sync --apply # 真正建立软链 / Junction
```

### 开发与验证

`pnpm check` 统一执行构建、类型检查、架构护栏和测试。Fake ACP 测试验证协议行为，零推理探针验证原生连接，两者均不能替代真实模型的协作验收。改动 `ui/src` 后请使用 `pnpm run build:ui` 生成客户端产物。

---

## 远程访问与反向代理

默认不需要在插件中填写域名。`/agent-mesh/api` 要求 DSH 鉴权；宿主传入有效的已认证会话时，插件跟随宿主准入，不自行信任代理头。会话撤销后关闭实时流。请只向受信任的用户开放 DSH：他们能够调用本机 Agent。

旧宿主未传入会话时，默认只接受回环主机名。要进一步限制访问，可在插件的 `config` 中显式设置 `trustedHosts: [mesh.example.com]`（只填主机名，不含协议和端口），此时仅允许回环及列出的主机名；`trustedHosts: []` 只允许回环主机名。它不代替身份认证，也不限制客户端 IP。

反向代理需保留原始 `Host`（含非默认端口）、`Origin` 和登录凭据，不能把任意访客转换为已登录用户。不要缓存或缓冲 `/agent-mesh/api/events`。登录后检查 `state?lite=1` 返回 JSON、`events?lite=1` 返回 `text/event-stream` 且持续收到心跳。若被重定向到登录页，先检查网关会话。

## 相关文档

- [AGENTS.md](AGENTS.md) — 工程底线、本机环境事实与统一检查入口
- [ROADMAP.md](ROADMAP.md) — 分阶段路线图与已交付里程碑（Phase 0 – Phase 6）
- [docs/ADAPTER_MATRIX.md](docs/ADAPTER_MATRIX.md) — 本机实测能力矩阵与真机验收记录
- [tools/guardrails/](tools/guardrails/) — 架构红线/危险默认值/AI 文档预算的机器强制实现（存量欠债见 `baseline.json`）

## 许可证

[MIT](LICENSE)
