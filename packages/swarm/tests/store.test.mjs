import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, describe, it } from 'node:test';
import { SWARM_COORDINATOR_NAME, SwarmStore } from '../dist/index.js';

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
    const input = {
      caller: SWARM_COORDINATOR_NAME,
      kind: 'directive',
      body: 'do it',
      mentions: [SWARM_COORDINATOR_NAME],
      idempotencyKey: 'k1',
    };

    const first = await store.post(input);
    const linesAfterFirst = await countLogLines(filePath);
    const second = await store.post(input);

    assert.deepEqual(second, first);
    assert.equal(await countLogLines(filePath), linesAfterFirst, 'the replay wrote nothing');
    assert.equal(store.readBoard({ limit: 200 }).length, 1);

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

describe('swarm store version 1 migration', () => {
  const legacyReplayInput = {
    caller: null,
    kind: 'directive',
    body: 'legacy follow up',
    mentions: [SWARM_COORDINATOR_NAME],
    priority: 'normal',
    replyToSeq: 1,
  };
  const legacyRequestHash = createHash('sha256')
    .update(JSON.stringify(legacyReplayInput))
    .digest('hex');

  const legacyState = {
    version: 1,
    swarm: {
      id: 'swarm_legacy',
      projectId: 'proj',
      hostSessionId: 'sess-host',
      title: null,
      goal: 'legacy goal',
      status: 'active',
      attentionReason: null,
      permissionCeiling: 'workspace_full',
      allowedAdapters: ['antigravity', 'qoder'],
      epoch: 1,
      epochWakeCount: 1,
      epochWakeLimit: 30,
      maxActiveWorkers: 6,
      boardHeadSeq: 2,
      createdAt: '2026-12-11T00:00:00.000Z',
      updatedAt: '2026-12-11T00:00:02.000Z',
    },
    members: [
      {
        name: SWARM_COORDINATOR_NAME,
        memberId: 'sm_coord',
        role: 'coordinator',
        depth: 0,
        spawnedBy: null,
        adapterId: 'antigravity',
        model: null,
        reasoningEffort: null,
        permission: 'workspace_full',
        workspaceMode: 'inherit',
        sessionId: 'sess-host',
        worktreePath: null,
        branch: null,
        state: 'waiting',
        deliveredSeq: 2,
        ackedSeq: 2,
        pendingWakeSeq: 2,
        wakeCountedSeq: 2,
        recentWakeAt: [1],
        lastTurnHadExternalEvidence: true,
        lastError: null,
        createdAt: '2026-12-11T00:00:00.000Z',
        updatedAt: '2026-12-11T00:00:02.000Z',
      },
    ],
    board: [
      {
        seq: 1,
        id: 'msg_one',
        epoch: 1,
        sender: null,
        senderDepth: null,
        kind: 'brief',
        priority: 'normal',
        mentions: [SWARM_COORDINATOR_NAME],
        replyToSeq: null,
        body: 'legacy goal',
        createdAt: '2026-12-11T00:00:01.000Z',
      },
      {
        seq: 2,
        id: 'msg_two',
        epoch: 1,
        sender: SWARM_COORDINATOR_NAME,
        senderDepth: 0,
        kind: 'directive',
        priority: 'normal',
        mentions: [SWARM_COORDINATOR_NAME],
        replyToSeq: 1,
        body: 'legacy follow up',
        createdAt: '2026-12-11T00:00:02.000Z',
      },
    ],
    edges: [],
    intents: {
      'host:legacy-key': {
        requestHash: legacyRequestHash,
        result: {
          message: {
            seq: 2,
            id: 'msg_two',
            epoch: 1,
            sender: SWARM_COORDINATOR_NAME,
            senderDepth: 0,
            kind: 'directive',
            priority: 'normal',
            mentions: [SWARM_COORDINATOR_NAME],
            replyToSeq: 1,
            body: 'legacy follow up',
            createdAt: '2026-12-11T00:00:02.000Z',
          },
          plannedWakes: [
            { memberName: SWARM_COORDINATOR_NAME, delayMs: 0, reason: 'user', fromSeq: 1 },
          ],
          skipped: [],
          breakers: [],
          warnings: [],
          breakerMessages: [],
        },
      },
    },
  };

  it('reads a version 1 file and migrates it to the split format', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-swarm-legacy-'));
    tempDirs.push(dir);
    const filePath = path.join(dir, 'swarm.json');
    await fs.writeFile(filePath, JSON.stringify(legacyState, null, 2), 'utf8');

    const store = await SwarmStore.open({ filePath });
    assert.equal(store.readBoardStats().headSeq, 2);
    assert.deepEqual(
      store.readBoard({ limit: 200 }).map((message) => message.body),
      ['legacy goal', 'legacy follow up'],
    );
    assert.equal(store.snapshot().swarm.id, 'swarm_legacy');
    assert.equal(store.snapshot().members.length, 1);

    const state = JSON.parse(await fs.readFile(filePath, 'utf8'));
    assert.equal(state.version, 2);
    assert.equal(state.board, undefined, 'the board moved out of the state file');
    assert.equal(state.intents, undefined, 'intents moved out of the state file');
    assert.equal(state.archivedThroughSeq, 0);

    const lines = await readLog(filePath);
    assert.deepEqual(
      lines.map((line) => line.message.seq),
      [1, 2],
    );
    assert.equal(lines[1].intent.key, 'host:legacy-key');
    assert.equal(lines[1].intent.seq, 2);

    const reopened = await SwarmStore.open({ filePath });
    assert.deepEqual(reopened.snapshot(), store.snapshot());
    assert.equal(reopened.readBoard({ limit: 200 }).length, 2);
  });

  it('keeps the legacy idempotency key replayable after migration', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-swarm-legacy-'));
    tempDirs.push(dir);
    const filePath = path.join(dir, 'swarm.json');
    await fs.writeFile(filePath, JSON.stringify(legacyState, null, 2), 'utf8');

    const store = await SwarmStore.open({ filePath });
    const replayed = await store.post({
      ...legacyReplayInput,
      idempotencyKey: 'legacy-key',
    });

    assert.equal(replayed.message.seq, 2);
    assert.deepEqual(replayed.plannedWakes, [
      { memberName: SWARM_COORDINATOR_NAME, delayMs: 0, reason: 'user', fromSeq: 1 },
    ]);
    assert.equal(store.readBoard({ limit: 200 }).length, 2, 'the replay did not duplicate the post');
  });

  it('reports a legacy intent it cannot migrate instead of dropping it silently', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-swarm-legacy-'));
    tempDirs.push(dir);
    const filePath = path.join(dir, 'swarm.json');
    const broken = { ...legacyState, intents: { 'host:broken': { requestHash: 'b', result: null } } };
    await fs.writeFile(filePath, JSON.stringify(broken, null, 2), 'utf8');

    const store = await SwarmStore.open({ filePath });
    assert.equal(store.readOpenWarnings().length, 1);
    assert.match(store.readOpenWarnings()[0], /host:broken/);
  });

  it('rejects an unknown state file version', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-swarm-legacy-'));
    tempDirs.push(dir);
    const filePath = path.join(dir, 'swarm.json');
    await fs.writeFile(filePath, JSON.stringify({ version: 99 }), 'utf8');

    await assert.rejects(() => SwarmStore.open({ filePath }), /Unsupported swarm file version: 99/);
  });
});
