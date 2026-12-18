/**
 * 回归测试：独立 Mesh Host 持有状态时，`pnpm web --check` 必须看它的代码新旧，而不只看 dsh web。
 *
 * 来自 2026-12-18 的真实故障：Host 10:05 启动，adapters 等包 16:00 重建，dsh web 16:04 重启；
 * 面板仍没有新适配器，旧脚本却报「已加载最新构建」。这里锁住「Host 比产物旧 → 必须重启 Host」。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_STALE_MS, decideMeshHostState } from '../lib/mesh-host-status.mjs';

const at = (time) => Date.parse('2026-12-18T' + time + '+08:00');
const NOW = at('16:10:00');
const packages = [
  { name: 'acp-core', builtMs: at('09:50:00') },
  { name: 'adapters', builtMs: at('16:00:46') },
  { name: 'dsh-plugin-agent-mesh', builtMs: at('16:00:50') },
  { name: 'never-built', builtMs: null },
];
const daemonLock = (startedAt, heartbeatAt = new Date(NOW - 5_000).toISOString()) => ({
  version: 1,
  kind: 'daemon',
  pid: 37900,
  startedAt: new Date(startedAt).toISOString(),
  heartbeatAt,
  apiToken: 'secret-token',
});

test('Host 启动早于产物：判定 stale，只列晚于启动的包，给出 stop/start 步骤，不泄露令牌', () => {
  const state = decideMeshHostState({ lock: daemonLock(at('10:05:40')), nowMs: NOW, hostPackages: packages });
  assert.equal(state.status, 'stale');
  assert.deepEqual(state.ahead, ['adapters', 'dsh-plugin-agent-mesh']);
  const text = [state.line, ...state.reasons, ...state.steps].join('\n');
  assert.match(text, /PID 37900/);
  assert.match(text, /pnpm mesh-host stop/);
  assert.match(text, /pnpm mesh-host start/);
  assert.match(text, /重启 DSH 不会换掉它/);
  assert.doesNotMatch(text, /secret-token/);
});

test('Host 启动晚于全部产物：判定 current，不给步骤', () => {
  const state = decideMeshHostState({ lock: daemonLock(at('16:05:00')), nowMs: NOW, hostPackages: packages });
  assert.equal(state.status, 'current');
  assert.deepEqual(state.steps, []);
  assert.match(state.line, /已加载最新构建/);
});

test('没有锁或由 DSH 内嵌持有：不评判独立 Host', () => {
  for (const lock of [null, { ...daemonLock(at('10:05:40')), kind: 'dsh-embedded' }]) {
    const state = decideMeshHostState({ lock, nowMs: NOW, hostPackages: packages });
    assert.ok(state.status === 'none' || state.status === 'embedded');
    assert.deepEqual(state.reasons, []);
    assert.deepEqual(state.steps, []);
  }
});

test('心跳超时的锁视为已死，不能把已退出的 Host 报成 stale', () => {
  const heartbeat = new Date(NOW - OWNER_STALE_MS - 1).toISOString();
  const state = decideMeshHostState({ lock: daemonLock(at('10:05:40'), heartbeat), nowMs: NOW, hostPackages: packages });
  assert.equal(state.status, 'dead');
  assert.deepEqual(state.steps, []);
});

test('startedAt 不可解析：不猜新旧，提示用 status 确认', () => {
  const lock = { ...daemonLock(at('10:05:40')), startedAt: 'garbage' };
  const state = decideMeshHostState({ lock, nowMs: NOW, hostPackages: packages });
  assert.equal(state.status, 'unknown');
  assert.match(state.steps.join('\n'), /pnpm mesh-host status/);
});
