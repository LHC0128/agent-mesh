# Agent 互联（Agent Mesh）路线图

> **开发目录**：`D:\Code\Agent 互联`  
> **核心宿主**：DeepSeek Harness（DSH）Cordis 插件生态  
> **首要协同阵容**：**DSH + Qoder CLI CN + Antigravity (`agy`)**（预留 Codex / Claude 官方 ACP 适配器扩展槽）

---

## 1. 北极星目标（North Star）

构建一套 **DeepSeek Harness 插件套件（`@agent-mesh/*`）**：以 **DeepSeek Harness 作为统一主控台与编排宿主**，通过 **标准 ACP v1（Agent Client Protocol）** 将本机已安装的各类官方 Coding Agent **原生、合规、无损地互联协同**，实现：

- **零违规**：每个 Agent 直接运行官方 CLI / 官方 SDK，使用用户本机已有的官方登录态与配额，绝不做反代或协议伪装。
- **零阉割**：每个 Agent 的 `cwd` 就是真实项目或独立 Git Worktree，100% 保留其原生文件/终端工具、原生 Skills、原生 MCP、原生 Hooks 与环境变量。
- **高并发**：通过独立 Git Worktree 实现多厂商 Worker 并行开发，通过极薄协作 MCP 沟通契约与阻塞，再由只读审查 Agent 交叉 Review 后一键合并落地。
- **不重造轮子**：复用 DSH Desktop / Web 的会话、渲染、审批与插件框架，聚焦做精「ACP 互联引擎 + Worktree 编排 + 协同面板」。

### 明确的非目标
- 不自研桌面壳或重造聊天基础界面。
- 不做任何反代 API、账号共享、OAuth 中转或劫持原生历史数据库。
- 核心阶段不做“远端 Agent 隔空代理本机文件”（若未来需要 SSH 远程开发，仅作为 Phase 4 的可选 `SshStdioTransport` 扩展）。

---

## 2. 黄金三角架构

```mermaid
flowchart TB
    User["用户（DSH Desktop / Web / TUI）"] --> DSH["DeepSeek Harness 主控 Agent + 协同面板"]
    DSH --> Hub["DSH 插件：@agent-mesh/dsh-plugin-agent-mesh"]

    subgraph ACP["控制面：标准 ACP v1 (JSON-RPC over stdio)"]
        A1["DSH ACP (dsh --profile acp)"]
        A2["Qoder CLI CN (qoderclicn --acp)"]
        A3["Antigravity (agy acp --stdio)"]
        A4["可选扩展：codex-acp / claude-agent-acp"]
    end

    Hub <-->|"session/new, prompt, update, cancel, request_permission"| A1 & A2 & A3 & A4
    Hub -.->|"通过 ACP mcpServers 增量挂载（不覆盖用户自有 MCP）"| CollabMCP["极薄协作 MCP (仅 board / handoff / status)"]
    A1 & A2 & A3 & A4 -.-> CollabMCP
    A1 & A2 & A3 & A4 -->|"100% 原生工具直连真实目录 / Worktree"| Repo["本机 Git 仓库 / 专属 Worktree"]
```

---

## 3. 架构红线：彻底放弃的 7 个坏模式

1. **禁止代工文件/命令虚拟层**：绝不用 MCP 接管文件读写或命令执行（不限文件大小、不限修改文件数、不限制命令并发槽）。
2. **禁止没收原生工具或降格只读**：绝不传 `--tools ""`、绝不在 Worktree 写任务里禁用 `Edit`/`Write`/`Bash`。
3. **禁止空隔离 `cwd` 与伪造 `HOME`**：绝不将进程 `cwd` 扔进空白运行目录，绝不覆盖 `HOME`/`USERPROFILE`/`APPDATA` 或封杀原生自定义项。
4. **禁止中心化强导 Skill/MCP**：绝不强制把 Skill 导入私有 SQLite 再通过工具转发；跨 CLI 共享 Skill 仅靠文件系统原生目录或符号链接。
5. **禁止独立 ESBuild 远端 Bundle 与磁盘文件信箱轮询**：进程内直连，通过 stdio 管道双向 JSON-RPC 通信。
6. **禁止双轨权限仪式**：不叠第二套 Grant/Lease/Reconciliation 门禁，直接透传或按策略响应 ACP `session/request_permission`，以 Git 作为可逆安全网。
7. **禁止将未公开私有目录 Hack 焊死在核心**：能力协商严格以 ACP `initialize` / `session/new` 通告为准，优雅降级。

