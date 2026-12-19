import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  AcpConnection,
  AcpSessionManager,
  normalizeSessionUpdate,
  probeAcpAgent,
} from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeServer = path.join(here, 'fixtures', 'fake-acp-server.mjs');

const fakeSpec = {
  id: 'fake',
  title: 'Fake ACP Agent',
  tier: 'native-acp',
  command: process.execPath,
  args: [fakeServer],
};

test('probeAcpAgent completes read-only handshake and collects async commands', async () => {
  const report = await probeAcpAgent(fakeSpec, { commandWaitMs: 500 });
  assert.equal(report.ok, true);
  assert.equal(report.agentInfo?.name, 'fake-acp-agent');
  assert.equal(report.modes?.currentModeId, 'default');
  assert.equal(report.availableCommands?.length, 2);
  assert.equal(report.availableCommands?.[0]?.name, 'help');
});

test('AcpConnection streams prompt text and enforces permission policy', async () => {
  const chunks = [];
  const conn = AcpConnection.connect(fakeSpec, {
    cwd: here,
    permissionPolicy: 'auto_allow',
    onSessionUpdate(notification) {
      if (notification.update.sessionUpdate === 'agent_message_chunk') {
        if (notification.update.content.type === 'text') {
          chunks.push(notification.update.content.text);
        }
      }
    },
  });

  try {
    await conn.initialize();
    const session = await conn.newSession(here, []);
    const res1 = await conn.prompt(session.sessionId, 'hello-acp');
    assert.equal(res1.stopReason, 'end_turn');
    assert.ok(chunks.includes('echo:hello-acp'));

    const res2 = await conn.prompt(session.sessionId, 'NEED_PERMISSION_WRITE');
    assert.equal(res2.stopReason, 'end_turn');
    assert.ok(chunks.includes('permission:allow_once'));
  } finally {
    await conn.close();
  }
});

test('AcpConnection read_only policy rejects edit permissions', async () => {
  const chunks = [];
  const conn = AcpConnection.connect(fakeSpec, {
    cwd: here,
    permissionPolicy: 'read_only',
    onSessionUpdate(notification) {
      if (
        notification.update.sessionUpdate === 'agent_message_chunk' &&
        notification.update.content.type === 'text'
      ) {
        chunks.push(notification.update.content.text);
      }
    },
  });

  try {
    await conn.initialize();
    const session = await conn.newSession(here, []);
    await conn.prompt(session.sessionId, 'NEED_PERMISSION_WRITE');
    assert.ok(chunks.includes('permission:reject_once'));
  } finally {
    await conn.close();
  }
});

test('normalizeSessionUpdate normalizes all supported ACP sessionUpdate variants', () => {
  assert.deepEqual(
    normalizeSessionUpdate({
      sessionId: 's1',
      update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'hmm' } },
    }),
    { type: 'thought_delta', sessionId: 's1', text: 'hmm' },
  );

  assert.deepEqual(
    normalizeSessionUpdate({
      sessionId: 's1',
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hi' } },
    }),
    { type: 'text_delta', sessionId: 's1', text: 'hi' },
  );

  assert.deepEqual(
    normalizeSessionUpdate({
      sessionId: 's1',
      update: {
        sessionUpdate: 'tool_call',
        toolCallId: 'tc-1',
        title: 'Read file',
        kind: 'read',
        status: 'pending',
      },
    }),
    {
      type: 'tool_call',
      sessionId: 's1',
      toolCallId: 'tc-1',
      title: 'Read file',
      kind: 'read',
      status: 'pending',
    },
  );

  assert.deepEqual(
    normalizeSessionUpdate({
      sessionId: 's1',
      update: {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'tc-1',
        title: 'Read file done',
        status: 'completed',
      },
    }),
    {
      type: 'tool_update',
      sessionId: 's1',
      toolCallId: 'tc-1',
      title: 'Read file done',
      status: 'completed',
    },
  );

  assert.deepEqual(
    normalizeSessionUpdate({
      sessionId: 's1',
      update: { sessionUpdate: 'current_mode_update', currentModeId: 'plan' },
    }),
    { type: 'mode_change', sessionId: 's1', currentModeId: 'plan' },
  );

  assert.deepEqual(
    normalizeSessionUpdate({
      sessionId: 's1',
      update: {
        sessionUpdate: 'available_commands_update',
        availableCommands: [{ name: 'help', description: 'Help' }],
      },
    }),
    {
      type: 'commands_update',
      sessionId: 's1',
      commands: [{ name: 'help', description: 'Help' }],
    },
  );

  assert.equal(
    normalizeSessionUpdate({
      sessionId: 's1',
      update: { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'ignored' } },
    }),
    undefined,
  );
});

