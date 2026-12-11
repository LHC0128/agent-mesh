import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  SWARM_COORDINATOR_NAME,
  SWARM_RATE_LIMIT_MAX_WAKES,
  SwarmError,
  SwarmStore,
} from '../dist/index.js';

const tempDirs = [];

after(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

async function makeStore(overrides = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-swarm-test-'));
  tempDirs.push(dir);
  const filePath = path.join(dir, 'swarm.json');
  let clock = Date.parse('2026-12-11T00:00:00.000Z');
  const now = () => new Date(clock);
  const store = await SwarmStore.create(
    { filePath, now },
    {
      projectId: 'proj',
      hostSessionId: 'sess-host',
      coordinatorAdapterId: 'antigravity',
      allowedAdapters: ['antigravity', 'qoder', 'dsh'],
      ...overrides,
    },
  );
  return {
    store,
    filePath,
    now,
    advance(ms) {
      clock += ms;
    },
  };
}

async function spawnWorker(store, name, options = {}) {
  return store.spawnMember({
    caller: SWARM_COORDINATOR_NAME,
    name,
    brief: `brief for ${name}`,
    adapterId: options.adapterId ?? 'qoder',
    permission: options.permission ?? 'workspace_full',
    workspaceMode: options.workspaceMode ?? 'worktree',
    model: options.model ?? null,
  });
}

describe('swarm lifecycle', () => {
  it('creates a swarm with a depth-0 coordinator', async () => {
    const { store } = await makeStore();
    const snap = store.snapshot();
    assert.equal(snap.swarm.status, 'active');
    assert.equal(snap.members.length, 1);
    assert.equal(snap.members[0].name, SWARM_COORDINATOR_NAME);
    assert.equal(snap.members[0].depth, 0);
    assert.equal(snap.members[0].role, 'coordinator');
    assert.deepEqual(snap.swarm.allowedAdapters, ['antigravity', 'qoder', 'dsh']);
    assert.equal(snap.budget.remaining, snap.budget.limit);
  });

  it('delivers a board delta on beginTurn and settles back to waiting', async () => {
    const { store } = await makeStore();
    const posted = await store.post({
      caller: null,
      kind: 'brief',
      body: 'ship the feature',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(posted.message.seq, 1);
    assert.equal(posted.plannedWakes.length, 1);
    assert.equal(posted.plannedWakes[0].delayMs, 0);

    const envelope = await store.beginTurn(SWARM_COORDINATOR_NAME);
    assert.equal(envelope.fromSeq, 0);
    assert.equal(envelope.toSeq, 1);
    assert.equal(envelope.messages.length, 1);
    assert.equal(store.getMember(SWARM_COORDINATOR_NAME).state, 'working');
    assert.equal(await store.beginTurn(SWARM_COORDINATOR_NAME), null);

    const settled = await store.endTurn(SWARM_COORDINATOR_NAME, {
      outcome: 'succeeded',
      hadExternalEvidence: true,
    });
    assert.equal(settled.member.state, 'waiting');
    assert.equal(settled.requeue, false);
    assert.equal(settled.member.ackedSeq, 1);
    assert.equal(settled.member.deliveredSeq, 1);
  });

  it('requeues a member that received a new mention while working', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');
    await store.beginTurn('w1');

    await store.post({
      caller: SWARM_COORDINATOR_NAME,
      kind: 'directive',
      body: 'also update the README',
      mentions: ['w1'],
    });

    const settled = await store.endTurn('w1', { outcome: 'succeeded' });
    assert.equal(settled.member.state, 'queued');
    assert.equal(settled.requeue, true);

    const envelope = await store.beginTurn('w1');
    assert.equal(envelope.messages.at(-1).body, 'also update the README');
  });

  it('persists state across reopen', async () => {
    const { store, filePath, now } = await makeStore();
    await spawnWorker(store, 'w1');
    await store.post({
      caller: null,
      kind: 'directive',
      body: 'go',
      mentions: [SWARM_COORDINATOR_NAME, 'w1'],
    });

    const reopened = await SwarmStore.open({ filePath, now });
    assert.deepEqual(reopened.snapshot(), store.snapshot());
    assert.equal(reopened.readBoard({}).length, store.readBoard({}).length);
  });
});

describe('member spawning rules', () => {
  it('enforces the depth limit', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');
    await store.spawnMember({
      caller: 'w1',
      name: 'h1',
      brief: 'helper',
      adapterId: 'dsh',
      permission: 'workspace_full',
    });
    assert.equal(store.getMember('h1').depth, 2);

    await assert.rejects(
      () =>
        store.spawnMember({
          caller: 'h1',
          name: 'h2',
          brief: 'too deep',
          adapterId: 'dsh',
          permission: 'workspace_full',
        }),
      (err) => err instanceof SwarmError && err.code === 'DEPTH_LIMIT',
    );
  });

  it('enforces permission monotonicity, adapter allowlist and worktree rules', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'ro', { permission: 'read_only', workspaceMode: 'inherit' });

    await assert.rejects(
      () =>
        store.spawnMember({
          caller: 'ro',
          name: 'escalated',
          brief: 'x',
          adapterId: 'qoder',
          permission: 'workspace_full',
        }),
      (err) => err.code === 'SCOPE_DENIED',
    );

    await assert.rejects(
      () =>
        store.spawnMember({
          caller: SWARM_COORDINATOR_NAME,
          name: 'blocked',
          brief: 'x',
          adapterId: 'codex',
          permission: 'workspace_full',
        }),
      (err) => err.code === 'SCOPE_DENIED',
    );

    await assert.rejects(
      () => spawnWorker(store, 'ro-worktree', { permission: 'read_only', workspaceMode: 'worktree' }),
      (err) => err.code === 'INVALID_REQUEST',
    );

    await assert.rejects(() => spawnWorker(store, 'ro'), (err) => err.code === 'CONFLICT');
  });

  it('starts a new member at the spawn point instead of replaying history', async () => {
    const { store } = await makeStore();
    for (const body of ['one', 'two', 'three']) {
      await store.post({ caller: null, kind: 'directive', body, mentions: [SWARM_COORDINATOR_NAME] });
    }
    await store.beginTurn(SWARM_COORDINATOR_NAME);
    await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded' });

    const spawned = await spawnWorker(store, 'w1');
    assert.equal(spawned.briefMessage.seq, 4);
    assert.equal(spawned.member.deliveredSeq, 3);

    const envelope = await store.beginTurn('w1');
    assert.equal(envelope.fromSeq, 3);
    assert.deepEqual(
      envelope.messages.map((m) => m.seq),
      [4],
    );
  });

  it('cascades kill to spawned descendants', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');
    await store.spawnMember({
      caller: 'w1',
      name: 'h1',
      brief: 'helper',
      adapterId: 'dsh',
      permission: 'workspace_full',
    });

    const result = await store.killMember('w1');
    assert.deepEqual(
      result.killed.map((m) => m.name).sort(),
      ['h1', 'w1'],
    );
    assert.equal(store.getMember('h1').state, 'killed');
    await assert.rejects(
      () => store.post({ caller: 'w1', kind: 'result', body: 'x', mentions: [] }),
      (err) => err.code === 'STATE_CONFLICT',
    );
  });
});

