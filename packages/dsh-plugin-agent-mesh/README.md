# `@agent-mesh/dsh-plugin-agent-mesh`

DeepSeek Harness Cordis plugin for native ACP multi-agent orchestration (`DSH + Qoder + Antigravity`).

## Phase 0 Status
- Scaffolded Cordis plugin entry (`name = 'agent-mesh'`, `cordis.patch.yml`, `AgentMeshService`).
- Phase 1 will register `ctx.subagents` providers via `@deepseek-ai/dsh-subagent/out-of-process` and expose model-facing tools + UI controls.

## Linking into a DSH Profile (Phase 1+)
When ready to test inside DeepSeek Harness:

```powershell
pnpm build
dsh plugin --profile <target-profile> add "link:D:/Code/Agent 互联/packages/dsh-plugin-agent-mesh"
```
