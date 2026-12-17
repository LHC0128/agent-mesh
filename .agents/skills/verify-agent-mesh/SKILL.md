---
name: verify-agent-mesh
description: 用一次性隔离 DSH 实例驱动 Agent Mesh 插件并取证（启动、doctor、诊断页、state/probe、Skill 同步）。改完 packages/*、插件 UI/API、adapter、swarm 或 skill-sync 后，或要证明行为、复现 UI/API 问题时使用。
---

# 验证 Agent Mesh

Agent Mesh 是 DSH 插件：宿主代码在 `packages/dsh-plugin-agent-mesh`，用户面是 DSH Web 工作台里的 Agent Mesh 面板、插件自带的诊断页 `/agent-mesh/`，以及 `/agent-mesh/api/*`。本技能启动**真实 DSH + 真插件**，用真进程、真端口、真 cookie 取证；`pnpm check` 负责构建/类型/红线/单测，两者互补，不互相替代。

所有命令在仓库根执行。Windows 路径含空格，启动一律直接调 `DeepSeek Harness.exe`，不要经 `cmd.exe` 或 `dsh.cmd` 传带空格的参数。

## 启动（Launch）

1. 先构建，否则 doctor 会判产物过期：
   ```
   pnpm run build
   pnpm run build:ui
   ```
2. 一次性准备（只在 `.tmp/` 内建 scratch `DSH_HOME`，从 web 模板复制 `agent-mesh` profile，再 link 本仓库插件）：
   ```
   node .agents/skills/verify-agent-mesh/scripts/verify.mjs prepare
   ```
3. 起实例：
   ```
   node .agents/skills/verify-agent-mesh/scripts/verify.mjs up --label <短标签>
   ```
   就绪信号是日志行 `dsh web: http://127.0.0.1:<port>/?token=...`；helper 要等 `/agent-mesh/api/state` 返回 200 才打印 `ready` 并退出。run 目录：`.tmp/verify-agent-mesh/runs/<run-id>/`。
4. 停止：
   ```
   node .agents/skills/verify-agent-mesh/scripts/verify.mjs down
   ```

隔离边界：scratch `DSH_HOME` 隔离 profile 与会话；每次 `up` 生成 `overlay.yml`，把插件 `configFile`/`swarmDir` 钉在本次 run 目录，所以 `~/.dsh/agent-mesh` 里的用户 settings、bindings、swarm 不会被读或写坏。不修改 `~/.dsh/profiles/{web,desktop}/`，也不驱动用户自己的 dsh web 或桌面进程。端口用 `--port 0`；token 只换一次 HttpOnly cookie，存在 run.json（`.tmp` 已 gitignore）。同一时间只允许一个 open run；`up` 会拒绝。

用户日常用的是自己的 dsh web（profile `web`，用户自己启动的进程）。隔离实例证明行为；「用户那边是否已加载这次构建」另由 `pnpm web --check` 只读回答（安装态 / 产物 / 磁盘加载 / 运行态），停止或重启它交给用户。

## 诊断（Doctor）

```
node .agents/skills/verify-agent-mesh/scripts/verify.mjs doctor
```

只读，回答「这个实例值不值得驱动」：进程存活；端口监听者就是 run.json 记录的 PID；`GET /agent-mesh/api/state?lite=1` 返回 200；`build.status === 'current'`（运行中 dist = 磁盘 dist）；overlay 生效（`settings.defaultPermissionPolicy === 'ask_user'` 且无 adapter overrides）；`/agent-mesh/` 返回 200 且标题是 `Agent Mesh 诊断页`；`ui/client.js` 不比 `ui/src` 旧；至少一个适配器 `found`。任一 FAIL 先修再驱动，`doctor.json` 留在 run 目录。

## 驱动（Drive）

HTTP 通道（始终可用；零模型推理）：
```
node .agents/skills/verify-agent-mesh/scripts/verify.mjs http GET /agent-mesh/api/state?lite=1 --out state.json
node .agents/skills/verify-agent-mesh/scripts/verify.mjs probe dsh --out probe-dsh.json
```
不带 cookie 直接 curl 会 401，这是鉴权检查。`http` 对 4xx/5xx 退出 1；`probe` 对 `ok=false` 退出 1。

UI 通道（ego-browser，本机已装）：
```
node .agents/skills/verify-agent-mesh/scripts/verify.mjs ui
```
脚本读最新 open run，先走 `/?token=` 登录，打开 `/agent-mesh/`，点 `#check-all-btn`，等 `#check-summary` 变成 `全部通过（2 项）`，把 `diag.snapshot.txt` 与 `ui-proof.json` 写回 run 目录，最后关闭自己的 task space。`diag.png` 是尽力项：ego 窗口最小化或 1.5x DPR 下截帧可能失败/裁切，脚本会重试并记录 `screenshotError`；判据是 `ui-proof.json.passed` 与 DOM 快照。

稳定句柄：`#check-all-btn`、`#check-summary`、`#build-banner`、`#sse-status`、`#json-state`、`#json-swarms`、`#check-results .row-between`。

面板页（DSH 工作台内的 Agent Mesh 页）走完整 DSH UI，入口和旅程见 `features/`；不要用诊断页冒充面板页。

## 证据（Evidence）

一次证明 = 一个 run 目录 `.tmp/verify-agent-mesh/runs/<run-id>/`：`run.json`（pid/port/origin/cookie/overlay）、`server.log`、`server.err.log`、`doctor.json`、`state.json`、`probe-<adapter>.json`、`ui-proof.json`、`diag.snapshot.txt`、`diag.png`（尽力）、`notes.md`。

证明标准：走真实用户路径；同时留下「动作」和「结果状态」；副作用（进程、文件、API 变化）另读一次；只在生产边界已隔离外部系统时用 mock。证据分档写清楚：Fake 单测 / 零推理 probe / 真实模型推理。`/ask`、swarm 会真实计费并改工作区：没有用户明确授权不跑；跑了就在 `notes.md` 记模型与耗时。

## 清理（Cleanup）

```
node .agents/skills/verify-agent-mesh/scripts/verify.mjs down
```

按 run.json 的 PID 执行 `taskkill /PID <pid> /T /F`，轮询进程消失并确认端口不再监听；不删证据。`reset --yes` 只删 scratch `DSH_HOME`（下次 `prepare` 重建），只在用户要求时用。绝不按进程名杀，绝不杀不是本 run 启动的实例。

## 辅助脚本

| 命令 | 作用 |
| --- | --- |
| `verify.mjs prepare` | 建/修复 scratch DSH_HOME 与 agent-mesh profile |
| `verify.mjs up [--label x]` | 产物新鲜度检查 → 起实例 → 等 ready → 写 run.json |
| `verify.mjs doctor [--run id]` | 只读健康/隔离/新鲜度检查 |
| `verify.mjs http METHOD PATH [--out f] [--body json]` | 带 cookie 调插件 API |
| `verify.mjs probe <adapter> [--cwd path]` | 零推理适配器探测并存证 |
| `verify.mjs ui` | 用 ego-browser 走诊断页，采 DOM 快照与尽力截图 |
| `verify.mjs down [--run id]` | 杀本 run 进程树并验证端口释放 |
| `verify.mjs status` | 列出 open/closed run |
| `verify.mjs reset --yes` | 删 scratch DSH_HOME（保留 runs） |

## 功能地图

`features/README.md` 是维护源。先读索引再驱动；地图列了多个入口时，只驱动一个便利入口不算覆盖。
