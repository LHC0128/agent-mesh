# CLAUDE.md

本仓库（`D:\Code\Agent 互联`）是 **Agent 互联（Agent Mesh）**——用于 **DeepSeek Harness（DSH）** 的多 Agent 原生 ACP v1 互联插件套件。

## 必读工程文档
- 完整规则与模块索引：[AGENTS.md](AGENTS.md)
- 路线图与里程碑：[ROADMAP.md](ROADMAP.md)
- CLI 实测能力矩阵：[docs/ADAPTER_MATRIX.md](docs/ADAPTER_MATRIX.md)

## 架构红线（不可违反）
1. 不代理文件读写或 Shell 命令（100% 保留 CLI 原生工具）。
2. 不传 `--tools ""`、`--strict-mcp-config`、`--include-default-customizations=false`，不伪造 `HOME` / `APPDATA`。
3. 并发写隔离使用 `@agent-mesh/worktree-manager` 创建真实 Git Worktree；跨 Agent 横向协同仅增量注入 `@agent-mesh/collab-mcp`（5 个协作工具）。
4. 不强迫中心化导入 Skill/MCP；跨 CLI 共享 Skill 使用 `@agent-mesh/skill-sync` 建立原生目录软链/联接。
5. 未经用户明确许可，不修改 `~/.dsh/profiles/desktop/`，不触发真实付费模型调用。

## 常用验证命令
```powershell
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm probe dsh
pnpm probe qoder
pnpm probe antigravity
```
