import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import {
  SWARM_LAST_SUMMARY_MAX_CHARS,
  SWARM_STRUCTURE_EVENT_MAX,
  SwarmStore,
} from '../dist/index.js';

/** Fiscal-free, zero-model-call state kernel checks for the live division-of-labor board (#9). */

const tempDirs = [];

test.after(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

async function makeStore() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-live-board-'));
  tempDirs.push(dir);
  const filePath = path.join(dir, 'swarm.json');
  const store = await SwarmStore.create(
    { filePath },
    {
      projectId: 'proj',
      hostSessionId: 'sess-host',
      coordinatorAdapterId: 'antigravity',
      allowedAdapters: ['antigravity', 'qoder'],
    },
  );
  return { store, filePath };
}

async function spawn(store, name, adapterId = 'qoder') {
  return store.spawnMember({
    caller: 'coordinator',
    name,
    brief: `implement ${name} slice`,
    adapterId,
    permission: 'workspace_full',
  });
}

async function wake(store, name) {
  await store.post({ caller: null, kind: 'directive', body: `next step for ${name}`, mentions: [name] });
}

test('spawn/retire record bounded structure events that only reach members after their cursor', async () => {
  const { store, filePath } = await makeStore();

  const w1 = await spawn(store, 'w1');
  assert.equal(w1.member.structureSeenSeq > 0, true, 'the new member consumes its own spawn event');
  const afterSpawn = store.readSwarmRecord();
  assert.equal(afterSpawn.structureSeq, 1);
  assert.deepEqual(
    afterSpawn.structureEvents.map((event) => [event.seq, event.kind, event.memberName, event.role, event.adapterId]),
    [[1, 'spawned', 'w1', 'worker', 'qoder']],
  );

  // Turn 1: the member does not receive its own spawn as a structural diff.
  const first = await store.beginTurn('w1');
  assert.ok(first);
  assert.deepEqual(first.structureEvents, []);
  assert.equal(first.structureThroughSeq, 1);
  const settled = await store.endTurn('w1', {
    outcome: 'succeeded',
    summary: '  done   the\n\nstorage layer  ',
  });
  assert.equal(settled.member.lastSummary, 'done the storage layer');

  // Another member appears: w1's next turn carries exactly that one structural line worth of data.
  await spawn(store, 'w2');
  await wake(store, 'w1');
  const second = await store.beginTurn('w1');
  assert.ok(second);
  assert.deepEqual(
    second.structureEvents.map((event) => [event.seq, event.kind, event.memberName]),
    [[2, 'spawned', 'w2']],
  );
  assert.equal(second.structureThroughSeq, 2);
  await store.endTurn('w1', { outcome: 'succeeded', hadExternalEvidence: false });
  assert.equal(
    store.getMember('w1').lastSummary,
    'done the storage layer',
    'a turn without a summary keeps the previous one',
  );
  await store.markStructureSeen('w1', 2);

  // The cursor is durable: a turn without a new topology change carries no structural diff.
  await wake(store, 'w1');
  const third = await store.beginTurn('w1');
  assert.ok(third);
  assert.deepEqual(third.structureEvents, []);
  await store.endTurn('w1', { outcome: 'succeeded' });

  // Retirement cascades and is recorded once per killed member.
  const killed = await store.killMember('w2');
  assert.deepEqual(killed.killed.map((member) => member.name), ['w2']);
  await wake(store, 'w1');
  const fourth = await store.beginTurn('w1');
  assert.ok(fourth);
  assert.deepEqual(
    fourth.structureEvents.map((event) => [event.seq, event.kind, event.memberName]),
    [[3, 'retired', 'w2']],
  );
  await store.endTurn('w1', { outcome: 'succeeded' });

  // Summaries are sanitized and capped by the store, not by callers.
  await store.endTurn('w1', { outcome: 'succeeded', summary: `\u0007${'x'.repeat(400)}` });
  const capped = store.getMember('w1').lastSummary;
  assert.equal(capped.length, SWARM_LAST_SUMMARY_MAX_CHARS);
  assert.equal(capped.startsWith('\u0007'), false);
  assert.equal(capped.endsWith('…'), true);

  // The state file round-trips both the summaries and the structure cursor without rewinding it.
  const reopened = await SwarmStore.open({ filePath });
  const reopenedSwarm = reopened.readSwarmRecord();
  assert.equal(reopenedSwarm.structureSeq, 3);
  assert.deepEqual(
    reopenedSwarm.structureEvents.map((event) => event.kind),
    ['spawned', 'spawned', 'retired'],
  );
  assert.equal(reopened.getMember('w1').lastSummary, capped);
  assert.equal(reopened.getMember('w1').structureSeenSeq, 2);
  await reopened.close();
});

test('recordStructureEvent accepts host workflows (approve/pause/propose) and keeps the event ring bounded', async () => {
  const { store } = await makeStore();

  // A proposal may target a member that does not exist yet: the caller supplies role/adapter.
  const proposed = await store.recordStructureEvent({
    kind: 'proposed',
    memberName: 'candidate',
    role: 'worker',
    adapterId: 'qoder',
  });
  assert.equal(proposed.seq, 1);
  assert.equal(proposed.role, 'worker');
  assert.equal(proposed.adapterId, 'qoder');

  await spawn(store, 'w1');
  const paused = await store.recordStructureEvent({ kind: 'paused', memberName: 'w1', detail: 'budget\nhold' });
  assert.equal(paused.role, 'worker', 'role is filled from the live member');
  assert.equal(paused.detail, 'budget hold', 'detail is sanitized like a summary');

  for (let index = 0; index < SWARM_STRUCTURE_EVENT_MAX + 5; index += 1) {
    await store.recordStructureEvent({ kind: 'resumed', memberName: 'w1' });
  }
  const swarm = store.readSwarmRecord();
  assert.equal(swarm.structureEvents.length, SWARM_STRUCTURE_EVENT_MAX);
  assert.equal(swarm.structureSeq, SWARM_STRUCTURE_EVENT_MAX + 8);
  assert.equal(swarm.structureEvents[0].seq, 9, 'the oldest events are dropped first');
  await store.close();
});

