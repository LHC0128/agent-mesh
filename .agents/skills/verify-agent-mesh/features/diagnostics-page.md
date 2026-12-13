# 诊断页与自检

插件在 `/agent-mesh/` 提供一个只读诊断页：打开就自动跑接口自检，也可以手动重跑，同时显示 SSE 连接、构建新鲜度和原始 JSON。它回答「后端真的在回什么」，不是 Agent Mesh 面板。

## Sub-features

- `diag-load`：页面加载即自动跑 `state?lite=1` 与 `swarms` 两项自检。
- `diag-check-all`：「全部自检」按钮重新执行两项检查。
- `diag-sse`：`/agent-mesh/api/events` 的 SSE 连接状态与最近事件。
- `diag-build`：运行中 dist 与磁盘 dist 的新旧横幅。
- `diag-raw`：`state` 与 `swarms` 的原始 JSON。

## How to get to it (user POV)

- 在浏览器打开 `<origin>/agent-mesh/`（origin 来自 `run.json`；DSH 面板里没有跳转入口）。
- 地址栏直接输入时先访问 `<origin>/?token=...` 换 cookie，再进 `/agent-mesh/`；`verify.mjs ui` 已代劳。

## Driving it with verify.mjs

Preconditions:

- `verify.mjs doctor` 全 PASS；至少一个适配器 found。

- **打开页面**：运行 `verify.mjs http GET /agent-mesh/ --out diag.html`。状态 200，正文含 `<title>Agent Mesh 诊断页</title>`。
- **点自检**：运行 `verify.mjs ui`。脚本点 `#check-all-btn`，等 `#check-summary` 变成 `全部通过（2 项）`；两行 `#check-results .row-between` 各显示 `200 · Nms`。
- **看 SSE**：同一轮里 `#sse-status` 必须是 `SSE 已连接`；`#sse-events` 在收到事件后显示 `事件 N · 最近 <type>`。
- **看构建**：`#build-banner` 必须含 `运行中代码 = 磁盘代码`。
- **看原始 JSON**：`#json-state` 含 `"adapters"`，`#json-swarms` 含 `"swarms"`。
- **Proof**：`diag.png`、`diag.snapshot.txt`、`ui-proof.json` 落在 run 目录；`ui-proof.json.passed` 必须为 true。

## Gotchas

- 首次 `page.screenshot()` 可能等不到渲染帧并报 `PageUnresponsiveError`；`ui-proof.mjs` 会恢复最小化窗口、`waitForLoadState` 后重试。仍失败时截图记为尽力项，以 `diag.snapshot.txt` 与 `ui-proof.json` 的 facts 为准。
- ego 在 1.5x DPR 下可能只截到视口左侧，右侧的 `#check-summary` / 状态 pill 会出画；需要像素证据时先确认截图包含这两个元素，否则用 DOM 快照。
- 页面加载时已自动跑过一次，点击前就可能是「全部通过」；脚本仍执行点击，用行内耗时变化确认重跑。
- 没有 cookie 访问会 401；token 只在 `/?token=` 换 cookie 时使用，不会出现在 API 里。
- 启动后重新 `pnpm run build` 会让横幅变 `stale`；要么先构建再 `up`，要么 `down` 后重来。
- 这是诊断页，不是 DSH 工作台里的 Agent Mesh 面板；面板行为见其余功能文件。
