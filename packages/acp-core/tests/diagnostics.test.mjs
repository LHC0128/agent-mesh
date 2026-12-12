import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AcpConnection, AcpSessionManager, AcpWarmPool, probeAcpAgent } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeServer = path.join(here, 'fixtures', 'fake-acp-server.mjs');

const fakeSpec = {
  id: 'fake-diag',
  title: 'Fake ACP Agent',
  tier: 'native-acp',
  command: process.execPath,
  args: [fakeServer],
};

function recorder() {
  const events = [];
  return { events, onDiagnostic: (event) => events.push(event) };
}

function byScope(events, scope) {
  return events.filter((event) => event.scope === scope);
}

function errorText(diagnostic) {
  const error = diagnostic.error;
  return String(error && typeof error === 'object' && 'message' in error ? error.message : error);
}

test('AcpConnection reports a throwing turn listener and keeps the protocol moving', async () => {
  const { events, onDiagnostic } = recorder();
  const conn = AcpConnection.connect(fakeSpec, {
    cwd: here,
    permissionPolicy: 'auto_allow',
    onDiagnostic,
  });

  try {
    await conn.initialize();
    const session = await conn.newSession(here, []);
    const unsub = conn.onTurnEvent(() => {
      throw new Error('turn listener boom');
    });

    const result = await conn.promptTurn(session.sessionId, 'diag-observer');
    unsub();

    assert.equal(result.text, 'echo:diag-observer', 'observer errors must not abort the turn');
    assert.deepEqual(
      result.toolCalls.map((toolCall) => toolCall.toolCallId),
      ['call-echo-1'],
    );

    const diagnostics = byScope(events, 'connection.turn-listener');
    assert.ok(diagnostics.length > 0, 'a throwing listener must produce a scoped diagnostic');
    assert.match(errorText(diagnostics[0]), /turn listener boom/);
    assert.equal(typeof diagnostics[0].timestamp, 'string');
    assert.equal(Number.isNaN(Date.parse(diagnostics[0].timestamp)), false);

    const withObserver = await conn.promptTurn(session.sessionId, 'diag-on-event', {
      onEvent() {
        throw new Error('prompt observer boom');
      },
    });
    assert.equal(withObserver.text, 'echo:diag-on-event');
    const promptDiagnostics = byScope(events, 'connection.prompt-observer');
    assert.ok(promptDiagnostics.length > 0);
    assert.match(errorText(promptDiagnostics[0]), /prompt observer boom/);

    const turn = await conn.promptTurn(session.sessionId, 'after-observer-failure');
    assert.equal(turn.text, 'echo:after-observer-failure', 'the connection must stay usable');
  } finally {
    await conn.close();
  }
});

test('a throwing diagnostic sink cannot affect the turn and is not re-entered', async () => {
  let sinkCalls = 0;
  let observerThrows = 0;
  const conn = AcpConnection.connect(fakeSpec, {
    cwd: here,
    permissionPolicy: 'auto_allow',
    onDiagnostic() {
      sinkCalls += 1;
      throw new Error('sink boom');
    },
  });

  try {
    await conn.initialize();
    const session = await conn.newSession(here, []);
    const unsub = conn.onTurnEvent(() => {
      observerThrows += 1;
      throw new Error('observer boom');
    });

    const result = await conn.promptTurn(session.sessionId, 'diag-sink');
    unsub();

    assert.equal(result.text, 'echo:diag-sink');
    assert.ok(observerThrows > 0);
    assert.equal(
      sinkCalls,
      observerThrows,
      'each failure must be reported exactly once: a throwing sink must not recurse',
    );
  } finally {
    await conn.close();
  }
});

test('AcpConnection turns a failed session/close into a diagnostic without throwing', async () => {
  const { events, onDiagnostic } = recorder();
  const spec = { ...fakeSpec, env: { FAKE_ACP_FAIL_CLOSE_SESSION: '1' } };
  const conn = AcpConnection.connect(spec, {
    cwd: here,
    permissionPolicy: 'auto_allow',
    onDiagnostic,
  });

  try {
    await conn.initialize();
    const session = await conn.newSession(here, []);

    await conn.closeSessionBestEffort(session.sessionId);

    const diagnostics = byScope(events, 'connection.session-close');
    assert.equal(diagnostics.length, 1, 'a failed session/close must be reported once');
    assert.match(errorText(diagnostics[0]), /Internal error|fake close failure/);

    const turn = await conn.promptTurn(session.sessionId, 'after-close-failure');
    assert.equal(turn.text, 'echo:after-close-failure', 'teardown failure must not break the turn');
  } finally {
    await conn.close();
  }

  const silent = AcpConnection.connect(spec, { cwd: here, permissionPolicy: 'deny_all' });
  try {
    await silent.initialize();
    const silentSession = await silent.newSession(here, []);
    await silent.closeSessionBestEffort(silentSession.sessionId);
  } finally {
    await silent.close();
  }
});

