# 接入新 Agent 与工作台约定

> 只保留代码/测试无法表达的部分。新增适配器前先读 `packages/adapters/src/agents/index.ts` 与 `packages/adapters/tests/adapter-conformance.test.mjs`。

## 1. 接入一家新 Agent
1. 在 `packages/adapters/src/agents/<id>.ts` 用注册表声明：发现路径、无阉割启动参数、原生 Skill 目录、CLI quirks。启动参数与环境红线由 launch-guard + 护栏扫描强制，不要在文档里另立一份。
2. 只读探针 `pnpm probe <id>`：只做 initialize + session/new + close；禁止 prompt 与 set_config_option。方法序列由测试断言。
3. 实测结果写进 `docs/ADAPTER_MATRIX.md` 的实测列，未测就写「待实测」。

## 2. 工作台 UI 判断性约定（其余由 client-invariants / web-panel 测试锁定）
- 破坏性操作（结束会话、合并）不占头部主位，放在切换器或次级菜单。
- 右侧并排只在点击时打开，不自动弹栏。
- 用量条只显示真实上报数据；未上报时显示「用量未上报」+ 本地轮数，绝不编造数字。
- 能力明确为 false 时直接拒绝；能力未知时照发，让 Agent 自己的报错展示，不静默丢弃。

## 3. 本机数据文件（`~/.dsh/agent-mesh/`）
- `config.json`：全局设置与适配器档案；`bindings.json`：会话绑定与恢复所需的最近消息；`capabilities.json`：探测快照。
- 这些文件可安全删除（回落默认值并重建）；不写入凭据。
