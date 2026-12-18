/**
 * 回归测试：desktop 流程的每个结论都要能从事实直接推出。
 *
 * 最重要的一条来自 2026-12-13 的真实故障：进程 12:22 启动，skill-sync 等依赖包 22:08 重建，
 * 插件页「关闭再启用」报 "does not provide an export named 'upsertCatalogSkills'"。
 * 旧脚本把这种情况也建议成热重载；这里锁住「依赖包超前 → 必须完全重启」。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { decideDesktopState } from '../lib/desktop-status.mjs';

const at = (time) => Date.parse('2026-12-13T' + time + '+08:00');
const STARTED = at('12:22:28');
const BUILT = at('22:08:53');

const baseInput = () => ({
  install: { status: 'ok', profileDir: 'C:/Users/test/.dsh/profiles/desktop', dependencyCount: 12 },
  build: { stale: [], uiStale: false },
  load: { status: 'ok' },
  startedMs: STARTED,
  hostPackages: [
    { name: 'acp-core', builtMs: at('22:08:40') },
    { name: 'skill-sync', builtMs: at('22:08:45') },
    { name: 'dsh-plugin-agent-mesh', builtMs: BUILT },
  ],
  uiBuiltMs: at('22:08:54'),
  target: 'desktop',
});

test('依赖包比进程新：结论必须是完全重启，不能再建议热重载', () => {
  const state = decideDesktopState(baseInput());
  assert.equal(state.verdict, 'restart');
  assert.equal(state.ok, true);
  const steps = state.steps.join('\n');
  assert.match(steps, /完全退出 DeepSeek Harness/);
  assert.ok(
    !state.steps.some((step) => step.includes('在插件页') && step.includes('关闭再启用')),
    '重启分支不得把插件页热重载列为下一步',
  );
  assert.doesNotMatch(steps, /关掉再打开/);
  assert.match(state.reasons.join('\n'), /skill-sync/);
  assert.deepEqual(state.ahead.dependencies.sort(), ['acp-core', 'skill-sync']);
});

test('只有插件自身更新：可以热重载', () => {
  const input = baseInput();
  input.hostPackages = [
    { name: 'acp-core', builtMs: at('11:00:00') },
    { name: 'skill-sync', builtMs: at('11:00:00') },
    { name: 'dsh-plugin-agent-mesh', builtMs: BUILT },
  ];
  input.uiBuiltMs = at('11:00:00');
  const state = decideDesktopState(input);
  assert.equal(state.verdict, 'toggle');
  assert.match(state.steps.join('\n'), /关闭再启用/);
  assert.doesNotMatch(state.steps.join('\n'), /完全退出/);
});

test('产物都不比进程新：已加载，无需动作', () => {
  const input = baseInput();
  input.hostPackages = [
    { name: 'acp-core', builtMs: at('11:00:00') },
    { name: 'dsh-plugin-agent-mesh', builtMs: at('11:00:00') },
  ];
  input.uiBuiltMs = at('11:00:00');
  const state = decideDesktopState(input);
  assert.equal(state.verdict, 'ready');
  assert.deepEqual(state.steps, []);
});

test('只有前端产物更新：刷新页面即可', () => {
  const input = baseInput();
  input.hostPackages = [{ name: 'dsh-plugin-agent-mesh', builtMs: at('11:00:00') }];
  input.uiBuiltMs = BUILT;
  const state = decideDesktopState(input);
  assert.equal(state.verdict, 'refresh');
  assert.match(state.steps.join('\n'), /刷新页面/);
});

test('profile 缺安装：优先修安装，并给出显式 --dir 命令', () => {
  const input = baseInput();
  input.install = {
    status: 'missing',
    profileDir: 'C:/Users/test/.dsh/profiles/desktop',
    missing: ['dsh-plugin-agent-mesh'],
    bundleDeclared: false,
  };
  const state = decideDesktopState(input);
  assert.equal(state.verdict, 'fix-install');
  assert.equal(state.ok, false);
  assert.match(state.steps.join('\n'), /dsh:profile-install --dir/);
  assert.match(state.reasons.join('\n'), /dsh-plugin-agent-mesh/);
});

test('profile 按改名前的包名登记：给出 remove 旧名、再 add 当前插件目录的命令', () => {
  const input = baseInput();
  input.target = 'web';
  input.install = {
    status: 'missing',
    profileDir: 'C:/Users/test/.dsh/profiles/web',
    missing: [],
    bundleDeclared: false,
    legacyName: true,
    pluginDir: 'D:/work/agent-mesh/packages/dsh-plugin-agent-mesh',
  };
  const state = decideDesktopState(input);
  assert.equal(state.verdict, 'fix-install');
  assert.equal(state.ok, false);
  const steps = state.steps.join('\n');
  assert.match(steps, /dsh plugin --profile web remove @agent-mesh\/dsh-plugin-agent-mesh/);
  assert.match(steps, /dsh plugin --profile web add "link:D:\/work\/agent-mesh\/packages\/dsh-plugin-agent-mesh"/);
  assert.doesNotMatch(steps, /dsh:profile-install/);
});

test('源码比产物新：先构建，不能拿旧产物判断运行态', () => {
  const input = baseInput();
  input.build = { stale: ['swarm', 'dsh-plugin-agent-mesh'], uiStale: true };
  const state = decideDesktopState(input);
  assert.equal(state.verdict, 'fix-build');
  assert.equal(state.ok, false);
  assert.match(state.steps.join('\n'), /pnpm run build/);
  assert.match(state.steps.join('\n'), /build:ui/);
});

test('磁盘加载失败：明确这是构建/导出问题，重启无用', () => {
  const input = baseInput();
  input.load = {
    status: 'failed',
    detail: "SyntaxError: The requested module '@agent-mesh/skill-sync' does not provide an export named 'upsertCatalogSkills'",
  };
  const state = decideDesktopState(input);
  assert.equal(state.verdict, 'fix-load');
  assert.equal(state.ok, false);
  assert.match(state.reasons.join('\n'), /upsertCatalogSkills/);
  assert.match(state.steps.join('\n'), /重启宿主不会让无法 import 的 dist 变好/);
});

test('读不到进程启动时间：不猜，标记 unknown', () => {
  const input = baseInput();
  input.startedMs = null;
  const state = decideDesktopState(input);
  assert.equal(state.verdict, 'unknown');
  assert.equal(state.ok, true);
});

test('安装态跳过时结论里保留未核对说明', () => {
  const input = baseInput();
  input.install = { status: 'skipped', detail: 'DSH_PROFILE_DIR is not set' };
  input.hostPackages = [{ name: 'dsh-plugin-agent-mesh', builtMs: at('11:00:00') }];
  input.uiBuiltMs = at('11:00:00');
  const state = decideDesktopState(input);
  assert.equal(state.verdict, 'ready');
  assert.match(state.reasons.join('\n'), /安装态未核对/);
});

test('profile 的 link 指向其他工作树时必须报错，避免误以为桌面版已加载当前构建', () => {
  const input = baseInput();
  input.install = {
    status: 'ok',
    profileDir: 'C:/Users/test/.dsh/profiles/desktop',
    dependencyCount: 12,
    linkMismatch: {
      actual: 'D:/Code/Agent 互联/packages/dsh-plugin-agent-mesh',
      expected: 'D:/Code/Agent 互联/.tmp/wt-feature/packages/dsh-plugin-agent-mesh',
    },
  };
  const state = decideDesktopState(input);
  assert.equal(state.verdict, 'link-mismatch');
  assert.equal(state.ok, false);
  assert.match(state.reasons.join('\n'), /wt-feature/);
  assert.match(state.steps.join('\n'), /合并回主工作树/);
});

test('dsh web 目标：重启步骤给出 PID 与原命令，复验命令是 pnpm web --check', () => {
  const input = baseInput();
  input.target = 'web';
  input.host = { pid: 44080, restartCommand: 'dsh web --host 127.0.0.1 --port 3080 --no-open' };
  const state = decideDesktopState(input);
  assert.equal(state.verdict, 'restart');
  const steps = state.steps.join('\n');
  assert.match(steps, /Ctrl\+C/);
  assert.match(steps, /taskkill \/PID 44080 \/T \/F/);
  assert.match(steps, /用原命令重启：dsh web --host 127\.0\.0\.1 --port 3080 --no-open/);
  assert.match(steps, /刷新页面加载新的客户端产物。\n重启后运行 pnpm web --check 复验。$/);
  assert.doesNotMatch(steps, /DeepSeek Harness|托盘/);
});

test('缺省目标是 dsh web', () => {
  const input = baseInput();
  delete input.target;
  input.startedMs = null;
  const state = decideDesktopState(input);
  assert.match(state.reasons.join('\n'), /dsh web/);
  assert.match(state.steps.join('\n'), /pnpm web --check/);
});
