import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SwarmStore } from '../dist/index.js';

function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function makeStore(options = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-swarm-invariant-'));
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
      projectId: 'proj-invariant',
      hostSessionId: 'sess-invariant',
      coordinatorAdapterId: 'antigravity',
      allowedAdapters: ['antigravity', 'qoder'],
    },
  );
  return { store, filePath, dir, now };
}

function assertContiguousBoard(store, expectedHead) {
  const stats = store.readBoardStats();
  assert.equal(stats.headSeq, expectedHead, 'head sequence is the source of truth');
  // readBoard caps a single page at 200; page explicitly so the invariant is about the board, not the cap.
  const messages = [];
  for (let fromSeq = 1; fromSeq <= expectedHead; fromSeq += 200) {
    messages.push(...store.readBoard({ fromSeq, limit: 200, toSeq: expectedHead }));
  }
  assert.equal(messages.length, expectedHead, 'archive + live board cover every sequence exactly once');
  for (let index = 0; index < messages.length; index += 1) {
    assert.equal(messages[index].seq, index + 1, 'no gap, no duplicate, no reorder');
    assert.ok(messages[index].body.length > 0, 'every board entry has a body');
  }
  assert.ok(stats.archivedThroughSeq <= stats.headSeq, 'archive cursor never outruns the head');
}

test('append-only board invariants hold across random posts, replays and process restarts', async () => {
  const { store: created, filePath, dir, now } = await makeStore();
  let store = created;
  const rand = mulberry32(20261212);
  const keys = new Map();
  let head = 0;
  try {
    for (let step = 0; step < 120; step += 1) {
      let idempotencyKey;
      let body = 'message-' + step;
      let kind = rand() < 0.5 ? 'status_update' : 'ack';
      if (rand() < 0.25) {
        idempotencyKey = 'key-' + Math.floor(rand() * 7);
        if (keys.has(idempotencyKey)) {
          // A replay must repeat the whole hashed payload (kind + body), not just the body.
          body = keys.get(idempotencyKey).body;
          kind = keys.get(idempotencyKey).kind;
        }
      }

      const result = await store.post({
        caller: null,
        kind,
        body,
        mentions: [],
        ...(idempotencyKey ? { idempotencyKey } : {}),
      });

      if (idempotencyKey && keys.has(idempotencyKey)) {
        assert.equal(result.message.seq, keys.get(idempotencyKey).seq, 'idempotent replay returns the same seq');
        assert.equal(store.readBoardStats().headSeq, head, 'a replay must not append');
      } else {
        head += 1;
        assert.equal(result.message.seq, head, 'each accepted post appends exactly one sequence');
        if (idempotencyKey) keys.set(idempotencyKey, { body, kind, seq: head });
      }
      assertContiguousBoard(store, head);
    }

    // Same key + different payload must conflict instead of silently appending.
    const firstKey = keys.keys().next().value;
    if (firstKey !== undefined) {
      await assert.rejects(
        () =>
          store.post({
            caller: null,
            kind: 'status_update',
            body: 'different payload for the same key',
            mentions: [],
            idempotencyKey: firstKey,
          }),
        /different payload/i,
      );
      assertContiguousBoard(store, head);
    }

    // Restart: the state file + board log must reload to the exact same board.
    await store.close();
    store = await SwarmStore.open({ filePath, now });
    assertContiguousBoard(store, head);
    assert.equal(store.readBoardStats().headSeq, head, 'reopened store keeps the head sequence');
  } finally {
    await store.close().catch(() => {});
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('board archival keeps every sequence readable exactly once under random churn', async () => {
  const { store, dir } = await makeStore({ maxLiveBoardMessages: 8, boardArchiveChunk: 4 });
  const rand = mulberry32(777);
  let head = 0;
  let archivedThrough = 0;
  try {
    for (let step = 0; step < 80; step += 1) {
      const result = await store.post({
        caller: null,
        kind: 'status_update',
        body: 'churn-' + step,
        mentions: [],
        ...(step % 9 === 0 ? { idempotencyKey: 'unique-' + step } : {}),
      });
      assert.equal(result.message.seq, head + 1);
      head += 1;

      const stats = store.readBoardStats();
      assert.equal(stats.headSeq, head);
      assert.ok(stats.archivedThroughSeq >= archivedThrough, 'archive cursor is monotonic');
      archivedThrough = stats.archivedThroughSeq;
      assert.ok(stats.liveCount <= 8 + 4, 'live board stays near its configured cap');
      assertContiguousBoard(store, head);
    }
    assert.ok(archivedThrough > 0, 'the churn must actually exercise archival');
  } finally {
    await store.close().catch(() => {});
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});
