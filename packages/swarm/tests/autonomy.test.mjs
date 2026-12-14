import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, describe, it } from 'node:test';
import { SwarmError, SwarmStore } from '../dist/index.js';

const tempDirs = [];

after(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

async function makeStore(input = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-swarm-autonomy-'));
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
      ...input,
    },
  );
  return { store, filePath, dir, advance: (ms) => { clock += ms; } };
}

function spawnInput(overrides = {}) {
  return {
    caller: 'coordinator',
    name: 'w1',
    brief: 'build the parser module',
    adapterId: 'qoder',
    permission: 'workspace_full',
    workspaceMode: 'worktree',
    ...overrides,
  };
}

describe('swarm autonomy proposals', () => {
  it('keeps standby briefs unread across park, approval and reopen until the first task', async () => {
    const { store, filePath } = await makeStore({ autonomyMode: 'supervised' });
    const args = spawnInput({ standby: true, idempotencyKey: 'standby' });
    await store.proposeMember(args);
    await assert.rejects(() => store.proposeMember({ ...args, standby: false }), /different payload/);
    await store.approveProposedMembers(['w1'], 'waiting');
    const approved = await SwarmStore.open({ filePath });
    const result = await approved.approveProposedMembers(['w1'], 'start');
    assert.equal(result.briefMessages.length, 1);
    assert.deepEqual(result.plannedWakes, []);
    assert.equal(approved.snapshot().budget.used, 0);
    const resumed = await SwarmStore.open({ filePath });
    assert.equal(await resumed.beginTurn('w1'), null);
    await resumed.post({ caller: 'coordinator', kind: 'directive', body: 'do it', mentions: ['w1'] });
    const first = await resumed.beginTurn('w1', 'inbox');
    assert.deepEqual(first.messages.map(m => m.body), [args.brief, 'do it']);
  });

  it('rejects malformed standby flags and cannot leave a join waiting for an idle member', async () => {
    const { store } = await makeStore();
    await assert.rejects(() => store.spawnMember(spawnInput({ standby: 'false' })), /boolean/);
    await assert.rejects(() => store.spawnMember(spawnInput({ standby: true, joinGroup: 'batch' })), /standby/);
    assert.equal(store.readSwarmRecord().boardHeadSeq, 0);
    assert.deepEqual(store.readJoinGroups(), []);
  });

  it('records a proposal with no session, worktree, board row, budget or wake', async () => {
    const { store } = await makeStore({ autonomyMode: 'supervised' });
    assert.equal(store.readSwarmRecord().autonomyMode, 'supervised');

    const proposed = await store.proposeMember(spawnInput({ joinGroup: 'batch-1' }));
    assert.equal(proposed.member.state, 'proposed');
    assert.equal(proposed.member.sessionId, null);
    assert.equal(proposed.member.worktreePath, null);
    assert.equal(proposed.member.branch, null);
    assert.equal(proposed.member.brief, 'build the parser module');
    assert.equal(proposed.member.joinGroup, 'batch-1');
    assert.equal(proposed.joinGroup, 'batch-1');

    const snapshot = store.snapshot();
    assert.equal(snapshot.swarm.boardHeadSeq, 0, 'a proposal never appends a brief to the board');
    assert.equal(snapshot.swarm.epochWakeCount, 0, 'a proposal consumes no wake budget');
    assert.equal(snapshot.budget.used, 0);
    assert.equal(snapshot.joinGroups.length, 0, 'the Fork-Join barrier is registered only on approval');
    assert.equal(store.readBoard({ limit: 200 }).length, 0);
    assert.equal(snapshot.members.length, 2);

    // Mentioning a proposal is a skip, never a wake.
    const routed = await store.post({
      caller: 'coordinator',
      kind: 'directive',
      body: 'ping',
      mentions: ['w1'],
    });
    assert.equal(routed.plannedWakes.length, 0);
    assert.deepEqual(routed.skipped, [{ memberName: 'w1', reason: 'proposed' }]);
    const afterPost = store.getMember('w1');
    assert.equal(afterPost.pendingWakeSeq, 0);

    await assert.rejects(() => store.beginTurn('w1'), /pending proposal/);
    await assert.rejects(() => store.spawnMember(spawnInput({ name: 'w1' })), /already exists/);
    await assert.rejects(
      () => store.proposeMember(spawnInput({ name: 'bad name' })),
      /Member name must match/,
    );
    await assert.rejects(
      () => store.proposeMember(spawnInput({ name: 'w2', adapterId: 'cli-unknown' })),
      /not in this swarm's allowed adapters/,
    );
    await assert.rejects(
      () => store.proposeMember(spawnInput({ name: 'w3', permission: 'sudo' })),
      /Unknown permission/,
    );
    await assert.rejects(
      () => store.proposeMember(spawnInput({ name: 'w4', permission: 'read_only', workspaceMode: 'worktree' })),
      /read_only members cannot use an isolated worktree/,
    );
  });

  it('replays a propose idempotency key and refuses a replayed key after approval', async () => {
    const { store } = await makeStore({ autonomyMode: 'supervised' });
    const first = await store.proposeMember(spawnInput({ idempotencyKey: 'k1' }));
    const replay = await store.proposeMember(spawnInput({ idempotencyKey: 'k1' }));
    assert.equal(replay.member.memberId, first.member.memberId);
    await assert.rejects(
      () => store.proposeMember(spawnInput({ idempotencyKey: 'k1', brief: 'different brief' })),
      /already used with a different payload/,
    );
    await store.approveProposedMembers(['w1'], 'start');
    await assert.rejects(
      () => store.proposeMember(spawnInput({ idempotencyKey: 'k1' })),
      /no longer pending/,
    );
  });

  it('approve(start) posts briefs and binds one batch to a single Fork-Join barrier that wakes once', async () => {
    const { store } = await makeStore({ autonomyMode: 'supervised' });
    await store.proposeMember(spawnInput({ name: 'w1', brief: 'parser', joinGroup: 'batch-1' }));
    await store.proposeMember(
      spawnInput({ name: 'w2', brief: 'lexer', joinGroup: 'batch-1', workspaceMode: 'inherit' }),
    );

    const approved = await store.approveProposedMembers(['w1', 'w2'], 'start');
    assert.deepEqual(
      approved.approved.map((member) => member.state),
      ['spawning', 'spawning'],
    );
    assert.deepEqual(
      approved.briefMessages.map((message) => [message.seq, message.sender, message.mentions[0]]),
      [
        [1, 'coordinator', 'w1'],
        [2, 'coordinator', 'w2'],
      ],
    );
    assert.equal(approved.plannedWakes.length, 2);
    assert.deepEqual(approved.joinGroupIds, ['batch-1']);
    const groups = store.readJoinGroups();
    assert.equal(groups.length, 1, 'one group per owner + join_group id');
    assert.equal(groups[0].owner, 'coordinator');
    assert.deepEqual(groups[0].pendingMembers.slice().sort(), ['w1', 'w2']);

    // The first result is held by the barrier; the last one wakes the owner exactly once.
    const first = await store.post({
      caller: 'w1',
      kind: 'result',
      body: 'parser done',
      mentions: ['coordinator'],
    });
    assert.equal(first.plannedWakes.length, 0);
    assert.ok(first.skipped.some((skip) => skip.reason === 'join_barrier'));
    const second = await store.post({
      caller: 'w2',
      kind: 'result',
      body: 'lexer done',
      mentions: ['coordinator'],
    });
    assert.equal(second.plannedWakes.length, 1);
    assert.equal(second.plannedWakes[0].memberName, 'coordinator');
    assert.equal(second.plannedWakes[0].reason, 'join');
    assert.equal(store.readJoinGroups().length, 0);
  });

  it('approve(waiting) parks manual_step members with zero board rows and later start posts the brief', async () => {
    const { store } = await makeStore({ autonomyMode: 'manual_step' });
    await store.proposeMember(spawnInput({ name: 'w1', brief: 'hold this', joinGroup: 'batch-2' }));

    const parked = await store.approveProposedMembers(['w1'], 'waiting');
    assert.equal(parked.approved.length, 1);
    assert.equal(parked.approved[0].state, 'waiting');
    assert.equal(parked.approved[0].sessionId, null);
    assert.equal(parked.briefMessages.length, 0, 'parking must not post a brief');
    assert.equal(parked.plannedWakes.length, 0, 'parking must not schedule a first turn');
    assert.equal(store.readSwarmRecord().boardHeadSeq, 0);
    assert.equal(store.readBudget().used, 0);
    assert.equal(store.readJoinGroups().length, 0);
    assert.equal(store.getMember('w1').state, 'waiting');

    const started = await store.approveProposedMembers(['w1'], 'start');
    assert.equal(started.approved[0].state, 'spawning');
    assert.equal(started.briefMessages.length, 1);
    assert.equal(started.briefMessages[0].body, 'hold this');
    assert.deepEqual(started.joinGroupIds, ['batch-2']);
    assert.equal(store.readJoinGroups()[0].pendingMembers.length, 1);
  });

  it('discard removes proposals atomically and posts feedback to the proposer as a directive', async () => {
    const { store } = await makeStore({ autonomyMode: 'supervised' });
    await store.proposeMember(spawnInput({ name: 'w1', brief: 'first draft' }));
    await store.proposeMember(spawnInput({ name: 'w2', brief: 'second draft' }));

    const discarded = await store.discardProposedMembers(['w1'], 'use a smaller scope');
    assert.deepEqual(discarded.discarded.map((member) => member.name), ['w1']);
    assert.ok(discarded.directiveMessage);
    assert.equal(discarded.directiveMessage.kind, 'directive');
    assert.deepEqual(discarded.directiveMessage.mentions, ['coordinator']);
    assert.match(discarded.directiveMessage.body, /use a smaller scope/);
    assert.match(discarded.directiveMessage.body, /w1/);
    assert.equal(discarded.plannedWakes.length, 1);
    assert.equal(discarded.plannedWakes[0].memberName, 'coordinator');
    assert.throws(() => store.getMember('w1'), /Unknown member/);
    assert.equal(store.listMembers().some((member) => member.name === 'w1'), false);

    const headAfterDirective = store.readSwarmRecord().boardHeadSeq;
    const silent = await store.discardProposedMembers(['w2'], null);
    assert.equal(silent.directiveMessage, null);
    assert.equal(store.readSwarmRecord().boardHeadSeq, headAfterDirective);
    assert.equal(store.listMembers().length, 1);

    await assert.rejects(() => store.discardProposedMembers(['ghost'], null), /Unknown proposal/);
    await assert.rejects(
      () => store.discardProposedMembers(['coordinator'], null),
      /not a pending proposal/,
    );
    await assert.rejects(() => store.discardProposedMembers([], null), /must not be an empty list/);
  });

  it('updateProposedMember edits a pending proposal and rejects non-proposed or illegal targets', async () => {
    const { store } = await makeStore({ autonomyMode: 'supervised' });
    await store.proposeMember(spawnInput({ name: 'w1' }));

    const updated = await store.updateProposedMember('w1', {
      brief: 'revised scope',
      model: 'qoder-max',
      reasoningEffort: null,
      permission: 'read_only',
      workspaceMode: 'inherit',
    });
    assert.equal(updated.brief, 'revised scope');
    assert.equal(updated.scopeSummary, 'revised scope');
    assert.equal(updated.model, 'qoder-max');
    assert.equal(updated.reasoningEffort, null);
    assert.equal(updated.permission, 'read_only');
    assert.equal(updated.workspaceMode, 'inherit');

    await assert.rejects(
      () => store.updateProposedMember('w1', { permission: 'workspace_full', adapterId: 'unknown-cli' }),
      /not in this swarm's allowed adapters/,
    );
    await assert.rejects(
      () => store.updateProposedMember('w1', { workspaceMode: 'worktree' }),
      /read_only members cannot use an isolated worktree/,
    );
    await assert.rejects(
      () => store.updateProposedMember('coordinator', { brief: 'nope' }),
      /not a pending proposal/,
    );
    await assert.rejects(
      () => store.updateProposedMember('w1', { brief: '   ' }),
      /must not be empty/,
    );
  });

  it('switches autonomy mid-run and persists it across reopen', async () => {
    const { store, filePath } = await makeStore();
    assert.equal(store.readSwarmRecord().autonomyMode, 'autonomous');
    await store.setAutonomyMode('supervised');
    assert.equal(store.readSwarmRecord().autonomyMode, 'supervised');
    await assert.rejects(() => store.setAutonomyMode('yolo'), /autonomyMode must be one of/);

    const reopened = await SwarmStore.open({ filePath });
    assert.equal(reopened.readSwarmRecord().autonomyMode, 'supervised');
  });

  it('loads an old snapshot without autonomyMode as autonomous and still rejects corrupt values', async () => {
    const { store, filePath } = await makeStore({ autonomyMode: 'supervised' });
    await store.proposeMember(spawnInput({ name: 'w1', joinGroup: 'batch-9' }));

    const state = JSON.parse(await fs.readFile(filePath, 'utf8'));
    delete state.swarm.autonomyMode;
    // Old snapshots never had proposal fields on ordinary members.
    delete state.members[0].brief;
    delete state.members[0].joinGroup;
    await fs.writeFile(filePath, JSON.stringify(state), 'utf8');

    const reopened = await SwarmStore.open({ filePath });
    assert.equal(reopened.readSwarmRecord().autonomyMode, 'autonomous');
    assert.equal(reopened.getMember('w1').state, 'proposed');
    assert.equal(reopened.getMember('w1').brief, 'build the parser module');
    assert.equal(reopened.getMember('coordinator').brief, undefined);

    await fs.writeFile(
      filePath,
      JSON.stringify({ ...state, swarm: { ...state.swarm, autonomyMode: 'sometimes' } }),
      'utf8',
    );
    await assert.rejects(() => SwarmStore.open({ filePath }), /autonomyMode must be one of/);

    await fs.writeFile(
      filePath,
      JSON.stringify({
        ...state,
        members: [state.members[0], { ...state.members[1], sessionId: 'sess-1' }],
      }),
      'utf8',
    );
    await assert.rejects(() => SwarmStore.open({ filePath }), /proposed but already owns a session/);
  });

  it('keeps the kernel error codes stable for illegal proposal operations', async () => {
    const { store } = await makeStore({ autonomyMode: 'supervised' });
    await store.proposeMember(spawnInput({ name: 'w1' }));
    await assert.rejects(
      () => store.approveProposedMembers(['w1'], 'later'),
      (error) => error instanceof SwarmError && error.code === 'INVALID_REQUEST',
    );
    await assert.rejects(
      () => store.approveProposedMembers([], 'start'),
      (error) => error instanceof SwarmError && error.code === 'INVALID_REQUEST',
    );
    await assert.rejects(
      () => store.approveProposedMembers(['coordinator'], 'start'),
      (error) => error instanceof SwarmError && error.code === 'STATE_CONFLICT',
    );
    const all = await store.approveProposedMembers(undefined, 'waiting');
    assert.deepEqual(all.approved.map((member) => member.state), ['waiting']);
  });
});