---

## 4. 分阶段路线图

### Phase 0：地基与真实环境探明
- **目标**：在 `D:\Code\Agent 互联` 建立 monorepo，完成标准 ACP v1 Client 核心与本机 CLI 发现/只读探针，并在本机实测验证 `DSH + Qoder + Antigravity` 三方只读握手。
- **交付**：
  - `packages/acp-core`（进程生命周期、stdio NDJSON `ClientSideConnection`、超时/树清理、权限策略、`probeAcpAgent` + Fake ACP 测试套件）
  - `packages/adapters`（`DSH` / `Qoder` / `Antigravity` 本地发现 + `pnpm probe` 只读探针 CLI）
  - `packages/dsh-plugin-agent-mesh`（最小 Cordis 插件骨架与 `cordis.patch.yml`）
  - `docs/ADAPTER_MATRIX.md`（实测能力矩阵）
- **Phase 0 验收清单**：
  - [x] 初始化 monorepo 与文档基线
  - [x] `pnpm build`、`pnpm typecheck`、`pnpm test` 全部通过（5/5 Fake ACP 与插件脚手架测试）
  - [x] `pnpm probe dsh` 实测通过（`3802ms`，`deepseek-harness-acp 0.0.1`，只读握手，零付费推理调用）
  - [x] `pnpm probe qoder` 实测通过（`5547ms`，`qoder-cli-cn 1.1.110`，不带 `--tools ""`，不改持久化偏好）
  - [x] `pnpm probe antigravity` 实测通过（`4605ms`，`Antigravity ACP Server 1.5.28`，真实 `HOME` 环境，保留原生 Skills）

### Phase 1：ACP 核心引擎与 DSH 一次性委派闭环
- **目标**：在 DSH 中挂载 `@agent-mesh/dsh-plugin-agent-mesh`，注册 `ctx.subagents` 外部 ACP Provider，使 DSH 主控能够一次性委派 Qoder / Antigravity 在真实项目目录用**原生工具**完成任务并回传结果。
- **交付**：
  - 完善 `acp-core` 流式事件归一化（思考、正文、工具调用、错误处理）与权限桥接（`auto_allow` / `read_only` / `deny_all`）。
  - 在 `dsh-plugin-agent-mesh` 中注册 `ctx.subagents` 一次性 Provider（`acp:dsh` / `acp:qoder` / `acp:antigravity`）。
- **当前状态**：
  - [x] 代码实现与 Fake ACP 回归测试通过（`acp-core` 10/10、`dsh-plugin-agent-mesh` 集成测试通过）
  - [x] 已在隔离测试环境 `~/.dsh/profiles/agent-mesh` 完成零推理实机挂载启动与三方只读探针联调（DSH / Qoder / Antigravity 全通）
  - [ ] 挂入真实 DSH Desktop profile 执行真实推理端到端验收（待用户显式授权后挂接测试）

### Phase 2：多轮常驻会话 + Git Worktree 并发隔离 + 跨厂商 Review
- **目标**：突破一次性子任务限制，建立多轮 ACP 会话池与 `packages/worktree-manager`，支持同时拉起多个不同厂商 Agent 在各自独立 Worktree 中全速并行编码、由只读 Agent 审查 Git Diff 并安全合并。
- **交付**：
  - `packages/worktree-manager`（Worktree 创建、状态/Diff、冲突预检与安全合并回主分支、清理）
  - `AcpSessionManager` 多轮会话管理（多轮 `prompt`、`cancel`、`setMode`、`setConfigOption`、`loadSession`）
  - 面向 DSH 模型的协同工具（`agent_list` / `agent_spawn` / `agent_send` / `agent_cancel` / `agent_diff` / `agent_merge` / `agent_close`）
