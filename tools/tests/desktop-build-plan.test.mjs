import test from 'node:test';
import assert from 'node:assert/strict';
import { planDesktopBuild } from '../lib/desktop-build-plan.mjs';

const T0 = 1_700_000_000_000;
const T1 = T0 + 10_000;
const T2 = T0 + 20_000;

function makeWorkspace(overrides = {}) {
  const base = [
    { name: 'acp-core', internalDeps: [], sourceMs: T0, distMs: T1, entryExists: true },
    { name: 'adapters', internalDeps: ['acp-core'], sourceMs: T0, distMs: T1, entryExists: true },
    { name: 'skill-sync', internalDeps: ['adapters'], sourceMs: T0, distMs: T1, entryExists: true },
    { name: 'swarm', internalDeps: [], sourceMs: T0, distMs: T1, entryExists: true },
    { name: 'swarm-mcp', internalDeps: [], sourceMs: T0, distMs: T1, entryExists: true },
    { name: 'worktree-manager', internalDeps: [], sourceMs: T0, distMs: T1, entryExists: true },
    {
      name: 'dsh-plugin-agent-mesh',
      internalDeps: ['acp-core', 'adapters', 'skill-sync', 'swarm', 'swarm-mcp', 'worktree-manager'],
      sourceMs: T0,
      distMs: T1,
      entryExists: true,
    },
  ];
  return base.map((pkg) => ({ ...pkg, ...(overrides[pkg.name] || {}) }));
}

test('全部产物已是最新：跳过 7 个宿主包与 UI 构建', () => {
  const plan = planDesktopBuild({
    packages: makeWorkspace(),
    uiSourceMs: T0,
    uiBuiltMs: T1,
  });
  assert.deepEqual(plan.waves, []);
  assert.deepEqual(plan.hostPackages, []);
  assert.equal(plan.skippedHostPackages.length, 7);
  assert.equal(plan.buildUi, false);
  assert.equal(plan.uiReason, null);
});

test('只改 UI 源码：不重编任何宿主包，避免误改依赖包 dist mtime 触发假重启', () => {
  const plan = planDesktopBuild({
    packages: makeWorkspace(),
    uiSourceMs: T2,
    uiBuiltMs: T1,
  });
  assert.deepEqual(plan.waves, []);
  assert.deepEqual(plan.hostPackages, []);
  assert.equal(plan.buildUi, true);
  assert.equal(plan.uiReason, 'ui-source-newer');
});

test('只改插件包源码：仅编译 dsh-plugin-agent-mesh，保留 6 个依赖包 mtime（可热重载）', () => {
  const plan = planDesktopBuild({
    packages: makeWorkspace({ 'dsh-plugin-agent-mesh': { sourceMs: T2 } }),
    uiSourceMs: T0,
    uiBuiltMs: T1,
  });
  assert.deepEqual(plan.waves, [['dsh-plugin-agent-mesh']]);
  assert.equal(plan.skippedHostPackages.length, 6);
  assert.equal(plan.buildUi, false);
});

test('改单个依赖包 swarm：按拓扑只重编 swarm → dsh-plugin-agent-mesh，其余 5 包不动', () => {
  const plan = planDesktopBuild({
    packages: makeWorkspace({ swarm: { sourceMs: T2 } }),
    uiSourceMs: T0,
    uiBuiltMs: T1,
  });
  assert.deepEqual(plan.waves, [['swarm'], ['dsh-plugin-agent-mesh']]);
  assert.deepEqual(plan.skippedHostPackages, [
    'acp-core',
    'adapters',
    'skill-sync',
    'swarm-mcp',
    'worktree-manager',
  ]);
});

test('多个无依赖关系底层包同时变更：同波次并行，依赖方按层递增', () => {
  const plan = planDesktopBuild({
    packages: makeWorkspace({
      'acp-core': { sourceMs: T2 },
      swarm: { sourceMs: T2 },
    }),
    uiSourceMs: T0,
    uiBuiltMs: T1,
  });
  assert.deepEqual(plan.waves, [
    ['acp-core', 'swarm'],
    ['adapters'],
    ['skill-sync'],
    ['dsh-plugin-agent-mesh'],
  ]);
});

test('跨命令场景：依赖包 dist 已比下游新，即使下游 src 未改也必须重编下游', () => {
  const plan = planDesktopBuild({
    packages: makeWorkspace({ swarm: { sourceMs: T0, distMs: T2 } }),
    uiSourceMs: T0,
    uiBuiltMs: T1,
  });
  assert.deepEqual(plan.waves, [['dsh-plugin-agent-mesh']]);
  assert.deepEqual(plan.reasons['dsh-plugin-agent-mesh'], ['dep-dist-newer:swarm']);
});

test('缺失 dist/index.js 或 client.js 时自动补齐对应产物', () => {
  const plan = planDesktopBuild({
    packages: makeWorkspace({ 'swarm-mcp': { entryExists: false } }),
    uiSourceMs: T0,
    uiBuiltMs: null,
  });
  assert.deepEqual(plan.waves, [['swarm-mcp'], ['dsh-plugin-agent-mesh']]);
  assert.equal(plan.buildUi, true);
  assert.equal(plan.uiReason, 'missing-client');
});

test('hostOnly / uiOnly / force 开关严格遵守边界', () => {
  const hostOnly = planDesktopBuild({
    packages: makeWorkspace({ swarm: { sourceMs: T2 } }),
    uiSourceMs: T2,
    uiBuiltMs: T1,
    hostOnly: true,
  });
  assert.deepEqual(hostOnly.waves, [['swarm'], ['dsh-plugin-agent-mesh']]);
  assert.equal(hostOnly.buildUi, false);

  const uiOnly = planDesktopBuild({
    packages: makeWorkspace({ swarm: { sourceMs: T2 } }),
    uiSourceMs: T2,
    uiBuiltMs: T1,
    uiOnly: true,
  });
  assert.deepEqual(uiOnly.waves, []);
  assert.equal(uiOnly.buildUi, true);

  const forced = planDesktopBuild({
    packages: makeWorkspace(),
    uiSourceMs: T0,
    uiBuiltMs: T1,
    force: true,
  });
  assert.equal(forced.hostPackages.length, 7);
  assert.equal(forced.buildUi, true);
  assert.equal(forced.uiReason, 'force');
});

test('存在循环依赖时显式报错（fail-closed）', () => {
  assert.throws(
    () =>
      planDesktopBuild({
        packages: [
          { name: 'a', internalDeps: ['b'], sourceMs: T2, distMs: T1, entryExists: true },
          { name: 'b', internalDeps: ['a'], sourceMs: T2, distMs: T1, entryExists: true },
        ],
        uiSourceMs: T0,
        uiBuiltMs: T1,
      }),
    /cyclic workspace dependency/,
  );
});
