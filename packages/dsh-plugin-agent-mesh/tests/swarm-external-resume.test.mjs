import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { createHarness, readLog, sleepyWorker, waitForDelivery } from './support/external-harness.mjs';

const MINUTE = 60_000;

/** A clock tests can move: the disconnect grace and the idle limit are minutes long. */
function movableClock() {
  let offset = 0;
  return { now: () => new Date(Date.now() + offset), advance: (ms) => { offset += ms; } };
}

/** The id of a process that has exited, like the bridge of a client that was killed. */
function deadPid() {
  return spawnSync(process.execPath, ['-e', ''], { windowsHide: true }).pid;
}

const post = (member, key, body) =>
  `SWARM_CALL@${member}:swarm_post:${JSON.stringify({ idempotency_key: key, kind: 'result', body, mentions: ['coordinator'] })}`;

async function spawn(client, args) {
  const spawned = await client.call('swarm_spawn', args);
  assert.equal(spawned.isError, false, spawned.text);
  return spawned.json;
}

function worker(name, body, extra = '') {
  return {
    idempotency_key: `spawn-${name}`, name, brief: `First task of ${name}.${extra}\n${post(name, `r-${name}`, body)}`,
    adapter_id: 'worker', permission: 'read_only',
  };
}

const onlySwarmId = (harness) => {
  const details = harness.swarm.listDetails();
  assert.equal(details.length, 1);
  return details[0].swarm.id;
};

async function collect(client) {
  const waited = await client.call('swarm_wait', { timeout_seconds: 10 });
  assert.equal(waited.isError, false, waited.text);
  assert.equal(waited.json.status, 'delivered', waited.text);
  return waited.json.deliveries;
}

async function secondRound(client, member, body) {
  const sent = await client.call('swarm_post', {
    idempotency_key: `second-${member}`, kind: 'directive', body: `Continue.\n${post(member, `r2-${member}`, body)}`, mentions: [member],
  });
  assert.equal(sent.isError, false, sent.text);
  return sent.json;
}

test('after a disconnect the swarm sleeps, and a new client continues the same member conversation', async () => {
  const clock = movableClock();
  const harness = await createHarness({ now: clock.now });
  try {
    const first = await harness.client({ pid: process.pid });
    await spawn(first, worker('w1', 'round-one'));
    assert.deepEqual((await collect(first)).flatMap((d) => d.messages.map((m) => m.body)), ['round-one']);
    const swarmId = onlySwarmId(harness);
    await harness.swarm.idle(swarmId);

    // Within the grace nothing happens; afterwards the processes are released, the swarm is not closed.
    await first.close();
    await harness.swarm.external.sweep();
    assert.equal(harness.swarm.listDetails().length, 1, 'a short disconnect changes nothing');
    clock.advance(3 * MINUTE);
    await harness.swarm.external.sweep();
    assert.equal(harness.swarm.listDetails().length, 0);
    assert.ok((await readLog(harness.logDir)).some((r) => r.type === 'session_close'), 'the idle agent was closed');

    const second = await harness.client({ pid: process.pid });
    assert.notEqual(second.callerId, first.callerId);
    const status = (await second.call('swarm_status')).json;
    assert.equal(status.swarm, null);
    assert.equal(status.resumable.length, 1);
    assert.equal(status.resumable[0].swarmId, swarmId);
    assert.deepEqual(status.resumable[0].members, ['w1 (worker)']);
    assert.equal(status.resumable[0].state, 'sleeping');
    assert.ok(status.resumable[0].title && Date.parse(status.resumable[0].lastActivity));

    const resumed = await second.call('swarm_resume', { swarm_id: swarmId });
    assert.equal(resumed.isError, false, resumed.text);
    assert.equal(resumed.json.uncollected, 1, 'the first client never confirmed the result');
    const again = await collect(second);
    assert.equal(again[0].maybeSeen, true);
    assert.deepEqual(again[0].messages.map((m) => m.body), ['round-one']);

    const before = await readLog(harness.logDir);
    const original = before.find((r) => r.type === 'session_new').sessionId;
    assert.equal(before.filter((r) => r.type === 'session_load').length, 0, 'resuming starts no agent');
    const sent = await secondRound(second, 'w1', 'round-two');
    assert.deepEqual(sent.memberStarts, [{ member: 'w1', context: 'restored' }]);
    assert.deepEqual(await waitForDelivery(second, 'second round'), ['round-two']);

    const log = await readLog(harness.logDir);
    assert.deepEqual(log.filter((r) => r.type === 'session_load').map((r) => r.sessionId), [original]);
    assert.equal(log.filter((r) => r.type === 'session_new').length, 1, 'no second conversation was created');
    assert.equal(log.filter((r) => r.type === 'prompt').at(-1).sessionId, original);
  } finally {
    await harness.dispose();
  }
});

