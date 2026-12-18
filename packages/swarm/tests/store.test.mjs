import assert from 'node:assert/strict';
import { promises as disk } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, describe, it } from 'node:test';
import { SWARM_COORDINATOR_NAME, SwarmGoalConflictError, SwarmStore, parseSwarmGoalUpdate } from '../dist/index.js';

const tempDirs = [];

after(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

async function makeStore(options = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-swarm-store-'));
  tempDirs.push(dir);
  const filePath = path.join(dir, 'swarm.json');
  let clock = Date.parse('2026-12-11T00:00:00.000Z');
  const now = () => new Date(clock);
  const store = await SwarmStore.create(
    {
      filePath,
      now,
      ...(options.maxLiveBoardMessages ? { maxLiveBoardMessages: options.maxLiveBoardMessages } : {}),
      ...(options.boardArchiveChunk ? { boardArchiveChunk: options.boardArchiveChunk } : {}),
    },
    {
      projectId: 'proj',
      hostSessionId: 'sess-host',
      coordinatorAdapterId: 'antigravity',
      allowedAdapters: ['antigravity', 'qoder'],
      ...(options.input ?? {}),
    },
  );
  return { store, filePath, dir, now };
}

async function readLog(filePath) {
  const raw = await fs.readFile(`${filePath}.board.jsonl`, 'utf8');
  return raw
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));
}

async function countLogLines(filePath) {
  return (await readLog(filePath)).length;
}

