import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { SwarmError, SwarmStore } from '@agent-mesh/swarm';
import { AgentMeshService, SwarmService, apply } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeAgent = path.join(here, 'fixtures', 'fake-swarm-agent.mjs');

const INTERRUPTED_ID = 'swarm_0123456789abcdef';
const CLOSED_ID = 'swarm_1111111111111111';
const CORRUPT_ID = 'swarm_2222222222222222';
const MISSING_ID = 'swarm_3333333333333333';

async function createTempDir(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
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
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
    inject(deps, cb) {
      if (deps.includes('webServer')) cb({ webServer, on: ctx.on });
      return () => {};
    },
  };

  return { server, ctx, disposers };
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

    // Read-only guarantee for intact files: open() only repairs torn tails, never rewrites state.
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
