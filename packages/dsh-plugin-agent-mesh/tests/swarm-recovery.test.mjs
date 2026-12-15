import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { SwarmError, SwarmStore } from '@agent-mesh/swarm';
import { AgentMeshService, SwarmService, apply } from '../dist/index.js';

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const fakeAgent = path.join(here, 'fixtures', 'fake-swarm-agent.mjs');

const INTERRUPTED_ID = 'swarm_0123456789abcdef';
const CLOSED_ID = 'swarm_1111111111111111';
const CORRUPT_ID = 'swarm_2222222222222222';
const MISSING_ID = 'swarm_3333333333333333';

async function createTempDir(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function git(cwd, args) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    windowsHide: true,
    encoding: 'utf8',
  });
  return stdout.trim();
}

async function createTempRepo() {
  const root = await createTempDir('agent-mesh-cold-resume-');
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Cold Resume Test']);
  await git(repo, ['config', 'user.email', 'cold-resume@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Cold resume\n', 'utf8');
  await git(repo, ['add', 'README.md']);
  await git(repo, ['commit', '-m', 'init']);
  return { root, repo };
}

/** Reads the fake ACP agent's per-process JSONL log (empty when no process ever started). */
async function readAgentLog(logDir) {
  const entries = await fs.readdir(logDir).catch(() => []);
  const records = [];
  for (const entry of entries) {
    const text = await fs.readFile(path.join(logDir, entry), 'utf8');
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        records.push(JSON.parse(line));
      } catch {
        // ignore a line the fake agent is still flushing
      }
    }
  }
  records.sort((a, b) => a.at - b.at);
  return records;
}

function norm(p) {
  return path.resolve(p).replace(/\\/g, '/').toLowerCase();
}

/** Writes a realistic swarm state file; `closed: true` simulates an orderly shutdown. */
async function writeSwarmFile(swarmDir, swarmId, options = {}) {
  const filePath = path.join(swarmDir, `${swarmId}.json`);
  const store = await SwarmStore.create(
    { filePath },
    {
      id: swarmId,
      projectId: options.projectId ?? '/projects/recovery-demo',
      hostSessionId: options.hostSessionId ?? 'host-session-crashed',
      coordinatorAdapterId: 'fake-worker',
      goal: options.goal ?? 'ship the recovery feature',
      title: options.title ?? 'Crashed swarm',
    },
  );
  for (const body of options.posts ?? []) {
    await store.post({ caller: null, kind: 'directive', body });
  }
  if (options.closed) {
    await store.close();
  }
  // The interrupted fixture is intentionally left open: a crash never calls close().
  return filePath;
}

async function collectDiagnostics(service) {
  const events = [];
  const unsubscribe = service.subscribe((event) => events.push(event));
  return {
    diagnostics: () => events.filter((event) => event.type === 'diagnostics'),
    unsubscribe,
  };
}

async function disposeQuietly(dispose) {
  try {
    await dispose();
  } catch (error) {
    console.warn('[swarm-recovery.test] dispose failed', error);
  }
}

function createFakeWebHost() {
  const exact = new Map();
  const prefixes = new Map();
  const disposers = [];
  const provided = new Map();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const exactRoute = exact.get(url.pathname);
    if (exactRoute) {
      await exactRoute.handler(req, res);
      return;
    }
    for (const [prefix, route] of prefixes) {
      if (url.pathname.startsWith(prefix)) {
        await route.handler(req, res);
        return;
      }
    }
    res.writeHead(404).end('not found');
  });

  const webServer = {
    register(route) {
      const table = route.kind === 'exact' ? exact : prefixes;
      table.set(route.path, route);
      return () => table.delete(route.path);
    },
  };

  const ctx = {
    webServer,
    provide(name, value) {
      provided.set(name, value);
    },
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
    inject(deps, cb) {
      if (deps.includes('webServer')) cb({ webServer, on: ctx.on });
      return () => {};
    },
  };

  return { server, ctx, disposers, provided };
}

