# AGENTS.md — Agent Mesh

唯一验证入口：`pnpm check`。规则 why/fix 只在 `tools/guardrails/engine.mjs`：新增错误类别 = 新增规则 + selftest 负例。

## 只能靠人判断的底线
1. **控制面，不代工**：只做原生 ACP 编排；绝不代理文件读写/命令执行，绝不阉割目标 Agent。守卫被绕过就修守卫，不放宽底线。
2. **真实环境**：Agent `cwd` 必须是真实项目或 Git Worktree，完整继承用户 HOME/APPDATA 与原生配置；跨 CLI 共享 Skill 只用原生链接。
3. **保守默认**：未知权限、非法布尔、破坏性操作缺省 fail-closed 或只预检；静默降级为 auto_allow/真合并即缺陷。
4. **验收分档**：Fake ACP 单测 / 零推理 probe / 真实模型推理是三档证据，分开写；没实测写「未实测」。
5. **用户机器边界**：未经许可不改 `~/.dsh/profiles/*`、不重启用户的 dsh web、不触发付费模型调用、不提交凭据/会话记录/bench 产物。
6. **共享工作树**：同一 checkout 可能被并发会话改动；提交前 `git status` 分清「我改的」与「别人的」，别人未完成的改动不要卷进去。

## 错误 → 强制点
| 会犯的错 | 拦它的检查 |
| --- | --- |
| 剥字段 `as` 回完整类型 | `contracts/no-lossy-cast`（`*Summary`） |
| 吞错/逃生舱：`catch{}`/`any`/`@ts-ignore` | `hygiene/*`、`ui/no-any-escape-hatch` |
| 宿槽 `display` 缺 `!important` | `ui/host-slot-display-important` |
| 越界：深导/自造 spawn/强转/fail-open | `boundary/*`、`process/*`、`api/*` |
| 回潮：上帝文件/手改 `client.js`/测旧 dist | `structure/*`、`check-ui`、`tests/pretest-build` |
| 装机慢/误重启/认错宿主（日常是 dsh web） | `pnpm web`（增量）+ tools 测试 |

## 本机环境事实
- Windows 进程树必须 `taskkill /PID /T /F` 强杀（约 380–450ms，可靠性优先）；关闭会话要并行。
- 含空格/中文路径在 PowerShell 中必须双引号；不要经 `cmd.exe` 传参。
- Antigravity 需 `AGY_CLI_DISABLE_AUTO_UPDATE=true`；Qoder 的 `session/set_config_option` 会改默认模型，探针/无人值守禁用。
- 冷启动只在进程首次 `session/new` 时贵；预热只做 spawn→initialize→session/new，绝不 prompt/改配置。

## 结构事实
- 欠债只在 `tools/guardrails/baseline.json` 逐条登记（文件+规则+指纹+原因），`budget` 锁死总量；新增违规必须修代码，只有维护者能登记，AI 不得加或抬预算。
- 实测边界见 `docs/ADAPTER_MATRIX.md`（预期/Fake/真机）。