describe('board protocol', () => {
  it('never wakes on ack or status_update', async () => {
    const { store } = await makeStore();
    const posted = await store.post({
      caller: null,
      kind: 'ack',
      body: 'noted',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(posted.plannedWakes.length, 0);
    assert.equal(posted.skipped[0].reason, 'non_waking_kind');
    assert.equal(store.getMember(SWARM_COORDINATOR_NAME).pendingWakeSeq, 0);
  });

  it('restricts mentions: ["all"] to the coordinator and the user', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');

    await assert.rejects(
      () => store.post({ caller: 'w1', kind: 'directive', body: 'everyone', mentions: ['all'] }),
      (err) => err.code === 'SCOPE_DENIED',
    );

    const fromCoordinator = await store.post({
      caller: SWARM_COORDINATOR_NAME,
      kind: 'directive',
      body: 'everyone',
      mentions: ['all'],
    });
    assert.deepEqual(
      fromCoordinator.plannedWakes.map((w) => w.memberName),
      ['w1'],
    );
  });

  it('rejects unknown mentions and oversized bodies', async () => {
    const { store } = await makeStore();
    await assert.rejects(
      () => store.post({ caller: null, kind: 'directive', body: 'x', mentions: ['ghost'] }),
      (err) => err.code === 'NOT_FOUND',
    );
    await assert.rejects(
      () => store.post({ caller: null, kind: 'directive', body: 'x'.repeat(16_001) }),
      (err) => err.code === 'INVALID_REQUEST',
    );
  });

  it('replays idempotent posts and rejects key reuse with a different payload', async () => {
    const { store } = await makeStore();
    const input = {
      caller: null,
      kind: 'directive',
      body: 'do it',
      mentions: [SWARM_COORDINATOR_NAME],
      idempotencyKey: 'k1',
    };
    const first = await store.post(input);
    const second = await store.post(input);
    assert.equal(second.message.seq, first.message.seq);
    assert.equal(store.readBoard({}).length, 1);

    await assert.rejects(
      () => store.post({ ...input, body: 'something else' }),
      (err) => err.code === 'CONFLICT',
    );
  });

  it('folds a large unread delta and keeps what matters', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');
    for (let i = 0; i < 25; i += 1) {
      await store.post({ caller: 'w1', kind: 'status_update', body: `noise ${i}`, mentions: [] });
    }
    await store.post({
      caller: null,
      kind: 'directive',
      body: 'read this',
      mentions: [SWARM_COORDINATOR_NAME],
    });

    const envelope = await store.beginTurn(SWARM_COORDINATOR_NAME);
    assert.equal(envelope.messages.length, 6);
    assert.equal(envelope.foldedCount, 21);
    assert.equal(envelope.foldedSeqRange[0], 2);
    assert.equal(envelope.messages.at(-1).body, 'read this');
  });

  it('filters board reads', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');
    await store.post({ caller: 'w1', kind: 'result', body: 'done', mentions: [SWARM_COORDINATOR_NAME] });

    assert.equal(store.readBoard({ sender: 'w1' }).length, 1);
    assert.equal(store.readBoard({ mentionsMe: SWARM_COORDINATOR_NAME }).length, 1);
    assert.equal(store.readBoard({ fromSeq: 2 }).length, 1);
    assert.equal(store.readBoard({ limit: 1 }).length, 1);
  });
});