test('a disconnect lets running work finish, and silence alone never drops its result', async () => {
  const clock = movableClock();
  const harness = await createHarness({ now: clock.now });
  try {
    const first = await harness.client({ pid: process.pid });
    await spawn(first, sleepyWorker('w1', 1200));
    const swarmId = onlySwarmId(harness);
    await first.close();
    clock.advance(45 * MINUTE);
    await harness.swarm.external.sweep();
    assert.equal(harness.swarm.listDetails().length, 1, 'the worker is still running');
    await harness.swarm.idle(swarmId);
    await harness.swarm.external.sweep();
    await harness.swarm.external.sweep();
    assert.equal(harness.swarm.listDetails().length, 0, 'asleep once the work is done');

    const second = await harness.client();
    assert.equal((await second.call('swarm_resume', { swarm_id: swarmId })).isError, false);
    assert.deepEqual((await collect(second))[0].messages.map((m) => m.body), ['done-w1']);
    // Confirmed by the next call: it is not delivered a third time.
    assert.equal((await second.call('swarm_wait', { timeout_seconds: 1 })).json.status, 'idle');
  } finally {
    await harness.dispose();
  }
});

test('a connected client that stays quiet finds its sleeping swarm again without naming it', async () => {
  const clock = movableClock();
  const harness = await createHarness({ now: clock.now });
  try {
    const client = await harness.client({ pid: process.pid });
    await spawn(client, worker('w1', 'late-result'));
    const swarmId = onlySwarmId(harness);
    await harness.swarm.idle(swarmId);
    clock.advance(31 * MINUTE);
    await harness.swarm.external.sweep();
    assert.equal(harness.swarm.listDetails().length, 0);
    assert.deepEqual((await collect(client))[0].messages.map((m) => m.body), ['late-result']);
    assert.equal(onlySwarmId(harness), swarmId);
  } finally {
    await harness.dispose();
  }
});

test('results nobody collected survive a host restart, for the same client and for a new one', async () => {
  const one = await createHarness();
  let two = null;
  let three = null;
  try {
    const client = await one.client({ pid: process.pid });
    await spawn(client, worker('w1', 'before-restart'));
    const swarmId = onlySwarmId(one);
    await one.swarm.idle(swarmId);
    await one.dispose({ keep: true });

    two = await createHarness({ root: one.root });
    // The other client's process still lives, so a stranger must not take its place.
    const stranger = await two.client();
    const refused = await stranger.call('swarm_resume', { swarm_id: swarmId });
    assert.equal(refused.isError, true);
    assert.match(refused.text, /coordinator \(test-cli\) is still online/);
    assert.equal((await stranger.call('swarm_status')).json.resumable[0].coordinatorOnline, true);
    // The same bridge process keeps its caller id across the restart and simply goes on.
    const same = await two.client({ callerId: client.callerId, pid: deadPid() });
    assert.deepEqual((await collect(same))[0].messages.map((m) => m.body), ['before-restart']);
    await two.dispose({ keep: true });

    three = await createHarness({ root: one.root });
    const later = await three.client();
    assert.equal((await later.call('swarm_resume', { swarm_id: swarmId })).json.uncollected, 1);
    assert.deepEqual((await collect(later))[0].messages.map((m) => m.body), ['before-restart']);
    const sent = await secondRound(later, 'w1', 'after-restart');
    assert.deepEqual(sent.memberStarts, [{ member: 'w1', context: 'restored' }]);
    assert.deepEqual(await waitForDelivery(later, 'after restart'), ['after-restart']);
  } finally {
    await three?.dispose({ keep: true });
    await two?.dispose({ keep: true });
    await one.dispose();
  }
});

