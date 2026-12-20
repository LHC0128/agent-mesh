import assert from 'node:assert/strict';
import test from 'node:test';
import { SwarmIdle } from '../dist/swarm-idle.js';
import { MemberTable } from '../dist/swarm-member-phase.js';

function runtime(id) {
  const sessionId = `session-${id}`;
  const member = { state: 'waiting', pendingWakeSeq: 0, deliveredSeq: 0, sessionId };
  const members = new MemberTable();
  members.bindSession('lead', sessionId);
  return {
    id, coordinatorSessionId: sessionId, members,
    store: { readSwarmRecord: () => ({ status: 'active' }), listMembers: () => [member] },
    turns: new Set(),
  };
}

// Every kind of pending host work, as [mark busy, settle] on one member record.
const pendingWork = {
  working: [m => m.claim(), m => m.release()],
  turns: null,
  scheduled: [m => m.arm({ timer: { unref() {} }, due: 0, scheduledAt: 0 }), m => m.disarm()],
  coldStart: [m => { m.coldStart = Promise.resolve(); }, m => { m.coldStart = null; }],
  starting: [m => m.beginStart(), m => m.endStart()],
  pausing: [m => m.beginPause(), m => m.endPause()],
  hostWait: [m => m.addHostWait('busy'), m => m.endTurnTracking()],
  unblockingWait: [m => { m.unblockingWait = true; }, m => { m.unblockingWait = false; }],
  subagentBalance: [m => m.recordSubagentSpawn('busy', 'pending'), m => m.clearSubagentTracking()],
  handoff: [m => { m.handoff = 'next'; }, m => { m.handoff = null; }],
};

function setup(t, hibernate) {
  const calls = [], failures = [], approvals = [], timers = new Set();
  t.mock.method(globalThis, 'setTimeout', (fire, ms) => {
    const handle = { fire() { timers.delete(handle); fire(); }, ms, unref() { this.detached = true; } };
    timers.add(handle);
    return handle;
  });
  t.mock.method(globalThis, 'clearTimeout', handle => timers.delete(handle));
  const rt = runtime('a');
  const host = {
    isDisposed: () => false, runtimes: new Map([[rt.id, rt]]),
    service: {
      listPendingApprovals: () => approvals,
      getSession: () => ({ phase: 'ready' }),
      reportCleanupFailure: (scope, error) => failures.push([scope, error.message]),
    },
  };
  const policy = new SwarmIdle(host, hibernate ?? (async id => calls.push(id)));
  return { policy, host, rt, calls, approvals, timers, failures };
}

test('each idle runtime owns one unrefed 30 minute deadline; only its own activity resets it', t => {
  const { policy, host, calls, timers } = setup(t);
  host.runtimes.set('b', runtime('b'));
  policy.reconcile();
  const [a, b] = timers;
  assert.equal(a.ms, 1_800_000);
  assert.equal(a.detached, true);
  policy.onSwarm({ type: 'swarm_inbox' });
  policy.onMesh({ type: 'session_status', sessionId: 'unrelated' });
  policy.reconcile();
  assert.deepEqual([...timers], [a, b]);
  policy.onSwarm({ type: 'swarm_board_posted', swarmId: 'a' });
  assert.equal(timers.has(a), false);
  assert.equal(timers.has(b), true);
  assert.equal(timers.size, 2);
  a.fire(); // A cancelled callback already in the event queue must be harmless.
  b.fire();
  b.fire();
  assert.deepEqual(calls, ['b']);
  policy.dispose();
  policy.reconcile();
  assert.equal(timers.size, 0);
});

test('work, scheduling, approvals and cold starts prevent sleep until settled', t => {
  const { policy, rt, timers, host, approvals, calls } = setup(t);
  for (const [key, work] of Object.entries(pendingWork)) {
    policy.reconcile();
    assert.equal(timers.size, 1, key);
    const member = rt.members.ensure('busy');
    if (work) work[0](member);
    else rt.turns.add(Promise.resolve());
    policy.reconcile();
    assert.equal(timers.size, 0, key);
    if (work) work[1](member);
    else rt.turns.clear();
  }
  const [member] = rt.store.listMembers();
  for (const state of ['working', 'queued', 'spawning', 'proposed']) {
    member.state = state;
    policy.reconcile();
    assert.equal(timers.size, 0, state);
  }
  member.state = 'waiting';
  policy.reconcile();
  const approval = { sessionId: rt.coordinatorSessionId };
  approvals.push(approval);
  policy.onMesh({ type: 'approval_requested', approval });
  assert.equal(timers.size, 0);
  approvals.pop();
  policy.onMesh({ type: 'approval_resolved', sessionId: approval.sessionId });
  assert.equal(timers.size, 1);
  host.service.getSession = () => ({ phase: 'running' });
  policy.onMesh({ type: 'session_status', sessionId: approval.sessionId });
  assert.equal(timers.size, 0);
  assert.deepEqual(calls, []);
});

test('a mounted swarm without any session is never put to sleep: it holds no process', t => {
  const { policy, rt, timers } = setup(t);
  rt.coordinatorSessionId = '';
  rt.members.unbindSession('lead');
  rt.store.listMembers()[0].sessionId = null;
  policy.reconcile();
  assert.equal(timers.size, 0);
});

test('expiry rechecks pending work, detached runtimes and closing before hibernating', t => {
  const { policy, host, rt, calls, timers } = setup(t);
  policy.reconcile();
  rt.members.ensure('lead').coldStart = Promise.resolve();
  [...timers][0].fire();
  rt.members.ensure('lead').coldStart = null;
  policy.reconcile();
  host.runtimes.set('a', runtime('a'));
  [...timers][0].fire();
  policy.reconcile();
  host.runtimes.get('a').closing = true;
  [...timers][0].fire();
  assert.deepEqual(calls, []);
  assert.equal(timers.size, 0);
});

test('failed hibernation reports a diagnostic and does not retry in a loop', async t => {
  const { policy, timers, failures } = setup(t, async () => { throw new Error('disk full'); });
  policy.reconcile();
  [...timers][0].fire();
  await Promise.resolve();
  assert.deepEqual(failures, [['swarm-idle-hibernate:a', 'disk full']]);
  assert.equal(timers.size, 0);
});

test('auto-hibernation defers while a member has live background child processes and resumes once they exit', async t => {
  const { policy, host, rt, calls, timers } = setup(t);
  let bgRunning = true;
  host.service.listBackgroundProcesses = async (ids) => {
    const out = {};
    for (const id of ids) {
      out[id] = bgRunning && id === rt.coordinatorSessionId
        ? [{ pid: 99999, parentPid: 1000, name: 'pytest.exe', commandLine: 'pytest -q' }]
        : [];
    }
    return out;
  };
  policy.reconcile();
  assert.equal(timers.size, 1);
  [...timers][0].fire();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, [], 'must not hibernate while background child process is alive');
  assert.equal(timers.size, 1, 'must arm a re-check timer while deferred');
  assert.equal([...timers][0].ms, 60_000);

  bgRunning = false;
  [...timers][0].fire();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, ['a'], 'must hibernate once background processes exit');
  assert.equal(timers.size, 0);
});