describe('anti-loop guards', () => {
  it('pauses a text-only ping-pong edge and escalates to the coordinator', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');
    await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded', hadExternalEvidence: false });
    await store.endTurn('w1', { outcome: 'succeeded', hadExternalEvidence: false });

    let last;
    for (let hop = 1; hop <= 9; hop += 1) {
      const sender = hop % 2 === 1 ? SWARM_COORDINATOR_NAME : 'w1';
      const target = hop % 2 === 1 ? 'w1' : SWARM_COORDINATOR_NAME;
      last = await store.post({
        caller: sender,
        kind: 'question',
        body: `hop ${hop}`,
        mentions: [target],
      });
    }

    assert.equal(last.breakers.length, 1);
    assert.equal(last.breakers[0].reason, 'PING_PONG_TEXT_ONLY');
    assert.equal(last.breakerMessages.length, 1);
    assert.ok(last.skipped.some((s) => s.reason === 'text_only_hard_pause'));
    assert.ok(
      last.plannedWakes.some(
        (w) => w.memberName === SWARM_COORDINATOR_NAME && w.reason === 'breaker',
      ),
    );

    const afterPause = await store.post({
      caller: 'w1',
      kind: 'question',
      body: 'still there?',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.ok(afterPause.skipped.some((s) => s.reason === 'edge_paused'));
  });

  it('warns before the hard pause threshold', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');
    await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded', hadExternalEvidence: false });
    await store.endTurn('w1', { outcome: 'succeeded', hadExternalEvidence: false });

    let warnings = [];
    for (let hop = 1; hop <= 7; hop += 1) {
      const sender = hop % 2 === 1 ? SWARM_COORDINATOR_NAME : 'w1';
      const target = hop % 2 === 1 ? 'w1' : SWARM_COORDINATOR_NAME;
      const result = await store.post({
        caller: sender,
        kind: 'question',
        body: `hop ${hop}`,
        mentions: [target],
      });
      warnings = result.warnings;
    }
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /text-only hops/);
  });

  it('pauses an edge at the pair hard cap even with evidence', async () => {
    const { store, advance } = await makeStore();
    await spawnWorker(store, 'w1');

    let last;
    for (let hop = 1; hop <= 29; hop += 1) {
      advance(61_000);
      const sender = hop % 2 === 1 ? SWARM_COORDINATOR_NAME : 'w1';
      const target = hop % 2 === 1 ? 'w1' : SWARM_COORDINATOR_NAME;
      last = await store.post({
        caller: sender,
        kind: 'handoff',
        body: `hop ${hop}`,
        mentions: [target],
      });
    }

    assert.equal(last.breakers[0].reason, 'PAIR_HARD_CAP');
    assert.ok(last.skipped.some((s) => s.reason === 'pair_hard_cap'));
  });

  it('rate limits a member that is woken too often in one window', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');

    let last;
    for (let i = 0; i <= SWARM_RATE_LIMIT_MAX_WAKES; i += 1) {
      last = await store.post({
        caller: SWARM_COORDINATOR_NAME,
        kind: 'directive',
        body: `task ${i}`,
        mentions: ['w1'],
      });
    }
    assert.equal(last.plannedWakes.length, 0);
    assert.ok(last.skipped.some((s) => s.reason === 'rate_limited'));
  });

  it('exhausts the epoch wake budget and recovers after a refill', async () => {
    const { store, advance } = await makeStore();
    await spawnWorker(store, 'w1');
    await spawnWorker(store, 'w2');

    let exhausted = null;
    for (let i = 0; i < 60 && !exhausted; i += 1) {
      advance(61_000);
      const result = await store.post({
        caller: SWARM_COORDINATOR_NAME,
        kind: 'directive',
        body: `task ${i}`,
        mentions: [i % 2 === 0 ? 'w1' : 'w2'],
      });
      if (result.breakerMessages.length > 0) exhausted = result;
    }

    assert.ok(exhausted, 'expected the epoch budget to be exhausted');
    assert.ok(exhausted.skipped.some((s) => s.reason === 'epoch_budget'));
    const snap = store.snapshot();
    assert.equal(snap.swarm.status, 'needs_attention');
    assert.equal(snap.swarm.attentionReason, 'EPOCH_WAKE_BUDGET_EXHAUSTED');

    await assert.rejects(
      () => store.post({ caller: null, kind: 'directive', body: 'more', mentions: ['w1'] }),
      (err) => err.code === 'STATE_CONFLICT',
    );

    const refilled = await store.refillBudget();
    assert.equal(refilled.swarm.status, 'active');
    const resumed = await store.post({
      caller: null,
      kind: 'directive',
      body: 'more',
      mentions: ['w1'],
    });
    assert.equal(resumed.plannedWakes.length, 1);
  });
});
