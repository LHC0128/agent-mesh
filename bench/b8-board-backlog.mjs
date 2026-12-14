// Zero inference. Three dormant workers catch up on a long, threaded board.
// Time the real store including durable turn cursors. No direct fixture writes.
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { SwarmStore } from '../packages/swarm/dist/index.js';
import { report, round, stats, tempDir, timed } from './lib.mjs';

const dir = await tempDir('agent-mesh-bench-backlog-');
const workers = ['alpha', 'beta', 'gamma'];
const posts = 32768;
const batch = 1024;
try {
  const filePath = path.join(dir, 'swarm.json');
  const store = await SwarmStore.create({ filePath }, {
    projectId: 'bench', hostSessionId: 'bench', coordinatorAdapterId: 'coord',
    allowedAdapters: ['coord', 'worker'],
  });
  for (const name of workers) {
    await store.spawnMember({
      caller: 'coordinator', name, brief: 'Review the thread',
      adapterId: 'worker', permission: 'read_only',
    });
  }
  const batches = [];
  for (let start = 0; start < posts; start += batch) {
    const { ms } = await timed(() => Promise.all(Array.from({ length: batch }, (_, i) => {
      const n = start + i;
      return store.post({
        caller: n % 2 === 0 ? workers[(n / 2) % workers.length] : 'coordinator',
        kind: 'status_update', body: `Update ${n}`, mentions: [],
        replyToSeq: n % 2 === 0 ? null : n + workers.length,
      });
    })));
    batches.push(ms);
  }
  const reopened = await SwarmStore.open({ filePath });
  const { headSeq, archivedThroughSeq } = reopened.readBoardStats();
  assert.equal(headSeq, posts + workers.length);
  const turns = [];
  for (const [index, name] of workers.entries()) {
    const { ms, value } = await timed(() => reopened.beginTurn(name));
    assert.equal(value.toSeq, headSeq);
    assert.equal(value.messages.length + value.foldedCount, headSeq - index);
    assert.equal(value.messages[0].body, 'Review the thread');
    const replies = value.messages.slice(1);
    assert.ok(replies.length > 0);
    for (const reply of replies) {
      assert.equal(reply.sender, 'coordinator');
      assert.equal((reply.replyToSeq - workers.length - 1) % (workers.length * 2), index * 2);
    }
    turns.push(round(ms));
    await reopened.endTurn(name, { outcome: 'succeeded' });
  }
  const pages = [];
  for (let run = 0; run < 5; run++) {
    const { ms } = await timed(() => {
      let cursor = 1;
      while (cursor <= headSeq) {
        const page = reopened.readBoard({ fromSeq: cursor, limit: 50 });
        assert.ok(page.length);
        for (const message of page) assert.equal(message.seq, cursor++);
      }
      assert.equal(cursor, headSeq + 1);
    });
    pages.push(ms);
  }
  report('b8-board-backlog', {
    posts, archivedThroughSeq, batch, batchMs: stats(batches),
    firstTurnMs: turns[0], warmTurnsMs: turns.slice(1), fullPaginationMs: stats(pages),
  });
} finally {
  await fs.rm(dir, { recursive: true, force: true });
}
