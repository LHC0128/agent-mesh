import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AcpConnection, AcpSessionManager, AcpWarmPool, RingBuffer } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeServer = path.join(here, 'fixtures', 'fake-acp-server.mjs');

const fakeSpec = {
  id: 'fake',
  title: 'Fake ACP Agent',
  tier: 'native-acp',
  command: process.execPath,
  args: [fakeServer],
};

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

async function waitUntilGone(pid, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return true;
    await delay(50);
  }
  return false;
}

test('closeAll and drain interrupt hanging handshakes without waiting for the RPC timeout', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-handshake-'));
  const manager = new AcpSessionManager();
  const pool = new AcpWarmPool();
  const spec = (name) => ({
    ...fakeSpec,
    env: {
      FAKE_ACP_HANG_INITIALIZE: '1',
      FAKE_ACP_METHOD_LOG: path.join(dir, `${name}.log`),
      FAKE_ACP_PID_FILE: path.join(dir, `${name}.pid`),
    },
  });
  try {
    const cold = manager.spawn(spec('cold'), { cwd: here });
    const warm = pool.warm({ spec: spec('warm'), cwd: here });
    const outcomes = Promise.allSettled([cold, warm]);
    const pids = await Promise.all(['cold', 'warm'].map(async (name) => {
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const methods = await fs.readFile(path.join(dir, `${name}.log`), 'utf8').catch((error) => {
          if (error.code === 'ENOENT') return '';
          throw error;
        });
        if (methods.includes('initialize')) return Number(await fs.readFile(path.join(dir, `${name}.pid`), 'utf8'));
        await delay(25);
      }
      assert.fail(`${name} never started initializing`);
    }));
    assert.ok(pids.every(isAlive));
    await Promise.all([manager.closeAll(), pool.drain()]);
    assert.ok(pids.every((pid) => !isAlive(pid)));
    const [spawned, warmed] = await outcomes;
    assert.equal(spawned.status, 'rejected');
    assert.equal(warmed.status, 'rejected');
    assert.equal(warmed.reason.code, 'ABORTED');
    assert.equal(pool.stats().counters.destroyedByReason.drain, 1);
    assert.deepEqual(manager.list(), []);
    assert.equal((await manager.spawn(fakeSpec, { cwd: here })).status, 'idle');
  } finally {
    await Promise.all([manager.closeAll(), pool.drain()]);
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('RingBuffer keeps the newest entries in order and rejects a bad capacity', () => {
  const ring = new RingBuffer(3);
  assert.equal(ring.length, 0);
  ring.push('a');
  ring.push('b');
  assert.deepEqual(ring.toArray(), ['a', 'b']);
  ring.push('c');
  ring.push('d');
  assert.equal(ring.length, 3);
  assert.deepEqual(ring.toArray(), ['b', 'c', 'd']);
  ring.clear();
  assert.deepEqual(ring.toArray(), []);
  assert.throws(() => new RingBuffer(0), RangeError);
  assert.throws(() => new RingBuffer(1.5), RangeError);
});

test('closed sessions leave the live list but stay queryable, and the archive is bounded', async () => {
  const manager = new AcpSessionManager({ maxArchivedSessions: 1 });

  try {
    const first = await manager.spawn(fakeSpec, { cwd: here, permissionPolicy: 'auto_allow' });
    const second = await manager.spawn(fakeSpec, { cwd: here, permissionPolicy: 'auto_allow' });
    assert.equal(manager.list().length, 2);

    await manager.close(first.id);
    assert.deepEqual(
      manager.list().map((session) => session.id),
      [second.id],
    );
    assert.equal(manager.get(first.id)?.status, 'closed');
    await assert.rejects(() => manager.send(first.id, 'after-close'), /closed/i);

    await manager.close(second.id);
    assert.equal(manager.list().length, 0);
    assert.equal(manager.list({ includeClosed: true }).length, 1);
    assert.equal(manager.get(second.id)?.status, 'closed');
    assert.equal(manager.get(first.id), undefined, 'the oldest closed session must be evicted');

    await manager.close(second.id);
    await manager.close('unknown-session');
    await manager.closeAll();
  } finally {
    await manager.closeAll();
  }
});

test('recentEvents is a bounded ring that keeps the newest events in order', async () => {
  const manager = new AcpSessionManager({ maxRecentEvents: 3 });

  try {
    const session = await manager.spawn(fakeSpec, { cwd: here, permissionPolicy: 'auto_allow' });
    await manager.send(session.id, 'ring-one');
    await manager.send(session.id, 'ring-two');

    const recent = manager.get(session.id)?.recentEvents ?? [];
    assert.equal(recent.length, 3);
    assert.deepEqual(
      recent.map((event) => event.type),
      ['tool_call', 'tool_update', 'text_delta'],
    );
    assert.equal(recent[2].text, 'echo:ring-two');
  } finally {
    await manager.closeAll();
  }
});

test('promptTurn only returns events when the caller opts in', async () => {
  const conn = AcpConnection.connect(fakeSpec, { cwd: here, permissionPolicy: 'auto_allow' });
  try {
    await conn.initialize();
    const session = await conn.newSession(here, []);

    const withoutEvents = await conn.promptTurn(session.sessionId, 'no-events');
    assert.equal(withoutEvents.text, 'echo:no-events');
    assert.equal(withoutEvents.events, undefined);
    assert.equal('events' in withoutEvents, false);

    const withEvents = await conn.promptTurn(session.sessionId, 'with-events', {
      collectEvents: true,
    });
    assert.ok(Array.isArray(withEvents.events));
    assert.ok(withEvents.events.some((event) => event.type === 'text_delta'));
  } finally {
    await conn.close();
  }
});

test('closing a managed session kills the agent process tree', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-close-'));
  const pidFile = path.join(dir, 'server.pid');
  const childPidFile = path.join(dir, 'child.pid');
  const manager = new AcpSessionManager();

  try {
    const session = await manager.spawn(
      {
        ...fakeSpec,
        env: { FAKE_ACP_PID_FILE: pidFile, FAKE_ACP_CHILD_PID_FILE: childPidFile },
      },
      { cwd: here, permissionPolicy: 'auto_allow' },
    );
    const serverPid = Number((await fs.readFile(pidFile, 'utf8')).trim());
    const childPid = Number((await fs.readFile(childPidFile, 'utf8')).trim());
    assert.ok(isAlive(serverPid));
    assert.ok(isAlive(childPid));

    await manager.close(session.id);

    assert.equal(await waitUntilGone(serverPid), true, 'agent process must be gone');
    if (process.platform === 'win32') {
      assert.equal(await waitUntilGone(childPid), true, 'descendants must be killed too');
    }
  } finally {
    await manager.closeAll();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
