# Agent 互联（Agent Mesh）

面向 **DeepSeek Harness（DSH）** 的多 Agent 原生互联插件套件（`@agent-mesh/*`）：基于标准 **ACP v1（Agent Client Protocol）**，将本机已安装的官方 Coding Agent（主力阵容 **DSH + Qoder CLI CN + Antigravity**，同时内置 **Codex / Claude Code** 官方 ACP 适配器扩展槽与零代码自定义扩展机制）以**零代工、零阉割、真实环境透传**的方式统一编排与协同。

---

## 架构总览

Agent Mesh 分为四层：**宿主与交互层 → 编排与预热层 → 协议/存储/隔离内核层 → 原生 Agent 运行时层**。核心原则是「**只做标准 ACP 控制面与协作编排，绝不接管编码工具**」——所有文件读写、命令执行、Skill 加载与用户自有 MCP 均由各 CLI 原生完成。

```mermaid
flowchart TB
    subgraph Host["1. DSH 宿主与交互层 (@agent-mesh/dsh-plugin-agent-mesh)"]
        UI["DSH 统一工作台 & Swarm 协同视图 (ui/client.js)<br/>+ 只读诊断页 (/agent-mesh/)"]
        API["Web / SSE 增量 API (/agent-mesh/api/*)"]
        Bridge["DSH 能力桥接<br/>ctx.tools (agent_*) · ctx.subagents (acp:*)"]
    end

    subgraph Orchestration["2. 编排、预热与验证层"]
        MeshSvc["AgentMeshService<br/>会话/绑定/能力快照/审批队列"]
        SwarmSvc["SwarmService<br/>成员调度 · 唤醒队列 · 生命周期(rollover/retire)"]
        Pool["AcpWarmPool 进程预热池<br/>槽位令牌预热 + 领用重绑定"]
        Gate["WorktreeGate<br/>宿主侧 0-Token 验证闸门"]
        Gw["SwarmMcpGateway<br/>进程内单跳 HTTP MCP 分发"]
    end

    subgraph Core["3. 协议、协作与隔离内核"]
        AcpCore["@agent-mesh/acp-core<br/>ACP v1 Client · LaunchGuard · 进程树清理"]
        Adapters["@agent-mesh/adapters<br/>适配器注册表 · 发现缓存 · 只读探针"]
        SwarmCore["@agent-mesh/swarm + swarm-mcp<br/>append-only 留言板 · 防循环 · Fork-Join 屏障"]
        Collab["@agent-mesh/collab-mcp<br/>极薄 5 工具协作看板 MCP"]
        WT["@agent-mesh/worktree-manager<br/>Git Worktree 隔离 · Diff · 冲突预检 · 合并"]
        SkillSync["@agent-mesh/skill-sync<br/>原生 Skill 目录软链 / Junction 同步"]
    end

    subgraph Agents["4. 原生官方 Agent 运行时 (JSON-RPC over stdio)"]
        A1["DSH ACP<br/>(dsh --profile acp)"]
        A2["Qoder CLI CN<br/>(qoderclicn --acp)"]
        A3["Antigravity<br/>(agy acp --stdio)"]
        A4["官方 ACP 适配器扩展<br/>codex-acp / claude-agent-acp / 自定义"]
    end

    UI <--> API
    API & Bridge --> MeshSvc & SwarmSvc
    SwarmSvc --> MeshSvc & Pool & Gate & Gw & SwarmCore & WT
    MeshSvc --> AcpCore & Adapters & Collab & WT & SkillSync
    AcpCore <-->|"ACP v1: initialize / session/new / prompt / update / cancel / permission"| A1 & A2 & A3 & A4
    Gw -.->|"每成员 Bearer 令牌 HTTP MCP (增量挂载)"| A1 & A2 & A3 & A4
    A1 & A2 & A3 & A4 -->|"100% 原生工具直连真实目录"| Repo["本机 Git 仓库 / 独立 Worktree"]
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
- **层级与角色分工**：支持 `depth 0` 统筹者（Coordinator，复用入口会话）、`depth 1` 并行 Worker（独立 Git Worktree）、`depth 2` 辅助 Helper（不暴露 `swarm_spawn` 防止无限递归）。
- **只追加共享留言板与窄收件箱**：状态文件（v2）仅存成员与边关系，留言板采用 append-only JSONL（`<file>.board.jsonl`）+ 历史归档与幂等去重；Coordinator 保留全局视野，Worker 仅投递与自身相关的增量消息以控制上下文噪音。
- **成员侧 HTTP MCP 网关**：通过 ACP `mcpServers` 为每个成员增量挂载 `swarm_status` / `swarm_post` / `swarm_read_board` / `swarm_spawn` 四个常量工具，服务端通过每成员 Bearer 令牌识别身份并在进程内单跳直达 `SwarmService`。
- **并发协调与防死循环**：
  - **Fork-Join 屏障（`join_group`）**：并行子任务全部回报后一次性唤醒派发者，避免多次无效打断；阻塞/提问/紧急帖可立即穿透屏障。
  - **三层防循环**：纯文本互 @ 连续计数熔断、单对（pair）最大跳数硬顶、epoch 唤醒预算上限。
  - **宿主侧 0-Token 验证闸门（`WorktreeGate`）**：成员提交 `review_request` 前由宿主在 Worktree 自动执行构建/测试命令——失败直接短路回弹修复（不消耗审查者 Token），通过则附加 `<host_gate_evidence>` 与 `diffStat` 给审查者。
  - **上下文与生命周期治理**：同会话次轮自动去重协议指令以保护 Prompt Cache；支持保留 Worktree 的会话热重启（`rollover`）、中途退场（`retire`）以及退出时自动恢复曾被修改的持久化模型偏好（如 Qoder）。

### 4. 低延迟与高性能设计
- **进程预热池（`AcpWarmPool`）**：利用实测特征（CLI 首次 `session/new` 需 2.5–4.2s，热进程复用仅需 25–129ms），在 Swarm 启动与交互切换时提前并行完成 `spawn → initialize → session/new`（零推理、零配置写入），并以槽位令牌保证 `mcpServers` 签名一致，领用时原地重绑定成员身份。
- **增量传输与轻量接口**：`/agent-mesh/api/state?lite=1`、内联详情的 `/agent-mesh/api/swarms` 与携带增量 `view` / `members` / `boardHeadSeq` 的 SSE 推送，避免事件风暴引发的全量重拉。

### 5. 7 条不可逾越的架构红线
1. **绝不代理编码工具**：100% 使用各 CLI 原生工具，不实现文件/命令代工层。
2. **绝不阉割目标 Agent 能力**：不传 `--tools ""`，不在 Worktree 写任务中禁用编辑或终端工具。
3. **绝不伪造环境与 `cwd`**：`cwd` 必须是真实项目或 Worktree 根目录，完整继承用户真实环境变量与原生配置。
4. **绝不强迫中心化导入 Skill / MCP**：原生发现优先，跨 CLI 共享 Skill 仅靠目录软链 / NTFS Junction。
5. **绝不使用磁盘信箱轮询或独立 ESBuild 打包外壳**：直连 stdio JSON-RPC 管道与进程内 HTTP MCP 网关。
6. **绝不伪造成功或静默降级**：能力缺口与启动违规在协商前明确报错，退出必清子进程树。
7. **绝不把静态声明混同于实机验证**：严格区分文档预期、Fake ACP 单测、只读握手探针与真实推理验收。

---

## Monorepo 包结构（8 个包）

| 包路径 | 包名 | 核心职责 |
| :--- | :--- | :--- |
| `packages/acp-core` | `@agent-mesh/acp-core` | 纯 ACP v1 Client、唯一进程启动与红线守卫（`process.ts` / `launch-guard.ts`）、多轮会话管理、只读探针与进程预热池（`pool.ts`） |
| `packages/adapters` | `@agent-mesh/adapters` | 声明式适配器注册表（`agents/*`、`registry.ts`）、带缓存的本地发现（`discover.ts`）、`pnpm probe` 诊断与受控 Profile 安装工具 |
| `packages/worktree-manager` | `@agent-mesh/worktree-manager` | 零运行时依赖的本地 Git Worktree 生命周期（创建、Diff、干跑冲突检测、安全合并与清理） |
| `packages/collab-mcp` | `@agent-mesh/collab-mcp` | 零运行时依赖的极薄 5 工具协作 MCP Server（`board_post` / `board_read` / `handoff_write` / `handoff_read` / `task_status_update`），读路径走无锁快照 + mtime 缓存 |
| `packages/swarm` | `@agent-mesh/swarm` | Swarm 状态机内核：成员名册、append-only 留言板 + 归档、唤醒路由、Fork-Join 屏障、三层防循环与幂等存储 |
| `packages/swarm-mcp` | `@agent-mesh/swarm-mcp` | 成员侧 HTTP MCP Server，提供常量 4 工具并通过每成员 Bearer 令牌鉴别身份 |
| `packages/skill-sync` | `@agent-mesh/skill-sync` | 将 `~/.agents/skills` / `.agents/skills` 以符号链接 / NTFS Junction 同步至各已注册适配器的原生 Skill 目录 |
| `packages/dsh-plugin-agent-mesh` | `@agent-mesh/dsh-plugin-agent-mesh` | DSH Cordis 插件入口：`AgentMeshService`、`SwarmService`、`SwarmMcpGateway`、`WorktreeGate`、`ctx.tools` / `ctx.subagents` 桥接、Web/SSE API 与前端统一工作台（`ui/client.js`） |

---

## 适配器支持与验证状态

> 详细能力矩阵与实机记录见 [docs/ADAPTER_MATRIX.md](docs/ADAPTER_MATRIX.md)。

| Agent ID | 接入方式 | 验证状态 |
| :--- | :--- | :--- |
| `dsh` | 原生 ACP（`dsh --profile acp`） | 已完成本机只读探针、统一工作台与真实三方 Swarm 协同验收 |
| `qoder` | 原生 ACP（`qoderclicn --acp`） | 已完成本机只读探针、多模态对话与真实三方 Swarm 协同验收（含模型偏好自动恢复） |
| `antigravity` | 原生 ACP（`agy acp --stdio`） | 已完成本机只读探针与真实三方 Swarm 统筹验收 |
| `codex` | 官方 ACP 适配器（`@agentclientprotocol/codex-acp`） | 扩展槽已接入静态发现（PATH + 全局目录兜底）；未做订阅账号实机调用，按需启用 |
| `claude` | 官方 ACP 适配器（`@agentclientprotocol/claude-agent-acp`） | 扩展槽已接入静态发现（PATH + 全局目录兜底）；未做订阅账号实机调用，按需启用 |

---

## 快速开始

### 安装、构建与测试

```powershell
pnpm install
pnpm build
pnpm typecheck
pnpm test
```

### 只读检测主力 ACP CLI（零模型推理）

```powershell
pnpm probe primary
# 或单项检测：
pnpm probe dsh
pnpm probe qoder
pnpm probe antigravity
```

### 同步本机原生 Skill 目录

```powershell
pnpm skills:sync
```

### 隔离 DSH Profile 挂载与性能基线

```powershell
# 在隔离 profile 中试挂插件（不影响日常 desktop profile）
dsh plugin --profile agent-mesh add "link:D:/Code/Agent 互联/packages/dsh-plugin-agent-mesh"

# 零推理性能基线（不改用户配置）
node bench/run-all.mjs
```

---

## 相关文档

- [AGENTS.md](AGENTS.md) — 工程准则、架构红线、模块导航与 Windows 环境注意事项
- [ROADMAP.md](ROADMAP.md) — 分阶段路线图与已交付里程碑（Phase 0 – Phase 6）
- [docs/ADAPTER_MATRIX.md](docs/ADAPTER_MATRIX.md) — 本机实测能力矩阵与真机验收记录