test('AcpConnection promptTurn collects thoughts, text, toolCalls, and permission events', async () => {
  const observed = [];
  const conn = AcpConnection.connect(fakeSpec, {
    cwd: here,
    permissionPolicy: 'auto_allow',
  });

  try {
    await conn.initialize();
    const session = await conn.newSession(here, []);
    const result = await conn.promptTurn(session.sessionId, 'NEED_PERMISSION_WRITE', {
      collectEvents: true,
      onEvent: (event) => observed.push(event),
    });

    assert.equal(result.stopReason, 'end_turn');
    assert.equal(result.thoughts, 'planning write');
    assert.equal(result.text, 'permission:allow_once');
    assert.deepEqual(result.toolCalls, [
      {
        toolCallId: 'call-write-1',
        title: 'Write test.txt',
        kind: 'edit',
        status: 'completed',
      },
    ]);
    assert.deepEqual(observed, result.events);
    assert.ok(result.events.some((e) => e.type === 'permission_requested' && e.toolCallId === 'call-write-1'));
    assert.ok(result.events.some((e) => e.type === 'permission_decided' && e.outcome === 'allow_once'));
    // optionIds are agent-specific; the decided event also names the ACP kind of the chosen option.
    assert.ok(result.events.some((e) => e.type === 'permission_decided' && e.optionKind === 'allow_once'));
  } finally {
    await conn.close();
  }
});

test('AcpConnection loadSession throws explicit error when capability is unsupported', async () => {
  const conn = AcpConnection.connect(
    {
      ...fakeSpec,
      env: { FAKE_ACP_DISABLE_LOAD_SESSION: '1' },
    },
    { cwd: here, permissionPolicy: 'deny_all' },
  );

  try {
    const init = await conn.initialize();
    assert.equal(init.agentCapabilities?.loadSession, false);
    await assert.rejects(
      () => conn.loadSession('fake-sess-1', here, []),
      /does not support session\/load/i,
    );
  } finally {
    await conn.close();
  }
});

