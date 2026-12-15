import assert from 'node:assert/strict';
import test from 'node:test';
import { SwarmError } from '@agent-mesh/swarm';
import { MemberRuntime, MemberTable, nextMemberPhase } from '../dist/swarm-member-phase.js';

const PHASES = ['idle', 'scheduled', 'working', 'starting', 'pausing', 'draining'];
const EVENTS = ['arm', 'fire', 'disarm', 'claim', 'release', 'beginStart', 'endStart', 'beginPause', 'endPause'];

// Written independently of the source table: every pair not listed here must be refused.
const LEGAL = {
  idle: { arm: 'scheduled', claim: 'working', beginStart: 'starting', beginPause: 'pausing' },
  scheduled: { arm: 'scheduled', fire: 'idle', disarm: 'idle', beginStart: 'starting', beginPause: 'pausing' },
  working: { release: 'idle', beginPause: 'draining' },
  starting: { endStart: 'idle' },
  pausing: { endPause: 'idle' },
  draining: { release: 'pausing', endPause: 'working' },
};

test('member phase table: every (phase, event) pair is either the documented move or a STATE_CONFLICT', () => {
  for (const from of PHASES) {
    for (const event of EVENTS) {
      const expected = LEGAL[from][event];
      if (expected) {
        assert.equal(nextMemberPhase(from, event), expected, `${from} --${event}->`);
      } else {
        assert.throws(
          () => nextMemberPhase(from, event),
          (error) => error instanceof SwarmError && error.code === 'STATE_CONFLICT' &&
            error.message.includes(event) && error.message.includes(from),
          `${from} --${event}-> must be refused`,
        );
      }
    }
  }
});

const timer = () => ({ unref() {} });

// Drives a fresh record into each phase through the public methods only.
const REACH = {
  idle: () => {},
  scheduled: (m) => m.arm({ timer: timer(), due: 1, scheduledAt: 0 }),
  working: (m) => m.claim(),
  starting: (m) => m.beginStart(),
  pausing: (m) => m.beginPause(),
  draining: (m) => { m.claim(); m.beginPause(); },
};

const METHOD = {
  arm: (m) => m.arm({ timer: timer(), due: 0, scheduledAt: 0 }),
  fire: (m) => m.fire(),
  claim: (m) => m.claim(),
  release: (m) => m.release(),
  beginStart: (m) => m.beginStart(),
  endStart: (m) => m.endStart(),
  beginPause: (m) => m.beginPause(),
  endPause: (m) => m.endPause(),
};

test('member runtime methods follow the same table and leave the phase untouched when refused', (t) => {
  t.mock.method(globalThis, 'clearTimeout', () => {});
  for (const from of PHASES) {
    for (const [event, call] of Object.entries(METHOD)) {
      const member = new MemberRuntime();
      REACH[from](member);
      assert.equal(member.phase, from);
      const expected = LEGAL[from][event];
      if (expected) {
        call(member);
        assert.equal(member.phase, expected, `${from} --${event}->`);
      } else {
        assert.throws(() => call(member), SwarmError, `${from} --${event}-> must be refused`);
        assert.equal(member.phase, from, `${from} survives a refused ${event}`);
      }
    }
  }
});

test('disarm is a no-op outside scheduled; starting and pausing cancel a pending wake', (t) => {
  const cleared = [];
  t.mock.method(globalThis, 'clearTimeout', (handle) => cleared.push(handle));
  for (const from of PHASES.filter((phase) => phase !== 'scheduled')) {
    const member = new MemberRuntime();
    REACH[from](member);
    assert.equal(member.disarm(), false, from);
    assert.equal(member.phase, from);
  }
  for (const begin of ['beginStart', 'beginPause']) {
    const member = new MemberRuntime();
    const handle = timer();
    member.arm({ timer: handle, due: 5, scheduledAt: 1 });
    member[begin]();
    assert.equal(member.wake, null, begin);
    assert.ok(cleared.includes(handle), `${begin} clears the timer`);
  }
  const member = new MemberRuntime();
  const first = timer();
  const second = timer();
  member.arm({ timer: first, due: 9, scheduledAt: 1 });
  member.arm({ timer: second, due: 3, scheduledAt: 1 });
  assert.ok(cleared.includes(first), 're-arming replaces the earlier timer');
  assert.equal(member.wake.timer, second);
  assert.equal(member.disarm(), true);
  assert.equal(member.phase, 'idle');
  assert.ok(cleared.includes(second));
});

test('derived flags: a turn is in flight while working or draining, frozen while pausing or draining', () => {
  const expect = {
    idle: [false, false], scheduled: [false, false], working: [true, false],
    starting: [false, false], pausing: [false, true], draining: [true, true],
  };
  for (const phase of PHASES) {
    const member = new MemberRuntime();
    REACH[phase](member);
    assert.deepEqual([member.inTurn, member.isPausing], expect[phase], phase);
    assert.equal(member.hasPendingWork, phase !== 'idle', phase);
  }
});

test('host wait tracking: blocked only without an active native subagent, cleared per turn', () => {
  const member = new MemberRuntime();
  member.addHostWait('wait-1');
  assert.equal(member.isBlockedInHostWait(), true);
  member.recordSubagentSpawn('spawn-1', 'in_progress');
  member.recordSubagentSpawn('spawn-1', 'in_progress');
  assert.equal(member.isBlockedInHostWait(), false);
  member.endTurnTracking();
  assert.equal(member.isBlockedInHostWait(), false, 'cleared waits never block');
  member.addHostWait('wait-2');
  assert.equal(member.isBlockedInHostWait(), false, 'the spawned subagent is still owed one wait');
  member.consumeSubagentWait();
  assert.equal(member.isBlockedInHostWait(), true);
  member.recordSubagentSpawn('spawn-2', 'failed');
  assert.equal(member.isBlockedInHostWait(), true, 'a failed spawn is never counted');
  assert.equal(member.deleteHostWait('wait-2'), true);
  assert.equal(member.hasPendingWork, false);
});

test('member table: lazy records, ordered session bindings and runtime-wide views', (t) => {
  t.mock.method(globalThis, 'clearTimeout', () => {});
  const table = new MemberTable();
  assert.equal(table.peek('a'), undefined);
  assert.equal(table.phaseOf('a'), 'idle');
  assert.equal(table.ensure('a'), table.ensure('a'));
  table.bindSession('b', 's-b');
  table.bindSession('a', 's-a');
  table.bindSession('b', 's-b2');
  assert.deepEqual([...table.sessions], [['b', 's-b2'], ['a', 's-a']]);
  assert.equal(table.hasSession('s-a'), true);
  assert.equal(table.unbindSession('a'), 's-a');
  assert.equal(table.unbindSession('a'), undefined);
  table.ensure('a').recovered = true;
  table.ensure('c').worktreeHealth = { state: 'missing', message: 'gone' };
  assert.deepEqual(table.recoveredNames(), ['a']);
  assert.equal(table.anyRecovered(), true);
  assert.deepEqual(table.worktreeHealthView(), { c: { state: 'missing', message: 'gone' } });
  table.ensure('a').arm({ timer: timer(), due: 1, scheduledAt: 0 });
  table.ensure('c').claim();
  assert.equal(table.count('scheduled', 'working'), 2);
  assert.equal(table.hasPendingWork(), true);
  assert.equal(table.disarmAll(), 1);
  assert.equal(table.phaseOf('a'), 'idle');
  table.ensure('c').release();
  assert.equal(table.hasPendingWork(), false);
});