describe('swarm store durability', () => {
  it('persists a second mutation made while the first state rename is in flight', async (t) => {
    const { store, filePath } = await makeStore();
    const rename = disk.rename;
    let second;
    t.mock.method(disk, 'rename', async (from, to) => {
      if (to === filePath && !second) second = store.setStatus('closed');
      return rename(from, to);
    });
    syncBuiltinESMExports();
    t.after(() => {
      t.mock.restoreAll();
      syncBuiltinESMExports();
    });
    await store.setStatus('paused');
    assert.ok(second);
    await second;
    const reopened = await SwarmStore.open({ filePath });
    assert.equal(reopened.readSwarmRecord().status, 'closed');
  });

  it('preserves live post and spawn retries across batched archive rotation and restart', async () => {
    const { store, filePath } = await makeStore({ maxLiveBoardMessages: 4, boardArchiveChunk: 2 });
    const spawn = {
      caller: SWARM_COORDINATOR_NAME, name: 'w1', brief: 'review', adapterId: 'qoder',
      permission: 'read_only', idempotencyKey: 'create',
    };
    const post = {
      caller: null, kind: 'status_update', body: 'tail', mentions: [], idempotencyKey: 'tail',
    };
    const [, created, posted] = await Promise.all([
      Promise.all(Array.from({ length: 6 }, (_, i) =>
        store.post({ ...post, body: String(i), idempotencyKey: String(i) }))),
      store.spawnMember(spawn), store.post(post),
    ]);
    const reopened = await SwarmStore.open({ filePath });
    assert.equal(reopened.readBoardStats().archivedThroughSeq, 4);
    assert.deepEqual(await reopened.post(post), posted);
    assert.deepEqual(await reopened.spawnMember(spawn), created);
    await assert.rejects(reopened.post({ ...post, body: 'changed' }), /different payload/);
    assert.equal(reopened.readBoardStats().headSeq, 8);
  });

  it('routes replies to archived and live parents even outside the unread window', async () => {
    const { store, filePath } = await makeStore({ maxLiveBoardMessages: 4, boardArchiveChunk: 2 });
    await store.spawnMember({
      caller: SWARM_COORDINATOR_NAME, name: 'w1', brief: 'review', adapterId: 'qoder', permission: 'read_only',
    });
    const post = { caller: 'w1', kind: 'status_update', mentions: [], body: 'parent' };
    await store.post(post);
    await store.beginTurn('w1');
    await store.endTurn('w1', { outcome: 'succeeded' });
    for (const replyToSeq of [2, 1, 2, null, 6, 999]) {
      await store.post({ ...post, caller: replyToSeq === null ? 'w1' : SWARM_COORDINATOR_NAME, replyToSeq });
    }
    await store.post({ caller: null, kind: 'directive', body: 'wake', mentions: ['w1'] });
    const reopened = await SwarmStore.open({ filePath });
    const turn = await reopened.beginTurn('w1');
    assert.deepEqual(turn.messages.map((m) => m.seq), [3, 5, 7, 9]);
    assert.equal(turn.foldedCount, 3);
    assert.deepEqual(turn.foldedSeqRange, [4, 8]);
    const page = reopened.readBoard({ fromSeq: 2, sender: SWARM_COORDINATOR_NAME, limit: 2 });
    assert.deepEqual(page.map((m) => m.seq), [3, 4]);
    page[0].mentions.push('w1');
    assert.deepEqual(reopened.readMessage(3).mentions, []);
  });

  it('keeps concurrent writes complete and in mutation order', async () => {
    const { store, filePath } = await makeStore();
    const total = 25;

    const results = await Promise.all(
      Array.from({ length: total }, (_, index) =>
        store.post({
          caller: null,
          kind: 'status_update',
          body: `message ${index}`,
          mentions: [],
          idempotencyKey: `k${index}`,
        }),
      ),
    );

    assert.deepEqual(
      results.map((result) => result.message.seq),
      Array.from({ length: total }, (_, index) => index + 1),
    );

    const lines = await readLog(filePath);
    assert.equal(lines.length, total, 'every concurrent post reached the board log exactly once');
    assert.deepEqual(
      lines.map((line) => line.message.seq),
      Array.from({ length: total }, (_, index) => index + 1),
    );
    assert.deepEqual(
      lines.map((line) => line.message.body),
      Array.from({ length: total }, (_, index) => `message ${index}`),
    );

    const reopened = await SwarmStore.open({ filePath });
    assert.equal(reopened.readBoard({ limit: 200 }).length, total);
    assert.equal(reopened.readBoardStats().headSeq, total);
  });

  it('recovers the head sequence when the state file lags behind the board log', async () => {
    const { store, filePath } = await makeStore();
    for (let index = 0; index < 3; index += 1) {
      await store.post({
        caller: null,
        kind: 'status_update',
        body: `message ${index}`,
        mentions: [],
      });
    }

    const state = JSON.parse(await fs.readFile(filePath, 'utf8'));
    state.swarm.boardHeadSeq = 0;
    state.swarm.updatedAt = '2020-01-01T00:00:00.000Z';
    await fs.writeFile(filePath, JSON.stringify(state, null, 2), 'utf8');

    const reopened = await SwarmStore.open({ filePath });
    assert.equal(reopened.readBoardStats().headSeq, 3);
    assert.equal(reopened.readBoard({ limit: 200 }).length, 3);

    const next = await reopened.post({
      caller: null,
      kind: 'status_update',
      body: 'after reopen',
      mentions: [],
    });
    assert.equal(next.message.seq, 4, 'a new post never reuses an existing sequence');
  });

  it('drops only an incomplete trailing record and reports it', async () => {
    const { store, filePath } = await makeStore();
    await store.post({ caller: null, kind: 'status_update', body: 'kept', mentions: [] });
    await fs.appendFile(`${filePath}.board.jsonl`, '{"v":2,"message":{"seq":2,"bo', 'utf8');

    const reopened = await SwarmStore.open({ filePath });
    assert.equal(reopened.readBoard({ limit: 200 }).length, 1);
    assert.equal(reopened.readOpenWarnings().length, 1);
    assert.match(reopened.readOpenWarnings()[0], /incomplete trailing record/);
  });

  it('refuses to open a board log that is corrupt in the middle', async () => {
    const { store, filePath } = await makeStore();
    await store.post({ caller: null, kind: 'status_update', body: 'one', mentions: [] });
    await store.post({ caller: null, kind: 'status_update', body: 'two', mentions: [] });
    const [first] = await readLog(filePath);
    await fs.appendFile(
      `${filePath}.board.jsonl`,
      `not json\n${JSON.stringify({ v: 2, message: { ...first.message, seq: 3 } })}\n`,
      'utf8',
    );

    await assert.rejects(() => SwarmStore.open({ filePath }), /Corrupt board log/);
  });
});

