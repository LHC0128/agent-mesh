import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SwarmStore } from '@agent-mesh/swarm';
import { SwarmCatalog } from '../dist/swarm-catalog.js';

const id = (n) => `swarm_${n.toString(16).padStart(16, '0')}`;

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mesh-catalog-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const state = (n) => path.join(dir, `${id(n)}.json`);
  const live = new Set();
  const errors = [];
  const catalog = new SwarmCatalog(dir, (key) => live.has(key), (error) => errors.push(error));
  const create = (n, options = {}) => SwarmStore.create({ filePath: state(n), ...options }, {
    id: id(n), projectId: 'alpha', hostSessionId: 'test-host', coordinatorAdapterId: 'test',
    title: 'Mesh', goal: '检查连接',
  });
  return { catalog, create, state, live, errors };
}

test('history indexes 1,000 checkpoints once on demand without reading boards or truncating the result set', async (t) => {
  const reads = t.mock.method(SwarmStore, 'inspectSummary');
  const { catalog, create, state, errors } = await fixture(t);
  await (await create(0)).close();
  const template = JSON.parse(await fs.readFile(state(0), 'utf8'));
  delete template.swarm.autonomyMode;
  const write = (n) => {
    const swarm = {
      ...template.swarm, id: id(n), title: `Mesh task ${n}`,
      projectId: n % 2 ? 'beta' : 'alpha',
      updatedAt: new Date(Date.parse(template.swarm.updatedAt) + n).toISOString(),
    };
    return fs.writeFile(state(n), JSON.stringify({ ...template, swarm }));
  };
  for (let i = 1; i < 1000; i += 20) {
    await Promise.all(Array.from({ length: Math.min(20, 1000 - i) }, (_, j) => write(i + j)));
  }
  await fs.writeFile(`${state(999)}.board.jsonl`, 'corrupt\n{}\n');
  assert.equal(reads.mock.callCount(), 0);
  const [first, last] = await Promise.all([
    catalog.list({ limit: 2 }), catalog.list({ offset: 998, limit: 10 }),
  ]);
  assert.equal(first.total, 1000);
  assert.deepEqual(first.items.map((item) => item.swarmId), [id(999), id(998)]);
  assert.deepEqual(last.items.map((item) => item.swarmId), [id(1), id(0)]);
  assert.deepEqual(Object.keys(first.items[0]).sort(), [
    'swarmId', 'projectId', 'title', 'goal', 'memberCount', 'boardHeadSeq', 'updatedAt', 'createdAt', 'displayStatus',
    'coordinatorAdapterId', 'coordinatorModel',
  ].sort());
  first.items[0].title = 'tampered';
  const filtered = await catalog.list({ projectId: 'beta', q: ' MESH Task 999 ' });
  assert.equal(filtered.total, 1);
  assert.equal(filtered.items[0].swarmId, id(999));
  assert.equal((await catalog.list({ projectId: 'alpha', q: '连接' })).total, 500);
  assert.equal(reads.mock.callCount(), 1000);
  catalog.invalidate(id(0));
  catalog.invalidate(id(0));
  await catalog.list();
  assert.equal(reads.mock.callCount(), 1001);
  assert.deepEqual(errors, []);
  await assert.rejects(catalog.detail(id(999)), { code: 'INVALID_REQUEST' });
});

test('history distinguishes sleep, closure and interruptions and excludes a remounted runtime', async (t) => {
  const { catalog, create, state, live } = await fixture(t);
  const source = await create(0);
  await source.setStatus('paused', 'operator');
  assert.equal((await catalog.list()).items[0].displayStatus, 'interrupted');
  await source.setStatus('paused', 'hibernated');
  catalog.invalidate(id(0));
  assert.equal((await catalog.list()).items[0].displayStatus, 'sleeping');
  assert.equal((await catalog.detail(id(0))).displayStatus, 'sleeping');
  live.add(id(0));
  assert.equal((await catalog.list()).total, 0);
  await assert.rejects(catalog.detail(id(0)), { code: 'STATE_CONFLICT' });
  await source.close();
  live.clear();
  catalog.invalidate(id(0));
  assert.equal((await catalog.list()).items[0].displayStatus, 'closed');
  await create(1);
  catalog.invalidate(id(1));
  assert.equal((await catalog.list()).total, 2);
  await fs.unlink(state(0));
  catalog.invalidate(id(0));
  assert.equal((await catalog.list()).total, 1);
});