test('recovered scan lists only interrupted swarms, skips closed/corrupt files, and mutates nothing', async () => {
  const swarmDir = await createTempDir('agent-mesh-recovery-scan-');
  const service = new AgentMeshService({ configFile: null });
  const swarm = new SwarmService(service, { swarmDir });
  const diagnostics = await collectDiagnostics(service);

  try {
    const interruptedFile = await writeSwarmFile(swarmDir, INTERRUPTED_ID, {
      title: 'Interrupted swarm',
      goal: 'finish the crashed run',
      posts: ['first board entry', 'second board entry'],
    });
    await writeSwarmFile(swarmDir, CLOSED_ID, { closed: true, posts: ['closed swarm entry'] });
    await fs.writeFile(path.join(swarmDir, `${CORRUPT_ID}.json`), '{"version":2,"swarm":', 'utf8');
    // Files that do not match swarm_<16 hex>.json are ignored without touching them.
    await fs.writeFile(path.join(swarmDir, 'notes.json'), '{}', 'utf8');
    await fs.writeFile(path.join(swarmDir, 'swarm_not-hex.json'), '{}', 'utf8');

    const stateBefore = await fs.readFile(interruptedFile, 'utf8');
    await fs.appendFile(`${interruptedFile}.board.jsonl`, '{"v":2,"message":');
    const boardBefore = await fs.readFile(`${interruptedFile}.board.jsonl`, 'utf8');

    const recovered = await swarm.listRecoveredSwarms();

    assert.equal(recovered.length, 1, 'only the interrupted swarm is recoverable');
    const view = recovered[0];
    assert.equal(view.swarmId, INTERRUPTED_ID);
    assert.equal(view.title, 'Interrupted swarm');
    assert.equal(view.goal, 'finish the crashed run');
    assert.equal(view.status, 'active');
    assert.equal(view.displayStatus, 'interrupted');
    assert.equal(view.boardHeadSeq, 2);
    assert.equal(view.memberCount, 1);
    assert.equal(view.projectId, '/projects/recovery-demo');
    assert.equal(view.filePath, interruptedFile);
    assert.equal(typeof view.updatedAt, 'string');
    assert.equal(typeof view.createdAt, 'string');

    const scanDiagnostics = diagnostics
      .diagnostics()
      .filter((event) => event.scope === 'recover-swarm-scan');
    assert.ok(scanDiagnostics.length >= 1, 'the corrupt state file must be reported');
    assert.ok(scanDiagnostics.every((event) => event.message.length > 0));
    assert.match(scanDiagnostics[0].message, /not valid JSON/i);

    assert.deepEqual(service.listSessions(), [], 'recovery must not spawn ACP sessions');

    // A writer could still be appending the final record. Both reads leave it alone.
    assert.equal((await swarm.readRecoveredBoard(INTERRUPTED_ID)).length, 2);
    assert.equal(await fs.readFile(interruptedFile, 'utf8'), stateBefore);
    assert.equal(await fs.readFile(`${interruptedFile}.board.jsonl`, 'utf8'), boardBefore);
  } finally {
    diagnostics.unsubscribe();
    await disposeQuietly(() => swarm.dispose());
    await disposeQuietly(() => service.dispose());
    await fs.rm(swarmDir, { recursive: true, force: true });
  }
});

test('readRecoveredBoard pages the recovered board, rejects unsafe ids, and never throws on corruption', async () => {
  const swarmDir = await createTempDir('agent-mesh-recovery-board-');
  const service = new AgentMeshService({ configFile: null });
  const swarm = new SwarmService(service, { swarmDir });
  const diagnostics = await collectDiagnostics(service);

  try {
    await writeSwarmFile(swarmDir, INTERRUPTED_ID, {
      posts: ['alpha', 'beta', 'gamma'],
    });
    await fs.writeFile(path.join(swarmDir, `${CORRUPT_ID}.json`), 'not json at all', 'utf8');

    const all = await swarm.readRecoveredBoard(INTERRUPTED_ID);
    assert.deepEqual(all.map((message) => message.seq), [1, 2, 3]);
    assert.deepEqual(all.map((message) => message.body), ['alpha', 'beta', 'gamma']);

    const page = await swarm.readRecoveredBoard(INTERRUPTED_ID, { fromSeq: 2, limit: 1 });
    assert.deepEqual(page.map((message) => message.seq), [2]);
    assert.equal(page[0].body, 'beta');

    // Path traversal and non-swarm ids are caller errors, not silent reads.
    for (const badId of ['../config', '..', 'swarm_XYZ', 'not_a_swarm', `${INTERRUPTED_ID}/../x`]) {
      await assert.rejects(
        () => swarm.readRecoveredBoard(badId),
        (error) => error instanceof SwarmError && error.code === 'INVALID_REQUEST',
        `expected INVALID_REQUEST for id "${badId}"`,
      );
    }

    // Corrupt and missing files are read-only inspection misses: empty page + diagnostic, no throw.
    assert.deepEqual(await swarm.readRecoveredBoard(CORRUPT_ID), []);
    assert.deepEqual(await swarm.readRecoveredBoard(MISSING_ID), []);
    const boardDiagnostics = diagnostics
      .diagnostics()
      .filter((event) => event.scope === 'recover-swarm-board');
    assert.equal(boardDiagnostics.length, 2);
    assert.ok(boardDiagnostics.every((event) => event.message.length > 0));

    const filePath = path.join(swarmDir, `${INTERRUPTED_ID}.json`);
    const state = JSON.parse(await fs.readFile(filePath, 'utf8'));
    await fs.writeFile(filePath, JSON.stringify({ ...state, archivedThroughSeq: 1 }));
    await fs.writeFile(`${filePath}.board.archive.jsonl`, 'bad record\n{}\n');
    assert.deepEqual(await swarm.readRecoveredBoard(INTERRUPTED_ID), []);
    assert.match(diagnostics.diagnostics().at(-1).message, /Corrupt board log/);
  } finally {
    diagnostics.unsubscribe();
    await disposeQuietly(() => swarm.dispose());
    await disposeQuietly(() => service.dispose());
    await fs.rm(swarmDir, { recursive: true, force: true });
  }
});