describe('swarm store idempotency', () => {
  it('replays an idempotent post without writing the board twice', async () => {
    const { store, filePath } = await makeStore();
    await store.spawnMember({
      caller: SWARM_COORDINATOR_NAME,
      name: 'w1',
      brief: 'brief for w1',
      adapterId: 'qoder',
      permission: 'workspace_full',
    });
    const input = {
      caller: SWARM_COORDINATOR_NAME,
      kind: 'directive',
      body: 'do it',
      mentions: ['w1'],
      idempotencyKey: 'k1',
    };

    const first = await store.post(input);
    const linesAfterFirst = await countLogLines(filePath);
    const second = await store.post(input);

    assert.deepEqual(second, first);
    assert.equal(await countLogLines(filePath), linesAfterFirst, 'the replay wrote nothing');
    assert.equal(store.readBoard({ limit: 200 }).length, 2, 'the brief plus the directive');

    const state = JSON.parse(await fs.readFile(filePath, 'utf8'));
    assert.equal(state.intents, undefined, 'the state file no longer carries intent records');
  });

  it('stores no body copy inside the idempotency record', async () => {
    const { store, filePath } = await makeStore();
    await store.post({
      caller: null,
      kind: 'status_update',
      body: 'a body that must not be duplicated',
      mentions: [],
      idempotencyKey: 'k1',
    });

    const [line] = await readLog(filePath);
    assert.ok(line.intent, 'the intent rides on the board record it created');
    assert.equal(line.intent.seq, line.message.seq);
    assert.equal(line.intent.requestHash.length, 64);
    assert.equal(JSON.stringify(line.intent).includes('must not be duplicated'), false);
  });

  it('replays a spawn before the duplicate-name check and rejects a different payload', async () => {
    const { store } = await makeStore();
    const input = {
      caller: SWARM_COORDINATOR_NAME,
      name: 'w1',
      brief: 'brief for w1',
      adapterId: 'qoder',
      permission: 'workspace_full',
      idempotencyKey: 'spawn-1',
    };

    const first = await store.spawnMember(input);
    assert.equal(first.member.name, 'w1');

    // #12: the idempotency replay now wins over the duplicate-name conflict, so a retried spawn
    // returns its original result instead of colliding with the member it already created.
    const replay = await store.spawnMember(input);
    assert.deepEqual(replay, first);
    assert.equal(store.listMembers().length, 2);

    // A different key for the same name is still a duplicate, and a different payload on the
    // original key is still a conflict: widening replay must not weaken either check.
    await assert.rejects(
      () => store.spawnMember({ ...input, idempotencyKey: 'spawn-2' }),
      (error) => error.code === 'CONFLICT' && /already exists/.test(error.message),
    );
    await assert.rejects(
      () => store.spawnMember({ ...input, brief: 'different brief' }),
      (error) => error.code === 'CONFLICT' && /different payload/.test(error.message),
    );
    assert.equal(store.listMembers().length, 2);
  });

  it('replays an idempotent post after a reopen', async () => {
    const { store, filePath } = await makeStore();
    const input = {
      caller: null,
      kind: 'directive',
      body: 'do it',
      mentions: [SWARM_COORDINATOR_NAME],
      idempotencyKey: 'k1',
    };
    const first = await store.post(input);

    const reopened = await SwarmStore.open({ filePath });
    const replayed = await reopened.post(input);
    assert.deepEqual(replayed, first);
    assert.equal(reopened.readBoard({ limit: 200 }).length, 1);
  });
});

