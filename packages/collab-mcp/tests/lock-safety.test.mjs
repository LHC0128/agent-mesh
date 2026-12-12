import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  COLLAB_LOCK_STEAL_MAX_ATTEMPTS,
  CollabBoardCorruptError,
  CollabBoardLockError,
  CollabBoardStore,
  CollabLockTimeoutError,
  CollabMcpServer,
  CollabStaleLockError,
} from '../dist/index.js';

const tempDirs = [];

after(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

async function makeStore(options = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-collab-lock-'));
  tempDirs.push(dir);
  const boardFile = path.join(dir, 'board.json');
  return {
    dir,
    boardFile,
    lockFile: `${boardFile}.lock`,
    store: new CollabBoardStore(boardFile, options),
  };
}

function createRecordingIo(options = {}) {
  const calls = { writeFile: 0, stat: 0, readFile: 0, unlink: 0 };
  const io = {
    async writeFile(filePath, data, flag) {
      calls.writeFile += 1;
      return fs.writeFile(filePath, data, { encoding: 'utf8', flag });
    },
    async stat(filePath) {
      calls.stat += 1;
      return fs.stat(filePath);
    },
    async readFile(filePath) {
      calls.readFile += 1;
      return fs.readFile(filePath, 'utf8');
    },
    async unlink(filePath) {
      calls.unlink += 1;
      if (options.failUnlink) {
        throw Object.assign(new Error('EPERM: simulated stale lock unlink failure'), { code: 'EPERM' });
      }
      return fs.unlink(filePath);
    },
  };
  return { io, calls };
}

function createRecordingSleep(fixedMs) {
  const delays = [];
  return {
    delays,
    fn: async (requestedMs) => {
      delays.push(requestedMs);
      await new Promise((resolve) => setTimeout(resolve, fixedMs));
    },
  };
}

async function makeStaleLock(lockFile, token) {
  await fs.writeFile(
    lockFile,
    `${JSON.stringify({ pid: 424242, token, acquiredAt: new Date().toISOString() })}\n`,
    'utf8',
  );
  const old = new Date(Date.now() - 60_000);
  await fs.utimes(lockFile, old, old);
}

describe('collab board lock ownership', () => {
  it('records pid + random token + timestamp and removes the lock only for the matching token', async () => {
    const { lockFile, store } = await makeStore();

    const release = await store.acquireLock();
    const owner = JSON.parse(await fs.readFile(lockFile, 'utf8'));
    assert.equal(owner.pid, process.pid);
    assert.ok(typeof owner.token === 'string' && owner.token.length >= 16, 'owner token must be random');
    assert.ok(!Number.isNaN(Date.parse(owner.acquiredAt)), 'owner timestamp must be ISO parseable');

    await release();
    await assert.rejects(
      () => fs.access(lockFile),
      (error) => error.code === 'ENOENT',
    );

    const secondRelease = await store.acquireLock();
    const secondOwner = JSON.parse(await fs.readFile(lockFile, 'utf8'));
    assert.notEqual(secondOwner.token, owner.token, 'each acquisition gets a fresh owner token');
    await secondRelease();
  });

  it('does not delete a lock that another process re-created (token mismatch)', async () => {
    const { lockFile, store } = await makeStore();
    const release = await store.acquireLock();

    const foreign = { pid: 424242, token: 'another-process-token', acquiredAt: new Date().toISOString() };
    const foreignPayload = `${JSON.stringify(foreign)}\n`;
    await fs.writeFile(lockFile, foreignPayload, 'utf8');

    await release();

    assert.equal(await fs.readFile(lockFile, 'utf8'), foreignPayload, 'a foreign lock must survive a stale release');
    await fs.unlink(lockFile);
  });

  it('reclaims a stale lock from a crashed owner and serializes writes afterwards', async () => {
    const { boardFile, lockFile, store } = await makeStore();
    await makeStaleLock(lockFile, 'crashed-owner');

    await store.postMessage({ from: 'qoder', body: 'after stale recovery' });

    const board = JSON.parse(await fs.readFile(boardFile, 'utf8'));
    assert.equal(board.messages.length, 1);
    assert.equal(board.messages[0].body, 'after stale recovery');
    await assert.rejects(
      () => fs.access(lockFile),
      (error) => error.code === 'ENOENT',
    );
  });

  it('times out with the lock path and elapsed time on a live foreign lock instead of stealing it', async () => {
    const sleep = createRecordingSleep(10);
    const { io, calls } = createRecordingIo();
    const { lockFile, store } = await makeStore({ lockIo: io, sleep: sleep.fn, lockTimeoutMs: 60 });

    const foreign = { pid: 424242, token: 'live-owner', acquiredAt: new Date().toISOString() };
    const foreignPayload = `${JSON.stringify(foreign)}\n`;
    await fs.writeFile(lockFile, foreignPayload, 'utf8');

    const startedAt = Date.now();
    const error = await store.acquireLock().then(
      () => assert.fail('acquiring a live foreign lock must not succeed'),
      (err) => err,
    );
    const elapsed = Date.now() - startedAt;

    assert.ok(error instanceof CollabLockTimeoutError);
    assert.ok(error instanceof CollabBoardLockError);
    assert.equal(error.code, 'COLLAB_LOCK_TIMEOUT');
    assert.equal(error.lockFile, lockFile);
    assert.ok(error.message.includes(lockFile), 'timeout error must name the lock path');
    assert.match(error.message, /\d+ms/, 'timeout error must include the elapsed time');
    assert.ok(error.elapsedMs >= 55 && error.elapsedMs <= elapsed, 'elapsedMs must reflect real time');
    assert.ok(elapsed < 2_000, `must fail within a bounded time, took ${elapsed}ms`);
    assert.equal(calls.unlink, 0, 'a fresh lock must never be stolen');
    assert.ok(sleep.delays.length >= 2, 'retries must back off instead of spinning');
    assert.equal(await fs.readFile(lockFile, 'utf8'), foreignPayload);
  });

  it('fails fast instead of spinning when a stale lock cannot be unlinked', async () => {
    const sleep = createRecordingSleep(1);
    const { io, calls } = createRecordingIo({ failUnlink: true });
    const { lockFile, store } = await makeStore({
      lockIo: io,
      sleep: sleep.fn,
      lockTimeoutMs: 1_000,
      staleLockAgeMs: 10,
    });
    await makeStaleLock(lockFile, 'crashed-owner');

    const startedAt = Date.now();
    const error = await store.acquireLock().then(
      () => assert.fail('an un-unlinkable stale lock must fail explicitly'),
      (err) => err,
    );
    const elapsed = Date.now() - startedAt;

    assert.ok(error instanceof CollabStaleLockError);
    assert.ok(error instanceof CollabBoardLockError);
    assert.equal(error.code, 'COLLAB_LOCK_UNRECLAIMABLE');
    assert.equal(error.lockFile, lockFile);
    assert.equal(error.attempts, COLLAB_LOCK_STEAL_MAX_ATTEMPTS);
    assert.ok(error.message.includes(lockFile), 'error must name the lock path');
    assert.match(error.message, /\d+ms/, 'error must include the elapsed time');
    assert.equal(calls.unlink, COLLAB_LOCK_STEAL_MAX_ATTEMPTS, 'steal attempts must be capped');
    assert.equal(calls.stat, COLLAB_LOCK_STEAL_MAX_ATTEMPTS + 1, 'the retry loop must be bounded');
    assert.ok(sleep.delays.length >= COLLAB_LOCK_STEAL_MAX_ATTEMPTS, 'each failed steal must back off');
    assert.ok(elapsed < 1_000, `must fail well inside the deadline, took ${elapsed}ms`);
    assert.ok((await fs.stat(lockFile)).mtimeMs < Date.now() - 10_000, 'the unlink failure must leave the stale file');
  });

  it('still honors the deadline on the stale-steal path when steals keep failing slowly', async () => {
    const sleep = createRecordingSleep(10);
    const { io, calls } = createRecordingIo({ failUnlink: true });
    const { lockFile, store } = await makeStore({
      lockIo: io,
      sleep: sleep.fn,
      lockTimeoutMs: 35,
      staleLockAgeMs: 10,
    });
    await makeStaleLock(lockFile, 'crashed-owner');

    const startedAt = Date.now();
    const error = await store.acquireLock().then(
      () => assert.fail('a slow stale-steal path must still time out'),
      (err) => err,
    );
    const elapsed = Date.now() - startedAt;

    assert.ok(error instanceof CollabLockTimeoutError, `expected a deadline error, got ${error.name}`);
    assert.ok(error.attempts < COLLAB_LOCK_STEAL_MAX_ATTEMPTS, 'the deadline must fire before the steal cap');
    assert.equal(error.attempts, calls.unlink, 'every retry either steals or checks the deadline');
    assert.ok(error.message.includes(lockFile) && /\d+ms/.test(error.message));
    assert.ok(elapsed < 2_000, `must time out within the deadline+grace, took ${elapsed}ms`);
  });
});

describe('collab board corrupt data safety', () => {
  it('reports invalid JSON with the board path and never overwrites it', async () => {
    const { dir, boardFile, lockFile, store } = await makeStore();
    const corruptPayload = '{"messages": [';
    await fs.writeFile(boardFile, corruptPayload, 'utf8');

    const readError = await store.readMessages({}).then(
      () => assert.fail('a corrupt board must not be read as empty'),
      (err) => err,
    );
    assert.ok(readError instanceof CollabBoardCorruptError);
    assert.equal(readError.code, 'COLLAB_BOARD_CORRUPT');
    assert.ok(readError.message.includes(boardFile), 'read error must name the board file');
    assert.ok(!(readError instanceof SyntaxError), 'a raw SyntaxError is not an explicit store error');

    await assert.rejects(
      () => store.postMessage({ from: 'qoder', body: 'must not land' }),
      (error) => error instanceof CollabBoardCorruptError && error.message.includes(boardFile),
    );

    assert.equal(await fs.readFile(boardFile, 'utf8'), corruptPayload, 'corrupt bytes must be preserved');
    await assert.rejects(
      () => fs.access(lockFile),
      (error) => error.code === 'ENOENT',
    );
    assert.deepEqual(await fs.readdir(dir), ['board.json'], 'no lock or temp files may be left behind');
  });

  it('does not serve a cached board after the file becomes corrupt', async () => {
    const { boardFile, store } = await makeStore();
    await store.postMessage({ from: 'qoder', body: 'valid' });
    assert.equal((await store.readMessages({})).length, 1);

    await fs.writeFile(boardFile, 'not json at all', 'utf8');

    await assert.rejects(
      () => store.readMessages({}),
      (error) => error instanceof CollabBoardCorruptError && error.message.includes(boardFile),
    );
  });

  it('treats an empty board file as empty but a non-object JSON root as corrupt', async () => {
    const { boardFile, store } = await makeStore();
    await fs.writeFile(boardFile, '', 'utf8');
    assert.deepEqual(await store.readMessages({}), []);

    await fs.writeFile(boardFile, '[]', 'utf8');
    await assert.rejects(
      () => store.readMessages({}),
      (error) => error instanceof CollabBoardCorruptError && error.message.includes(boardFile),
    );
  });

  it('surfaces a corrupt board to MCP clients as an explicit tool error', async () => {
    const { boardFile, store } = await makeStore();
    await fs.writeFile(boardFile, '{', 'utf8');
    const server = new CollabMcpServer({ store, agentName: 'qoder' });

    const response = await server.handleMessage(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'board_read', arguments: {} },
      }),
    );

    assert.equal(response.result.isError, true);
    const text = response.result.content[0].text;
    assert.ok(text.includes(boardFile), 'the tool error must name the corrupt board file');
    assert.ok(text.includes('corrupt'), 'the tool error must say the board is corrupt');
  });
});
