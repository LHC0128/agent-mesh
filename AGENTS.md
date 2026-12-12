# AGENTS.md — Agent Mesh

唯一验证入口：`pnpm check`（构建 + 类型/死代码 + 架构红线扫描 + 全量测试）。
可机械化的规则全部由 `tools/guardrails/` 执行，报错自带「为什么禁止 + 正确写法」；不要在这里复述可自动检查的规则。

## 只能靠人判断的底线
1. **控制面，不代工**：只做原生 ACP 编排；绝不代理文件读写/命令执行，绝不阉割目标 Agent。守卫被绕过时修守卫，不放宽底线。
2. **真实环境**：Agent `cwd` 必须是真实项目或 Git Worktree，完整继承用户 HOME/APPDATA 与原生配置；跨 CLI 共享 Skill 只用文件系统原生链接。
3. **保守默认**：未知权限策略、非法布尔、破坏性操作缺省一律 fail-closed 或只做预检；任何静默降级为 auto_allow/真合并都算缺陷。
4. **验收分档**：Fake ACP 单测 / 零推理 probe / 真实模型推理是三档证据，报告必须分开写；没实测就写「未实测」。
5. **用户机器边界**：未经明确许可不改 `~/.dsh/profiles/desktop/`、不触发付费模型调用、不提交凭据/会话记录/bench 产物。

## 本机环境事实（代码无法自证，暂须记忆）
- Windows 进程树必须 `taskkill /PID /T /F` 强杀（约 380–450ms 固定开销，可靠性优先）；关闭会话要并行。
- 含空格/中文路径在 PowerShell 中必须双引号；不要经 `cmd.exe` 传参。
- Antigravity 启动需 `AGY_CLI_DISABLE_AUTO_UPDATE=true`；Qoder 的 `session/set_config_option` 会改用户默认模型，探针与无人值守禁止调用。
- 冷启动只在进程首次 `session/new` 时贵；预热只做 spawn→initialize→session/new，绝不 prompt/改配置。

## 结构事实
- 只有 `packages/dsh-plugin-agent-mesh` 是组合根；包分层、子进程白名单、危险默认值、AI 文档预算见 `tools/guardrails/config.mjs`。
- 存量欠债只允许在 `tools/guardrails/baseline.json` 逐条登记（文件+规则+指纹+原因），`budget` 字段锁死总量；新增违规必须修代码，只有维护者能登记欠债，AI 不得自行添加或抬高预算。
- 实测能力边界以 `docs/ADAPTER_MATRIX.md` 为准（区分「文档预期 / Fake 测试 / 真机实测」）。
