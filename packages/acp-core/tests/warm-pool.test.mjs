import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AcpSessionManager, AcpWarmPool, AcpWarmPoolError } from '../dist/index.js';
import { waitFor } from '../../../tools/test-support/wait.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeServer = path.join(here, 'fixtures', 'fake-acp-server.mjs');

const fakeSpec = {
  id: 'fake',
  title: 'Fake ACP Agent',
  tier: 'native-acp',
  command: process.execPath,
  args: [fakeServer],
};

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

function waitUntilGone(pid) {
  return waitFor(() => !isAlive(pid), { timeoutMs: 8000, label: `process ${pid} to exit` });
}

async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-pool-'));
}

async function readMethods(logFile) {
  const raw = await fs.readFile(logFile, 'utf8');
  return raw.split('\n').filter(Boolean);
}

test('warm only issues initialize and session/new, never prompt or model/config writes', async () => {
  const dir = await tempDir();
  const logFile = path.join(dir, 'methods.log');
  const pool = new AcpWarmPool({ sweepIntervalMs: 0 });
  try {
    const entry = await pool.warm({
      spec: { ...fakeSpec, env: { FAKE_ACP_METHOD_LOG: logFile } },
      cwd: here,
    });
    assert.equal(entry.state, 'idle');
    assert.deepEqual((await readMethods(logFile)).sort(), ['initialize', 'session/new']);
    assert.equal(pool.stats().idle, 1);
  } finally {
    await pool.drain();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('acquire hands the warm entry to AcpSessionManager without respawning or re-initializing', async () => {
  const dir = await tempDir();
  const logFile = path.join(dir, 'methods.log');
  const spec = { ...fakeSpec, env: { FAKE_ACP_METHOD_LOG: logFile } };
  const pool = new AcpWarmPool({ sweepIntervalMs: 0 });
  const manager = new AcpSessionManager();

  try {
    const warmed = await pool.warm({ spec, cwd: here });
    const acquired = pool.acquire({ spec, cwd: here });
    assert.equal(acquired, warmed);
    assert.equal(acquired.state, 'acquired');

    const session = await manager.spawn(spec, {
      cwd: here,
      permissionPolicy: 'auto_allow',
      prewarmed: acquired,
    });
    assert.equal(session.acpSessionId, warmed.session.sessionId);
    assert.equal(session.agentInfo?.name, 'fake-acp-agent');
    assert.equal(session.status, 'idle');

    const turn = await manager.send(session.id, 'hello-pool');
    assert.equal(turn.text, 'echo:hello-pool');

    const methods = await readMethods(logFile);
    assert.equal(methods.filter((m) => m === 'initialize').length, 1);
    assert.equal(methods.filter((m) => m === 'session/new').length, 1);
    assert.equal(methods.filter((m) => m === 'session/prompt').length, 1);

    const stats = pool.stats();
    assert.equal(stats.counters.warmed, 1);
    assert.equal(stats.counters.hits, 1);
    assert.equal(stats.counters.handedOff, 1);
    assert.equal(stats.idle, 0);
    assert.equal(stats.acquired, 0);
    assert.equal(warmed.state, 'handed_off');
  } finally {
    await manager.closeAll();
    await pool.drain();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('a warm entry takes the permission policy of whoever adopts it, without a new process', async () => {
  const pool = new AcpWarmPool({ sweepIntervalMs: 0, permissionPolicy: 'deny_all' });
  const manager = new AcpSessionManager();

  try {
    await pool.warm({ spec: fakeSpec, cwd: here });
    const allowEntry = pool.acquire({ spec: fakeSpec, cwd: here });
    assert.equal(allowEntry.connection.getPermissionPolicy(), 'deny_all');
    const allowSession = await manager.spawn(fakeSpec, {
      cwd: here,
      permissionPolicy: 'auto_allow',
      prewarmed: allowEntry,
    });
    assert.equal(allowEntry.connection.getPermissionPolicy(), 'auto_allow');
    const allowTurn = await manager.send(allowSession.id, 'NEED_PERMISSION_WRITE');
    assert.equal(allowTurn.text, 'permission:allow_once');

    await pool.warm({ spec: fakeSpec, cwd: here });
    const readOnlyEntry = pool.acquire({ spec: fakeSpec, cwd: here });
    const readOnlySession = await manager.spawn(fakeSpec, {
      cwd: here,
      permissionPolicy: 'read_only',
      prewarmed: readOnlyEntry,
    });
    const readOnlyTurn = await manager.send(readOnlySession.id, 'NEED_PERMISSION_WRITE');
    assert.equal(readOnlyTurn.text, 'permission:reject_once');

    await pool.warm({ spec: fakeSpec, cwd: here });
    const handlerEntry = pool.acquire({ spec: fakeSpec, cwd: here });
    const handlerSession = await manager.spawn(fakeSpec, {
      cwd: here,
      permissionPolicy: 'ask_user',
      onPermissionRequest: async () => ({
        outcome: { outcome: 'selected', optionId: 'allow_once' },
      }),
      prewarmed: handlerEntry,
    });
    const handlerTurn = await manager.send(handlerSession.id, 'NEED_PERMISSION_WRITE');
    assert.equal(handlerTurn.text, 'permission:allow_once');

    assert.equal(pool.stats().counters.handedOff, 3);
  } finally {
    await manager.closeAll();
    await pool.drain();
  }
});

test('notifications that arrive while warming are handed over to the adopting session', async () => {
  const pool = new AcpWarmPool({ sweepIntervalMs: 0 });
  const manager = new AcpSessionManager();

  try {
    const warmed = await pool.warm({ spec: fakeSpec, cwd: here });
    await waitFor(() => warmed.bufferedUpdates > 0, { label: 'the available_commands notification to be buffered' });
    const entry = pool.acquire({ spec: fakeSpec, cwd: here });
    const session = await manager.spawn(fakeSpec, { cwd: here, prewarmed: entry });
    assert.equal(session.availableCommands?.length, 2);
    assert.deepEqual(
      session.availableCommands?.map((command) => command.name),
      ['help', 'review'],
    );
  } finally {
    await manager.closeAll();
    await pool.drain();
  }
});

test('per-adapter and total caps reject extra warms and free up after destroyIdle', async () => {
  const pool = new AcpWarmPool({ maxPerAdapter: 1, maxTotal: 2, sweepIntervalMs: 0 });
  const totalPool = new AcpWarmPool({ maxPerAdapter: 5, maxTotal: 1, sweepIntervalMs: 0 });

  try {
    await pool.warm({ spec: fakeSpec, cwd: here });
    await assert.rejects(
      () => pool.warm({ spec: fakeSpec, cwd: here }),
      (error) => error instanceof AcpWarmPoolError && error.code === 'POOL_FULL',
    );
    assert.equal(pool.stats().idle, 1);
    assert.equal(await pool.destroyIdle({ adapterId: 'fake' }), 1);
    assert.equal(pool.stats().idle, 0);
    await pool.warm({ spec: fakeSpec, cwd: here });
    assert.equal(pool.stats().idle, 1);

    await totalPool.warm({ spec: fakeSpec, cwd: here });
    await assert.rejects(
      () => totalPool.warm({ spec: { ...fakeSpec, id: 'fake-2' }, cwd: here }),
      (error) => error instanceof AcpWarmPoolError && error.code === 'POOL_FULL',
    );
  } finally {
    await pool.drain();
    await totalPool.drain();
  }
});

test('idle entries past the timeout are recycled by sweep() and by the background timer', async () => {
  const manual = new AcpWarmPool({ idleTimeoutMs: 20, sweepIntervalMs: 0 });
  const timed = new AcpWarmPool({ idleTimeoutMs: 10, sweepIntervalMs: 20 });

  try {
    const entry = await manual.warm({ spec: fakeSpec, cwd: here });
    // sweep() reads the clock, so poll it: the first call past the 20 ms idle timeout recycles the entry.
    assert.equal(await waitFor(() => manual.sweep(), { label: 'the idle timeout to elapse' }), 1);
    await manual.drain();
    assert.equal(manual.stats().idle, 0);
    assert.equal(manual.stats().counters.destroyedByReason.idle_timeout, 1);
    assert.equal(entry.state, 'destroyed');
    await entry.connection.exited;

    await timed.warm({ spec: fakeSpec, cwd: here });
    await waitFor(() => timed.stats().idle === 0, { timeoutMs: 5000, label: 'the background sweep to recycle the idle entry' });
    assert.equal(timed.stats().counters.destroyedByReason.idle_timeout, 1);
  } finally {
    await manual.drain();
    await timed.drain();
  }
});

test('destroying a warm entry kills its whole process tree, not just stdin', async () => {
  const dir = await tempDir();
  const pidFile = path.join(dir, 'server.pid');
  const childPidFile = path.join(dir, 'child.pid');
  const pool = new AcpWarmPool({ sweepIntervalMs: 0 });

  try {
    const entry = await pool.warm({
      spec: {
        ...fakeSpec,
        env: { FAKE_ACP_PID_FILE: pidFile, FAKE_ACP_CHILD_PID_FILE: childPidFile },
      },
      cwd: here,
    });
    const serverPid = Number((await fs.readFile(pidFile, 'utf8')).trim());
    const childPid = Number((await fs.readFile(childPidFile, 'utf8')).trim());
    assert.ok(isAlive(serverPid));
    assert.ok(isAlive(childPid));

    await pool.destroy(entry);

    assert.equal(await waitUntilGone(serverPid), true, 'warm agent process must be gone');
    if (process.platform === 'win32') {
      assert.equal(
        await waitUntilGone(childPid),
        true,
        'descendants of a destroyed warm entry must be killed too',
      );
    }
    assert.equal(pool.stats().counters.destroyedByReason.manual, 1);
  } finally {
    await pool.drain();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('a failed warm throws, leaves nothing in the pool and terminates the process', async () => {
  const dir = await tempDir();
  const pidFile = path.join(dir, 'server.pid');
  const pool = new AcpWarmPool({ sweepIntervalMs: 0 });
  const events = [];
  const unsub = pool.onEvent((event) => events.push(event));

  try {
    await assert.rejects(
      () =>
        pool.warm({
          spec: {
            ...fakeSpec,
            env: { FAKE_ACP_FAIL_INITIALIZE: '1', FAKE_ACP_PID_FILE: pidFile },
          },
          cwd: here,
        }),
      (error) =>
        error instanceof AcpWarmPoolError &&
        error.code === 'WARM_FAILED' &&
        /fake initialize failure/.test(error.message),
    );
    const stats = pool.stats();
    assert.equal(stats.idle, 0);
    assert.equal(stats.warming, 0);
    assert.equal(stats.counters.warmFailed, 1);
    assert.equal(stats.counters.destroyedByReason.warm_failed, 1);
    assert.ok(events.some((event) => event.type === 'warm_failed'));

    const serverPid = Number((await fs.readFile(pidFile, 'utf8')).trim());
    assert.equal(await waitUntilGone(serverPid), true, 'a failed warm must not leak its process');
  } finally {
    unsub();
    await pool.drain();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('a warm that never answers times out loudly instead of degrading silently', async () => {
  const pool = new AcpWarmPool({ sweepIntervalMs: 0, requestTimeoutMs: 300 });

  try {
    await assert.rejects(
      () =>
        pool.warm({
          spec: { ...fakeSpec, env: { FAKE_ACP_HANG_INITIALIZE: '1' } },
          cwd: here,
        }),
      (error) =>
        error instanceof AcpWarmPoolError &&
        error.code === 'WARM_FAILED' &&
        /timed out/.test(error.message),
    );
    assert.equal(pool.stats().idle, 0);
    assert.equal(pool.stats().counters.warmFailed, 1);
  } finally {
    await pool.drain();
  }
});

test('acquire misses explicitly and release only accepts pool-owned entries', async () => {
  const otherCwd = await tempDir();
  const pool = new AcpWarmPool({ sweepIntervalMs: 0 });
  const manager = new AcpSessionManager();

  try {
    assert.equal(pool.acquire({ spec: fakeSpec, cwd: here }), undefined);
    assert.equal(pool.stats().counters.misses, 1);

    const entry = await pool.warm({ spec: fakeSpec, cwd: here });
    assert.equal(pool.acquire({ spec: fakeSpec, cwd: otherCwd }), undefined);
    assert.equal(pool.acquire({ spec: { ...fakeSpec, args: [...fakeSpec.args, '--x'] }, cwd: here }), undefined);
    assert.equal(pool.stats().counters.misses, 3);
    assert.equal(pool.stats().idle, 1);

    const acquired = pool.acquire({ spec: fakeSpec, cwd: here });
    assert.equal(acquired, entry);
    pool.release(acquired);
    assert.equal(entry.state, 'idle');
    assert.equal(pool.stats().counters.released, 1);
    assert.equal(pool.acquire({ spec: fakeSpec, cwd: here }), entry);

    await manager.spawn(fakeSpec, { cwd: here, prewarmed: entry });
    assert.throws(
      () => pool.release(entry),
      (error) => error instanceof AcpWarmPoolError && error.code === 'INVALID_STATE',
    );
    await assert.rejects(
      () => pool.destroy(entry),
      (error) => error instanceof AcpWarmPoolError && error.code === 'INVALID_STATE',
    );
  } finally {
    await manager.closeAll();
    await pool.drain();
    await fs.rm(otherCwd, { recursive: true, force: true });
  }
});

test('spawn rejects a prewarmed entry that does not match and leaves it pool-owned', async () => {
  const otherCwd = await tempDir();
  const pool = new AcpWarmPool({ sweepIntervalMs: 0 });
  const manager = new AcpSessionManager();

  try {
    await pool.warm({ spec: fakeSpec, cwd: here });
    const entry = pool.acquire({ spec: fakeSpec, cwd: here });

    await assert.rejects(
      () => manager.spawn(fakeSpec, { cwd: otherCwd, prewarmed: entry }),
      /Prewarmed entry was warmed for/,
    );
    await assert.rejects(
      () => manager.spawn(fakeSpec, { cwd: here, prewarmed: entry, resumeSessionId: 'fake-sess-1' }),
      /cannot be resumed/,
    );
    await assert.rejects(
      () => manager.spawn({ ...fakeSpec, id: 'other' }, { cwd: here, prewarmed: entry }),
      /belongs to adapter/,
    );

    assert.equal(entry.state, 'acquired');
    pool.release(entry);
    assert.equal(entry.state, 'idle');
  } finally {
    await manager.closeAll();
    await pool.drain();
    await fs.rm(otherCwd, { recursive: true, force: true });
  }
});

test('the pool refuses a fake cwd and launch specs that would cripple the agent', async () => {
  const pool = new AcpWarmPool({ sweepIntervalMs: 0 });

  try {
    await assert.rejects(
      () => pool.warm({ spec: fakeSpec, cwd: path.join(here, 'does-not-exist') }),
      (error) => error instanceof AcpWarmPoolError && error.code === 'INVALID_CWD',
    );
    await assert.rejects(
      () => pool.warm({ spec: fakeSpec, cwd: fakeServer }),
      (error) => error instanceof AcpWarmPoolError && error.code === 'INVALID_CWD',
    );
    await assert.rejects(
      () => pool.warm({ spec: { ...fakeSpec, args: [...fakeSpec.args, '--tools', ''] }, cwd: here }),
      (error) => error instanceof AcpWarmPoolError && error.code === 'INVALID_STATE',
    );
    await assert.rejects(
      () =>
        pool.warm({
          spec: { ...fakeSpec, args: [...fakeSpec.args, '--strict-mcp-config'] },
          cwd: here,
        }),
      (error) => error instanceof AcpWarmPoolError && error.code === 'INVALID_STATE',
    );
    assert.equal(pool.stats().counters.warmed, 0);
  } finally {
    await pool.drain();
  }
});

test('a drained pool refuses further warms and acquires', async () => {
  const pool = new AcpWarmPool({ sweepIntervalMs: 0 });
  await pool.warm({ spec: fakeSpec, cwd: here });
  await pool.drain();

  assert.equal(pool.stats().idle, 0);
  assert.equal(pool.stats().drained, true);
  await assert.rejects(
    () => pool.warm({ spec: fakeSpec, cwd: here }),
    (error) => error instanceof AcpWarmPoolError && error.code === 'DRAINED',
  );
  assert.throws(
    () => pool.acquire({ spec: fakeSpec, cwd: here }),
    (error) => error instanceof AcpWarmPoolError && error.code === 'DRAINED',
  );
});
