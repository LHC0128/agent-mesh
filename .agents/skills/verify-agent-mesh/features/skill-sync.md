# Skill 软链同步

Agent Mesh 扫描共享 Skill 源（`~/.agents/skills` 与项目 `.agents/skills`），把它同步到各 CLI 的原生 Skill 目录；面板显示每个目标的 native / linked / redundant / conflict 状态，同步默认 dry-run。

## Sub-features

- `skills-status`：`GET api/skills/status?scope=project|global` 返回源目录、技能清单与每个目标的状态。
- `skills-sync-dry-run`：`POST api/skills/sync` 默认 `dryRun:true`，只报告将要做什么。
- `skills-sync-apply`：显式 `dryRun:false` 才建链接/目录。
- `skills-sync-prune`：`prune:true` 才删除指向源目录的冗余链接。
- `skills-frontmatter`：扫描 `name` 与目录不一致、缺 `description` 等会让 CLI 看不见技能的问题。

## How to get to it (user POV)

- DSH 工作台 → Agent Mesh 面板 →「Skill 软链同步」页签，切全局/项目作用域，先看状态再同步。
- API：`GET /agent-mesh/api/skills/status`、`POST /agent-mesh/api/skills/sync`。

## Driving it with verify.mjs

Preconditions:

- `verify.mjs doctor` 全 PASS；项目作用域用本仓库根作为 `projectDir`。

- **看状态**：运行 `verify.mjs http GET "/agent-mesh/api/skills/status?scope=project&projectDir=D:\\Code\\Agent 互联" --out skills-status.json`。`sourceDir` 是 `<repo>\.agents\skills`；`skills` 含 `verify-agent-mesh`；`issues` 为空。
- **dry-run**：运行 `verify.mjs http POST /agent-mesh/api/skills/sync --body '{"scope":"project","projectDir":"D:\\Code\\Agent 互联","dryRun":true}' --out skills-sync.json`。返回计划动作，目标目录不新增链接；再跑一次 status 对比 `links` 不变。
- **apply（仅在用户要求时）**：同一请求改 `"dryRun":false`。随后 status 对应目标变 `linked`；`prune:true` 只在明确要求时加。
- **Proof**：`skills-status.json`、`skills-sync.json`、目标目录前后 `Get-ChildItem` 输出；dry-run 证明必须包含「文件系统未变」。

## Gotchas

- `dryRun` 默认 true；漏传不会写盘，不要把回执当已同步。
- `prune:true` 会删链接，但只删「本身是符号链接/junction 且 realpath 落在源目录内」的条目；仍要先看计划。
- 声明为 native 的作用域不需要链接；`redundant` 是正常状态，不是缺失。
- `~/.claude/skills` 的链接是必需的（Claude Code 不读共享源），不要当重复删掉。
- 缺 `description` 或目录名与 frontmatter `name` 不一致会让 Codex/Qoder 直接看不见技能；先修 `issues` 再同步。
