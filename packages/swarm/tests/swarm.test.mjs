import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  SWARM_COORDINATOR_NAME,
  SWARM_DEFAULT_MAX_REVIEW_ROUNDS_PER_PAIR,
  SWARM_DEFAULT_PAIR_HARD_CAP,
  SWARM_PAIR_HOP_WINDOW_MS,
  SWARM_RATE_LIMIT_MAX_WAKES,
  SWARM_TEXT_ONLY_HARD_PAUSE_HOPS,
  SWARM_TEXT_ONLY_SOFT_WARN_HOPS,
  SwarmError,
  SwarmStore,
  canonicalPairKey,
  hasPendingSwarmWake,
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
    assert.equal(settled.member.sessionTurnCount, 1);

    const rotated = await store.setMemberSession(SWARM_COORDINATOR_NAME, {
      sessionId: 'sess-host-v2',
    });
    assert.equal(rotated.sessionTurnCount, 0);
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

  it('routes only actionable deltas to the coordinator without losing the shared history', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'b');
    await spawnWorker(store, 'c');
    const owner = SWARM_COORDINATOR_NAME;
    const assignment = await store.post({ caller: owner, kind: 'directive', mentions: ['b'], body: 'build' });
    for (let i = 0; i < 20; ++i) {
      await store.post({ caller: 'b', kind: 'status_update', mentions: ['c'], body: 'x'.repeat(500) });
    }
    await store.post({ caller: 'b', kind: 'review_request', mentions: ['c'], body: 'review' });
    await store.post({ caller: 'c', kind: 'question', mentions: ['b'], body: 'clarify' });
    await store.post({ caller: 'b', kind: 'ack', mentions: [], replyToSeq: assignment.message.seq, body: 'reply' });
    await store.post({ caller: null, kind: 'directive', mentions: ['all'], body: 'scope' });
    await store.post({ caller: 'c', kind: 'blocker', mentions: [owner], body: 'blocked' });
    await store.post({ caller: 'c', kind: 'result', mentions: [owner], body: 'done' });
    const turn = await store.beginTurn(owner, 'inbox');
    assert.deepEqual(turn.messages.map((m) => m.body), ['reply', 'scope', 'blocked', 'done']);
    assert.equal(turn.foldedCount, 25);
    const omitted = store.readBoard().filter((m) => !turn.messages.some((seen) => seen.seq === m.seq));
    assert.equal(turn.foldedBodyChars, omitted.reduce((n, m) => n + m.body.length, 0));
    assert.ok(turn.foldedBodyChars >= 10_000);
    assert.equal(store.readBoard({ sender: 'b' }).filter((m) => m.body.length === 500).length, 20);
    await store.endTurn(owner, { outcome: 'succeeded', hadExternalEvidence: true });
    await store.post({ caller: null, kind: 'directive', mentions: [owner], body: 'next' });
    assert.deepEqual((await store.beginTurn(owner, 'inbox')).messages.map((m) => m.body), ['next']);
  });

  it('splits independent pending reviews, restores an unsent claim and never loses the next task', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'b');
    await spawnWorker(store, 'c', { permission: 'read_only', workspaceMode: 'inherit' });
    await spawnWorker(store, 'd');
    const assign = (body, owner = 'b') => store.post({ caller: SWARM_COORDINATOR_NAME, kind: 'directive', body, mentions: [owner], reviewer: 'c' });
    const submit = (parent, body, artifactRef) => store.post({
      caller: parent.message.review.owner, kind: 'review_request', body,
      replyToSeq: parent.message.seq, reviewAction: 'submit', artifactRef });
    const a = await submit(await assign('scope A'), 'evidence A', 'v1');
    const b = await submit(await assign('scope B', 'd'), 'evidence B', 'v1');
    const later = await store.post({ caller: 'd', kind: 'status_update', body: 'after second review', mentions: ['b'] });
    const claim = () => store.beginTurn('c', 'inbox', true);
    const first = await claim();
    assert.deepEqual(first.messages.filter(m => m.review).map(m => m.seq), [a.message.seq]);
    assert.ok(first.toSeq < b.message.seq);
    assert.ok(!first.foldedSeqRange || first.foldedSeqRange[1] <= first.toSeq);
    await store.endTurn('c', { outcome: 'failed', undelivered: first, error: 'session failed' });
    const retry = await claim();
    assert.deepEqual(retry.messages, first.messages);
    assert.equal((await store.endTurn('c', { outcome: 'succeeded' })).requeue, true);
    const next = await claim();
    assert.deepEqual(next.messages.filter(m => m.review).map(m => m.seq), [b.message.seq]);
    assert.equal(next.foldedBodyChars, later.message.body.length);
    assert.equal(next.foldedCount, 1);
    assert.equal((await store.endTurn('c', { outcome: 'succeeded' })).requeue, false);
    assert.equal(await claim(), null);
  });

  it('only current review steps enter a delayed inbox while criteria and past revisions remain on the board', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'b');
    await spawnWorker(store, 'c', { permission: 'read_only', workspaceMode: 'inherit' });
    await spawnWorker(store, 'd');
    const assign = (body, owner = 'b') => store.post({ caller: SWARM_COORDINATOR_NAME, kind: 'directive', body, mentions: [owner], reviewer: 'c' });
    const submit = (parent, body, artifactRef) => store.post({
      caller: parent.message.review.owner, kind: 'review_request', body,
      replyToSeq: parent.message.seq, reviewAction: 'submit', artifactRef });
    const original = await assign('requirements A');
    const first = await submit(original, 'old deliverable', 'v1');
    const changes = await store.post({ caller: 'c', kind: 'handoff', reviewAction: 'changes',
      replyToSeq: first.message.seq, body: 'old feedback' });
    const current = await submit(changes, 'fixed deliverable', 'v2');
    // An independent owner supplies the same version label without bypassing the per-pair review cap.
    const independent = await submit(await assign('requirements B', 'd'), 'second scope', 'v2');
    assert.equal(independent.message.review.taskSeq, independent.message.replyToSeq);
    const inbox = await store.beginTurn('c', 'inbox');
    assert.deepEqual(inbox.messages.filter(m => m.review).map(m => m.seq), [current.message.seq, independent.message.seq]);
    assert.equal(store.readMessage(first.message.seq).body, 'old deliverable');
    assert.equal(store.readMessage(changes.message.seq).body, 'old feedback');
    assert.equal(store.readMessage(original.message.seq).body, 'requirements A');
  });

  it('ties formal verdicts to exact, single-use submissions across reopen and concurrent retries', async () => {
    const { store, filePath, now } = await makeStore();
    await spawnWorker(store, 'b');
    await spawnWorker(store, 'c', { permission: 'read_only', workspaceMode: 'inherit' });
    await spawnWorker(store, 'd');
    const task = { caller: SWARM_COORDINATOR_NAME, kind: 'directive', body: 'criteria', mentions: ['b'], reviewer: 'c' };
    await assert.rejects(store.post({ ...task, caller: 'd' }), { code: 'SCOPE_DENIED' });
    await assert.rejects(store.post({ ...task, reviewer: 'd' }), { code: 'INVALID_REQUEST' });
    await assert.rejects(store.post({ ...task, joinGroup: 'batch' }), { code: 'INVALID_REQUEST' });
    const assigned = await store.post(task);
    const submit = { caller: 'b', kind: 'review_request', reviewAction: 'submit', body: 'check',
      replyToSeq: assigned.message.seq, artifactRef: 'v1', idempotencyKey: 'first' };
    await assert.rejects(store.post({ ...submit, caller: 'd' }), { code: 'SCOPE_DENIED' });
    await assert.rejects(store.post({ ...submit, mentions: ['d'] }), { code: 'INVALID_REQUEST' });
    const held = await store.post({ ...submit, reviewGateFailed: true, idempotencyKey: 'blocked' });
    assert.equal(held.message.review, undefined);
    assert.deepEqual(held.plannedWakes, []);
    const sent = await store.post(submit);
    assert.deepEqual(sent.message.mentions, ['c']);
    const restored = await SwarmStore.open({ filePath, now });
    assert.equal((await restored.post(submit)).message.seq, sent.message.seq);
    await assert.rejects(restored.post({ ...submit, artifactRef: 'v2' }), { code: 'CONFLICT' });
    const verdict = { caller: 'c', kind: 'result', replyToSeq: sent.message.seq, body: 'verified', reviewAction: 'pass' };
    await assert.rejects(restored.post({ ...verdict, caller: 'b' }), { code: 'SCOPE_DENIED' });
    await assert.rejects(restored.post({ ...verdict, caller: 'd' }), { code: 'SCOPE_DENIED' });
    const changes = await restored.post({ ...verdict, kind: 'handoff', reviewAction: 'changes' });
    await assert.rejects(restored.post(verdict), { code: 'CONFLICT' });
    const retry = { ...submit, replyToSeq: changes.message.seq, idempotencyKey: 'second' };
    await assert.rejects(restored.post(retry), { code: 'INVALID_REQUEST' });
    const next = await restored.post({ ...retry, artifactRef: 'v2' });
    const answers = await Promise.allSettled([1, 2].map((i) => restored.post({ ...verdict,
      replyToSeq: next.message.seq, idempotencyKey: `pass-${i}` })));
    assert.equal(answers.filter((r) => r.status === 'fulfilled').length, 1);
    const turn = await restored.beginTurn(SWARM_COORDINATOR_NAME, 'inbox');
    assert.deepEqual(turn.messages.map((m) => m.body), ['verified']);
    assert.equal(turn.messages[0].review.artifactRef, 'v2');
    assert.equal(turn.messages[0].review.taskSeq, assigned.message.seq);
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

  it('gives workers a narrow inbox that folds unrelated peer chatter while preserving mentions, @all, and replies to own posts', async () => {
    const { store } = await makeStore({ charter: 'Shared contract: src/types.ts' });
    assert.equal(store.readSwarmRecord().charter, 'Shared contract: src/types.ts');

    const w1Spawn = await spawnWorker(store, 'w1');
    assert.equal(w1Spawn.member.scopeSummary, 'brief for w1');
    await spawnWorker(store, 'w2');
    await spawnWorker(store, 'rev', { permission: 'read_only', workspaceMode: 'inherit' });

    // Consume w1's initial brief turn and let w1 post a question.
    await store.beginTurn('w1');
    const w1Post = await store.post({
      caller: 'w1',
      kind: 'question',
      body: 'should parser return AST?',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    await store.endTurn('w1', { outcome: 'succeeded', hadExternalEvidence: true });

    // Unrelated chatter between w2, rev, and host blocker targeting w2.
    await store.post({ caller: 'w2', kind: 'status_update', body: 'w2 noisy progress', mentions: [] });
    await store.post({
      caller: 'w2',
      kind: 'review_request',
      body: 'w2 private review with rev',
      mentions: ['rev'],
    });
    await store.post({
      caller: null,
      kind: 'blocker',
      body: 'w2 gate failed',
      mentions: ['w2'],
    });

    // Relevant messages for w1: reply to w1's post, @all broadcast, and direct @w1 directive.
    await store.post({
      caller: SWARM_COORDINATOR_NAME,
      kind: 'ack',
      body: 'yes return AST (reply without mention)',
      mentions: [],
      replyToSeq: w1Post.message.seq,
    });
    await store.post({
      caller: SWARM_COORDINATOR_NAME,
      kind: 'directive',
      body: 'everyone sync contract',
      mentions: ['all'],
    });
    await store.post({
      caller: SWARM_COORDINATOR_NAME,
      kind: 'directive',
      body: 'w1 finish tests',
      mentions: ['w1'],
    });

    const w1Env = await store.beginTurn('w1');
    const w1Bodies = w1Env.messages.map((m) => m.body);
    assert.ok(w1Bodies.includes('yes return AST (reply without mention)'));
    assert.ok(w1Bodies.includes('everyone sync contract'));
    assert.ok(w1Bodies.includes('w1 finish tests'));
    assert.equal(w1Bodies.includes('w2 noisy progress'), false);
    assert.equal(w1Bodies.includes('w2 private review with rev'), false);
    assert.equal(w1Bodies.includes('w2 gate failed'), false);
    assert.ok(w1Env.foldedCount >= 3, 'unrelated peer chatter is folded out of worker delta');

    // Coordinator still retains global visibility across all unread posts.
    const coordEnv = await store.beginTurn(SWARM_COORDINATOR_NAME);
    const coordBodies = coordEnv.messages.map((m) => m.body);
    assert.ok(coordBodies.includes('w2 noisy progress'));
    assert.ok(coordBodies.includes('w2 private review with rev'));
    assert.ok(coordBodies.includes('w1 finish tests'));
  });
});

describe('anti-loop guards', () => {
  it('pauses a text-only ping-pong edge and escalates to the coordinator', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');
    await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded', hadExternalEvidence: false });
    await store.endTurn('w1', { outcome: 'succeeded', hadExternalEvidence: false });

    let last;
    for (let hop = 1; hop <= SWARM_TEXT_ONLY_HARD_PAUSE_HOPS; hop += 1) {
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
    for (let hop = 1; hop <= SWARM_TEXT_ONLY_SOFT_WARN_HOPS; hop += 1) {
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
    for (let hop = 1; hop <= SWARM_DEFAULT_PAIR_HARD_CAP + 1; hop += 1) {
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

  /** Alternating coordinator <-> w1 handoffs, one rate-limit window apart; returns the last post. */
  async function pingPong(store, advance, hops) {
    let last;
    for (let hop = 1; hop <= hops; hop += 1) {
      advance(61_000);
      const fromCoordinator = hop % 2 === 1;
      last = await store.post({
        caller: fromCoordinator ? SWARM_COORDINATOR_NAME : 'w1',
        kind: 'handoff',
        body: `hop ${hop}`,
        mentions: [fromCoordinator ? 'w1' : SWARM_COORDINATOR_NAME],
      });
    }
    return last;
  }
  const PAIR = canonicalPairKey(SWARM_COORDINATOR_NAME, 'w1');

  it('counts pair hops per window, so steady long-running traffic never trips the cap', async () => {
    const { store, advance } = await makeStore({ loopPolicy: { pairHardCap: 5 } });
    await spawnWorker(store, 'w1');

    assert.equal((await pingPong(store, advance, 4)).breakers.length, 0);
    advance(SWARM_PAIR_HOP_WINDOW_MS);
    assert.equal((await pingPong(store, advance, 5)).breakers.length, 0);
    assert.equal(store.readEdges().find((e) => e.pairKey === PAIR).totalHops, 5);
    const tripped = await pingPong(store, advance, 1);
    assert.equal(tripped.breakers[0].reason, 'PAIR_HARD_CAP');
  });

  it('restarts every pair window on a budget refill without reopening paused edges', async () => {
    const { store, advance } = await makeStore({ loopPolicy: { pairHardCap: 3 } });
    await spawnWorker(store, 'w1');

    await pingPong(store, advance, 3);
    await store.refillBudget();
    assert.equal(store.readEdges()[0].totalHops, 0);
    assert.equal((await pingPong(store, advance, 3)).breakers.length, 0);
    assert.equal((await pingPong(store, advance, 1)).breakers[0].reason, 'PAIR_HARD_CAP');
    await store.refillBudget();
    assert.equal(store.readEdges()[0].paused, true);
  });

  it('reopens a paused edge only on an explicit operator release', async () => {
    const { store, advance } = await makeStore({ loopPolicy: { pairHardCap: 3 } });
    await spawnWorker(store, 'w1');

    assert.equal((await pingPong(store, advance, 4)).breakers[0].reason, 'PAIR_HARD_CAP');
    advance(SWARM_PAIR_HOP_WINDOW_MS * 2);
    const blocked = await pingPong(store, advance, 1);
    assert.ok(blocked.skipped.some((s) => s.reason === 'edge_paused'));

    const released = await store.releaseEdge(PAIR);
    assert.equal(released.paused, false);
    assert.equal(released.pauseReason, null);
    assert.equal(released.totalHops, 0);
    const resumed = await pingPong(store, advance, 1);
    assert.equal(resumed.plannedWakes.length, 1);

    await assert.rejects(
      () => store.releaseEdge('ghost|w1'),
      (error) => error instanceof SwarmError && error.code === 'NOT_FOUND',
    );
  });

  it('changes the pair cap at runtime and releases edges the new cap no longer trips', async () => {
    const { store, advance, filePath, now } = await makeStore({ loopPolicy: { pairHardCap: 3 } });
    await spawnWorker(store, 'w1');
    await pingPong(store, advance, 4);

    const tighter = await store.updateLoopPolicy({ pairHardCap: 2 });
    assert.equal(tighter.releasedEdges.length, 0);

    const off = await store.updateLoopPolicy({ pairHardCap: 0 });
    assert.equal(off.swarm.loopPolicy.pairHardCap, 0);
    assert.deepEqual(off.releasedEdges.map((e) => e.pairKey), [PAIR]);
    assert.equal((await pingPong(store, advance, 12)).breakers.length, 0);

    const reopened = await SwarmStore.open({ filePath, now });
    assert.equal(reopened.readSwarmRecord().loopPolicy.pairHardCap, 0);

    const reset = await store.updateLoopPolicy({ pairHardCap: null });
    assert.equal(reset.swarm.loopPolicy, undefined);
    for (const bad of [{ pairHardCap: -1 }, { pairHardCap: 2.5 }, { textOnlySoftWarnHops: 0 }, { nope: 3 }, {}]) {
      await assert.rejects(
        () => store.updateLoopPolicy(bad),
        (error) => error instanceof SwarmError && error.code === 'INVALID_REQUEST',
      );
    }
  });

  it('pauses an edge when review_request rounds exceed maxReviewRoundsPerPair and escalates to coordinator', async () => {
    const { store, advance } = await makeStore();
    await spawnWorker(store, 'w1');
    await spawnWorker(store, 'rev', { permission: 'read_only', workspaceMode: 'inherit' });

    let last;
    for (let round = 1; round <= SWARM_DEFAULT_MAX_REVIEW_ROUNDS_PER_PAIR + 1; round += 1) {
      advance(61_000);
      last = await store.post({
        caller: 'w1',
        kind: 'review_request',
        body: `review round ${round}`,
        mentions: ['rev'],
      });
      if (round <= SWARM_DEFAULT_MAX_REVIEW_ROUNDS_PER_PAIR) {
        assert.equal(last.breakers.length, 0);
        assert.equal(last.plannedWakes.length, 1);
      }
    }

    assert.equal(last.breakers.length, 1);
    assert.equal(last.breakers[0].reason, 'REVIEW_ROUND_CAP');
    assert.equal(last.breakers[0].escalatedTo, SWARM_COORDINATOR_NAME);
    assert.ok(last.skipped.some((s) => s.reason === 'review_round_cap'));
    assert.ok(
      last.plannedWakes.some(
        (w) => w.memberName === SWARM_COORDINATOR_NAME && w.reason === 'breaker',
      ),
    );
  });

  it('honors custom loopPolicy overrides on SwarmStore.create', async () => {
    const { store } = await makeStore({
      loopPolicy: {
        textOnlySoftWarnHops: 2,
        textOnlyHardPauseHops: 3,
        maxReviewRoundsPerPair: 1,
      },
    });
    await spawnWorker(store, 'w1');
    await spawnWorker(store, 'rev', { permission: 'read_only', workspaceMode: 'inherit' });

    const r1 = await store.post({
      caller: 'w1',
      kind: 'review_request',
      body: 'round 1',
      mentions: ['rev'],
    });
    assert.equal(r1.breakers.length, 0);

    const r2 = await store.post({
      caller: 'w1',
      kind: 'review_request',
      body: 'round 2 exceeds custom cap of 1',
      mentions: ['rev'],
    });
    assert.equal(r2.breakers.length, 1);
    assert.equal(r2.breakers[0].reason, 'REVIEW_ROUND_CAP');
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

describe('fork-join barrier', () => {
  it('holds routine replies until every worker in the join_group completes, then wakes once at 0ms', async () => {
    const { store, filePath, now } = await makeStore();
    await store.post({
      caller: null,
      kind: 'brief',
      body: 'fan out',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    await store.beginTurn(SWARM_COORDINATOR_NAME);

    for (const name of ['w1', 'w2', 'w3']) {
      await store.spawnMember({
        caller: SWARM_COORDINATOR_NAME,
        name,
        brief: `task for ${name}`,
        adapterId: 'qoder',
        permission: 'workspace_full',
        workspaceMode: 'inherit',
        joinGroup: 'phase-1',
      });
    }

    const coordSettled = await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded' });
    assert.equal(coordSettled.member.state, 'waiting');
    assert.equal(coordSettled.requeue, false);
    assert.equal(store.readJoinGroups().length, 1);
    assert.deepEqual(store.readJoinGroups()[0].pendingMembers, ['w1', 'w2', 'w3']);

    // Verify joinGroups persist across reopen.
    const reopened = await SwarmStore.open({ filePath, now });
    assert.deepEqual(reopened.readJoinGroups(), store.readJoinGroups());

    const budgetBefore = store.readBudget().used;

    // w1 finishes: held by barrier, 0 wake budget spent.
    await store.beginTurn('w1');
    const r1 = await store.post({
      caller: 'w1',
      kind: 'result',
      body: 'w1=1',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(r1.plannedWakes.length, 0);
    assert.deepEqual(r1.skipped, [{ memberName: SWARM_COORDINATOR_NAME, reason: 'join_barrier' }]);
    assert.equal(store.readBudget().used, budgetBefore);
    const w1End = await store.endTurn('w1', { outcome: 'succeeded' });
    assert.equal(w1End.releasedWakes.length, 0);

    // w2 finishes: still held by barrier.
    await store.beginTurn('w2');
    const r2 = await store.post({
      caller: 'w2',
      kind: 'result',
      body: 'w2=2',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(r2.plannedWakes.length, 0);
    assert.deepEqual(r2.skipped, [{ memberName: SWARM_COORDINATOR_NAME, reason: 'join_barrier' }]);
    assert.equal(store.readBudget().used, budgetBefore);
    await store.endTurn('w2', { outcome: 'succeeded' });

    // w3 finishes: last pending member -> barrier releases immediately (delayMs=0, reason='join').
    await store.beginTurn('w3');
    const r3 = await store.post({
      caller: 'w3',
      kind: 'result',
      body: 'w3=3',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(r3.plannedWakes.length, 1);
    assert.equal(r3.plannedWakes[0].memberName, SWARM_COORDINATOR_NAME);
    assert.equal(r3.plannedWakes[0].delayMs, 0);
    assert.equal(r3.plannedWakes[0].reason, 'join');
    assert.equal(store.readJoinGroups().length, 0);
    assert.equal(store.readBudget().used, budgetBefore + 1, 'joined wake counts as 1 wake');
    await store.endTurn('w3', { outcome: 'succeeded' });

    // Coordinator receives all 3 results in one delta.
    const env = await store.beginTurn(SWARM_COORDINATOR_NAME);
    assert.ok(env);
    const bodies = env.messages.map((m) => m.body);
    assert.ok(bodies.includes('w1=1') && bodies.includes('w2=2') && bodies.includes('w3=3'));
  });

  it('handles fast-worker race while owner is still working and requeues when all finish before endTurn', async () => {
    const { store } = await makeStore();
    await store.post({
      caller: null,
      kind: 'brief',
      body: 'race',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    await store.beginTurn(SWARM_COORDINATOR_NAME);

    await store.spawnMember({
      caller: SWARM_COORDINATOR_NAME,
      name: 'w1',
      brief: 'fast w1',
      adapterId: 'qoder',
      permission: 'workspace_full',
      workspaceMode: 'inherit',
      joinGroup: 'race-g',
    });

    // w1 finishes BEFORE coordinator even spawns w2!
    await store.beginTurn('w1');
    const r1 = await store.post({
      caller: 'w1',
      kind: 'result',
      body: 'w1 early',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(r1.plannedWakes.length, 0);
    assert.equal(r1.skipped[0].reason, 'join_barrier');
    await store.endTurn('w1', { outcome: 'succeeded' });

    // Now coordinator spawns w2 into the same group and ends Turn 1.
    await store.spawnMember({
      caller: SWARM_COORDINATOR_NAME,
      name: 'w2',
      brief: 'slower w2',
      adapterId: 'qoder',
      permission: 'workspace_full',
      workspaceMode: 'inherit',
      joinGroup: 'race-g',
    });
    const end1 = await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded' });
    assert.equal(end1.requeue, false, 'coordinator sleeps until w2 finishes instead of waking early for w1');
    assert.equal(end1.member.state, 'waiting');

    // w2 finishes -> barrier releases with both w1 and w2 results.
    await store.beginTurn('w2');
    const r2 = await store.post({
      caller: 'w2',
      kind: 'result',
      body: 'w2 late',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(r2.plannedWakes.length, 1);
    assert.equal(r2.plannedWakes[0].reason, 'join');
    const env = await store.beginTurn(SWARM_COORDINATOR_NAME);
    assert.ok(env.messages.some((m) => m.body === 'w1 early'));
    assert.ok(env.messages.some((m) => m.body === 'w2 late'));

    // Also verify case where ALL workers finish before owner ends turn -> immediate requeue.
    await store.post({
      caller: SWARM_COORDINATOR_NAME,
      kind: 'directive',
      body: 'round 2',
      mentions: ['w1', 'w2'],
      joinGroup: 'round-2',
    });
    await store.endTurn('w2', { outcome: 'succeeded' });
    await store.beginTurn('w1');
    await store.post({ caller: 'w1', kind: 'result', body: 'r2-w1', mentions: [SWARM_COORDINATOR_NAME] });
    await store.endTurn('w1', { outcome: 'succeeded' });
    await store.beginTurn('w2');
    await store.post({ caller: 'w2', kind: 'result', body: 'r2-w2', mentions: [SWARM_COORDINATOR_NAME] });
    await store.endTurn('w2', { outcome: 'succeeded' });

    const end2 = await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded' });
    assert.equal(end2.requeue, true, 'all workers already done -> owner requeues immediately');
    assert.equal(store.readJoinGroups().length, 0);
  });

  it('lets blockers, questions, urgent posts and user messages bypass the barrier immediately', async () => {
    const { store } = await makeStore();
    await store.post({ caller: null, kind: 'brief', body: 'go', mentions: [SWARM_COORDINATOR_NAME] });
    await store.beginTurn(SWARM_COORDINATOR_NAME);
    for (const name of ['w1', 'w2']) {
      await store.spawnMember({
        caller: SWARM_COORDINATOR_NAME,
        name,
        brief: `work ${name}`,
        adapterId: 'qoder',
        permission: 'workspace_full',
        workspaceMode: 'inherit',
        joinGroup: 'g-bypass',
      });
    }
    await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded' });

    // Blocker bypasses barrier without marking w1 completed.
    const blocker = await store.post({
      caller: 'w1',
      kind: 'blocker',
      body: 'need API key',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(blocker.plannedWakes.length, 1);
    assert.deepEqual(store.readJoinGroups()[0].pendingMembers, ['w1', 'w2']);

    // User message bypasses barrier immediately.
    const userMsg = await store.post({
      caller: null,
      kind: 'directive',
      body: 'status?',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(userMsg.plannedWakes.length, 1);
    assert.equal(userMsg.plannedWakes[0].delayMs, 0);
  });

  it('releases the barrier without deadlocking if a worker finishes silently, fails, or is killed', async () => {
    const { store } = await makeStore();
    await store.post({ caller: null, kind: 'brief', body: 'go', mentions: [SWARM_COORDINATOR_NAME] });
    await store.beginTurn(SWARM_COORDINATOR_NAME);
    for (const name of ['w1', 'w2', 'w3']) {
      await store.spawnMember({
        caller: SWARM_COORDINATOR_NAME,
        name,
        brief: `work ${name}`,
        adapterId: 'qoder',
        permission: 'workspace_full',
        workspaceMode: 'inherit',
        joinGroup: 'g-safe',
      });
    }
    await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded' });

    // w1 fails.
    await store.beginTurn('w1');
    const failEnd = await store.endTurn('w1', { outcome: 'failed', error: 'boom' });
    assert.equal(failEnd.releasedWakes.length, 0);

    // w2 finishes silently without mentioning coordinator.
    await store.beginTurn('w2');
    const silentEnd = await store.endTurn('w2', { outcome: 'succeeded' });
    assert.equal(silentEnd.releasedWakes.length, 0);

    // w3 is killed -> last pending member gone -> releases coordinator wake!
    const killed = await store.killMember('w3');
    assert.equal(killed.releasedWakes.length, 1);
    assert.equal(killed.releasedWakes[0].memberName, SWARM_COORDINATOR_NAME);
    assert.equal(killed.releasedWakes[0].reason, 'join');
    assert.equal(store.readJoinGroups().length, 0);
  });

  it('does not prematurely settle a worker in a parent join_group while its depth-2 helper is active', async () => {
    const { store } = await makeStore();
    await store.post({ caller: null, kind: 'brief', body: 'go', mentions: [SWARM_COORDINATOR_NAME] });
    await store.beginTurn(SWARM_COORDINATOR_NAME);
    await store.spawnMember({
      caller: SWARM_COORDINATOR_NAME,
      name: 'w1',
      brief: 'delegate to helper',
      adapterId: 'qoder',
      permission: 'workspace_full',
      workspaceMode: 'inherit',
      joinGroup: 'g-nested',
    });
    await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded' });

    // w1 spawns depth-2 helper h1 and yields its turn while waiting for h1.
    await store.beginTurn('w1');
    await store.spawnMember({
      caller: 'w1',
      name: 'h1',
      brief: 'subtask',
      adapterId: 'dsh',
      permission: 'workspace_full',
      workspaceMode: 'inherit',
    });
    const w1Yield = await store.endTurn('w1', { outcome: 'succeeded' });
    assert.equal(w1Yield.releasedWakes.length, 0, 'w1 still has active helper h1');
    assert.deepEqual(store.readJoinGroups()[0].pendingMembers, ['w1']);

    // Once h1 finishes and w1 finishes and posts back, coordinator wakes.
    await store.beginTurn('h1');
    await store.post({ caller: 'h1', kind: 'result', body: 'sub-done', mentions: ['w1'] });
    await store.endTurn('h1', { outcome: 'succeeded' });

    await store.beginTurn('w1');
    const w1Post = await store.post({
      caller: 'w1',
      kind: 'result',
      body: 'all-done',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(w1Post.plannedWakes.length, 1);
    assert.equal(w1Post.plannedWakes[0].reason, 'join');
    assert.equal(store.readJoinGroups().length, 0);
  });

  it('wakes a caught-up owner with explicit notices for silent, failed, cancelled and killed workers', async () => {
    const { store } = await makeStore();
    await store.post({ caller: null, kind: 'brief', body: 'go', mentions: [SWARM_COORDINATOR_NAME] });
    await store.beginTurn(SWARM_COORDINATOR_NAME);
    await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded' });
    for (const name of ['w1', 'w2', 'w3', 'w4']) {
      await store.spawnMember({
        caller: SWARM_COORDINATOR_NAME,
        name,
        brief: `work ${name}`,
        adapterId: 'qoder',
        permission: 'workspace_full',
        workspaceMode: 'inherit',
        joinGroup: 'all-silent',
      });
    }

    // A user status message pulls the coordinator's board cursor up to the head before any
    // worker completes. Spawn briefs alone leave the owner ahead, which hid the original bug.
    await store.post({
      caller: null,
      kind: 'directive',
      body: 'status?',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    await store.beginTurn(SWARM_COORDINATOR_NAME, 'inbox', true);
    await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded' });
    const caughtUp = store.getMember(SWARM_COORDINATOR_NAME);
    const head = store.readBoardStats().headSeq;
    assert.equal(caughtUp.deliveredSeq, head);
    assert.equal(caughtUp.pendingWakeSeq, head);
    assert.equal(hasPendingSwarmWake(caughtUp), false);

    await store.beginTurn('w1', 'inbox', true);
    const w1 = await store.endTurn('w1', { outcome: 'succeeded', summary: 'w1 summary only' });
    assert.equal(w1.releasedWakes.length, 0);
    await store.beginTurn('w2', 'inbox', true);
    const w2 = await store.endTurn('w2', {
      outcome: 'failed',
      error: '  w2 exploded \n before posting  ',
    });
    assert.equal(w2.releasedWakes.length, 0);
    await store.beginTurn('w3', 'inbox', true);
    const w3 = await store.endTurn('w3', { outcome: 'cancelled', summary: 'w3 cancelled summary' });
    assert.equal(w3.releasedWakes.length, 0);
    await store.beginTurn('w4', 'inbox', true);
    const w4 = await store.killMember('w4');
    assert.equal(w4.releasedWakes.length, 1);
    assert.deepEqual(w4.releasedWakes[0], {
      memberName: SWARM_COORDINATOR_NAME,
      delayMs: 0,
      reason: 'join',
      fromSeq: head,
    });
    assert.equal(store.readJoinGroups().length, 0);

    const waiting = store.getMember(SWARM_COORDINATOR_NAME);
    assert.equal(waiting.pendingWakeSeq, head, 'completion notices must not fabricate board progress');
    assert.equal(waiting.deliveredSeq, head);
    assert.equal(hasPendingSwarmWake(waiting), true);
    assert.deepEqual(
      waiting.pendingJoinCompletions.map((notice) => [notice.memberName, notice.outcome, notice.detail]),
      [
        ['w1', 'succeeded', 'w1 summary only'],
        ['w2', 'failed', 'w2 exploded before posting'],
        ['w3', 'cancelled', 'w3 cancelled summary'],
        ['w4', 'killed', null],
      ],
    );

    const env = await store.beginTurn(SWARM_COORDINATOR_NAME, 'inbox', true);
    assert.ok(env, 'completion notices alone must admit a turn while the board cursor is caught up');
    assert.equal(env.toSeq, head);
    assert.equal(env.messages.length, 0);
    assert.deepEqual(
      env.joinCompletions.map((notice) => [notice.memberName, notice.outcome, notice.detail]),
      [
        ['w1', 'succeeded', 'w1 summary only'],
        ['w2', 'failed', 'w2 exploded before posting'],
        ['w3', 'cancelled', 'w3 cancelled summary'],
        ['w4', 'killed', null],
      ],
    );
    assert.equal(store.getMember(SWARM_COORDINATOR_NAME).pendingJoinCompletions, undefined);
    await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded' });
    assert.equal(
      await store.beginTurn(SWARM_COORDINATOR_NAME, 'inbox', true),
      null,
      'notices are consumed once and do not spin the owner',
    );
  });

  it('keeps silent notices across posts, busy owners and reopen without synthetic board posts', async () => {
    const { store, filePath, now } = await makeStore();
    await store.post({ caller: null, kind: 'brief', body: 'go', mentions: [SWARM_COORDINATOR_NAME] });
    await store.beginTurn(SWARM_COORDINATOR_NAME);
    await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded' });
    for (const name of ['w1', 'w2']) {
      await store.spawnMember({
        caller: SWARM_COORDINATOR_NAME,
        name,
        brief: `mixed ${name}`,
        adapterId: 'qoder',
        permission: 'workspace_full',
        workspaceMode: 'inherit',
        joinGroup: 'mixed',
      });
    }
    await store.post({ caller: null, kind: 'directive', body: 'drain', mentions: [SWARM_COORDINATOR_NAME] });
    await store.beginTurn(SWARM_COORDINATOR_NAME, 'inbox', true);
    await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded' });

    // w1 leaves silently; its notice belongs to the still-pending group and survives reopen.
    await store.beginTurn('w1', 'inbox', true);
    await store.endTurn('w1', { outcome: 'succeeded', summary: 'w1 spoken only in its final text' });
    const mid = await SwarmStore.open({ filePath, now });
    const pendingGroup = mid.readJoinGroups().find((group) => group.id === 'mixed');
    assert.deepEqual(pendingGroup.pendingMembers, ['w2']);
    assert.deepEqual(
      pendingGroup.unpostedCompletions.map((notice) => [notice.memberName, notice.detail]),
      [['w1', 'w1 spoken only in its final text']],
    );

    // w2 closes the barrier through the router with a real result post. w1's notice must move
    // to the owner instead of disappearing with the removed group.
    await store.beginTurn('w2', 'inbox', true);
    const posted = await store.post({
      caller: 'w2',
      kind: 'result',
      body: 'w2 posted result',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(posted.plannedWakes.length, 1);
    assert.equal(posted.plannedWakes[0].reason, 'join');
    const headAfterPost = store.readBoardStats().headSeq;
    const mixedEnv = await store.beginTurn(SWARM_COORDINATOR_NAME, 'inbox', true);
    assert.deepEqual(mixedEnv.messages.map((message) => message.body), ['w2 posted result']);
    assert.deepEqual(
      mixedEnv.joinCompletions.map((notice) => [notice.memberName, notice.detail]),
      [['w1', 'w1 spoken only in its final text']],
      'the worker whose own post delivered the wake is not reported as silent',
    );
    await store.endTurn('w2', { outcome: 'succeeded' });
    await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded' });

    // A worker finishing while its owner is mid-turn keeps the notice for the owner's requeue.
    await store.spawnMember({
      caller: SWARM_COORDINATOR_NAME,
      name: 'w3',
      brief: 'busy owner work',
      adapterId: 'qoder',
      permission: 'workspace_full',
      workspaceMode: 'inherit',
      joinGroup: 'busy-owner',
    });
    await store.post({
      caller: null,
      kind: 'directive',
      body: 'keep owner busy',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.ok(await store.beginTurn(SWARM_COORDINATOR_NAME, 'inbox', true));
    await store.beginTurn('w3', 'inbox', true);
    const w3 = await store.endTurn('w3', { outcome: 'succeeded', summary: 'w3 finished while busy' });
    assert.equal(w3.releasedWakes.length, 0, 'a working owner cannot be woken mid-turn');
    assert.equal(store.readJoinGroups().length, 1);
    const ownerEnd = await store.endTurn(SWARM_COORDINATOR_NAME, { outcome: 'succeeded' });
    assert.equal(ownerEnd.requeue, true);
    assert.equal(ownerEnd.member.state, 'queued');
    assert.equal(store.readJoinGroups().length, 0);
    assert.equal(store.readBoardStats().headSeq, headAfterPost + 2, 'no synthetic board posts');

    const reopened = await SwarmStore.open({ filePath, now });
    assert.deepEqual(
      reopened.getMember(SWARM_COORDINATOR_NAME).pendingJoinCompletions
        .map((notice) => [notice.memberName, notice.outcome, notice.detail]),
      [['w3', 'succeeded', 'w3 finished while busy']],
    );
    const requeuedEnv = await reopened.beginTurn(SWARM_COORDINATOR_NAME, 'inbox', true);
    assert.ok(requeuedEnv);
    assert.equal(requeuedEnv.messages.length, 0);
    assert.deepEqual(
      requeuedEnv.joinCompletions.map((notice) => [notice.memberName, notice.detail]),
      [['w3', 'w3 finished while busy']],
    );
  });
});
