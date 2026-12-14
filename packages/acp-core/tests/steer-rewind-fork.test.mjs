import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AcpConnection, AcpSessionManager } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeServerPath = path.resolve(here, 'fixtures', 'fake-acp-server.mjs');

function fakeSpec(extraEnv = {}) {
  return {
    id: 'fake',
    title: 'Fake ACP',
    tier: 'native-acp',
    command: process.execPath,
    args: [fakeServerPath],
    env: extraEnv,
  };
}

test('initialize advertises clientCapabilities.session.{notices,cursors} and captures initMeta', async () => {
  const conn = AcpConnection.connect(fakeSpec({ FAKE_ACP_ENABLE_STEERING: '1', FAKE_ACP_ENABLE_FORK: '1' }), {
    cwd: process.cwd(),
    permissionPolicy: 'deny_all',
  });
  try {
    const init = await conn.initialize();
    assert.deepEqual(init._meta, { steering: { supported: true } });
    assert.equal(conn.supportsNativeSteering, true);
    assert.equal(conn.supportsFork, true);
  } finally {
    await conn.close();
  }
});

test('steer() injects mid-turn, returns promptRequired when idle, and fails closed when unsupported', async () => {
  const unsupported = new AcpSessionManager();
  try {
    const s = await unsupported.spawn(fakeSpec(), { cwd: process.cwd(), permissionPolicy: 'deny_all' });
    await assert.rejects(() => unsupported.steer(s.id, 'hi'), /does not support _session\/steering/);
  } finally {
    await unsupported.closeAll();
  }

  const manager = new AcpSessionManager();
  try {
    const session = await manager.spawn(
      fakeSpec({ FAKE_ACP_ENABLE_STEERING: '1' }),
      { cwd: process.cwd(), permissionPolicy: 'deny_all' },
    );
    const idleRes = await manager.steer(session.id, 'idle check', { idleBehavior: 'promptRequired' });
    assert.equal(idleRes.outcome, 'promptRequired');
    assert.equal(idleRes.reason, 'noRunningTurn');

    const turnPromise = manager.send(session.id, 'SLOW_CANCEL');
    await new Promise((resolve) => setTimeout(resolve, 60));
    const injectedRes = await manager.steer(session.id, 'redirect now', { idleBehavior: 'promptRequired' });
    assert.equal(injectedRes.outcome, 'injected');

    await manager.cancel(session.id);
    const turn = await turnPromise;
    assert.equal(turn.stopReason, 'cancelled');
    assert.match(turn.text, /steered:redirect now/);
  } finally {
    await manager.closeAll();
  }
});

test('cursor_update records cursors on ManagedAcpSession and rewindToCursor forks in place', async () => {
  const manager = new AcpSessionManager();
  try {
    const session = await manager.spawn(
      fakeSpec({ FAKE_ACP_ENABLE_FORK: '1', FAKE_ACP_ENABLE_CURSORS: '1' }),
      { cwd: process.cwd(), permissionPolicy: 'deny_all' },
    );
    const firstAcpId = session.acpSessionId;

    await manager.send(session.id, 'first prompt');
    await manager.send(session.id, 'second prompt');

    const beforeRewind = manager.get(session.id);
    assert.ok(beforeRewind?.cursors && beforeRewind.cursors.length === 2, JSON.stringify(beforeRewind?.cursors));
    const [firstCursor, secondCursor] = beforeRewind.cursors;
    assert.equal(firstCursor.cursorId, 'before-msg-1');
    assert.equal(secondCursor.cursorId, 'before-msg-2');

    const rewound = await manager.rewindToCursor(session.id, secondCursor.cursorId);
    assert.notEqual(rewound.acpSessionId, firstAcpId, 'rewind must switch to forked ACP session');
    assert.deepEqual(
      rewound.cursors?.map((c) => c.cursorId),
      ['before-msg-1'],
      'rewind must drop the rewound cursor and keep earlier ones',
    );
  } finally {
    await manager.closeAll();
  }
});
