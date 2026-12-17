import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, describe, it } from 'node:test';
import { SWARM_COORDINATOR_NAME, SwarmError, SwarmStore } from '../dist/index.js';

const tempDirs = [];

after(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

async function makeStore(maxActiveWorkers, input = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-swarm-quota-'));
  tempDirs.push(dir);
  const filePath = path.join(dir, 'swarm.json');
  let clock = Date.parse('2026-12-13T00:00:00.000Z');
  const now = () => new Date(clock);
  const store = await SwarmStore.create(
    { filePath, now },
    {
      projectId: 'proj',
      hostSessionId: 'sess-host',
      coordinatorAdapterId: 'antigravity',
      allowedAdapters: ['antigravity', 'qoder'],
      maxActiveWorkers,
      ...input,
    },
  );
  return { store, filePath, advance: (ms) => { clock += ms; } };
}

function spawnInput(name, overrides = {}) {
  return {
    caller: SWARM_COORDINATOR_NAME,
    name,
    brief: `brief for ${name}`,
    adapterId: 'qoder',
    permission: 'workspace_full',
    workspaceMode: 'worktree',
    ...overrides,
  };
}

function isQuotaError(active, limit) {
  return (error) =>
    error instanceof SwarmError &&
    error.code === 'BUDGET_EXHAUSTED' &&
    error.message.includes(`${active}/${limit} active workers`) &&
    /Retire a worker/.test(error.message);
}

describe('swarm active worker concurrency gate', () => {
  it('rejects a spawn at the limit without writing a member, board row or intent', async () => {
    const { store } = await makeStore(2);
    await store.spawnMember(spawnInput('w1'));
    await store.spawnMember(spawnInput('w2'));
    assert.equal(store.readActiveWorkerCount(), 2);

    const before = store.snapshot();
    const boardHead = store.readBoardStats().headSeq;
    await assert.rejects(
      () => store.spawnMember(spawnInput('w3', { idempotencyKey: 'rejected-spawn' })),
      isQuotaError(2, 2),
    );

    const after = store.snapshot();
    assert.equal(after.members.length, 3, 'coordinator + the two workers only');
    assert.equal(after.swarm.boardHeadSeq, boardHead, 'the rejected spawn burns no board sequence');
    assert.equal(after.swarm.structureSeq, before.swarm.structureSeq);
    assert.equal(after.swarm.epochWakeCount, before.swarm.epochWakeCount);

    // The rejected spawn must not have burned its idempotency key: after a retire the same key
    // starts the worker normally.
    await store.killMember('w1');
    const retried = await store.spawnMember(
      spawnInput('w3', { idempotencyKey: 'rejected-spawn' }),
    );
    assert.equal(retried.member.name, 'w3');
    assert.equal(store.readActiveWorkerCount(), 2);
  });

  it('does not count proposed members against the quota', async () => {
    const { store } = await makeStore(1, { autonomyMode: 'supervised' });
    await store.proposeMember(spawnInput('ghost'));
    assert.equal(store.readActiveWorkerCount(), 0);
    await store.spawnMember(spawnInput('w1'));
    assert.equal(store.readActiveWorkerCount(), 1);
    await assert.rejects(() => store.spawnMember(spawnInput('w2')), isQuotaError(1, 1));
    assert.equal(store.getMember('ghost').state, 'proposed');
    assert.equal(store.readActiveWorkerCount(), 1, 'the proposal still reserves no slot');
  });

  it('replays a successful spawn even when the quota is already full', async () => {
    const { store, filePath } = await makeStore(1);
    const input = spawnInput('w1', { idempotencyKey: 'replay-1' });
    const first = await store.spawnMember(input);
    assert.equal(store.readActiveWorkerCount(), 1);

    const boardHead = store.readBoardStats().headSeq;
    const structureSeq = store.readSwarmRecord().structureSeq;
    const replay = await store.spawnMember(input);
    assert.deepEqual(replay, first, 'the retry returns the original creation result');
    assert.equal(store.readActiveWorkerCount(), 1, 'a replay consumes no second slot');
    assert.equal(store.snapshot().members.length, 2);
    assert.equal(store.readBoardStats().headSeq, boardHead, 'a replay appends no board row');
    assert.equal(store.readSwarmRecord().structureSeq, structureSeq);

    await assert.rejects(() => store.spawnMember(spawnInput('w2')), isQuotaError(1, 1));

    // The intent lives in the append-only board log, so the replay survives a reopen.
    const reopened = await SwarmStore.open({ filePath });
    const replayedAgain = await reopened.spawnMember(input);
    assert.deepEqual(replayedAgain, first);
    assert.equal(reopened.readActiveWorkerCount(), 1);
  });

  it('releases the slot when a worker is retired', async () => {
    const { store } = await makeStore(2);
    await store.spawnMember(spawnInput('w1'));
    await store.spawnMember(spawnInput('w2'));
    await assert.rejects(() => store.spawnMember(spawnInput('w3')), isQuotaError(2, 2));

    const retired = await store.killMember('w1');
    assert.equal(retired.killed[0].state, 'killed');
    assert.equal(store.readActiveWorkerCount(), 1, 'retire frees the slot');

    const w3 = await store.spawnMember(spawnInput('w3'));
    assert.equal(w3.member.name, 'w3');
    assert.equal(store.readActiveWorkerCount(), 2);
    await assert.rejects(() => store.spawnMember(spawnInput('w4')), isQuotaError(2, 2));
  });

  it('applies the same batch gate to approve(start) before any mutation', async () => {
    const { store } = await makeStore(2, { autonomyMode: 'supervised' });
    await store.proposeMember(spawnInput('w1'));
    await store.proposeMember(spawnInput('w2'));
    await store.proposeMember(spawnInput('w3'));
    const before = store.snapshot();

    await assert.rejects(
      () => store.approveProposedMembers(['w1', 'w2', 'w3'], 'start'),
      isQuotaError(0, 2),
    );
    const after = store.snapshot();
    assert.deepEqual(
      after.members.map((member) => [member.name, member.state]),
      before.members.map((member) => [member.name, member.state]),
      'a rejected batch leaves every proposal untouched',
    );
    assert.equal(after.swarm.boardHeadSeq, 0, 'a rejected batch posts no brief');
    assert.equal(after.swarm.structureSeq, before.swarm.structureSeq);
    assert.equal(store.readActiveWorkerCount(), 0);

    const batch = await store.approveProposedMembers(['w1', 'w2'], 'start');
    assert.equal(batch.approved.length, 2);
    assert.equal(store.readActiveWorkerCount(), 2);
    await assert.rejects(
      () => store.approveProposedMembers(['w3'], 'start'),
      isQuotaError(2, 2),
    );
    assert.equal(store.getMember('w3').state, 'proposed');
    assert.equal(store.readSwarmRecord().boardHeadSeq, 2, 'only the approved briefs were posted');

    await store.killMember('w1');
    const third = await store.approveProposedMembers(['w3'], 'start');
    assert.equal(third.approved[0].state, 'spawning');
    assert.equal(store.readActiveWorkerCount(), 2);
  });

  it('does not let a waiting approval park past the quota silently', async () => {
    const { store } = await makeStore(1, { autonomyMode: 'manual_step' });
    await store.spawnMember(spawnInput('w1'));
    await store.proposeMember(spawnInput('w2'));
    const structureSeq = store.readSwarmRecord().structureSeq;
    await assert.rejects(
      () => store.approveProposedMembers(['w2'], 'waiting'),
      isQuotaError(1, 1),
    );
    assert.equal(store.getMember('w2').state, 'proposed');
    assert.equal(store.readSwarmRecord().structureSeq, structureSeq, 'the rejected approval wrote no event');
  });

  it('restartMember reopens only a retired worker and reclaims its slot', async () => {
    const { store } = await makeStore(2);
    await store.spawnMember(spawnInput('w1'));
    await assert.rejects(
      () => store.restartMember('w1'),
      (error) =>
        error instanceof SwarmError &&
        error.code === 'STATE_CONFLICT' &&
        /only a retired \(killed\) worker can be restarted/.test(error.message),
    );
    await assert.rejects(
      () => store.restartMember(SWARM_COORDINATOR_NAME),
      (error) =>
        error instanceof SwarmError &&
        error.code === 'INVALID_REQUEST' &&
        /coordinator/.test(error.message),
    );
    await assert.rejects(
      () => store.restartMember('ghost'),
      (error) => error instanceof SwarmError && error.code === 'NOT_FOUND',
    );

    await store.killMember('w1');
    assert.equal(store.getMember('w1').state, 'killed');
    assert.equal(store.readActiveWorkerCount(), 0);
    const reopened = await store.restartMember('w1');
    assert.equal(reopened.state, 'spawning');
    assert.equal(reopened.lastError, null);
    assert.equal(store.readActiveWorkerCount(), 1, 'restart claims a slot again');
    const event = store.readSwarmRecord().structureEvents?.at(-1);
    assert.equal(event.kind, 'resumed');
    assert.equal(event.memberName, 'w1');
    assert.equal(event.detail, 'restarted');
  });

  it('rejects restartMember at the active-worker limit without mutating the member', async () => {
    const { store } = await makeStore(1);
    await store.spawnMember(spawnInput('w1'));
    await store.killMember('w1');
    await store.spawnMember(spawnInput('w2'));
    const before = store.snapshot();
    await assert.rejects(() => store.restartMember('w1'), isQuotaError(1, 1));
    assert.equal(store.getMember('w1').state, 'killed');
    assert.equal(store.readActiveWorkerCount(), 1);
    assert.equal(store.readSwarmRecord().structureSeq, before.swarm.structureSeq);
  });
});