test('a crash between the kernel cursor and the mailbox is rebuilt from the board', async () => {
  const one = await createHarness();
  let two = null;
  try {
    const client = await one.client({ pid: deadPid() });
    await spawn(client, worker('w1', 'crash-window'));
    const swarmId = onlySwarmId(one);
    await one.swarm.idle(swarmId);
    await one.dispose({ keep: true });

    // What a killed host leaves: the coordinator turn was begun (delivered) but never settled, the
    // mailbox was not written yet, and the worker was cut in the middle of its task.
    const file = path.join(one.swarmDir, `${swarmId}.json`);
    const state = JSON.parse(await fs.readFile(file, 'utf8'));
    state.swarm.status = 'active';
    state.swarm.attentionReason = null;
    for (const member of state.members) {
      member.state = 'working';
      member.ackedSeq = 0;
    }
    await fs.writeFile(file, JSON.stringify(state));
    await fs.rm(path.join(one.swarmDir, `${swarmId}.external.json`));

    two = await createHarness({ root: one.root });
    const later = await two.client();
    const resumed = (await later.call('swarm_resume', { swarm_id: swarmId })).json;
    assert.deepEqual(resumed.interrupted, ['w1']);
    const [delivery] = await collect(later);
    assert.equal(delivery.maybeSeen, true);
    assert.deepEqual(delivery.messages.map((m) => m.body), ['crash-window']);
  } finally {
    await two?.dispose({ keep: true });
    await one.dispose();
  }
});

test('a member whose CLI cannot restore its session says so and gets its brief again', async () => {
  process.env.FAKE_SWARM_DISABLE_LOAD_SESSION = '1';
  const clock = movableClock();
  const harness = await createHarness({ now: clock.now });
  try {
    const first = await harness.client({ pid: deadPid() });
    await spawn(first, worker('w1', 'round-one', ' Rename the parser.'));
    const swarmId = onlySwarmId(harness);
    await harness.swarm.idle(swarmId);
    await harness.swarm.hibernate(swarmId);

    const second = await harness.client();
    assert.equal((await second.call('swarm_resume', { swarm_id: swarmId })).isError, false);
    const sent = await secondRound(second, 'w1', 'round-two');
    assert.equal(sent.memberStarts.length, 1);
    assert.equal(sent.memberStarts[0].context, 'new');
    assert.ok(sent.memberStarts[0].detail, 'the reason is part of the answer');

    // The first delivery may be the uncollected round one.
    for (let bodies = []; !bodies.includes('round-two');) bodies = await waitForDelivery(second, 'second round');
    const log = await readLog(harness.logDir);
    assert.equal(log.filter((r) => r.type === 'session_new').length, 2);
    const prompt = log.filter((r) => r.type === 'prompt').at(-1).text;
    assert.match(prompt, /<previous_context>[\s\S]*this context is new[\s\S]*Rename the parser\.[\s\S]*<\/previous_context>/);
  } finally {
    delete process.env.FAKE_SWARM_DISABLE_LOAD_SESSION;
    await harness.dispose();
  }
});

