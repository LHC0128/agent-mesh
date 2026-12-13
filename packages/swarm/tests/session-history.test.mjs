import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { SWARM_COORDINATOR_NAME, SwarmStore } from '../dist/index.js';

const tempDirs = [];

test.after(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

async function makeStore() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-swarm-history-'));
  tempDirs.push(dir);
  const filePath = path.join(dir, 'swarm.json');
  let clock = Date.parse('2026-12-11T00:00:00.000Z');
  const now = () => new Date(clock);
  const store = await SwarmStore.create(
    { filePath, now },
    {
      projectId: 'proj',
      hostSessionId: 'sess-host',
      coordinatorAdapterId: 'coord',
      allowedAdapters: ['coord', 'worker'],
    },
  );
  const advance = (ms) => {
    clock += ms;
  };
  return { store, filePath, dir, advance };
}

async function spawnWorker(store) {
  await store.spawnMember({
    caller: SWARM_COORDINATOR_NAME,
    name: 'w1',
    brief: 'history worker',
    adapterId: 'worker',
    permission: 'workspace_full',
    workspaceMode: 'worktree',
  });
  return store.getMember('w1');
}

test('member session assignment seeds v1 and appendSessionVersion keeps previous session ids', async () => {
  const { store, filePath, advance } = await makeStore();
  const spawned = await spawnWorker(store);
  assert.equal(spawned.activeVersion, 1);
  assert.deepEqual(spawned.sessionHistory, []);

  advance(1000);
  await store.setMemberSession('w1', {
    sessionId: 'sess-v1',
    worktreePath: 'D:/tmp/wt',
    branch: 'agent-mesh/w1',
  });
  let member = store.getMember('w1');
  assert.equal(member.activeVersion, 1);
  assert.equal(member.sessionId, 'sess-v1');
  assert.deepEqual(store.readMemberVersions('w1'), [
    {
      version: 1,
      sessionId: 'sess-v1',
      worktreeCommit: null,
      reason: null,
      createdAt: '2026-12-11T00:00:01.000Z',
    },
  ]);

  advance(1000);
  const v2 = await store.appendSessionVersion('w1', {
    sessionId: 'sess-v2',
    worktreeCommit: 'a'.repeat(40),
    reason: 'context window full',
    activate: true,
  });
  assert.equal(v2.version, 2);
  member = store.getMember('w1');
  assert.equal(member.activeVersion, 2);
  assert.equal(member.sessionId, 'sess-v2');
  assert.deepEqual(
    store.readMemberVersions('w1').map((entry) => [entry.version, entry.sessionId]),
    [
      [1, 'sess-v1'],
      [2, 'sess-v2'],
    ],
    'appending a version must never overwrite the previous session id',
  );

  // Old versions stay addressable via setActiveVersion (bookkeeping only, no ACP involved).
  await store.setActiveVersion('w1', 1);
  member = store.getMember('w1');
  assert.equal(member.activeVersion, 1);
  assert.equal(member.sessionId, 'sess-v1');
  await assert.rejects(() => store.setActiveVersion('w1', 99), /no session version 99/);

  // A returned row is a clone: mutating it cannot rewrite the persisted history.
  const versions = store.readMemberVersions('w1');
  versions[0].sessionId = 'tampered';
  assert.equal(store.readMemberVersions('w1')[0].sessionId, 'sess-v1');

  const reopened = await SwarmStore.open({ filePath });
  assert.equal(reopened.getMember('w1').activeVersion, 1);
  assert.deepEqual(
    reopened.readMemberVersions('w1').map((entry) => entry.sessionId),
    ['sess-v1', 'sess-v2'],
    'version history survives a reopen',
  );
});

test('a pre-history state snapshot defaults activeVersion to 1 and synthesizes v1 from sessionId', async () => {
  const { store, filePath } = await makeStore();
  await spawnWorker(store);
  await store.setMemberSession('w1', { sessionId: 'sess-legacy' });
  const state = JSON.parse(await fs.readFile(filePath, 'utf8'));
  const worker = state.members.find((member) => member.name === 'w1');
  delete worker.activeVersion;
  delete worker.sessionHistory;
  await fs.writeFile(filePath, JSON.stringify(state, null, 2), 'utf8');

  const reopened = await SwarmStore.open({ filePath });
  const member = reopened.getMember('w1');
  assert.equal(member.activeVersion, 1);
  assert.equal(member.sessionHistory.length, 1);
  assert.equal(member.sessionHistory[0].version, 1);
  assert.equal(member.sessionHistory[0].sessionId, 'sess-legacy');
  assert.equal(member.sessionHistory[0].worktreeCommit, null);
  assert.equal(member.sessionHistory[0].createdAt, worker.createdAt);
});

test('a corrupt session history is rejected instead of silently repointed', async () => {
  const { store, filePath } = await makeStore();
  await spawnWorker(store);
  await store.setMemberSession('w1', { sessionId: 'sess-v1' });
  const state = JSON.parse(await fs.readFile(filePath, 'utf8'));
  const worker = state.members.find((member) => member.name === 'w1');
  worker.sessionHistory[0].version = 0;
  await fs.writeFile(filePath, JSON.stringify(state), 'utf8');
  await assert.rejects(() => SwarmStore.open({ filePath }), /version must be a positive integer/);

  worker.sessionHistory = [
    { version: 1, sessionId: 'sess-v1', worktreeCommit: null, reason: null, createdAt: '2026-12-11T00:00:00.000Z' },
  ];
  worker.activeVersion = 2;
  await fs.writeFile(filePath, JSON.stringify(state), 'utf8');
  await assert.rejects(() => SwarmStore.open({ filePath }), /activeVersion 2 is not present/);
});
