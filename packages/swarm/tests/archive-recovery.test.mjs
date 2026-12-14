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

const ARCHIVE_OPTIONS = { maxLiveBoardMessages: 4, boardArchiveChunk: 2 };

async function makeStore() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-swarm-archive-'));
  tempDirs.push(dir);
  const filePath = path.join(dir, 'swarm.json');
  const now = () => new Date('2026-12-12T00:00:00.000Z');
  const store = await SwarmStore.create(
    { filePath, now, ...ARCHIVE_OPTIONS },
    {
      projectId: 'proj-archive',
      hostSessionId: 'sess-archive',
      coordinatorAdapterId: 'antigravity',
      allowedAdapters: ['antigravity', 'qoder'],
    },
  );
  return { store, filePath, now };
}

async function openStore(filePath, now) {
  return SwarmStore.open({ filePath, now, ...ARCHIVE_OPTIONS });
}

async function postBodies(store, bodies) {
  const seqs = [];
  for (const body of bodies) {
    const result = await store.post({
      caller: null,
      kind: 'directive',
      body,
      mentions: [SWARM_COORDINATOR_NAME],
    });
    seqs.push(result.message.seq);
  }
  return seqs;
}

function bodiesFrom(count) {
  return Array.from({ length: count }, (_, index) => `message ${index + 1}`);
}

async function readArchive(filePath) {
  const raw = await fs.readFile(`${filePath}.board.archive.jsonl`, 'utf8');
  return raw
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));
}

async function archiveBodies(filePath) {
  return (await readArchive(filePath)).map((entry) => entry.message.body);
}

function allBoardMessages(store, head) {
  const messages = [];
  for (let fromSeq = 1; fromSeq <= head; fromSeq += 200) {
    messages.push(...store.readBoard({ fromSeq, toSeq: head, limit: 200 }));
  }
  return messages;
}

function assertCoveredExactlyOnce(store, head) {
  const messages = allBoardMessages(store, head);
  assert.deepEqual(
    messages.map((message) => message.seq),
    Array.from({ length: head }, (_, index) => index + 1),
    'archive + live board cover 1..head exactly once, in order',
  );
  assert.equal(new Set(messages.map((message) => message.seq)).size, messages.length, 'no duplicate seq');
  assert.deepEqual(messages.map((message) => message.body), bodiesFrom(head), 'no message body is lost or reordered');
}

