# Swarm 协同

Swarm 让一个统筹者把目标拆给多个成员：每个成员跑在独立 git worktree 里，通过追加式留言板协调，宿主在工作区执行零 Token 验证闸门，最后审阅、合并或关闭。

## Sub-features

- `swarm-start`：`POST api/swarms` 指定统筹者（会话或适配器）与目标，返回 swarmId 与成员。
- `swarm-board`：`GET api/swarms` / `GET api/swarms/:id` 看成员、留言板与状态。
- `swarm-send`：`POST api/swarms/:id/send` 发帖、点名、紧急穿透。
- `swarm-lifecycle`：成员 spawn / rollover / retire，`shutdown` 关闭并恢复临时模型偏好。
- `swarm-recovered`：崩溃留下的 swarm 以只读 `recovered` 列表展示，不自动恢复。

## How to get to it (user POV)

- DSH 工作台 → Agent Mesh 面板 →「协同」页签，填目标、成员槽位与验证命令后启动。
- API：`POST /agent-mesh/api/swarms`、`GET /agent-mesh/api/swarms`、`POST /agent-mesh/api/swarms/:id/shutdown`。

## Driving it with verify.mjs

Preconditions:

- 用户已明确授权真实多 Agent 推理与工作区写入；没有授权就记录「跳过，原因：计费/写入未授权」。
- 仓库 `git status` 干净或在专用 worktree 里跑；`verify.mjs doctor` 全 PASS。

- **启动**：运行 `verify.mjs http POST /agent-mesh/api/swarms --body '{"coordinatorAdapterId":"antigravity","cwd":"D:\\Code\\Agent 互联","goal":"<小目标>","permissionCeiling":"read_only","slots":[{"adapterId":"qoder","name":"worker-a","workspaceMode":"worktree"}]}' --out swarm.json`。状态 201；返回 `swarmId` 与统筹者会话。
- **看板**：运行 `verify.mjs http GET /agent-mesh/api/swarms --out swarms.json`。`swarms` 里出现该 id，成员状态、boardHeadSeq 随回合增长。
- **发帖**：运行 `verify.mjs http POST /agent-mesh/api/swarms/<id>/send --body '{"body":"@worker-a 报告结果","mentions":["worker-a"]}'`。返回 seq；`GET api/swarms/:id` 能看到该帖。
- **关闭**：运行 `verify.mjs http POST /agent-mesh/api/swarms/<id>/shutdown --body '{}'`。返回关闭结果；`GET api/swarms` 不再列为 active。
- **Proof**：`swarm.json`、`swarms.json`、board 截图；证据档位写「真实模型推理」，并记模型/耗时/是否发生合并。

## Gotchas

- 这是最贵的一条旅程：统筹者 + 每个 worker 都是真实模型回合，可能持续数分钟；预算上限见 `loopPolicy`。
- 成员默认写独立 worktree；只有 merge 才进主分支。没验证 diff 前不要 `merge`。
- Qoder 成员切模型会改写用户持久化默认值；关闭 swarm 会恢复，失败会进 `restoreFailures`，必须看。
- 同一仓库不要并行跑两个 swarm；worktree 名与分支可能冲突。
- `recovered` 是只读法医视图，不代表 swarm 还活着；不要用它当「仍在运行」的证据。