test('a member that cannot start is reported as unavailable instead of keeping the coordinator waiting', async () => {
  const harness = await createHarness();
  try {
    const first = await harness.client({ pid: deadPid() });
    await spawn(first, worker('w1', 'round-one'));
    const swarmId = onlySwarmId(harness);
    await harness.swarm.idle(swarmId);
    await harness.swarm.hibernate(swarmId);
    const second = await harness.client();
    assert.equal((await second.call('swarm_resume', { swarm_id: swarmId })).isError, false);
    await collect(second);
    harness.service.spawnSession = async () => { throw new Error('CLI was uninstalled'); };
    const sent = await second.call('swarm_post', { idempotency_key: 'p2', kind: 'directive', body: 'go on', mentions: ['w1'], wake: 'all' });
    assert.equal(sent.json.memberStarts[0].context, 'unavailable');
    assert.match(sent.json.memberStarts[0].detail, /CLI was uninstalled/);
    const waited = await second.call('swarm_wait', { timeout_seconds: 5 });
    assert.notEqual(waited.json.status, 'timeout', 'the batch does not wait for a member that is not running');
  } finally {
    await harness.dispose();
  }
});

test('a reattach is refused with the reason: project, origin, ceiling, online coordinator, closed', async () => {
  const harness = await createHarness();
  try {
    await harness.service.updateSettings({ externalCallerCeiling: 'workspace_full' });
    const owner = await harness.client({ pid: process.pid });
    await spawn(owner, worker('w1', 'x'));
    const swarmId = onlySwarmId(harness);
    await harness.swarm.idle(swarmId);
    const resume = async (client, pattern, id = swarmId) => {
      const result = await client.call('swarm_resume', { swarm_id: id });
      assert.equal(result.isError, true, result.text);
      assert.match(result.text, pattern);
    };

    await resume(await harness.client(), /still online/);
    assert.equal((await owner.call('swarm_status')).json.swarmId, swarmId, 'the owner keeps its swarm');
    await owner.close();

    const elsewhere = path.join(harness.root, 'other');
    await fs.mkdir(elsewhere);
    const foreign = await harness.client({ cwd: elsewhere });
    await resume(foreign, /another project directory/);
    assert.equal((await foreign.call('swarm_status')).json.resumable, undefined, 'and it is not listed there');

    await harness.service.updateSettings({ externalCallerCeiling: 'read_only' });
    await resume(await harness.client(), /permission ceiling "workspace_full", above the current limit "read_only"/);

    const panel = await harness.swarm.start({
      goal: 'panel work', coordinatorAdapterId: 'worker', cwd: harness.project, allowedAdapters: ['worker'],
    });
    await resume(await harness.client(), /not started by an external coordinator/, panel.swarm.id);

    await harness.service.updateSettings({ externalCallerCeiling: 'workspace_full' });
    await harness.swarm.shutdown(swarmId);
    await resume(await harness.client(), /was closed/);
    await resume(await harness.client(), /Unknown swarm/, 'swarm_0123456789abcdef');
  } finally {
    await harness.dispose();
  }
});

test('taking over an offline coordinator is announced to it, and running work blocks a switch', async () => {
  const harness = await createHarness();
  try {
    const first = await harness.client({ pid: process.pid });
    await spawn(first, worker('w1', 'x'));
    const swarmId = onlySwarmId(harness);
    await harness.swarm.idle(swarmId);
    await first.close();

    const second = await harness.client({ pid: process.pid });
    await spawn(second, sleepyWorker('busy', 3000));
    const blocked = await second.call('swarm_resume', { swarm_id: swarmId });
    assert.equal(blocked.isError, true);
    assert.match(blocked.text, /still has running work/);

    const third = await harness.client({ pid: process.pid });
    assert.equal((await third.call('swarm_resume', { swarm_id: swarmId })).isError, false);
    const displaced = await first.call('swarm_wait', { timeout_seconds: 1 });
    assert.equal(displaced.isError, true);
    assert.match(displaced.text, /still online/);
  } finally {
    await harness.dispose();
  }
});