describe('swarm store board archiving', () => {
  it('archives the oldest messages once the live board passes the cap', async () => {
    const { store, filePath } = await makeStore({
      maxLiveBoardMessages: 5,
      boardArchiveChunk: 2,
    });

    for (let index = 1; index <= 12; index += 1) {
      await store.post({
        caller: null,
        kind: 'status_update',
        body: `message ${index}`,
        mentions: [],
      });
    }

    const stats = store.readBoardStats();
    assert.equal(stats.headSeq, 12);
    assert.ok(stats.liveCount <= 6, `live board stayed bounded (got ${stats.liveCount})`);
    assert.ok(stats.archivedThroughSeq >= 2, 'the oldest messages were archived');

    const archiveRaw = await fs.readFile(`${filePath}.board.archive.jsonl`, 'utf8');
    const archived = archiveRaw
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line).message.seq);
    assert.deepEqual(archived, [1, 2, 3, 4, 5, 6]);

    const liveRaw = await readLog(filePath);
    assert.ok(
      liveRaw.every((line) => line.message.seq > stats.archivedThroughSeq),
      'the live log no longer carries archived messages',
    );

    const all = store.readBoard({ fromSeq: 1, limit: 200 });
    assert.deepEqual(
      all.map((message) => message.seq),
      Array.from({ length: 12 }, (_, index) => index + 1),
    );
    assert.deepEqual(
      all.map((message) => message.body),
      Array.from({ length: 12 }, (_, index) => `message ${index + 1}`),
    );

    const reopened = await SwarmStore.open({
      filePath,
      maxLiveBoardMessages: 5,
      boardArchiveChunk: 2,
    });
    assert.equal(reopened.readBoardStats().archivedThroughSeq, stats.archivedThroughSeq);
    assert.deepEqual(
      reopened.readBoard({ fromSeq: 1, limit: 200 }).map((message) => message.seq),
      all.map((message) => message.seq),
    );
  });

  it('still delivers an unread delta that reaches into the archive', async () => {
    const { store } = await makeStore({ maxLiveBoardMessages: 5, boardArchiveChunk: 2 });
    await store.spawnMember({
      caller: SWARM_COORDINATOR_NAME,
      name: 'w1',
      brief: 'brief for w1',
      adapterId: 'qoder',
      permission: 'workspace_full',
    });

    for (let index = 1; index <= 12; index += 1) {
      await store.post({
        caller: null,
        kind: 'directive',
        body: `message ${index}`,
        mentions: ['w1'],
      });
    }

    const envelope = await store.beginTurn('w1');
    assert.ok(envelope, 'the member has unread messages');
    assert.equal(envelope.fromSeq, 0);
    assert.equal(envelope.toSeq, 13);
    assert.ok(
      envelope.messages.some((message) => message.seq <= store.readBoardStats().archivedThroughSeq),
      'archived messages are still part of the delta',
    );
  });

  it('keeps the idempotency window bounded by the live board', async () => {
    const { store } = await makeStore({ maxLiveBoardMessages: 5, boardArchiveChunk: 2 });
    const input = {
      caller: null,
      kind: 'status_update',
      body: 'first',
      mentions: [],
      idempotencyKey: 'k1',
    };
    await store.post(input);

    // Five more messages keep the live board at 6, below the archive trigger (5 + 2).
    for (let index = 0; index < 5; index += 1) {
      await store.post({
        caller: null,
        kind: 'status_update',
        body: `noise ${index}`,
        mentions: [],
      });
    }

    const replayed = await store.post(input);
    assert.equal(replayed.message.seq, 1, 'the intent still replays while its record is live');

    // The next message pushes the live board to 7, which archives seq 1 and 2.
    await store.post({ caller: null, kind: 'status_update', body: 'trigger', mentions: [] });
    assert.ok(store.readBoardStats().archivedThroughSeq >= 1);

    const afterArchive = await store.post(input);
    assert.equal(
      afterArchive.message.seq,
      8,
      'an intent whose record was archived no longer blocks a new post',
    );
  });
});