- **当前状态**：
  - [x] 代码实现与真实临时 Git 仓库并发/冲突/合并回归测试通过（`worktree-manager` 3/3、`dsh-plugin-agent-mesh` 双 Worker 并发 Worktree + 合并端到端测试通过）
  - [ ] 真实多模型（Qoder + Antigravity + DSH）端到端协同实测

### Phase 3：横向协作 MCP + DSH 可视化面板 + Skill 原生软链同步
- **目标**：补齐 Agent 间横向通信与日常可视化操作体验。
- **交付**：
  - [x] `packages/collab-mcp`（极薄协作 MCP，仅提供 `board_post` / `board_read` / `handoff_write` / `handoff_read` / `task_status_update`，通过 ACP `mcpServers` 增量挂载；双进程并发读写测试通过）
  - [x] DSH Web/Desktop 插件 UI 面板（`ctx.webServer` `/agent-mesh/` + `dsh.client` 浮窗入口 + SSE 实时流 + `ask_user` 审批队列 + Worktree 状态/Diff/一键 Merge）
  - [x] 一键 Skill 目录软链同步助手（`packages/skill-sync` 与 `pnpm skills:sync`，映射 `~/.agents/skills` / `.agents/skills` ↔ 各家原生 skills 目录）
  - [ ] 如有需要，补齐非原生 ACP CLI（如 MiniMax）的极薄外围 Shim

### Phase 4（可选）：无侵入式 SSH 远程互联
- **目标**：在本地协同打磨成熟后，如需把计算放到 SSH 服务器，在 `acp-core` Transport 层增加 `SshStdioTransport`，直接连向远端代码仓所在目录的 ACP CLI / DSH ACP Server，保持本地与远程同构。

### Phase 5：Swarm 自主协同（最小闭环）
- **目标**：从「主控 Agent 手动一轮一轮派活」升级到「成员靠共享留言板互相唤醒、自主推进」，并保留本仓库的零阉割 / 零代工红线。
- **交付**：
  - [x] `packages/swarm`：成员名册与角色/深度（0/1/2）、只追加留言板、四游标、唤醒路由、三层防循环（纯文本互 @ 计数 + 单对硬顶 + epoch 预算与速率限制）、幂等键、增量折叠
  - [x] `packages/swarm-mcp`：成员侧 HTTP MCP 工具（`swarm_status` / `swarm_post` / `swarm_read_board` / `swarm_spawn`），身份由每成员 Bearer 令牌在服务端判定
  - [x] 插件侧 `SwarmService`：统筹者 = 入口会话；回合 = 常驻 ACP 会话的一次 `session/prompt`；成员在独立 Worktree 用原生工具工作；worker 不弹审批；成员模型切换记录原值并在结束时恢复
  - [x] 面板 Swarm 视图与 `/agent-mesh/api/swarms*` 路由
  - [x] 真实三方协同验收（Antigravity 统筹 / Qoder M4 / DSH，见 [docs/ADAPTER_MATRIX.md](docs/ADAPTER_MATRIX.md)）
  - [x] P0 宿主侧 0-Token 验证闸门（`worktree-gate.ts` + `SwarmService.memberPost` 失败短路回弹 / 通过附 `<host_gate_evidence>`）
  - [x] P1 证据驱动审查协议与防扯皮熔断（只读成员收到 `review_request` 按需注入 `<review_contract>`、`REVIEW_ROUND_CAP` 默认 2 轮、收紧默认防循环阈值与细化 `hadExternalEvidence`）
  - [x] P2 Prompt Cache 保鲜与成员生命周期控制（同会话次轮起去重 `<swarm_protocol>`、`sessionTurnCount` 追踪、保 Worktree 会话热重启 `rolloverMember`、中途退场 `retireMember` 及 Web API）
  - [x] 上下文卫生闭环（瘦身版 `<swarm_charter>` 首轮按需注入显式契约与 Worker 300 字短背景+防越界声明，不嵌静态成员快照，实时分工由 `swarm_status` 按需查询 + Worker 窄收件箱过滤无关同辈噪音，保留 Coordinator 全局视野）
