import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, describe, it } from 'node:test';
import { SWARM_COORDINATOR_NAME, SwarmStore } from '../dist/index.js';

const tempDirs = [];

after(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

async function makeStore() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-swarm-tx-'));
  tempDirs.push(dir);
  const filePath = path.join(dir, 'swarm.json');
  const store = await SwarmStore.create(
    { filePath, now: () => new Date('2026-12-12T00:00:00.000Z') },
    {
      projectId: 'proj-tx',
      hostSessionId: 'sess-tx',
      coordinatorAdapterId: 'antigravity',
      allowedAdapters: ['antigravity', 'qoder'],
    },
  );
  return { store, filePath, dir };
}

async function readBoardLog(filePath) {
  const raw = await fs.readFile(`${filePath}.board.jsonl`, 'utf8');
  return raw
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));
}

async function assertBoardAt(store, filePath, expected) {
  const stats = store.readBoardStats();
  assert.equal(stats.headSeq, expected.headSeq, 'head sequence must not move on a rejected post');
  assert.equal(stats.liveCount, expected.bodies.length, 'the live board must not gain a row');
  assert.deepEqual(
    store.readBoard({ limit: 200 }).map((message) => message.body),
    expected.bodies,
    'the readable board must be unchanged',
  );
  assert.deepEqual(
    (await readBoardLog(filePath)).map((line) => line.message.body),
    expected.bodies,
    'the board log must not gain a line',
  );
}

async function spawnWorker(store, name) {
  return store.spawnMember({
    caller: SWARM_COORDINATOR_NAME,
    name,
    brief: `brief for ${name}`,
    adapterId: 'qoder',
    permission: 'workspace_full',
  });
}

describe('transactional post', () => {
  it('rejects an unknown mention without consuming a sequence, a board row or a log line', async () => {
    const { store, filePath } = await makeStore();

    await assert.rejects(
      () => store.post({ caller: null, kind: 'directive', body: 'ghost', mentions: ['ghost'] }),
      (error) => error.code === 'NOT_FOUND',
    );
    await assertBoardAt(store, filePath, { headSeq: 0, bodies: [] });

    const accepted = await store.post({
      caller: null,
      kind: 'directive',
      body: 'first accepted post',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(accepted.message.seq, 1, 'the rejected post did not burn sequence 1');
    await assertBoardAt(store, filePath, { headSeq: 1, bodies: ['first accepted post'] });

    const reopened = await SwarmStore.open({ filePath });
    assert.equal(reopened.readBoardStats().headSeq, 1);
    assert.deepEqual(
      reopened.readBoard({ limit: 200 }).map((message) => message.body),
      ['first accepted post'],
    );
  });

  it('keeps a rejected @all broadcast out of the board and leaves its idempotency key usable', async () => {
    const { store, filePath } = await makeStore();
    const spawned = await spawnWorker(store, 'w1');
    assert.equal(spawned.briefMessage.seq, 1);
    await assertBoardAt(store, filePath, { headSeq: 1, bodies: ['brief for w1'] });

    await assert.rejects(
      () =>
        store.post({
          caller: 'w1',
          kind: 'directive',
          body: 'broadcast',
          mentions: ['all'],
          idempotencyKey: 'k-broadcast',
        }),
      (error) => error.code === 'SCOPE_DENIED',
    );
    await assertBoardAt(store, filePath, { headSeq: 1, bodies: ['brief for w1'] });

    // The rejected attempt recorded no intent, so the key is still free for a legal post.
    const first = await store.post({
      caller: 'w1',
      kind: 'result',
      body: 'done',
      mentions: [SWARM_COORDINATOR_NAME],
      idempotencyKey: 'k-broadcast',
    });
    assert.equal(first.message.seq, 2, 'the rejected post did not burn the idempotency key');

    const replay = await store.post({
      caller: 'w1',
      kind: 'result',
      body: 'done',
      mentions: [SWARM_COORDINATOR_NAME],
      idempotencyKey: 'k-broadcast',
    });
    assert.equal(replay.message.seq, 2, 'the accepted post replays under the same key');
    await assertBoardAt(store, filePath, { headSeq: 2, bodies: ['brief for w1', 'done'] });

    const next = await store.post({ caller: null, kind: 'status_update', body: 'next', mentions: [] });
    assert.equal(next.message.seq, 3, 'the following legal post is contiguous');
  });

  it('keeps the sequence contiguous when rejected and accepted posts interleave', async () => {
    const { store, filePath } = await makeStore();
    await spawnWorker(store, 'w1');
    await assertBoardAt(store, filePath, { headSeq: 1, bodies: ['brief for w1'] });

    const outcomes = await Promise.allSettled([
      store.post({ caller: null, kind: 'directive', body: 'bad a', mentions: ['ghost'] }),
      store.post({ caller: null, kind: 'directive', body: 'good a', mentions: [SWARM_COORDINATOR_NAME] }),
      store.post({ caller: 'w1', kind: 'directive', body: 'bad b', mentions: ['all'] }),
      store.post({ caller: null, kind: 'directive', body: 'good b', mentions: [SWARM_COORDINATOR_NAME] }),
      store.post({ caller: null, kind: 'directive', body: 'bad c', mentions: ['ghost'] }),
    ]);

    assert.deepEqual(
      outcomes.map((outcome) => outcome.status),
      ['rejected', 'fulfilled', 'rejected', 'fulfilled', 'rejected'],
    );
    assert.equal(outcomes[0].reason.code, 'NOT_FOUND');
    assert.equal(outcomes[2].reason.code, 'SCOPE_DENIED');
    assert.equal(outcomes[4].reason.code, 'NOT_FOUND');

    const acceptedSeqs = outcomes
      .filter((outcome) => outcome.status === 'fulfilled')
      .map((outcome) => outcome.value.message.seq);
    assert.deepEqual(acceptedSeqs, [2, 3], 'accepted posts take consecutive sequences');
    await assertBoardAt(store, filePath, {
      headSeq: 3,
      bodies: ['brief for w1', 'good a', 'good b'],
    });

    const reopened = await SwarmStore.open({ filePath });
    assert.deepEqual(
      reopened.readBoard({ limit: 200 }).map((message) => message.seq),
      [1, 2, 3],
    );
  });
});