test('AcpSessionManager supports multi-turn, setMode, setConfigOption, loadSession resume, and close', async () => {
  const manager = new AcpSessionManager();

  try {
    const session = await manager.spawn(fakeSpec, {
      cwd: here,
      permissionPolicy: 'auto_allow',
      metadata: { source: 'unit-test' },
    });

    assert.equal(session.adapterId, 'fake');
    assert.equal(session.status, 'idle');
    assert.equal(session.modes?.currentModeId, 'default');
    assert.equal(session.configOptions?.[0]?.currentValue, 'medium');
    assert.deepEqual(session.metadata, { source: 'unit-test' });

    const turn1 = await manager.send(session.id, 'turn-one');
    assert.equal(turn1.stopReason, 'end_turn');
    assert.equal(turn1.text, 'echo:turn-one');
    assert.equal(turn1.thoughts, 'thought:turn-one');

    const turn2 = await manager.send(session.id, 'turn-two');
    assert.equal(turn2.stopReason, 'end_turn');
    assert.equal(turn2.text, 'echo:turn-two');

    await manager.setMode(session.id, 'plan');
    const afterMode = manager.get(session.id);
    assert.equal(afterMode?.modes?.currentModeId, 'plan');

    const turn3 = await manager.send(session.id, 'SHOW_MODE');
    assert.equal(turn3.text, '[mode:plan]echo:SHOW_MODE');

    const cfgRes = await manager.setConfigOption(session.id, 'thought_level', 'high');
    assert.equal(cfgRes.configOptions[0]?.currentValue, 'high');
    assert.equal(manager.get(session.id)?.configOptions?.[0]?.currentValue, 'high');

    await manager.setModel(session.id, 'fake-model-b');
    assert.equal(manager.get(session.id)?.models?.currentModelId, 'fake-model-b');

    const resumed = await manager.spawn(fakeSpec, {
      cwd: here,
      permissionPolicy: 'auto_allow',
      resumeSessionId: session.acpSessionId,
    });
    assert.equal(resumed.acpSessionId, session.acpSessionId);
    assert.ok(
      resumed.recentEvents.some(
        (e) => e.type === 'text_delta' && e.text === `loaded:${session.acpSessionId}`,
      ),
    );

    const resumedTurn = await manager.send(resumed.id, 'after-resume');
    assert.equal(resumedTurn.text, 'echo:after-resume');

    await manager.close(session.id);
    assert.equal(manager.get(session.id)?.status, 'closed');
    await assert.rejects(() => manager.send(session.id, 'after-close'), /closed/i);

    await manager.close(resumed.id);
    assert.equal(manager.get(resumed.id)?.status, 'closed');
  } finally {
    await manager.closeAll();
  }
});

