# Agent 互联（Agent Mesh）

面向 **DeepSeek Harness（DSH）** 的多 Agent 原生互联插件套件：通过标准 **ACP v1（Agent Client Protocol）** 将本机已安装的官方 Coding Agent（优先 **DSH + Qoder CLI CN + Antigravity**，预留 Codex / Claude 槽位）原生、合规、无损地协同起来。

## 核心架构

- **控制面（ACP v1 over stdio）**：`@agent-mesh/acp-core` 直接通过标准 stdio JSON-RPC 与各家官方 CLI 通信，透传真实项目目录 `cwd`、真实 `HOME`、原生 Skills 与原生工具。
- **并发隔离（Git Worktree）**：`@agent-mesh/worktree-manager` 为并发 Worker 创建独立本地分支与 Worktree，支持 Diff 预览、干跑冲突检测、安全合并与清理。
- **横向协作（极薄 5 工具 MCP）**：`@agent-mesh/collab-mcp` 通过 ACP `mcpServers` 增量挂载，仅提供 `board_post`、`board_read`、`handoff_write`、`handoff_read`、`task_status_update`，不覆盖用户原有 MCP。
- **原生生态互通（Skill 软链）**：`@agent-mesh/skill-sync` 将统一源目录（`~/.agents/skills` / `.agents/skills`）以软链/NTFS Junction 映射到各 CLI 原生目录。
- **DSH 插件集成**：`@agent-mesh/dsh-plugin-agent-mesh` 向 DSH 注册 `ctx.subagents`（`acp:*`）、8 个协同工具（`agent_*`）、Web/Desktop 协同面板与会话内 Agent 切换体验。

## Workspace 包结构

- `packages/acp-core` — ACP v1 Client 引擎、事件归一化、多轮 `AcpSessionManager` 与只读探针
- `packages/adapters` — 本机 CLI 路径发现与 `pnpm probe` 只读诊断工具
- `packages/worktree-manager` — 本地 Git Worktree 管理与安全合并
- `packages/collab-mcp` — 轻量共享协作看板 MCP Server
- `packages/skill-sync` — 多 Agent 原生 Skill 目录软链同步
- `packages/dsh-plugin-agent-mesh` — DSH Cordis 插件（后端服务 + 工具桥接 + Web/UI 面板）

## 快速开始

```powershell
pnpm install
pnpm build
pnpm typecheck
pnpm test
```

### 只读检测本机已安装的 ACP CLI（零推理调用）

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

### 在隔离 DSH Profile 中试挂插件（不影响日常 `desktop` profile）

```powershell
dsh plugin --profile agent-mesh add "link:D:/Code/Agent 互联/packages/dsh-plugin-agent-mesh"
```

更多细节请参阅 [AGENTS.md](AGENTS.md)、[ROADMAP.md](ROADMAP.md) 与 [docs/ADAPTER_MATRIX.md](docs/ADAPTER_MATRIX.md)。
