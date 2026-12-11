import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, describe, it } from 'node:test';
import { CollabBoardStore, CollabMcpServer } from '../dist/index.js';

const tempDirs = [];

after(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

async function makeStore() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-collab-store-'));
  tempDirs.push(dir);
  const boardFile = path.join(dir, 'nested', 'board.json');
  return { store: new CollabBoardStore(boardFile), boardFile, dir };
}

function instrument(store) {
  const calls = [];
  const proxy = new Proxy(store, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function') return value;
      return (...args) => {
        calls.push(String(prop));
        return value.apply(target, args);
      };
    },
  });
  return { proxy, calls };
}

describe('collab board read path', () => {
  it('serves board_read from a single store read', async () => {
    const { store } = await makeStore();
    await store.postMessage({ from: 'qoder', kind: 'update', body: 'hello' });
    await store.updateTaskStatus({
      taskId: 't1',
      owner: 'qoder',
      status: 'review',
      summary: 'ready',
    });

    const { proxy, calls } = instrument(store);
    const server = new CollabMcpServer({ store: proxy, agentName: 'antigravity' });
    const response = await server.handleMessage(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'board_read', arguments: {} },
      }),
    );

    assert.deepEqual(calls, ['readBoardView']);
    const payload = JSON.parse(response.result.content[0].text);
    assert.equal(payload.messages.length, 1);
    assert.equal(payload.messages[0].body, 'hello');
    assert.equal(payload.tasks.t1.status, 'review');
  });

  it('reads without taking the board lock', async () => {
    const { store, boardFile } = await makeStore();
    await store.postMessage({ from: 'qoder', body: 'hello' });
    await fs.rm(`${boardFile}.lock`, { force: true });

    await store.snapshot();

    await assert.rejects(() => fs.access(`${boardFile}.lock`), (error) => error.code === 'ENOENT');
  });

  it('parses the file once for concurrent readers and caches it afterwards', async () => {
    const { store, boardFile } = await makeStore();
    await store.postMessage({ from: 'qoder', body: 'hello' });

    // A fresh instance starts with a cold cache, like a second agent process would.
    const cold = new CollabBoardStore(boardFile);
    assert.deepEqual(cold.readStats(), { fileReads: 0, cacheHits: 0 });

    await Promise.all([cold.readMessages({}), cold.snapshot(), cold.readBoardView({})]);
    assert.equal(cold.readStats().fileReads, 1, 'concurrent reads share one parse');

    await cold.readMessages({});
    await cold.snapshot();
    const afterRepeat = cold.readStats();
    assert.equal(afterRepeat.fileReads, 1, 'an unchanged file is not re-read');
    assert.equal(afterRepeat.cacheHits, 2);
  });

  it('picks up a write made by another process', async () => {
    const { store, boardFile } = await makeStore();
    await store.postMessage({ from: 'qoder', body: 'first' });
    assert.equal((await store.readMessages({})).length, 1);

    const external = JSON.parse(await fs.readFile(boardFile, 'utf8'));
    external.messages.push({
      id: 'external-1',
      from: 'antigravity',
      kind: 'done',
      body: 'written by another process',
      createdAt: new Date().toISOString(),
    });
    await fs.writeFile(boardFile, `${JSON.stringify(external, null, 2)}\n`, 'utf8');

    const messages = await store.readMessages({});
    assert.equal(messages.length, 2);
    assert.equal(messages[1].body, 'written by another process');
  });

  it('keeps readBoardView consistent with readMessages and snapshot', async () => {
    const { store } = await makeStore();
    for (const body of ['one', 'two', 'three']) {
      await store.postMessage({ from: 'qoder', body });
    }
    await store.updateTaskStatus({ taskId: 't1', owner: 'qoder', status: 'done', summary: 'ok' });

    const view = await store.readBoardView({ limit: 2 });
    const messages = await store.readMessages({ limit: 2 });
    const snapshot = await store.snapshot();

    assert.deepEqual(view.messages, messages);
    assert.deepEqual(view.tasks, snapshot.tasks);
  });

  it('does not hand out the cached arrays themselves', async () => {
    const { store } = await makeStore();
    await store.postMessage({ from: 'qoder', body: 'hello' });

    const messages = await store.readMessages({});
    messages.push({ id: 'injected', from: 'x', kind: 'update', body: 'x', createdAt: '' });
    const snapshot = await store.snapshot();
    snapshot.tasks.injected = {
      taskId: 'injected',
      owner: 'x',
      status: 'done',
      summary: 'x',
      updatedAt: '',
    };

    assert.equal((await store.readMessages({})).length, 1);
    assert.deepEqual((await store.snapshot()).tasks, {});
  });
});

describe('collab board write path', () => {
  it('keeps every concurrent write', async () => {
    const { store } = await makeStore();
    const total = 12;

    await Promise.all(
      Array.from({ length: total }, (_, index) =>
        store.postMessage({ from: 'qoder', kind: 'update', body: `message ${index}` }),
      ),
    );

    const messages = await store.readMessages({});
    assert.equal(messages.length, total);
    assert.deepEqual(
      new Set(messages.map((message) => message.body)),
      new Set(Array.from({ length: total }, (_, index) => `message ${index}`)),
    );
  });

  it('still serializes writes through the lock file', async () => {
    const { store, boardFile } = await makeStore();
    await store.postMessage({ from: 'qoder', body: 'hello' });

    const raw = JSON.parse(await fs.readFile(boardFile, 'utf8'));
    assert.equal(raw.messages.length, 1);
    await assert.rejects(() => fs.access(`${boardFile}.lock`), (error) => error.code === 'ENOENT');
  });
});