test('AcpSessionManager resume-or-load reattaches via session/resume without replaying history', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'acp-resume-'));
  const manager = new AcpSessionManager();
  const stages = [];
  try {
    const logFile = path.join(dir, 'methods.log');
    const resumed = await manager.spawn(
      { ...fakeSpec, env: { FAKE_ACP_ENABLE_RESUME: '1', FAKE_ACP_METHOD_LOG: logFile } },
      {
        cwd: here,
        permissionPolicy: 'auto_allow',
        resumeSessionId: 'persisted-thread-1',
        resumeStrategy: 'resume-or-load',
        onStartupStage: (stage) => stages.push(stage),
      },
    );
    assert.equal(resumed.acpSessionId, 'persisted-thread-1');
    assert.deepEqual(stages, ['connect', 'initialize', 'session/resume']);
    assert.ok(!resumed.recentEvents.some((e) => e.type === 'text_delta'), 'resume must not replay history');
    const methods = (await fs.readFile(logFile, 'utf8')).trim().split('\n');
    assert.ok(methods.includes('session/resume'));
    assert.ok(!methods.includes('session/load') && !methods.includes('session/new'));
    const turn = await manager.send(resumed.id, 'after-reattach');
    assert.equal(turn.text, 'echo:after-reattach');

    // Without the resume capability the same strategy falls back to session/load.
    const loaded = await manager.spawn(fakeSpec, {
      cwd: here,
      permissionPolicy: 'auto_allow',
      resumeSessionId: 'persisted-thread-2',
      resumeStrategy: 'resume-or-load',
    });
    assert.equal(loaded.acpSessionId, 'persisted-thread-2');
    assert.ok(loaded.recentEvents.some((e) => e.type === 'text_delta' && e.text === 'loaded:persisted-thread-2'));

    // The default strategy keeps session/load even when resume is advertised (fork relies on it).
    const forkLike = await manager.spawn(
      { ...fakeSpec, env: { FAKE_ACP_ENABLE_RESUME: '1' } },
      { cwd: here, permissionPolicy: 'auto_allow', resumeSessionId: 'persisted-thread-3' },
    );
    assert.ok(forkLike.recentEvents.some((e) => e.type === 'text_delta' && e.text === 'loaded:persisted-thread-3'));
  } finally {
    await manager.closeAll();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('AcpSessionManager supports AbortSignal cancellation and rejects concurrent sends on same session', async () => {
  const manager = new AcpSessionManager({ maxRecentEvents: 5 });

  try {
    const session = await manager.spawn(fakeSpec, {
      cwd: here,
      permissionPolicy: 'auto_allow',
    });

    const ac = new AbortController();
    const slowPromise = manager.send(session.id, 'SLOW_CANCEL', {
      signal: ac.signal,
      onEvent(event) {
        if (event.type === 'thought_delta' && event.text === 'working...') {
          ac.abort();
        }
      },
    });

    assert.equal(manager.get(session.id)?.status, 'running');
    await assert.rejects(() => manager.send(session.id, 'concurrent'), /busy/i);

    const cancelled = await slowPromise;
    assert.equal(cancelled.stopReason, 'cancelled');
    assert.equal(manager.get(session.id)?.status, 'idle');

    // Ring buffer stays bounded at maxRecentEvents (5)
    await manager.send(session.id, 'fill-ring-1');
    await manager.send(session.id, 'fill-ring-2');
    assert.ok((manager.get(session.id)?.recentEvents.length ?? 0) <= 5);
  } finally {
    await manager.closeAll();
  }
});

test('AcpSessionManager runs concurrent independent sessions and closeAll cleans up all', async () => {
  const manager = new AcpSessionManager();

  try {
    const [s1, s2] = await Promise.all([
      manager.spawn(fakeSpec, { cwd: here, permissionPolicy: 'auto_allow' }),
      manager.spawn(fakeSpec, { cwd: here, permissionPolicy: 'read_only' }),
    ]);

    assert.notEqual(s1.id, s2.id);
    assert.equal(manager.list({ includeClosed: false }).length, 2);

    const [r1, r2] = await Promise.all([
      manager.send(s1.id, 'NEED_PERMISSION_WRITE'),
      manager.send(s2.id, 'NEED_PERMISSION_WRITE'),
    ]);

    assert.equal(r1.text, 'permission:allow_once');
    assert.equal(r2.text, 'permission:reject_once');

    await manager.closeAll();
    assert.equal(manager.list({ includeClosed: false }).length, 0);
    assert.equal(manager.get(s1.id)?.status, 'closed');
    assert.equal(manager.get(s2.id)?.status, 'closed');
  } finally {
    await manager.closeAll();
  }
});

test('AcpConnection ask_user without custom handler cancels permission and AcpSessionManager emits live events', async () => {
  const conn = AcpConnection.connect(fakeSpec, {
    cwd: here,
    permissionPolicy: 'ask_user',
  });
  const chunks = [];
  conn.onSessionUpdate((notification) => {
    if (
      notification.update.sessionUpdate === 'agent_message_chunk' &&
      notification.update.content.type === 'text'
    ) {
      chunks.push(notification.update.content.text);
    }
  });
  try {
    await conn.initialize();
    const s = await conn.newSession(here, []);
    await conn.prompt(s.sessionId, 'NEED_PERMISSION_WRITE');
    assert.ok(chunks.includes('permission:cancelled'));
  } finally {
    await conn.close();
  }

  const manager = new AcpSessionManager();
  const observed = [];
  const unsub = manager.onEvent((ev) => observed.push(ev));
  try {
    const s = await manager.spawn(fakeSpec, { cwd: here, permissionPolicy: 'auto_allow' });
    await manager.send(s.id, 'live-event-check');
    await manager.close(s.id);

    assert.ok(observed.some((e) => e.type === 'session_spawned' && e.session.id === s.id));
    assert.ok(observed.some((e) => e.type === 'session_status' && e.sessionId === s.id && e.status === 'running'));
    assert.ok(observed.some((e) => e.type === 'session_status' && e.sessionId === s.id && e.status === 'idle'));
    assert.ok(
      observed.some(
        (e) => e.type === 'turn_event' && e.sessionId === s.id && e.event.type === 'text_delta',
      ),
    );
    assert.ok(observed.some((e) => e.type === 'session_closed' && e.sessionId === s.id));
  } finally {
    unsub();
    await manager.closeAll();
  }
});