- **明确不搬（参考实现的坏模式）**：宿主代工写与执行、砍原生工具、双轨 grant/lease/unknown 围栏、每回合重启 provider 进程、超长 prompt 规训、12 工具 / 18 RPC / 10 表的表面积。
- **后续可选（暂缓）**：Staging 合流流水线、单成员卡死熔断（Stuck Breaker）、`unknown` 围栏、原生入口（DSH agent preset）。

### Phase 6：效率改造与界面统一（2026-12-11）

- **口径**：分三层验收——非推理开销（进程启动 / 磁盘 IO / 编排 / 前端刷新）、端到端墙钟（含模型推理）、人工操作步数。**「100 倍」只在前两层之外的非推理开销上成立**，端到端墙钟受推理时间限制。
- **进程预热池**（`acp-core/src/pool.ts`）：实测冷启动 DSH 2475ms / Qoder 2623ms / Antigravity 4152ms，而同一进程内第 2、3 个 `session/new` 只要 25–129ms。swarm 启动时为每个 allowedAdapter 预建 worktree 并并行预热进程，成员创建时领用；用**槽位令牌**保证预热与领用的 `mcpServers` 签名一致，领用时 `bindSessionToken` 重绑定成员身份。
- **发现缓存**：`listAdapterDetails()` 从 53ms / 3198 次 `statSync` 降到 0.02ms / 0 次。
- **存储**：留言板改 append-only JSONL + 归档，persist 串行化，intents 只存 hash + seq；200 条后单次写入 4.2ms → 0.17ms，读取 1.16ms → 0.02ms。`collab-mcp` 读路径改无锁快照 + mtime 缓存，`board_read` 1.69ms → 0.02ms。
- **消除协调者重开**：`session/load` 在热进程上仍要 0.9–2.2s、DSH 不支持，所以「杀掉协调者进程再重开」被删除，没有 swarm 端点的会话在 `start()` 直接报错。
- **并行化**：成员创建、探针、关闭全部改并行；`idle()` 从 20ms × 400 轮轮询改事件驱动，超时抛错而不是静默放弃。
- **接口瘦身**：`/api/state?lite=1`（默认形状不变）、`/api/swarms` 内联 detail 消除 N+1、SSE 事件带增量 `view` / `members` / `boardHeadSeq`，前端不再每个事件全量拉取。
- **界面统一**：Swarm 视图从旧浏览器面板迁进 `ui/client.js`（此前 client.js 里 `swarm` 出现 0 次）；裸 `fetch` 24 → 1、静默 catch 22 → 0、`alert()` 6 → 0、状态徽标 3 套 → 1 套、Diff/Merge/Close 3–4 份 → 1 份（并补回丢失的 `strategy` / `commitMessage`）；`ui/app.js` 从 1196 行降级为 164 行只读诊断页。
- **红线守卫上提**：拒绝 `--tools ""` / `--strict-mcp-config` / `--include-default-customizations=false` 的检查从池路径提到唯一 spawn 入口 `spawnAcpProcess`，任何路径都绕不过。
- **本机实机实测（真实推理，`bench/b7-real-swarm.mjs`）**：Antigravity 统筹 + Qoder / DSH 两个 worker，各自在独立 worktree 用原生工具提交；端到端 80.6s，**池命中 2 次、miss 0 次**，成员从 spawn 到开工 3ms、两个成员创建间隔 9ms，预算 4/36，零警告。
- **未做**：swarm 崩溃恢复路径（插件侧从不 `SwarmStore.open()`，今天没有落点）；collab 写路径提速（保留锁语义）；`client.js` 与 `app.js` 物理共享模块（运行时不同）；协调者自身适配器的预热槽位多数情况下用不上。
- **待用户目视确认**：协同 tab 的拓扑 SVG、留言板帖头与 urgent 样式、成员行省略、诊断页可读性（改造过程无法起 DSH 客户端）。