describe('swarm store narrow reads', () => {
  it('agrees with snapshot() and readBoard()', async () => {
    const { store } = await makeStore();
    await store.spawnMember({
      caller: SWARM_COORDINATOR_NAME,
      name: 'w1',
      brief: 'brief for w1',
      adapterId: 'qoder',
      permission: 'workspace_full',
    });
    await store.post({
      caller: SWARM_COORDINATOR_NAME,
      kind: 'directive',
      body: 'go',
      mentions: ['w1'],
    });

    const snapshot = store.snapshot();

    assert.deepEqual(store.readBudget(), snapshot.budget);
    assert.deepEqual(store.readSwarmRecord(), snapshot.swarm);
    assert.deepEqual(
      store.readMember('w1'),
      snapshot.members.find((member) => member.name === 'w1'),
    );
    assert.deepEqual(
      store.readRoster(),
      snapshot.members.map((member) => ({
        name: member.name,
        memberId: member.memberId,
        role: member.role,
        depth: member.depth,
        spawnedBy: member.spawnedBy,
        adapterId: member.adapterId,
        model: member.model,
        reasoningEffort: member.reasoningEffort,
        permission: member.permission,
        workspaceMode: member.workspaceMode,
        sessionId: member.sessionId,
        worktreePath: member.worktreePath,
        branch: member.branch,
        state: member.state,
        deliveredSeq: member.deliveredSeq,
        ackedSeq: member.ackedSeq,
        pendingWakeSeq: member.pendingWakeSeq,
        sessionTurnCount: member.sessionTurnCount ?? 0,
        scopeSummary: member.scopeSummary ?? null,
        lastError: member.lastError,
        updatedAt: member.updatedAt,
      })),
    );

    const worker = snapshot.members.find((member) => member.name === 'w1');
    assert.deepEqual(store.readMemberState('w1'), {
      name: worker.name,
      state: worker.state,
      deliveredSeq: worker.deliveredSeq,
      ackedSeq: worker.ackedSeq,
      pendingWakeSeq: worker.pendingWakeSeq,
      lastError: worker.lastError,
      updatedAt: worker.updatedAt,
    });

    assert.deepEqual(store.readBoardStats(), {
      headSeq: snapshot.swarm.boardHeadSeq,
      liveCount: 2,
      archivedThroughSeq: 0,
    });

    for (const seq of [1, 2]) {
      assert.deepEqual(store.readMessage(seq), store.readBoard({ fromSeq: seq, toSeq: seq })[0]);
    }
    assert.equal(store.readMessage(99), null);
  });

  it('does not let a caller mutate store state through a returned record', async () => {
    const { store } = await makeStore();
    const roster = store.readRoster();
    roster[0].state = 'killed';
    const budget = store.readBudget();
    budget.used = 999;

    assert.equal(store.readRoster()[0].state, 'waiting');
    assert.equal(store.readBudget().used, 0);
  });
});

