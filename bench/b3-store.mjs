// B3: write amplification of the two on-disk collaboration stores.
// Everything runs against an os.tmpdir() scratch file; no user state is touched.
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { CollabBoardStore } from '../packages/collab-mcp/dist/store.js';
import { SwarmStore } from '../packages/swarm/dist/store.js';
import { kb, report, stats, tempDir, timed } from './lib.mjs';

const POSTS = 200;
const BODY_CHARS = 4_000;
const body = 'lorem ipsum dolor sit amet '.repeat(Math.ceil(BODY_CHARS / 27)).slice(0, BODY_CHARS);

function tail(samples, count) {
  return samples.slice(-count);
}

function head(samples, count) {
  return samples.slice(0, count);
}

const dir = await tempDir('agent-mesh-bench-store-');
const result = { posts: POSTS, bodyChars: BODY_CHARS };

// ---- SwarmStore ----
{
  const filePath = path.join(dir, 'swarm.json');
  const store = await SwarmStore.create(
    { filePath },
    {
      projectId: 'bench',
      hostSessionId: 'host-session',
      coordinatorAdapterId: 'coord',
      allowedAdapters: ['coord', 'worker'],
      goal: 'bench',
    },
  );

  const postMs = [];
  const sizes = {};
  for (let i = 0; i < POSTS; i += 1) {
    const { ms } = await timed(() =>
      store.post({
        caller: null,
        kind: 'status_update',
        body,
        mentions: [],
        idempotencyKey: `bench-${i}`,
      }),
    );
    postMs.push(ms);
    if (i === 49 || i === 99 || i === 199) {
      sizes[`after${i + 1}`] = kb((await fs.stat(filePath)).size);
    }
  }

  const readBoard = [];
  for (let i = 0; i < 20; i += 1) {
    readBoard.push((await timed(() => store.readBoard({ limit: 200 }))).ms);
  }
  const snapshot = [];
  for (let i = 0; i < 20; i += 1) {
    snapshot.push((await timed(() => store.snapshot())).ms);
  }
  const turn = [];
  for (let i = 0; i < 20; i += 1) {
    turn.push(
      (
        await timed(async () => {
          await store.beginTurn('coordinator');
          await store.endTurn('coordinator', { outcome: 'succeeded' });
        })
      ).ms,
    );
  }

  result.swarm = {
    fileSizeKb: sizes,
    postMsFirst10: stats(head(postMs, 10)),
    postMsLast10: stats(tail(postMs, 10)),
    postMsAll: stats(postMs),
    readBoardMs: stats(readBoard),
    snapshotMs: stats(snapshot),
    beginPlusEndTurnMs: stats(turn),
  };
  await store.close().catch(() => {});
}

// ---- CollabBoardStore ----
{
  const boardFile = path.join(dir, 'board.json');
  const store = new CollabBoardStore(boardFile);

  const writeMs = [];
  for (let i = 0; i < POSTS; i += 1) {
    const { ms } = await timed(() =>
      store.postMessage({ from: 'bench', kind: 'update', body }),
    );
    writeMs.push(ms);
  }

  const readMessages = [];
  for (let i = 0; i < 20; i += 1) {
    readMessages.push((await timed(() => store.readMessages({ limit: 200 }))).ms);
  }
  const snapshot = [];
  for (let i = 0; i < 20; i += 1) {
    snapshot.push((await timed(() => store.snapshot())).ms);
  }
  // Mirrors collab-mcp/src/server.ts board_read: the same file is read and parsed twice.
  const doubleRead = [];
  for (let i = 0; i < 20; i += 1) {
    doubleRead.push(
      (
        await timed(async () => {
          await Promise.all([store.readMessages({ limit: 200 }), store.snapshot()]);
        })
      ).ms,
    );
  }

  result.collab = {
    fileSizeKb: kb((await fs.stat(boardFile)).size),
    writeMsFirst10: stats(head(writeMs, 10)),
    writeMsLast10: stats(tail(writeMs, 10)),
    writeMsAll: stats(writeMs),
    readMessagesMs: stats(readMessages),
    snapshotMs: stats(snapshot),
    boardReadDoubleParseMs: stats(doubleRead),
  };
}

await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
report('b3-store', result);
