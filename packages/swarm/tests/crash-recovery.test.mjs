import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, describe, it } from 'node:test';
import { SWARM_COORDINATOR_NAME, SwarmError, SwarmStore } from '../dist/index.js';

const tempDirs = [];

after(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

async function makeStore() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-swarm-recover-'));
  tempDirs.push(dir);
  const filePath = path.join(dir, 'swarm.json');
  const store = await SwarmStore.create(
    { filePath, now: () => new Date('2026-12-12T00:00:00.000Z') },
    {
      projectId: 'proj-recover',
      hostSessionId: 'sess-recover',
      coordinatorAdapterId: 'antigravity',
      allowedAdapters: ['antigravity', 'qoder'],
    },
  );
  return { store, filePath, dir };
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

async function readBoardLog(filePath) {
  const raw = await fs.readFile(`${filePath}.board.jsonl`, 'utf8');
  return raw
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));
}

async function readState(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function writeState(filePath, state) {
  await fs.writeFile(filePath, JSON.stringify(state, null, 2), 'utf8');
}

function corruptStateError(pattern) {
  return (error) =>
    error instanceof SwarmError && error.code === 'INVALID_REQUEST' && pattern.test(error.message);
}

describe('crash recovery: torn board log tail', () => {
  it('keeps every complete record, reports the torn tail, and repairs the file before the next append', async () => {
    const { store, filePath } = await makeStore();
    await postBodies(store, ['one', 'two']);
    const boardPath = `${filePath}.board.jsonl`;
    const completeLines = (await fs.readFile(boardPath, 'utf8'))
      .split('\n')
      .filter((line) => line.trim().length > 0);
    assert.equal(completeLines.length, 2);
    await fs.appendFile(boardPath, '{"v":2,"message":{"seq":3,"id":"msg_torn","body":"half', 'utf8');

    const reopened = await SwarmStore.open({ filePath });
    assert.equal(reopened.readBoardStats().headSeq, 2, 'the torn tail did not consume a sequence');
    assert.deepEqual(
      reopened.readBoard({ limit: 200 }).map((message) => message.body),
      ['one', 'two'],
      'no complete record is lost',
    );
    assert.equal(reopened.readOpenWarnings().length, 1);
    assert.match(reopened.readOpenWarnings()[0], /incomplete trailing record/);

    assert.deepEqual(
      (await fs.readFile(boardPath, 'utf8'))
        .split('\n')
        .filter((line) => line.trim().length > 0),
      completeLines,
      'the torn fragment is truncated away before future appends',
    );

    const next = await reopened.post({
      caller: null,
      kind: 'directive',
      body: 'three',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(next.message.seq, 3);
    const again = await SwarmStore.open({ filePath });
    assert.deepEqual(
      again.readBoard({ limit: 200 }).map((message) => message.body),
      ['one', 'two', 'three'],
    );
    assert.equal(again.readOpenWarnings().length, 0, 'a repaired log reopens without warnings');
  });

  it('restores a missing final newline so the next append starts on its own line', async () => {
    const { store, filePath } = await makeStore();
    await postBodies(store, ['one']);
    const boardPath = `${filePath}.board.jsonl`;
    const raw = await fs.readFile(boardPath, 'utf8');
    await fs.writeFile(boardPath, raw.replace(/\n$/, ''), 'utf8');

    const reopened = await SwarmStore.open({ filePath });
    assert.equal(reopened.readBoardStats().headSeq, 1);
    assert.equal(reopened.readOpenWarnings().length, 0);

    const next = await reopened.post({
      caller: null,
      kind: 'directive',
      body: 'two',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(next.message.seq, 2);
    const again = await SwarmStore.open({ filePath });
    assert.deepEqual(
      again.readBoard({ limit: 200 }).map((message) => message.body),
      ['one', 'two'],
      'the second record did not get concatenated onto the first',
    );
  });
});

describe('crash recovery: lagging state file', () => {
  it('takes the head sequence from the board log tail, tolerating a torn tail at the same time', async () => {
    const { store, filePath } = await makeStore();
    await postBodies(store, ['one', 'two']);
    const boardPath = `${filePath}.board.jsonl`;
    await fs.appendFile(boardPath, '{"v":2,"message":{"seq":3,"id":"msg_torn","sender":null,', 'utf8');
    const state = await readState(filePath);
    state.swarm.boardHeadSeq = 0;
    state.swarm.updatedAt = '2020-01-01T00:00:00.000Z';
    await writeState(filePath, state);

    const reopened = await SwarmStore.open({ filePath });
    assert.equal(reopened.readBoardStats().headSeq, 2, 'headSeq must equal the board log tail');
    assert.deepEqual(
      reopened.readBoard({ limit: 200 }).map((message) => message.body),
      ['one', 'two'],
    );
    assert.match(reopened.readOpenWarnings()[0], /incomplete trailing record/);
    assert.equal(
      reopened.readSwarmRecord().updatedAt,
      '2026-12-12T00:00:00.000Z',
      'the recovered record timestamp follows the board log',
    );

    const next = await reopened.post({
      caller: null,
      kind: 'directive',
      body: 'three',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(next.message.seq, 3, 'a lagging state file never reuses an existing sequence');
  });

  it('reports a state head ahead of the log instead of rewinding it', async () => {
    const { store, filePath } = await makeStore();
    await postBodies(store, ['one']);
    const state = await readState(filePath);
    state.swarm.boardHeadSeq = 99;
    await writeState(filePath, state);

    const reopened = await SwarmStore.open({ filePath });
    assert.equal(reopened.readBoardStats().headSeq, 99, 'the head is never rewound');
    assert.equal(reopened.readOpenWarnings().length, 1);
    assert.match(reopened.readOpenWarnings()[0], /ahead of the .*board\.jsonl tail #1/);

    const next = await reopened.post({
      caller: null,
      kind: 'status_update',
      body: 'after',
      mentions: [],
    });
    assert.equal(next.message.seq, 100, 'a lost log tail must not cause sequence reuse');
  });
});

describe('crash recovery: corrupt files fail closed', () => {
  it('rejects an invalid state JSON with an explicit SwarmError and does not rewrite it', async () => {
    const { store, filePath } = await makeStore();
    await postBodies(store, ['one']);
    const corrupt = '{"version":2,"swarm":';
    await fs.writeFile(filePath, corrupt, 'utf8');

    await assert.rejects(() => SwarmStore.open({ filePath }), corruptStateError(/not valid JSON/));
    assert.equal(await fs.readFile(filePath, 'utf8'), corrupt, 'a failed open must not reset the state file');
  });

  it('rejects a structurally corrupt current state instead of resetting it', async () => {
    const { store, filePath } = await makeStore();
    await postBodies(store, ['one']);
    const state = await readState(filePath);

    const withoutSwarm = { ...state };
    delete withoutSwarm.swarm;
    await writeState(filePath, withoutSwarm);
    await assert.rejects(() => SwarmStore.open({ filePath }), corruptStateError(/Corrupt swarm state file/));
    assert.equal((await readState(filePath)).version, state.version, 'the corrupt file was not replaced');

    await writeState(filePath, { ...state, members: 'not-an-array' });
    await assert.rejects(() => SwarmStore.open({ filePath }), corruptStateError(/members must be an array/));
    assert.equal((await readState(filePath)).members, 'not-an-array');

    await writeState(filePath, { ...state, archivedThroughSeq: 'two' });
    await assert.rejects(
      () => SwarmStore.open({ filePath }),
      corruptStateError(/archivedThroughSeq must be a non-negative integer/),
    );
    assert.equal((await readState(filePath)).archivedThroughSeq, 'two');
  });

  it('rejects an unsupported state version with an explicit SwarmError', async () => {
    const { filePath } = await makeStore();
    const unsupported = { version: 99, swarm: {} };
    await writeState(filePath, unsupported);

    await assert.rejects(
      () => SwarmStore.open({ filePath }),
      corruptStateError(/Unsupported swarm file version: 99/),
    );
    assert.deepEqual(await readState(filePath), unsupported);
  });

  it('rejects a mid-log corruption without truncating the file', async () => {
    const { store, filePath } = await makeStore();
    await postBodies(store, ['one', 'two']);
    const boardPath = `${filePath}.board.jsonl`;
    const [first] = await readBoardLog(filePath);
    const raised = { v: first.v, message: { ...first.message, seq: 3 } };
    await fs.appendFile(boardPath, `not json\n${JSON.stringify(raised)}\n`, 'utf8');
    const corrupted = await fs.readFile(boardPath, 'utf8');

    await assert.rejects(() => SwarmStore.open({ filePath }), corruptStateError(/Corrupt board log/));
    assert.equal(
      await fs.readFile(boardPath, 'utf8'),
      corrupted,
      'only a torn tail may be repaired; interior corruption is left for a human',
    );
  });
});