test('AcpWarmPool reports observer failures, failed entry teardown, and rejected warms', async () => {
  const { events, onDiagnostic } = recorder();
  const pool = new AcpWarmPool({
    sweepIntervalMs: 0,
    maxPerAdapter: 8,
    maxTotal: 8,
    onDiagnostic,
  });
  const unsub = pool.onEvent(() => {
    throw new Error('pool observer boom');
  });

  try {
    const healthy = await pool.warm({ spec: fakeSpec, cwd: here });
    assert.equal(healthy.state, 'idle', 'a throwing pool observer must not break warming');
    assert.ok(byScope(events, 'pool.event-listener').length > 0);

    const failingTeardown = await pool.warm({
      spec: { ...fakeSpec, env: { FAKE_ACP_FAIL_CLOSE_SESSION: '1' } },
      cwd: here,
    });
    await pool.destroy(failingTeardown);
    assert.equal(failingTeardown.state, 'destroyed');
    assert.ok(
      byScope(events, 'connection.session-close').length > 0,
      'a failed session/close during warm entry teardown must be observable',
    );

    const rejectedWarm = pool.warm({
      spec: { ...fakeSpec, env: { FAKE_ACP_FAIL_INITIALIZE: '1' } },
      cwd: here,
    });
    await assert.rejects(rejectedWarm, /fake initialize failure/);
    assert.equal(
      byScope(events, 'pool.warm-rejected').length,
      1,
      'a rejected warm must be reported instead of swallowed by bookkeeping',
    );
    assert.equal(pool.stats().counters.warmFailed, 1);
  } finally {
    unsub();
    await pool.drain();
  }
});

test('AcpSessionManager reports a throwing lifecycle observer and keeps managing the session', async () => {
  const { events, onDiagnostic } = recorder();
  const manager = new AcpSessionManager({ onDiagnostic });
  const unsub = manager.onEvent(() => {
    throw new Error('manager observer boom');
  });

  try {
    const session = await manager.spawn(fakeSpec, { cwd: here, permissionPolicy: 'auto_allow' });
    assert.equal(session.status, 'idle', 'a throwing manager observer must not abort spawn');

    const turn = await manager.send(session.id, 'diag-manager');
    assert.equal(turn.text, 'echo:diag-manager');

    await manager.close(session.id);
    assert.equal(manager.get(session.id)?.status, 'closed');

    const diagnostics = byScope(events, 'session-manager.event-listener');
    assert.ok(diagnostics.length > 0);
    assert.match(errorText(diagnostics[0]), /manager observer boom/);
  } finally {
    unsub();
    await manager.closeAll();
  }
});

test('probeAcpAgent reports a failed teardown without changing its verdict', async () => {
  const { events, onDiagnostic } = recorder();
  const report = await probeAcpAgent(
    { ...fakeSpec, env: { FAKE_ACP_FAIL_CLOSE_SESSION: '1' } },
    { commandWaitMs: 20, timeoutMs: 10_000, onDiagnostic },
  );

  assert.equal(report.ok, true, 'a teardown failure must not flip the probe verdict');
  const diagnostics = byScope(events, 'connection.session-close');
  assert.equal(diagnostics.length, 1, 'the probe must forward its teardown failure');
  assert.match(errorText(diagnostics[0]), /Internal error|fake close failure/);
});

test('omitting onDiagnostic keeps the previous silent-but-non-throwing behavior', async () => {
  const conn = AcpConnection.connect(fakeSpec, { cwd: here, permissionPolicy: 'auto_allow' });
  try {
    await conn.initialize();
    const session = await conn.newSession(here, []);
    const unsub = conn.onTurnEvent(() => {
      throw new Error('silent observer boom');
    });
    const turn = await conn.promptTurn(session.sessionId, 'no-sink');
    unsub();
    assert.equal(turn.text, 'echo:no-sink');
  } finally {
    await conn.close();
  }

  const silentSpec = { ...fakeSpec, env: { FAKE_ACP_FAIL_CLOSE_SESSION: '1' } };
  const silent = AcpConnection.connect(silentSpec, { cwd: here, permissionPolicy: 'deny_all' });
  try {
    await silent.initialize();
    const session = await silent.newSession(here, []);
    await silent.closeSessionBestEffort(session.sessionId);
  } finally {
    await silent.close();
  }

  const pool = new AcpWarmPool({ sweepIntervalMs: 0 });
  const unsub = pool.onEvent(() => {
    throw new Error('silent pool observer boom');
  });
  try {
    const entry = await pool.warm({ spec: fakeSpec, cwd: here });
    assert.equal(entry.state, 'idle');
  } finally {
    unsub();
    await pool.drain();
  }

  const manager = new AcpSessionManager();
  const unsubManager = manager.onEvent(() => {
    throw new Error('silent manager observer boom');
  });
  try {
    const session = await manager.spawn(fakeSpec, { cwd: here, permissionPolicy: 'auto_allow' });
    assert.equal(session.status, 'idle');
  } finally {
    unsubManager();
    await manager.closeAll();
  }
});
