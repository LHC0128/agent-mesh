# Agent Mesh 验证地图

这是 Agent Mesh 用户面行为的维护源。先读索引，再按功能文件驱动；每个文件是一条用户旅程，不是单测清单。

## 基线前置

- 已跑 `pnpm run build && pnpm run build:ui`，且 `node .agents/skills/verify-agent-mesh/scripts/verify.mjs up --label <x>` 成功、`doctor` 全 PASS。
- 每次 `up` 的 run 目录 `.tmp/verify-agent-mesh/runs/<run-id>/` 是唯一证据目录。
- 只驱动本 run 启动的实例；pid/port 以 `run.json` 为准，不碰 `~/.dsh/profiles/{web,desktop}/`、用户自己的 dsh web 进程与用户 `~/.dsh/agent-mesh/`。
- 同一时间一个 open run；换功能前先 `doctor`，不要复用已被改脏的实例。

## 驱动约定

- 下文命令里的 `verify.mjs` 都指 `node .agents/skills/verify-agent-mesh/scripts/verify.mjs`。

- 命令从仓库根执行；`verify.mjs` 默认取最新 open run，`--run <id>` 可指定。
- HTTP 一律走 `verify.mjs http`（带 cookie）；裸 curl 会 401。
- UI 走 `verify.mjs ui`（ego-browser）；优先稳定句柄，坐标只在没有 DOM 时用。
- 零推理（state/probe/诊断页）与真实推理（`/ask`、swarm）分开记录档位，不要把 probe 说成端到端。

## 证明与失败报告

- 记录「动作 + 结果状态 + 副作用」；只截最终页不算证明。
- UI 证明带 `diag.snapshot.txt` 与 `diag.png`；API 证明带 `state.json`、`probe-*.json`、`session.json`。
- 入口不可达时写清命令、失败输出、缺的前置；不要用另一个入口冒充。
- 种子数据缺前置时判失败，原因写进对应功能的 Gotchas。

## 功能索引

| 功能 | 用户面 | 成本档位 | 文件 |
| --- | --- | --- | --- |
| 诊断页与自检 | `/agent-mesh/` | 零推理 | [diagnostics-page.md](diagnostics-page.md) |
| 适配器发现与探测 | 面板「智能体」/ `api/state`、`api/adapters/:id/probe` | 零推理 probe | [adapter-probe.md](adapter-probe.md) |
| 受管会话 | 面板对话 / `api/sessions`、`api/ask` | 建会话零推理；提问计费 | [managed-sessions.md](managed-sessions.md) |
| Swarm 协同 | 面板「协同」/ `api/swarms` | 真实推理、改工作区 | [swarm.md](swarm.md) |
| Skill 软链同步 | 面板「Skill 软链同步」/ `api/skills/*` | 只读扫描；apply 写盘 | [skill-sync.md](skill-sync.md) |
