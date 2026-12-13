# 受管会话

用户可以从 Agent Mesh 面板或 API 起一个受管 ACP 会话：选适配器、工作区模式与权限策略，之后在同一会话里多轮提问、切模式/模型、取消或关闭。建会话本身不推理；`/ask` 会真实计费。

## Sub-features

- `session-spawn`：`POST api/sessions` 起会话，返回 agentInfo、模型/模式与 `status: idle`。
- `session-inherit-vs-worktree`：`workspaceMode` 为 `inherit` 时直接用 cwd，为 `worktree` 时创建独立 git worktree。
- `session-ask`：`POST api/ask` 在同一会话里跑一轮，返回 `turn.stopReason`；SSE 增量推送。
- `session-cancel`：`POST api/ask/cancel` 按 `requestKey` 取消进行中的回合。
- `session-close`：`POST api/sessions/:id/close` 关闭会话并可选清理 worktree。

## How to get to it (user POV)

- DSH 工作台 → Agent Mesh 面板 → 连接档案/对话区，选适配器后开始对话。
- API：`POST /agent-mesh/api/sessions`、`GET /agent-mesh/api/sessions/:id`、`POST /agent-mesh/api/ask`、`POST /agent-mesh/api/sessions/:id/close`。

## Driving it with verify.mjs

Preconditions:

- `verify.mjs doctor` 全 PASS；`cwd` 用真实仓库路径（worktree 模式要求它是 git 仓库）。
- 真实提问必须先拿到用户明确授权；没有授权时只跑建会话/看状态/关闭，把 `/ask` 记为未跑。

- **建会话（零推理）**：运行 `verify.mjs http POST /agent-mesh/api/sessions --body '{"adapterId":"dsh","cwd":"D:\\Code\\Agent 互联","workspaceMode":"inherit","permissionPolicy":"read_only"}' --out session.json`。状态 201；`session.status === 'idle'`；`session.agentInfo.name` 有值；`workspaceMode === 'inherit'`。
- **看状态**：运行 `verify.mjs http GET /agent-mesh/api/sessions/<session.id>`。状态 200，`status` 仍为 `idle`（或 `running`，若刚提问）。
- **真实提问（需授权）**：运行 `verify.mjs http POST /agent-mesh/api/ask --body '{"adapterId":"dsh","prompt":"只回复 OK","sessionId":"<session.id>","permissionPolicy":"read_only"}' --out ask.json`。`turn.stopReason` 为 `end_turn`；在 `notes.md` 记模型与耗时。
- **关闭**：运行 `verify.mjs http POST /agent-mesh/api/sessions/<session.id>/close --body '{}'`。返回 `{ok:true}`；随后 `state?lite=1` 的 `sessions` 不再含该 id。
- **Proof**：`session.json`、`ask.json`（若跑）、关闭前后 `state.json`。

## Gotchas

- 冷启动 `POST /sessions` 通常 3–20 秒；请求超时先看 `server.log`，不要重复建同名会话。
- `ask_user` 策略会把权限请求放进审批队列并挡住回合；验证用 `read_only`，别用 `auto_allow` 掩盖审批路径。
- `worktree` 模式会留下 `.agents/worktrees/` 下的真实 worktree；关闭时用 `removeWorktree:true`，或手工清理并在证据里写明。
- `/ask` 是长连接，服务端每 15 秒写一个换行保活；客户端断开即取消回合，别用会超时的 HTTP 客户端截断它。
- 关闭响应 `ok` 不等于进程已退：失败清理会进 `diagnostics` 事件，必要时看 `server.log`。