describe('swarm living goal', () => {
  const invalid = { code: 'INVALID_REQUEST' };
  const denied = { code: 'SCOPE_DENIED' };

  it('keeps the latest objective across board rotation, inspection and idempotent replay', async () => {
    const { store, filePath } = await makeStore({ maxLiveBoardMessages: 2, boardArchiveChunk: 2 });
    const { id } = store.readSwarmRecord();
    const { objective } = await store.updateGoal(id, 'user', {
      expectedRevision: 0, goal: 'check rotation', reason: 'test', locked: true,
    });
    const post = { caller: null, kind: 'status_update', body: 'tail', mentions: [], idempotencyKey: 'tail' };
    await store.post({ ...post, body: '1', idempotencyKey: '1' });
    await store.post({ ...post, body: '2', idempotencyKey: '2' });
    await store.post({ ...post, body: '3', idempotencyKey: '3' });
    const before = await store.post(post);
    assert.deepEqual((await SwarmStore.inspectInterrupted({ filePath })).swarm.objective, objective);
    const reopened = await SwarmStore.open({ filePath });
    assert.equal(reopened.readBoardStats().archivedThroughSeq, 2);
    assert.deepEqual(await reopened.post(post), before);
    assert.deepEqual(reopened.readSwarmRecord().objective, objective);
  });

  it('validates strict JSON patches and rejects spoofed actors and coerced values', () => {
    for (const input of [
      null, [], 1, {}, { focus: 'plan' }, { expectedRevision: 0 },
      { expectedRevision: '0', locked: true }, { expectedRevision: -1, focus: null },
      { expectedRevision: Number.MAX_SAFE_INTEGER + 1, result: null },
      { expectedRevision: 0, goal: 'x', reason: '  ' }, { expectedRevision: 0, goal: 'x' },
      { expectedRevision: 0, goal: 'x', reason: 'why', restoreRevision: 0 },
      { expectedRevision: 0, goal: 'x'.repeat(301), reason: 'why' },
      { expectedRevision: 0, goal: 'x', reason: 'y'.repeat(301) },
      { expectedRevision: 0, focus: 'x'.repeat(161) }, { expectedRevision: 0, result: 'x'.repeat(501) },
      { expectedRevision: 0, focus: false }, { expectedRevision: 0, result: ' ' },
      { expectedRevision: 0, restoreRevision: 0.5 }, { expectedRevision: 0, locked: 'false' },
      { expectedRevision: 0, locked: true, actor: 'user' }, { expectedRevision: 0, locked: true, history: [] },
      { expectedRevision: 0, locked: false, goal: undefined }, { expectedRevision: 0, reason: 'only' },
    ]) assert.throws(() => parseSwarmGoalUpdate(input), invalid);
    const patch = {
      expectedRevision: 1, goal: 'x'.repeat(300), reason: 'y'.repeat(300),
      focus: 'f'.repeat(160), result: 'r'.repeat(500), locked: false,
    };
    assert.deepEqual(parseSwarmGoalUpdate(patch), patch);
  });

  it('tracks only goal changes, restores long originals, and isolates snapshots without waking members', async () => {
    const original = '原始诉求　'.repeat(120);
    const { store, filePath } = await makeStore({ input: { goal: original } });
    const before = store.snapshot();
    const { id, createdAt } = before.swarm;
    assert.deepEqual(before.swarm.objective, {
      originalGoal: original, revision: 0, focus: null, result: null, locked: false,
      updatedAt: createdAt, updatedBy: 'user', history: [],
    });
    const initial = await store.updateGoal(id, 'coordinator', {
      expectedRevision: 0, goal: '  summary ', focus: 'plan', reason: 'initial', result: 'draft',
    });
    assert.equal(initial.goal, 'summary');
    initial.objective.history[0].goal = 'forged';
    store.snapshot().swarm.objective.originalGoal = 'forged';
    store.readSwarmRecord().objective.history.length = 0;
    const phase = await store.updateGoal(id, 'coordinator', { expectedRevision: 1, focus: 'verify' });
    assert.equal(phase.objective.result, null);
    assert.equal(phase.objective.history[0].goal, 'summary');
    await store.updateGoal(id, 'coordinator', { expectedRevision: 2, result: 'tests pending' });
    const restored = await store.updateGoal(id, 'user', { expectedRevision: 3, restoreRevision: 0, locked: true });
    assert.equal(restored.goal, original);
    assert.equal(restored.objective.originalGoal, original);
    assert.equal(restored.objective.focus, null);
    assert.equal(restored.objective.result, null);
    assert.equal(restored.status, 'active');
    assert.deepEqual(store.snapshot().members, before.members);
    assert.deepEqual(store.readBudget(), before.budget);
    assert.equal(await countLogLines(filePath), 0);
    const reopened = await SwarmStore.open({ filePath });
    assert.deepEqual(reopened.readSwarmRecord(), restored);
    await assert.rejects(reopened.updateGoal(id, 'user', { expectedRevision: 4, restoreRevision: 2 }), invalid);
    const last = await reopened.updateGoal(id, 'user', { expectedRevision: 4, restoreRevision: 1 });
    assert.equal(last.goal, 'summary');
    assert.deepEqual(last.objective.history.map((h) => [h.revision, h.goal, h.updatedBy]), [
      [1, 'summary', 'coordinator'], [4, original, 'user'], [5, 'summary', 'user'],
    ]);
  });

  it('allows one writer per revision; only a user may change locked goals, restore or release locks', async () => {
    const { store, filePath } = await makeStore({ input: { goal: 'start' } });
    const { id } = store.readSwarmRecord();
    const patch = { expectedRevision: 0, goal: 'new', reason: 'changed scope' };
    await assert.rejects(store.updateGoal('other', 'user', patch), { code: 'NOT_FOUND' });
    await assert.rejects(store.updateGoal(id, 'worker', patch), denied);
    const saved = store.updateGoal(id, 'user', { ...patch, locked: true });
    await assert.rejects(store.updateGoal(id, 'coordinator', patch), (error) =>
      error instanceof SwarmGoalConflictError && error.expectedRevision === 0 && error.currentRevision === 1);
    const locked = await saved;
    for (const update of [{ ...patch, goal: 'drift' }, { locked: false }, { restoreRevision: 0 }]) {
      await assert.rejects(store.updateGoal(id, 'coordinator', { ...update, expectedRevision: 1 }), denied);
    }
    assert.deepEqual(store.readSwarmRecord(), locked);
    const phase = await store.updateGoal(id, 'coordinator', { expectedRevision: 1, focus: 'review' });
    assert.equal(phase.objective.locked, true);
    assert.equal(phase.objective.focus, 'review');
    const unlocked = await store.updateGoal(id, 'user', { expectedRevision: 2, locked: false });
    assert.equal(unlocked.objective.revision, 3);
    assert.equal(unlocked.objective.history.length, 1);
    await store.close();
    await assert.rejects(store.updateGoal(id, 'user', { ...patch, expectedRevision: 3 }), { code: 'STATE_CONFLICT' });
    assert.deepEqual((await SwarmStore.open({ filePath })).readSwarmRecord().objective, unlocked.objective);
  });

  it('does not rewrite a checkpoint for identical, invalid or unauthorized updates', async (t) => {
    const { store } = await makeStore({ input: { goal: 'initial' } });
    const before = store.readSwarmRecord();
    const rename = t.mock.method(disk, 'rename');
    syncBuiltinESMExports();
    t.after(() => {
      t.mock.restoreAll();
      syncBuiltinESMExports();
    });
    const saved = await store.updateGoal(before.id, 'user', { expectedRevision: 0, goal: 'initial', reason: 'same' });
    assert.deepEqual(saved, before);
    await assert.rejects(store.updateGoal(before.id, 'user', { expectedRevision: 0, locked: 1 }), invalid);
    await assert.rejects(store.updateGoal(before.id, 'coordinator', { expectedRevision: 0, locked: true }), denied);
    assert.equal(rename.mock.callCount(), 0);
  });

  it('rejects unverifiable lock state, history and current goal instead of repairing them', async () => {
    const { store, filePath } = await makeStore();
    const { id } = store.readSwarmRecord();
    await store.updateGoal(id, 'user', { expectedRevision: 0, goal: 'one', reason: 'first' });
    const state = JSON.parse(await fs.readFile(filePath, 'utf8'));
    for (const damage of [
      (s) => { delete s.objective; },
      (s) => { s.objective.locked = 'false'; },
      (s) => { s.goal = 'forged'; },
      (s) => { s.objective.history[0].revision = 2; },
    ]) {
      const copy = structuredClone(state);
      damage(copy.swarm);
      const raw = JSON.stringify(copy);
      await fs.writeFile(filePath, raw);
      await assert.rejects(SwarmStore.open({ filePath }), invalid);
      assert.equal(await fs.readFile(filePath, 'utf8'), raw);
    }
  });
});

