# Agent 互联（Agent Mesh）工程准则

## 1. 仓库定位与边界
- 本仓库开发用于 **DeepSeek Harness（DSH）** 的多 Agent 原生互联插件套件，核心协议为 **ACP v1（Agent Client Protocol）**，面向本机已安装的官方 CLI（优先 **DSH + Qoder + Antigravity**）。
- 所有修改只在本目录（`D:\Code\Agent 互联`）进行；不要去修改历史参考仓库，也不要在未授权情况下修改用户全局 `~/.dsh/profiles/desktop/` 配置。

## 2. 7 条不可逾越的架构红线
1. **绝不代理编码工具**：不实现文件读写/命令执行代工层，100% 使用各 CLI 原生工具。
2. **绝不阉割目标 Agent 能力**：不传递 `--tools ""`，不在 Worktree 中禁用 `Edit`/`Write`/`Bash`。
3. **绝不伪造环境与 `cwd`**：Agent 进程 `cwd` 必须是真实项目或 Worktree 根目录；完整继承用户真实 `HOME`/`USERPROFILE`/`APPDATA`/`LOCALAPPDATA` 与原生配置（`--strict-mcp-config`、`--include-default-customizations=false` 均禁止）。
4. **绝不强迫中心化导入 Skill/MCP**：Skill 与 MCP 配置由各 CLI 原生发现。
5. **绝不使用磁盘信箱轮询或独立 ESBuild 打包外壳**：直接通过 stdio JSON-RPC 管道通信。
6. **绝不伪造成功或静默降级**：未通过的能力必须在启动/协商阶段明确报错或降级标注，进程清理必须杀净子进程树。
7. **绝不把实机验证混同于静态声明**：`docs/ADAPTER_MATRIX.md` 严格区分「文档/源码预期」与「本机实机实测结果」。

## 3. 包职责划分
- `packages/acp-core`：纯协议与进程管理层（`@agentclientprotocol/sdk` 封装、stdio 子进程生命周期、树清理、能力协商、权限处理器、只读探针）。不依赖任何特定厂商逻辑。
- `packages/adapters`：各官方 CLI 的本机路径发现、合法启动参数预设（如 `AGY_CLI_DISABLE_AUTO_UPDATE=true`）及 `pnpm probe` 诊断命令。
- `packages/dsh-plugin-agent-mesh`：DSH Cordis 插件入口（挂载服务、工具与未来的 UI/Subagent 桥接）。

## 4. 验证命令
- 安装依赖：`pnpm install`
- 全量构建：`pnpm build`
- 类型检查：`pnpm typecheck`
- 单元测试：`pnpm test`
- 只读实机握手探针：`pnpm probe dsh` / `pnpm probe qoder` / `pnpm probe antigravity`
  - **注意**：`probe` 仅做 `initialize` + `session/new` + `session/close`，严禁调用 `session/prompt` 或 `session/set_config_option`。