test('a live runtime is never listed as recovered (no auto-resume)', async () => {
  const root = await createTempDir('agent-mesh-recovery-live-');
  const repo = path.join(root, 'repo');
  const swarmDir = path.join(root, 'swarms');
  await fs.mkdir(repo, { recursive: true });
  await fs.mkdir(swarmDir, { recursive: true });

  const service = new AgentMeshService({
    configFile: null,
    customSpecs: {
      'recover-worker': {
        id: 'recover-worker',
        title: 'Recovery Fake Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAgent],
      },
    },
  });
  const swarm = new SwarmService(service, { swarmDir });
  service.addSessionMcpProvider(swarm);
  let started;

  try {
    const coordinator = await service.spawnSession({
      adapterId: 'recover-worker',
      cwd: repo,
      permissionPolicy: 'auto_allow',
    });
    started = await swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'live swarm',
      allowedAdapters: ['recover-worker'],
    });
    await swarm.idle(started.swarm.id);

    await writeSwarmFile(swarmDir, INTERRUPTED_ID, { posts: ['crashed entry'] });

    const recovered = await swarm.listRecoveredSwarms();
    assert.ok(
      !recovered.some((view) => view.swarmId === started.swarm.id),
      'the live runtime swarm must not be reported as interrupted',
    );
    assert.deepEqual(
      recovered.map((view) => view.swarmId),
      [INTERRUPTED_ID],
    );
    assert.equal(service.listSessions().length, 1, 'recovery scan must not spawn extra sessions');
  } finally {
    if (started) {
      await disposeQuietly(() => swarm.send(started.swarm.id, { body: 'shutdown' }));
    }
    await disposeQuietly(() => swarm.dispose());
    await disposeQuietly(() => service.dispose());
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('web API exposes read-only recovered swarms and their board with 200/400 statuses', async () => {
  const swarmDir = await createTempDir('agent-mesh-recovery-web-');
  const { server, ctx, disposers } = createFakeWebHost();
  const service = apply(ctx, { configFile: null, swarmDir });

  try {
    await writeSwarmFile(swarmDir, INTERRUPTED_ID, {
      title: 'Recovered UI swarm',
      goal: 'inspect the crashed run',
      posts: ['board message one', 'board message two'],
    });
    await fs.writeFile(path.join(swarmDir, `${CORRUPT_ID}.json`), '{"broken":', 'utf8');

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const listRes = await fetch(`${baseUrl}/agent-mesh/api/swarms`);
    assert.equal(listRes.status, 200);
    const list = await listRes.json();
    assert.deepEqual(list.swarms, [], 'no live swarms in this fixture');
    assert.equal(list.recovered.length, 1);
    const view = list.recovered[0];
    assert.deepEqual(Object.keys(view).sort(), [
      'boardHeadSeq',
      'createdAt',
      'displayStatus',
      'filePath',
      'goal',
      'memberCount',
      'projectId',
      'status',
      'swarmId',
      'title',
      'updatedAt',
    ]);
    assert.equal(view.swarmId, INTERRUPTED_ID);
    assert.equal(view.displayStatus, 'interrupted');
    assert.equal(view.title, 'Recovered UI swarm');
    assert.equal(view.boardHeadSeq, 2);

    const boardRes = await fetch(
      `${baseUrl}/agent-mesh/api/swarms/recovered/${INTERRUPTED_ID}/board?fromSeq=2&limit=10`,
    );
    assert.equal(boardRes.status, 200);
    const board = await boardRes.json();
    assert.equal(board.swarmId, INTERRUPTED_ID);
    assert.deepEqual(board.messages.map((message) => message.body), ['board message two']);

    const corruptBoardRes = await fetch(
      `${baseUrl}/agent-mesh/api/swarms/recovered/${CORRUPT_ID}/board`,
    );
    assert.equal(corruptBoardRes.status, 200, 'a corrupt file is an empty read-only page, not a 500');
    assert.deepEqual((await corruptBoardRes.json()).messages, []);

    const badIdRes = await fetch(
      `${baseUrl}/agent-mesh/api/swarms/recovered/not-a-swarm/board`,
    );
    assert.equal(badIdRes.status, 400);
    assert.match((await badIdRes.json()).error, /Invalid swarm id/);

    const traversalRes = await fetch(
      `${baseUrl}/agent-mesh/api/swarms/recovered/${encodeURIComponent('../escape')}/board`,
    );
    assert.equal(traversalRes.status, 400);
  } finally {
    for (const dispose of disposers.splice(0)) {
      await dispose();
    }
    await disposeQuietly(() => service.dispose());
    await new Promise((resolve) => {
      server.close(resolve);
    });
    await fs.rm(swarmDir, { recursive: true, force: true });
  }
});

test('history HTTP: closed board stays read-only, hibernate and remount never start an agent', async () => {
  const swarmDir = await createTempDir('mesh-history-');
  const { server, ctx, disposers } = createFakeWebHost();
  const service = apply(ctx, { configFile: null, swarmDir });
  try {
    const file = await writeSwarmFile(swarmDir, CLOSED_ID, {
      title: 'finished', posts: ['first', 'second'], closed: true,
    });
    const saved = await fs.readFile(file, 'utf8');
    await writeSwarmFile(swarmDir, INTERRUPTED_ID, { projectId: swarmDir, posts: ['resume me'] });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}/agent-mesh/api/swarms`;
    const get = async (suffix, method = 'GET') => {
      // State-changing requests must carry JSON even without a body (cross-site request defense).
      const response = await fetch(`${base}/${suffix}`, { method, headers: { 'content-type': 'application/json' } });
      const value = await response.json();
      assert.equal(response.status, 200, JSON.stringify(value));
      return value;
    };
    assert.equal((await get('history?limit=1')).total, 2);
    assert.equal((await get('history?q=finished')).items[0].displayStatus, 'closed');
    assert.equal((await get('history?projectId=other')).total, 0);
    const page = await get(`${CLOSED_ID}/history?limit=1`);
    assert.equal(page.hasMore, true);
    assert.equal(page.messages[0].body, 'second');
    assert.equal((await get(`${CLOSED_ID}/history?beforeSeq=2`)).messages[0].body, 'first');
    assert.equal((await fetch(`${base}/history?offset=-1`)).status, 400);
    assert.equal((await fetch(`${base}/not-an-id/history`)).status, 400);
    assert.equal((await fetch(`${base}/${CLOSED_ID}/history/transcript?member=x&version=0`)).status, 400);
    assert.equal(await fs.readFile(file, 'utf8'), saved);
    const resume = `recovered/${INTERRUPTED_ID}/resume`;
    await get(resume, 'POST');
    assert.equal((await get('history')).total, 1);
    assert.equal((await get(`${INTERRUPTED_ID}/hibernate`, 'POST')).hibernated, true);
    assert.equal((await get(`${INTERRUPTED_ID}/history`)).displayStatus, 'sleeping');
    assert.equal((await get('history')).total, 2);
    await Promise.all([get(resume, 'POST'), get(resume, 'POST')]);
    assert.equal((await (await fetch(base)).json()).swarms.length, 1);
    assert.equal(service.listSessions().length, 0);
  } finally {
    for (const dispose of disposers) await dispose();
    await service.dispose();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(swarmDir, { recursive: true, force: true });
  }
});

async function recoveryRace(t) {
  const swarmDir = await createTempDir('mesh-resume-race-');
  const service = new AgentMeshService({ configFile: null, customSpecs: {
    worker: { id: 'worker', title: 'Fake', tier: 'native-acp', command: process.execPath, args: [fakeAgent] },
  } });
  const swarm = new SwarmService(service, { swarmDir });
  t.after(async () => {
    await swarm.dispose();
    await service.dispose();
    await fs.rm(swarmDir, { recursive: true, force: true });
  });
  const store = await SwarmStore.create({ filePath: path.join(swarmDir, `${INTERRUPTED_ID}.json`) }, {
    id: INTERRUPTED_ID, projectId: swarmDir, hostSessionId: 'old', coordinatorAdapterId: 'worker',
    allowedAdapters: ['worker'], goal: 'resume once',
  });
  await store.proposeMember({ caller: 'coordinator', name: 'worker', adapterId: 'worker',
    permission: 'workspace_full', workspaceMode: 'inherit', brief: 'unique assignment' });
  return { service, swarm };
}

test('concurrent mounts and member resumes share one runtime, one brief and one session', async (t) => {
  const { service, swarm } = await recoveryRace(t);
  let mounts = 0;
  swarm.subscribe((e) => { if (e.type === 'swarm_started') mounts++; });
  await Promise.all([swarm.resumeRecoveredSwarm(INTERRUPTED_ID), swarm.resumeRecoveredSwarm(INTERRUPTED_ID)]);
  assert.equal(mounts, 1);
  assert.equal(swarm.detail(INTERRUPTED_ID).memberPhases.worker, 'parked');
  await assert.rejects(swarm.approveProposals(INTERRUPTED_ID, { mode: 'start', names: [' worker '] }), /resumed/);
  await assert.rejects(swarm.discardProposals(INTERRUPTED_ID, {}), /no pending proposal/);
  assert.equal(service.listSessions().length, 0);
  const [a, b] = await Promise.all([
    swarm.resumeMember(INTERRUPTED_ID, 'worker'), swarm.resumeColdMember(INTERRUPTED_ID, 'worker'),
  ]);
  assert.ok(a.sessionId);
  assert.equal(a.sessionId, b.sessionId);
  await swarm.idle(INTERRUPTED_ID);
  assert.equal(service.listSessions().length, 1);
  assert.equal(swarm.detail(INTERRUPTED_ID).board.filter((m) => m.body === 'unique assignment').length, 1);
  assert.equal(swarm.detail(INTERRUPTED_ID).memberPhases.worker, 'ready');
  await service.closeSession(a.sessionId);
  assert.equal(service.listSessions().length, 0);
  assert.equal(service.getSession(a.sessionId).phase, 'closed');
  assert.equal(swarm.detail(INTERRUPTED_ID).memberPhases.worker, 'closed');
});

test('shutdown waits for an interrupted cold start and reclaims the late session', async (t) => {
  const { service, swarm } = await recoveryRace(t);
  await swarm.resumeRecoveredSwarm(INTERRUPTED_ID);
  const spawn = service.spawnSession.bind(service);
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  service.spawnSession = async (options) => {
    const view = await spawn(options);
    entered.resolve();
    await release.promise;
    return view;
  };
  const pending = swarm.resumeMember(INTERRUPTED_ID, 'worker');
  await Promise.race([entered.promise, pending]);
  const closing = swarm.shutdown(INTERRUPTED_ID);
  release.resolve();
  await assert.rejects(pending, /cancelled|closing/);
  await closing;
  assert.equal(service.listSessions().length, 0);
});

test('explicit cold resume mounts an interrupted swarm with zero ACP, archives old sessions and parks every member', async () => {
  const { root, repo } = await createTempRepo();
  const swarmDir = await createTempDir('agent-mesh-cold-state-');
  const logDir = await createTempDir('agent-mesh-cold-log-');
  process.env.FAKE_SWARM_LOG_DIR = logDir;

  const worktreePath = path.join(root, 'wt-ok');
  const worktreeBranch = 'agent-mesh/worker-ok';
  await git(repo, ['worktree', 'add', '-b', worktreeBranch, worktreePath, 'HEAD']);
  const headCommit = await git(worktreePath, ['rev-parse', 'HEAD']);
  const missingWorktreePath = path.join(root, 'wt-gone');
  const notARepoPath = path.join(root, 'not-a-repo');
  await fs.mkdir(notARepoPath, { recursive: true });

  // Crash fixture: a real open state file with three members whose ACP sessions died with the host.
  const statePath = path.join(swarmDir, `${INTERRUPTED_ID}.json`);
  const store = await SwarmStore.create(
    { filePath: statePath },
    {
      id: INTERRUPTED_ID,
      projectId: repo,
      hostSessionId: 'host-session-crashed',
      coordinatorAdapterId: 'coord',
      goal: 'cold resume the crashed graph',
      title: 'Cold resume fixture',
      allowedAdapters: ['coord', 'worker'],
    },
  );
  await store.setMemberSession('coordinator', { sessionId: 'sess-dead-coordinator' });
  await store.setMemberState('coordinator', 'working');
  await store.spawnMember({
    caller: 'coordinator',
    name: 'worker-ok',
    brief: 'finish parser tokens',
    adapterId: 'worker',
    permission: 'workspace_full',
    workspaceMode: 'worktree',
  });
  await store.setMemberSession('worker-ok', {
    sessionId: 'sess-dead-worker',
    worktreePath,
    branch: worktreeBranch,
  });
  await store.setMemberState('worker-ok', 'working');
  await store.spawnMember({
    caller: 'coordinator',
    name: 'worker-lost',
    brief: 'work inside the deleted worktree',
    adapterId: 'worker',
    permission: 'workspace_full',
    workspaceMode: 'worktree',
  });
  await store.setMemberSession('worker-lost', {
    sessionId: 'sess-dead-lost',
    worktreePath: missingWorktreePath,
    branch: 'agent-mesh/worker-lost',
  });
  await store.setMemberState('worker-lost', 'queued');
  await store.spawnMember({
    caller: 'coordinator',
    name: 'worker-invalid',
    brief: 'work inside a directory that is not a Git worktree',
    adapterId: 'worker',
    permission: 'workspace_full',
    workspaceMode: 'worktree',
  });
  await store.setMemberSession('worker-invalid', {
    sessionId: 'sess-dead-invalid',
    worktreePath: notARepoPath,
    branch: 'agent-mesh/worker-invalid',
  });
  await store.setMemberState('worker-invalid', 'spawning');
  await store.proposeMember({
    caller: 'coordinator',
    name: 'worker-proposal',
    brief: 'proposed right before the crash',
    adapterId: 'worker',
    permission: 'workspace_full',
    workspaceMode: 'inherit',
  });
  await store.spawnMember({
    caller: 'coordinator',
    name: 'worker-paused',
    brief: 'paused before the crash',
    adapterId: 'worker',
    permission: 'workspace_full',
    workspaceMode: 'inherit',
  });
  await store.setMemberSession('worker-paused', { sessionId: 'sess-dead-paused' });
  await store.setMemberState('worker-paused', 'stopped');
  const crashed = store.snapshot();
  const cursors = new Map(
    crashed.members.map((member) => [
      member.name,
      [member.deliveredSeq, member.ackedSeq, member.pendingWakeSeq],
    ]),
  );
  const boardHeadSeq = crashed.swarm.boardHeadSeq;
  assert.ok(boardHeadSeq >= 2, 'the fixture must own a non-empty board');
  // A crash never closes the store: the file stays open, which is what the recovery scan lists.
  assert.equal(JSON.parse(await fs.readFile(statePath, 'utf8')).swarm.status, 'active');

  const { server, ctx, disposers, provided } = createFakeWebHost();
  const service = apply(ctx, {
    configFile: null,
    swarmDir,
    customSpecs: {
      coord: { id: 'coord', title: 'Fake Coordinator', tier: 'native-acp', command: process.execPath, args: [fakeAgent] },
      worker: { id: 'worker', title: 'Fake Worker', tier: 'native-acp', command: process.execPath, args: [fakeAgent] },
    },
  });
  const swarm = provided.get('agentMeshSwarm');
  assert.ok(swarm instanceof SwarmService, 'apply must provide the swarm service');
  const events = [];
  const unsubscribe = swarm.subscribe((event) => events.push(event));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const postJson = (url, body = {}) =>
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  try {
    // 1) The startup scan stays read-only: it lists the file and starts nothing.
    const scan = await (await fetch(`${baseUrl}/agent-mesh/api/swarms`)).json();
    assert.equal(scan.recovered.length, 1);
    assert.equal(scan.recovered[0].swarmId, INTERRUPTED_ID);
    assert.deepEqual(await readAgentLog(logDir), [], 'the scan must never start an ACP process');
    assert.equal(service.listSessions().length, 0);

    // 2) HTTP matrix before mount: malformed id is a caller error, unknown file is not found.
    const badId = await postJson(`${baseUrl}/agent-mesh/api/swarms/recovered/not-a-swarm/resume`);
    assert.equal(badId.status, 400);
    assert.match((await badId.json()).error, /Invalid swarm id/);
    const unknown = await postJson(
      `${baseUrl}/agent-mesh/api/swarms/recovered/swarm_ffffffffffffffff/resume`,
    );
    assert.equal(unknown.status, 404);

    // 3) Explicit mount: 200, zero ACP, zero prompts.
    const resumeRes = await postJson(
      `${baseUrl}/agent-mesh/api/swarms/recovered/${INTERRUPTED_ID}/resume`,
    );
    assert.equal(resumeRes.status, 200);
    const detail = await resumeRes.json();
    assert.equal(detail.swarm.id, INTERRUPTED_ID);
    assert.equal(detail.swarm.status, 'active');
    assert.equal(detail.coordinatorSessionId, '');
    assert.equal(detail.filePath, statePath);
    assert.equal(detail.coldResume.archivedSessions, 5);
    assert.equal(typeof detail.coldResume.resumedAt, 'string');
    assert.equal(detail.members.length, 6);
    for (const member of detail.members) {
      assert.equal(member.state, 'waiting', `member ${member.name} must be parked in waiting`);
      assert.equal(member.sessionId, null, `member ${member.name} must not keep a dead session id`);
      assert.equal(member.sessionTurnCount, 0);
      assert.deepEqual(
        [member.deliveredSeq, member.ackedSeq, member.pendingWakeSeq],
        cursors.get(member.name),
        `member ${member.name} must keep its board cursors`,
      );
      if (member.name === 'worker-proposal') continue;
      assert.equal(member.sessionHistory.length, 1);
      assert.equal(member.sessionHistory[0].reason, 'cold_resume');
    }
    const byName = new Map(detail.members.map((member) => [member.name, member]));
    assert.equal(byName.get('coordinator').sessionHistory[0].sessionId, 'sess-dead-coordinator');
    assert.equal(byName.get('worker-ok').sessionHistory[0].sessionId, 'sess-dead-worker');
    assert.equal(byName.get('worker-ok').sessionHistory[0].worktreeCommit, headCommit);
    assert.equal(byName.get('worker-lost').sessionHistory[0].sessionId, 'sess-dead-lost');
    assert.equal(byName.get('worker-lost').sessionHistory[0].worktreeCommit, null);
    const proposalAfterMount = byName.get('worker-proposal');
    assert.equal(proposalAfterMount.state, 'waiting');
    assert.equal(proposalAfterMount.brief, 'proposed right before the crash');
    assert.deepEqual(proposalAfterMount.sessionHistory, []);
    assert.equal(
      detail.board.some(
        (message) => message.kind === 'brief' && message.mentions.includes('worker-proposal'),
      ),
      false,
      'the proposal brief must not be on the board before the explicit resume',
    );
    const pausedAfterMount = byName.get('worker-paused');
    // The #5 pause is operator intent for the previous process; a restart parks the node again.
    assert.equal(pausedAfterMount.state, 'waiting');
    assert.equal(pausedAfterMount.sessionHistory[0].sessionId, 'sess-dead-paused');
    assert.equal(detail.worktreeHealth['worker-ok'].state, 'ok');
    assert.equal(detail.worktreeHealth['worker-ok'].message, null);
    assert.equal(detail.worktreeHealth['worker-lost'].state, 'missing');
    assert.match(detail.worktreeHealth['worker-lost'].message, /no longer exists/);
    assert.equal(detail.worktreeHealth['worker-invalid'].state, 'invalid');
    assert.match(detail.worktreeHealth['worker-invalid'].message, /not a usable Git worktree/);
    assert.equal(detail.worktreeHealth.coordinator, undefined);
    assert.equal(detail.board.length, boardHeadSeq, 'the recovered board is readable through the detail');
    assert.deepEqual(await readAgentLog(logDir), [], 'cold resume must start no ACP process');
    assert.equal(service.listSessions().length, 0, 'cold resume must create no managed session');

    const started = events.find(
      (event) => event.type === 'swarm_started' && event.swarmId === INTERRUPTED_ID,
    );
    assert.ok(started, 'cold resume must be observable over SSE');
    assert.equal(started.coldResume.archivedSessions, 5);
    assert.equal(started.worktreeHealth['worker-lost'].state, 'missing');
    assert.equal(started.members.find((member) => member.name === 'worker-ok').state, 'waiting');
    assert.ok(
      events.some(
        (event) =>
          event.type === 'swarm_warning' &&
          event.swarmId === INTERRUPTED_ID &&
          /worker-lost/.test(event.message),
      ),
      'a missing worktree must surface as a diagnostic warning',
    );

    const afterMount = await (await fetch(`${baseUrl}/agent-mesh/api/swarms`)).json();
    assert.deepEqual(afterMount.recovered, [], 'a mounted swarm is no longer listed as interrupted');
    assert.equal(afterMount.swarms.length, 1);
    assert.equal(afterMount.swarms[0].swarm.id, INTERRUPTED_ID);

    // A repeated mount is idempotent and still spawns nothing.
    const again = await postJson(
      `${baseUrl}/agent-mesh/api/swarms/recovered/${INTERRUPTED_ID}/resume`,
    );
    assert.equal(again.status, 200);
    const againDetail = await again.json();
    assert.equal(againDetail.members.find((member) => member.name === 'worker-ok').sessionHistory.length, 1);
    assert.deepEqual(await readAgentLog(logDir), []);

    // 4) Lazy member start: unknown member 404, broken worktree 409 (never a silent project-root run).
    const ghost = await postJson(
      `${baseUrl}/agent-mesh/api/swarms/${INTERRUPTED_ID}/members/ghost/resume`,
    );
    assert.equal(ghost.status, 404);
    const lost = await postJson(
      `${baseUrl}/agent-mesh/api/swarms/${INTERRUPTED_ID}/members/worker-lost/resume`,
    );
    assert.equal(lost.status, 409);
    assert.match((await lost.json()).error, /worktree/i);
    const invalid = await postJson(
      `${baseUrl}/agent-mesh/api/swarms/${INTERRUPTED_ID}/members/worker-invalid/resume`,
    );
    assert.equal(invalid.status, 409);
    assert.match((await invalid.json()).error, /not a usable Git worktree/);
    assert.deepEqual(await readAgentLog(logDir), [], 'a broken worktree must not start a process');
    assert.equal(service.listSessions().length, 0, 'a broken worktree must not fall back to the project root');

    // 4b) A proposal-origin node is resumable: the explicit resume publishes its brief exactly
    // like #3 approve-and-start, then starts the replacement session and delivers it.
    const proposalRes = await postJson(
      `${baseUrl}/agent-mesh/api/swarms/${INTERRUPTED_ID}/members/worker-proposal/resume`,
    );
    assert.equal(proposalRes.status, 200);
    const proposalResult = await proposalRes.json();
    assert.ok(proposalResult.sessionId, 'the proposal-origin node gets a replacement session');
    await swarm.idle(INTERRUPTED_ID);
    const afterProposal = await readAgentLog(logDir);
    const proposalSessions = afterProposal.filter((record) => record.type === 'session_new');
    assert.equal(proposalSessions.length, 1);
    assert.equal(norm(proposalSessions[0].cwd), norm(repo));
    const proposalPrompts = afterProposal.filter(
      (record) => record.type === 'prompt' && record.sessionId === proposalSessions[0].sessionId,
    );
    assert.equal(proposalPrompts.length, 1);
    assert.match(
      proposalPrompts[0].text,
      /proposed right before the crash/,
      'the proposal brief is published to the board and delivered on resume',
    );
    const proposalBoard = swarm.detail(INTERRUPTED_ID).board;
    assert.ok(
      proposalBoard.some(
        (message) =>
          message.kind === 'brief' &&
          message.mentions.includes('worker-proposal') &&
          message.body.includes('proposed right before the crash'),
      ),
      'the pending proposal brief must be appended to the append-only board',
    );
    const proposalAfter = swarm
      .detail(INTERRUPTED_ID)
      .members.find((member) => member.name === 'worker-proposal');
    assert.equal(proposalAfter.state, 'waiting');
    assert.equal(proposalAfter.sessionTurnCount, 1);
    assert.equal(proposalAfter.sessionHistory.length, 1);
    assert.equal(proposalAfter.activeVersion, 1);

    // 5) Explicit continue on a healthy node reuses its worktree and the retained board cursor.
    const continueRes = await postJson(
      `${baseUrl}/agent-mesh/api/swarms/${INTERRUPTED_ID}/members/worker-ok/resume`,
    );
    assert.equal(continueRes.status, 200);
    const continued = await continueRes.json();
    assert.equal(continued.swarmId, INTERRUPTED_ID);
    assert.equal(continued.member.name, 'worker-ok');
    assert.ok(continued.sessionId);
    assert.equal(norm(continued.worktreePath), norm(worktreePath));
    await swarm.idle(INTERRUPTED_ID);
    const afterContinue = await readAgentLog(logDir);
    const memberSessions = afterContinue.filter(
      (record) => record.type === 'session_new' && norm(record.cwd) === norm(worktreePath),
    );
    assert.equal(memberSessions.length, 1, 'continue starts exactly one ACP session');
    const memberPrompts = afterContinue.filter(
      (record) => record.type === 'prompt' && record.sessionId === memberSessions[0].sessionId,
    );
    assert.equal(memberPrompts.length, 1);
    assert.match(memberPrompts[0].text, /finish parser tokens/, 'the pre-crash unread brief is delivered');
    const workerAfter = swarm.detail(INTERRUPTED_ID).members.find((member) => member.name === 'worker-ok');
    assert.ok(workerAfter.deliveredSeq > cursors.get('worker-ok')[0], 'the retained cursor advanced');
    assert.equal(workerAfter.state, 'waiting');
    assert.equal(workerAfter.sessionTurnCount, 1);
    assert.equal(workerAfter.activeVersion, 2);
    assert.equal(workerAfter.sessionHistory.length, 2);
    assert.equal(workerAfter.sessionHistory[0].reason, 'cold_resume');

    // 5b) A MODEL-origin mention must never force a sessionless node into a turn (or start a process).
    const parkedBefore = swarm
      .detail(INTERRUPTED_ID)
      .members.find((entry) => entry.name === 'worker-lost');
    const pausedBefore = swarm
      .detail(INTERRUPTED_ID)
      .members.find((entry) => entry.name === 'worker-paused');
    await swarm.send(INTERRUPTED_ID, {
      kind: 'directive',
      body: 'SWARM_CALL@worker-ok:swarm_post:{"idempotency_key":"model-mention-parked","kind":"question","body":"ping the parked workers","mentions":["worker-lost","worker-paused"]}',
      mentions: ['worker-ok'],
    });
    await swarm.idle(INTERRUPTED_ID);
    for (const [name, before] of [
      ['worker-lost', parkedBefore],
      ['worker-paused', pausedBefore],
    ]) {
      const after = swarm
        .detail(INTERRUPTED_ID)
        .members.find((entry) => entry.name === name);
      assert.equal(after.state, 'waiting', `a model mention must not force a turn on ${name}`);
      assert.equal(after.lastError, null);
      assert.ok(
        after.pendingWakeSeq > before.pendingWakeSeq,
        `the model mention for ${name} waits for the explicit operator resume`,
      );
    }
    assert.equal(
      service.listSessions().filter((view) => view.session.status !== 'closed').length,
      2,
      'only the explicitly continued members own ACP sessions',
    );

    // 5c) The restart-parked (previously stopped) node resumes explicitly and delivers both its
    // pre-crash brief and the model-origin message that accumulated while it was parked.
    const pausedResumeRes = await postJson(
      `${baseUrl}/agent-mesh/api/swarms/${INTERRUPTED_ID}/members/worker-paused/resume`,
    );
    assert.equal(pausedResumeRes.status, 200);
    const pausedResult = await pausedResumeRes.json();
    assert.equal(pausedResult.member.name, 'worker-paused');
    assert.ok(pausedResult.sessionId, 'the operator resume starts a replacement ACP session');
    await swarm.idle(INTERRUPTED_ID);
    const afterPaused = await readAgentLog(logDir);
    const pausedSessions = afterPaused.filter((record) => record.type === 'session_new');
    assert.equal(pausedSessions.length, 3, 'proposal + worker-ok + worker-paused');
    const pausedSession = pausedSessions[pausedSessions.length - 1];
    assert.equal(norm(pausedSession.cwd), norm(repo), 'an inherit member resumes in the project root');
    const pausedPrompts = afterPaused.filter(
      (record) => record.type === 'prompt' && record.sessionId === pausedSession.sessionId,
    );
    assert.equal(pausedPrompts.length, 1);
    assert.match(pausedPrompts[0].text, /paused before the crash/, 'the pre-crash brief is delivered');
    assert.match(
      pausedPrompts[0].text,
      /ping the parked workers/,
      'the model-origin message accumulated while parked is delivered on resume',
    );
    const pausedAfter = swarm
      .detail(INTERRUPTED_ID)
      .members.find((member) => member.name === 'worker-paused');
    assert.equal(pausedAfter.state, 'waiting');
    assert.equal(pausedAfter.sessionTurnCount, 1);
    assert.equal(pausedAfter.sessionHistory.length, 2);

    // 6) A message to a still-parked node is an explicit operator request: it lazily starts it.
    const sendRes = await postJson(`${baseUrl}/agent-mesh/api/swarms/${INTERRUPTED_ID}/send`, {
      body: 'operator says continue the coordinator',
      mentions: ['coordinator'],
    });
    assert.equal(sendRes.status, 200);
    await swarm.idle(INTERRUPTED_ID);
    const afterSend = await readAgentLog(logDir);
    const allSessions = afterSend.filter((record) => record.type === 'session_new');
    assert.equal(allSessions.length, 4, 'the coordinator session is started on demand');
    const coordinatorSession = allSessions.find(
      (record) =>
        norm(record.cwd) === norm(repo) &&
        record.sessionId !== proposalSessions[0].sessionId &&
        record.sessionId !== pausedSession.sessionId,
    );
    assert.ok(coordinatorSession, 'the recovered coordinator runs in the project root');
    const coordinatorPrompts = afterSend.filter(
      (record) => record.type === 'prompt' && record.sessionId === coordinatorSession.sessionId,
    );
    assert.equal(coordinatorPrompts.length, 1);
    assert.match(coordinatorPrompts[0].text, /operator says continue the coordinator/);
    assert.match(
      coordinatorPrompts[0].text,
      /<swarm_protocol/,
      'a fresh recovered session still receives the protocol on its first turn',
    );
    assert.notEqual(swarm.detail(INTERRUPTED_ID).coordinatorSessionId, '');

    // 7) The persisted sealed state reopens: sessionId null with activeVersion present is legal.
    const persisted = JSON.parse(await fs.readFile(statePath, 'utf8'));
    const persistedLost = persisted.members.find((member) => member.name === 'worker-lost');
    assert.equal(persistedLost.sessionId, null);
    const reopened = await SwarmStore.open({ filePath: statePath });
    const sealedLost = reopened.getMember('worker-lost');
    assert.equal(sealedLost.sessionId, null);
    assert.equal(sealedLost.activeVersion, 1);
    assert.equal(sealedLost.sessionHistory[0].reason, 'cold_resume');
  } finally {
    unsubscribe();
    for (const dispose of disposers.splice(0)) {
      await dispose();
    }
    await disposeQuietly(() => swarm.dispose());
    await disposeQuietly(() => service.dispose());
    await new Promise((resolve) => {
      server.close(resolve);
    });
    delete process.env.FAKE_SWARM_LOG_DIR;
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(swarmDir, { recursive: true, force: true });
    await fs.rm(logDir, { recursive: true, force: true });
  }
});
