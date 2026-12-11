# Agent 入口指南

> 权威工程准则以根目录 [AGENTS.md](AGENTS.md) 为准，本文件提供最小上下文导航。

## 开工必读顺序
1. [AGENTS.md](AGENTS.md) — 7 条架构红线、6 个包职责、已接入工具/API 与 Windows 陷阱
2. [ROADMAP.md](ROADMAP.md) — 项目北极星目标与 Phase 0–4 进度台账
3. [docs/ADAPTER_MATRIX.md](docs/ADAPTER_MATRIX.md) — 本机 `DSH + Qoder + Antigravity` 实测 ACP 能力边界

## 三条核心底线（速查）
- **原生态、零代理**：绝不代理文件读写/Shell，绝不传 `--tools ""`、`--strict-mcp-config`、`--include-default-customizations=false` 或伪造 `HOME`。
- **并发靠 Worktree，协作靠薄 MCP**：并行开发使用 `packages/worktree-manager` 隔离真实分支；跨 Agent 通信只通过 `packages/collab-mcp` 的 5 个协作工具增量挂载。
- **诚实验收**：不把 Fake ACP 测试或零推理探针汇报为真实 LLM 端到端通过；改完代码必须跑通 `pnpm build`、`pnpm typecheck`、`pnpm test`。

## 验证命令
```powershell
pnpm build
pnpm typecheck
pnpm test
pnpm probe primary
```