describe('archive torn tail recovery', () => {
  it('deduplicates replayed chunks and ignores archive rows beyond the saved cursor', async () => {
    const { store, filePath, now } = await makeStore();
    await postBodies(store, bodiesFrom(8));
    const entries = await readArchive(filePath);
    const ahead = { ...entries[0], message: { ...entries[0].message, seq: 5, body: 'uncommitted' } };
    const retry = [entries[2], entries[3], ahead].map((row) => JSON.stringify(row)).join('\n');
    await fs.appendFile(`${filePath}.board.archive.jsonl`, retry + '\n');
    const reopened = await openStore(filePath, now);
    assertCoveredExactlyOnce(reopened, 8);
    assert.equal(reopened.readMessage(5).body, 'message 5');
    const turn = await reopened.beginTurn(SWARM_COORDINATOR_NAME);
    assert.deepEqual(turn.messages.map((message) => message.body), bodiesFrom(8));
  });

  it('heals a torn archive tail on read: complete entries kept, warning exposed, board still contiguous', async () => {
    const { store, filePath, now } = await makeStore();
    await postBodies(store, bodiesFrom(8));
    const archivePath = `${filePath}.board.archive.jsonl`;
    assert.deepEqual(await archiveBodies(filePath), bodiesFrom(4));
    assert.equal(store.readBoardStats().archivedThroughSeq, 4);

    await fs.appendFile(archivePath, '{"v":2,"message":{"seq":5,"id":"msg_torn","body":"half', 'utf8');

    const reopened = await openStore(filePath, now);
    assert.equal(reopened.readOpenWarnings().length, 0, 'open() does not read the archive eagerly');

    assertCoveredExactlyOnce(reopened, 8);
    assert.deepEqual(
      reopened.readBoard({ fromSeq: 3, toSeq: 8 }).map((message) => message.seq),
      [3, 4, 5, 6, 7, 8],
      'a fromSeq read crossing the archive/live boundary skips nothing',
    );

    const warnings = reopened.readOpenWarnings();
    assert.equal(warnings.length, 1, 'the dropped half record is reported');
    assert.match(warnings[0], /board\.archive\.jsonl/);
    assert.match(warnings[0], /incomplete trailing record/);

    const tolerant = (await fs.readFile(archivePath, 'utf8'))
      .split('\n')
      .filter((line) => line.trim().length > 0);
    assert.equal(tolerant.length, 5, 'the four complete records are still on disk next to the torn fragment');
    assert.deepEqual(
      tolerant.slice(0, 4).map((line) => JSON.parse(line).message.body),
      bodiesFrom(4),
      'no complete record was dropped by the tolerant read',
    );
    assert.equal(tolerant[4].includes('half'), true, 'a read tolerates the torn tail without rewriting the archive');

    // Repeated reads reuse the cached parse and do not duplicate the warning.
    assertCoveredExactlyOnce(reopened, 8);
    assert.equal(reopened.readOpenWarnings().length, 1);

    // The next rotation heals the tail before appending the new chunk.
    await postBodies(reopened, ['message 9', 'message 10']);
    assert.equal(reopened.readOpenWarnings().length, 1, 'the heal reuses the warning the read already surfaced');
    assert.deepEqual(await archiveBodies(filePath), [...bodiesFrom(4), 'message 5', 'message 6']);
    assert.equal(
      (await fs.readFile(archivePath, 'utf8')).includes('half'),
      false,
      'the half record was truncated before the append',
    );
    assertCoveredExactlyOnce(reopened, 10);

    const reopenedAgain = await openStore(filePath, now);
    assertCoveredExactlyOnce(reopenedAgain, 10);
    assert.equal(reopenedAgain.readOpenWarnings().length, 0, 'the healed archive reopens without warnings');
  });

  it('heals a torn archive tail before the next rotation append even when the archive was never read', async () => {
    const { store, filePath, now } = await makeStore();
    await postBodies(store, bodiesFrom(8));
    const archivePath = `${filePath}.board.archive.jsonl`;
    await fs.appendFile(archivePath, '{"v":2,"message":{"seq":5,"id":"msg_torn","sender":null,', 'utf8');

    const reopened = await openStore(filePath, now);
    assert.equal(reopened.readOpenWarnings().length, 0);

    // Two more posts push the live board over the cap, so the next chunk is appended to the archive
    // without any readBoard() call having loaded (and healed) it first.
    await postBodies(reopened, ['message 9', 'message 10']);
    assert.deepEqual(
      await archiveBodies(filePath),
      [...bodiesFrom(4), 'message 5', 'message 6'],
      'the new chunk did not get glued onto the torn fragment',
    );

    const warnings = reopened.readOpenWarnings();
    assert.equal(warnings.length, 1, 'the pre-append repair is observable');
    assert.match(warnings[0], /board\.archive\.jsonl/);
    assertCoveredExactlyOnce(reopened, 10);

    const reopenedAgain = await openStore(filePath, now);
    assertCoveredExactlyOnce(reopenedAgain, 10);
    assert.equal(reopenedAgain.readOpenWarnings().length, 0);
  });

  it('restores the separator of a complete but unterminated archive record before appending', async () => {
    const { store, filePath, now } = await makeStore();
    await postBodies(store, bodiesFrom(8));
    const archivePath = `${filePath}.board.archive.jsonl`;
    const raw = await fs.readFile(archivePath, 'utf8');
    assert.ok(raw.endsWith('\n'));
    await fs.writeFile(archivePath, raw.slice(0, -1), 'utf8');

    const reopened = await openStore(filePath, now);
    assert.equal(reopened.readOpenWarnings().length, 0);

    await postBodies(reopened, ['message 9', 'message 10']);
    assert.deepEqual(await archiveBodies(filePath), [...bodiesFrom(4), 'message 5', 'message 6']);
    assertCoveredExactlyOnce(reopened, 10);

    const repaired = await fs.readFile(archivePath, 'utf8');
    assert.ok(repaired.endsWith('\n'), 'the archive ends on a record boundary again');
    assert.equal(repaired.trimEnd().split('\n').length, 6);

    const reopenedAgain = await openStore(filePath, now);
    assertCoveredExactlyOnce(reopenedAgain, 10);
  });
});