describe('swarm store file versions', () => {
  for (const version of [1, 2]) {
    it(`rejects version ${version} without modifying state, logs or adjacent swarms`, async () => {
      const { store, dir, filePath } = await makeStore();
      const legacyPath = path.join(dir, 'legacy.json');
      const legacy = JSON.parse(await fs.readFile(filePath, 'utf8'));
      legacy.version = version;
      delete legacy.swarm.objective;
      if (version === 1) Object.assign(legacy, { board: [], intents: {} });
      const raw = JSON.stringify(legacy);
      await fs.writeFile(legacyPath, raw);
      const tail = '{"unfinished":';
      if (version === 2) await fs.writeFile(`${legacyPath}.board.jsonl`, tail);
      const files = await fs.readdir(dir);
      for (const load of [SwarmStore.inspectInterrupted, SwarmStore.inspectBoard, SwarmStore.open]) {
        await assert.rejects(load({ filePath: legacyPath }), {
          code: 'INVALID_REQUEST', message: `Unsupported swarm file version: ${version}`,
        });
      }
      assert.equal(await fs.readFile(legacyPath, 'utf8'), raw);
      assert.deepEqual(await fs.readdir(dir), files);
      if (version === 2) assert.equal(await fs.readFile(`${legacyPath}.board.jsonl`, 'utf8'), tail);
      assert.deepEqual((await SwarmStore.open({ filePath })).snapshot(), store.snapshot());
    });
  }

  it('rejects an unknown state file version', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-swarm-legacy-'));
    tempDirs.push(dir);
    const filePath = path.join(dir, 'swarm.json');
    await fs.writeFile(filePath, JSON.stringify({ version: 99 }), 'utf8');

    await assert.rejects(() => SwarmStore.open({ filePath }), /Unsupported swarm file version: 99/);
  });

  it('persists notable skippedWakes on board messages while omitting non_waking_kind', async () => {
    const { store, filePath } = await makeStore();
    await store.spawnMember({
      caller: SWARM_COORDINATOR_NAME, name: 'w1', brief: 'work', adapterId: 'qoder', permission: 'read_only',
    });
    await store.spawnMember({
      caller: SWARM_COORDINATOR_NAME, name: 'w2', brief: 'work2', adapterId: 'qoder', permission: 'read_only',
    });
    await store.killMember('w1');

    const failedPost = await store.post({
      caller: SWARM_COORDINATOR_NAME,
      kind: 'directive',
      body: 'ping @w1',
      mentions: ['w1'],
    });
    assert.deepEqual(failedPost.message.skippedWakes, [{ memberName: 'w1', reason: 'killed' }]);

    const ackPost = await store.post({
      caller: SWARM_COORDINATOR_NAME,
      kind: 'ack',
      body: 'noted',
      mentions: ['w2'],
    });
    assert.equal(ackPost.message.skippedWakes, undefined);

    const reopened = await SwarmStore.open({ filePath });
    const messages = reopened.readBoard();
    const persisted = messages.find((m) => m.seq === failedPost.message.seq);
    assert.deepEqual(persisted?.skippedWakes, [{ memberName: 'w1', reason: 'killed' }]);
    const persistedAck = messages.find((m) => m.seq === ackPost.message.seq);
    assert.equal(persistedAck?.skippedWakes, undefined);
  });
});

describe('member lookup without exceptions', () => {
  it('findMember / tryReadMember return undefined for an unknown member; getMember still throws', async () => {
    const { store } = await makeStore();
    assert.equal(store.findMember('nobody'), undefined);
    assert.equal(store.tryReadMember('nobody'), undefined);
    assert.throws(() => store.getMember('nobody'), /Unknown member/);
    const live = store.findMember(SWARM_COORDINATOR_NAME);
    assert.equal(live, store.getMember(SWARM_COORDINATOR_NAME), 'findMember returns the live record');
    const copy = store.tryReadMember(SWARM_COORDINATOR_NAME);
    assert.deepEqual(copy, live);
    assert.notEqual(copy, live, 'tryReadMember returns a clone, like readMember');
  });
});