test('closed history paginates across rotation and gaps without healing torn tails or rewriting checkpoints', async (t) => {
  const { catalog, create, state, errors } = await fixture(t);
  const source = await create(0, { maxLiveBoardMessages: 2, boardArchiveChunk: 1 });
  for (let seq = 1; seq <= 6; seq++) {
    await source.post({ caller: null, kind: 'directive', body: `step ${seq}` });
  }
  await source.close();
  const log = `${state(0)}.board.jsonl`;
  const archive = `${state(0)}.board.archive.jsonl`;
  const rows = (await fs.readFile(archive, 'utf8')).trim().split('\n');
  await fs.writeFile(archive, rows.filter((line) => JSON.parse(line).message.seq !== 3).join('\n') + '\n');
  await fs.appendFile(log, '{"incomplete":');
  const readAll = () => Promise.all([state(0), log, archive].map((file) => fs.readFile(file)));
  const before = await readAll();
  const page = await catalog.detail(id(0), { limit: 3 });
  assert.equal(page.displayStatus, 'closed');
  assert.equal(page.snapshot.swarm.boardHeadSeq, 6);
  assert.deepEqual(page.messages.map((m) => m.seq), [4, 5, 6]);
  assert.equal(page.hasMore, true);
  const older = await catalog.detail(id(0), { beforeSeq: page.messages[0].seq, limit: 2 });
  assert.deepEqual(older.messages.map((m) => m.seq), [1, 2]);
  assert.equal(older.hasMore, false);
  assert.deepEqual((await catalog.detail(id(0), { beforeSeq: 1 })).messages, []);
  assert.ok(errors.some((error) => /incomplete trailing record/.test(error.message)));
  assert.deepEqual(await readAll(), before);
});

test('bad history files are isolated; malformed cursors, file ids and mismatched records are rejected', async (t) => {
  const { catalog, create, state, errors } = await fixture(t);
  await create(1);
  await fs.writeFile(state(2), '{');
  await fs.copyFile(state(1), state(3));
  await fs.writeFile(state(4), JSON.stringify({ version: 2 }));
  await fs.mkdir(state(5));
  assert.deepEqual((await catalog.list()).items.map((row) => row.swarmId), [id(1)]);
  assert.equal(errors.length, 3);
  await assert.rejects(catalog.detail('../' + id(1)), { code: 'INVALID_REQUEST' });
  await assert.rejects(catalog.detail(id(3)), { code: 'INVALID_REQUEST' });
  await assert.rejects(catalog.detail(id(4)), { code: 'INVALID_REQUEST' });
  await assert.rejects(catalog.detail(id(5)), { code: 'INVALID_REQUEST' });
  await assert.rejects(catalog.detail(id(6)), { code: 'NOT_FOUND' });
  await assert.rejects(catalog.detail(id(1), { beforeSeq: -2 }), { code: 'INVALID_REQUEST' });
  await assert.rejects(catalog.list({ offset: 0.5 }), { code: 'INVALID_REQUEST' });
});

test('catalog filters by conversationId and normalizes projectId paths', async (t) => {
  const { catalog, create, state } = await fixture(t);
  await create(1);
  const raw = JSON.parse(await fs.readFile(state(1), 'utf8'));
  raw.swarm.projectId = 'D:\\Code\\exp_agent';
  raw.swarm.status = 'paused';
  raw.swarm.attentionReason = 'hibernated';
  raw.swarm.conversationId = 'session-conv-1';
  await fs.writeFile(state(1), JSON.stringify(raw));

  const byConv = await catalog.list({ conversationId: 'session-conv-1' });
  assert.equal(byConv.total, 1);
  assert.equal(byConv.items[0].swarmId, id(1));
  assert.equal(byConv.items[0].conversationId, 'session-conv-1');
  assert.equal(byConv.items[0].displayStatus, 'sleeping');

  const byOtherConv = await catalog.list({ conversationId: 'session-other' });
  assert.equal(byOtherConv.total, 0);

  const byNormalizedProject = await catalog.list({ projectId: 'd:/Code/exp_agent/' });
  if (process.platform === 'win32') {
    assert.equal(byNormalizedProject.total, 1);
    assert.equal(byNormalizedProject.items[0].swarmId, id(1));
  }
});
