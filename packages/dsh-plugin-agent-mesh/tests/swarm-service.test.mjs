import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { AgentMeshService, SwarmService, apply } from '../dist/index.js';

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const fakeSwarmAgent = path.join(here, 'fixtures', 'fake-swarm-agent.mjs');

async function git(cwd, args) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    windowsHide: true,
    encoding: 'utf8',
  });
  return stdout.trim();
}

async function createTempRepo() {
  // Each harness owns a unique parent directory: `createWorktree` places worktrees in
  // `<dirname(repo)>/.agent-mesh-worktrees`, and node --test runs test files in parallel.
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-swarm-root-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Agent Mesh Swarm Test']);
  await git(repo, ['config', 'user.email', 'swarm@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Swarm Repo\n', 'utf8');
  await git(repo, ['add', 'README.md']);
  await git(repo, ['commit', '-m', 'init']);
  return { repo, root };
}

function norm(value) {
  return path.resolve(value).replace(/\\/g, '/').toLowerCase();
}

async function readLog(logDir) {
  const entries = await fs.readdir(logDir).catch(() => []);
  const records = [];
  for (const entry of entries) {
    const text = await fs.readFile(path.join(logDir, entry), 'utf8');
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        records.push(JSON.parse(line));
      } catch {
        // A child may be mid-write; ignore the partial line.
      }
    }
  }
  records.sort((a, b) => a.at - b.at);
  return records;
}

async function waitFor(predicate, { timeoutMs = 20_000, intervalMs = 25, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

function swarmEntry(record) {
  return (record.mcpServers ?? []).find((entry) => entry?.name === 'agent-mesh-swarm') ?? null;
}

function authHeader(entry) {
  const header = (entry.headers ?? []).find((h) => String(h.name).toLowerCase() === 'authorization');
  return header?.value ?? '';
}

async function mcpRpc(entry, method, params = {}) {
  const res = await fetch(entry.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: authHeader(entry) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function mcpTool(entry, name, args) {
  const res = await mcpRpc(entry, 'tools/call', { name, arguments: args });
  const result = res.body?.result;
  return {
    isError: Boolean(result?.isError),
    text: result?.content?.[0]?.text ?? '',
    json: result && !result.isError ? JSON.parse(result.content[0].text) : null,
  };
}

async function createHarness() {
  const { repo, root } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-swarm-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-swarm-state-'));
  process.env.FAKE_SWARM_LOG_DIR = logDir;

  let clock = Date.parse('2026-12-11T00:00:00.000Z');
  const now = () => new Date(clock);

  const service = new AgentMeshService({
    configFile: null,
    customSpecs: {
      coord: {
        id: 'coord',
        title: 'Fake Coordinator',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeSwarmAgent],
      },
      worker: {
        id: 'worker',
        title: 'Fake Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeSwarmAgent],
      },
    },
  });
  const swarm = new SwarmService(service, { swarmDir, now });
  service.addSessionMcpProvider(swarm);

  const events = [];
  const unsubscribers = [
    swarm.subscribe((event) => events.push(event)),
    service.subscribe((event) => events.push(event)),
  ];

  return {
    repo,
    logDir,
    swarmDir,
    service,
    swarm,
    events,
    advance(ms) {
      clock += ms;
    },
    logs: () => readLog(logDir),
    async dispose() {
      for (const unsubscribe of unsubscribers) unsubscribe();
      await swarm.dispose().catch(() => {});
      await service.dispose().catch(() => {});
      delete process.env.FAKE_SWARM_LOG_DIR;
      await fs.rm(root, { recursive: true, force: true }).catch(() => {});
      await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
      await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

async function coordinatorRecord(harness, sessionId) {
  return waitFor(
    async () => (await harness.logs()).find((r) => r.type === 'session_new' && r.sessionId === sessionId),
    { label: `session_new for ${sessionId}` },
  );
}

/** Asks the coordinator (through its own swarm MCP token) to spawn one worker. */
async function spawnWorker(harness, swarmId, options) {
  const args = {
    idempotency_key: `spawn-${options.name}`,
    name: options.name,
    brief: options.brief,
    adapter_id: 'worker',
    permission: options.permission ?? 'workspace_full',
    workspace_mode: options.workspaceMode ?? 'worktree',
  };
  if (options.model) args.model = options.model;

  await harness.swarm.send(swarmId, {
    body: `NATIVE_TOOL@coordinator\nSWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(args)}`,
    mentions: ['coordinator'],
  });
  await harness.swarm.idle(swarmId);
  const member = harness.swarm.detail(swarmId).members.find((m) => m.name === options.name);
  assert.ok(member, `member ${options.name} was not created`);
  return member;
}

test('swarm start attaches the swarm MCP and dispatches a coordinator turn with the board delta', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'ask_user',
    });

    const created = await coordinatorRecord(harness, coordinator.session.acpSessionId);
    const entry = swarmEntry(created);
    assert.ok(entry, 'every plugin-created session carries the swarm MCP endpoint');
    assert.equal(entry.type, 'http');
    assert.match(authHeader(entry), /^Bearer \S+$/);

    const idle = await mcpRpc(entry, 'tools/list');
    assert.deepEqual(
      idle.body.result.tools.map((tool) => tool.name),
      ['swarm_status', 'swarm_post', 'swarm_read_board', 'swarm_spawn'],
      'the tool list stays visible before a swarm is bound, so an agent that caches it at connect time still sees it',
    );
    const idleCall = await mcpTool(entry, 'swarm_status', {});
    assert.equal(idleCall.isError, true, 'calls without an active swarm must fail explicitly');
    assert.match(idleCall.text, /No Agent Mesh swarm is active/);

    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'ship the feature\nNATIVE_TOOL@coordinator',
      title: 'demo swarm',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const bound = await mcpRpc(entry, 'tools/list');
    assert.deepEqual(
      bound.body.result.tools.map((tool) => tool.name),
      ['swarm_status', 'swarm_post', 'swarm_read_board', 'swarm_spawn'],
      'the coordinator token now exposes the swarm tools',
    );

    const prompts = (await harness.logs()).filter((record) => record.type === 'prompt');
    assert.equal(prompts.length, 1);
    assert.ok(prompts[0].text.includes('<swarm_protocol role="coordinator" name="coordinator" depth="0">'));
    assert.ok(prompts[0].text.includes('<swarm_board_delta from_seq="0" to_seq="1">'));
    assert.ok(prompts[0].text.includes('ship the feature'));
    assert.ok(prompts[0].text.includes('#1 · host · brief · coordinator'));

    const detail = harness.swarm.detail(started.swarm.id);
    assert.equal(detail.swarm.status, 'active');
    assert.equal(detail.swarm.goal, 'ship the feature\nNATIVE_TOOL@coordinator');
    assert.equal(detail.board.length, 1);
    assert.equal(detail.members[0].state, 'waiting');
    assert.ok(detail.filePath.startsWith(harness.swarmDir), 'swarm state never lands inside the repo');
    await fs.access(detail.filePath);

    assert.ok(harness.events.some((event) => event.type === 'swarm_started'));
    assert.ok(harness.events.some((event) => event.type === 'swarm_board_posted'));
  } finally {
    await harness.dispose();
  }
});

test('swarm_spawn creates a real worktree session that carries the swarm MCP entry', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'parallel work\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const worker = await spawnWorker(harness, started.swarm.id, {
      name: 'w1',
      brief: 'implement the parser',
    });

    assert.equal(worker.depth, 1);
    assert.ok(worker.sessionId, 'the worker owns a real ACP session');
    assert.ok(worker.worktreePath, 'the worker runs in an isolated worktree');
    assert.ok(worker.branch);

    const worktreeStat = await fs.stat(worker.worktreePath);
    assert.ok(worktreeStat.isDirectory());
    const worktrees = (await git(harness.repo, ['worktree', 'list', '--porcelain']))
      .replace(/\\/g, '/')
      .toLowerCase();
    assert.ok(worktrees.includes(norm(worker.worktreePath)), 'git knows the worker worktree');

    const logs = await harness.logs();
    const workerSession = logs.find(
      (record) => record.type === 'session_new' && norm(record.cwd) === norm(worker.worktreePath),
    );
    assert.ok(workerSession, 'the worker session was created inside the worktree');
    assert.ok(swarmEntry(workerSession), 'the worker session carries the swarm MCP entry');

    const workerPrompts = logs.filter(
      (record) => record.type === 'prompt' && record.sessionId === workerSession.sessionId,
    );
    assert.equal(workerPrompts.length, 1);
    assert.ok(workerPrompts[0].text.includes('<swarm_protocol role="worker" name="w1" depth="1">'));
    assert.ok(workerPrompts[0].text.includes('implement the parser'));
  } finally {
    await harness.dispose();
  }
});

test('a worker swarm_post mentioning the coordinator schedules a coordinator turn', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'report back\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    await spawnWorker(harness, started.swarm.id, {
      name: 'w1',
      brief:
        'do the work\nSWARM_CALL@w1:swarm_post:{"idempotency_key":"p1","kind":"result","body":"parser is done","mentions":["coordinator"]}',
      workspaceMode: 'inherit',
    });
    await harness.swarm.idle(started.swarm.id);

    const logs = await harness.logs();
    const coordinatorPrompts = logs.filter(
      (record) => record.type === 'prompt' && record.sessionId === coordinator.session.acpSessionId,
    );
    assert.equal(coordinatorPrompts.length, 3, 'start turn, spawn turn, and the worker report turn');
    assert.ok(coordinatorPrompts[2].text.includes('parser is done'));
    assert.ok(coordinatorPrompts[2].text.includes('· w1 · result · coordinator'));

    const detail = harness.swarm.detail(started.swarm.id);
    assert.ok(detail.board.some((message) => message.body === 'parser is done' && message.sender === 'w1'));
  } finally {
    await harness.dispose();
  }
});

test('a mention that arrives mid-turn requeues the member for an immediate next turn', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'requeue check\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const args = {
      idempotency_key: 'spawn-w1',
      name: 'w1',
      brief: 'slow work\nSLEEP_MS@w1:1500',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
    };
    await harness.swarm.send(started.swarm.id, {
      body: `NATIVE_TOOL@coordinator\nSWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(args)}`,
      mentions: ['coordinator'],
    });

    const worker = await waitFor(
      async () =>
        harness.swarm
          .detail(started.swarm.id)
          .members.find((member) => member.name === 'w1' && member.sessionId),
      { label: 'the worker session' },
    );
    const workerAcpSessionId = harness.service.getSession(worker.sessionId).session.acpSessionId;

    // The worker's first turn sleeps for 1.5s, so it is still running when the host
    // posts a new mention for it.
    await waitFor(
      async () =>
        (await harness.logs()).find(
          (record) => record.type === 'prompt' && record.sessionId === workerAcpSessionId,
        ),
      { label: 'the worker turn to start' },
    );
    await harness.swarm.send(started.swarm.id, {
      body: 'also update the README',
      mentions: ['w1'],
    });
    await harness.swarm.idle(started.swarm.id);

    const workerPrompts = (await harness.logs()).filter(
      (record) => record.type === 'prompt' && record.sessionId === workerAcpSessionId,
    );
    assert.equal(workerPrompts.length, 2, 'the mid-turn mention produced a second turn');
    assert.ok(workerPrompts[1].text.includes('also update the README'));
  } finally {
    await harness.dispose();
  }
});

test('budget exhaustion surfaces needs_attention and a refill recovers the swarm', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'budget check\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    await spawnWorker(harness, started.swarm.id, { name: 'w1', brief: 'work one', workspaceMode: 'inherit' });
    await spawnWorker(harness, started.swarm.id, { name: 'w2', brief: 'work two', workspaceMode: 'inherit' });

    const coordinatorLog = await coordinatorRecord(harness, coordinator.session.acpSessionId);
    const entry = swarmEntry(coordinatorLog);
    assert.ok(entry);

    let exhausted = false;
    for (let i = 0; i < 80 && !exhausted; i += 1) {
      harness.advance(61_000);
      await mcpTool(entry, 'swarm_post', {
        idempotency_key: `budget-${i}`,
        kind: 'directive',
        body: `task ${i}`,
        mentions: [i % 2 === 0 ? 'w1' : 'w2'],
      });
      exhausted = harness.swarm.detail(started.swarm.id).swarm.status === 'needs_attention';
    }

    assert.ok(exhausted, 'the epoch wake budget must run out');
    const detail = harness.swarm.detail(started.swarm.id);
    assert.equal(detail.swarm.attentionReason, 'EPOCH_WAKE_BUDGET_EXHAUSTED');
    assert.ok(
      harness.events.some(
        (event) =>
          event.type === 'swarm_budget' &&
          event.status === 'needs_attention' &&
          event.attentionReason === 'EPOCH_WAKE_BUDGET_EXHAUSTED',
      ),
      'the budget/attention change is streamed to subscribers',
    );

    const blocked = await mcpTool(entry, 'swarm_post', {
      idempotency_key: 'budget-blocked',
      kind: 'directive',
      body: 'more work',
      mentions: ['w1'],
    });
    assert.equal(blocked.isError, true, 'a paused swarm refuses new board posts');

    const refilled = await harness.swarm.refill(started.swarm.id);
    assert.equal(refilled.swarm.status, 'active');
    assert.equal(refilled.swarm.attentionReason, null);

    const resumed = await mcpTool(entry, 'swarm_post', {
      idempotency_key: 'budget-resumed',
      kind: 'directive',
      body: 'work again',
      mentions: ['w1'],
    });
    assert.equal(resumed.isError, false);
    assert.equal(resumed.json.plannedWakes.length, 1);
  } finally {
    await harness.dispose();
  }
});

test('shutdown restores changed models, closes member sessions and keeps worktrees', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'model restore\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const worker = await spawnWorker(harness, started.swarm.id, {
      name: 'w1',
      brief: 'model work',
      model: 'fake-model-b',
    });
    assert.ok(worker.sessionId);

    const beforeShutdown = await harness.logs();
    const workerAcpSessionId = beforeShutdown.find(
      (record) => record.type === 'session_new' && norm(record.cwd) === norm(worker.worktreePath),
    ).sessionId;
    const modelCalls = beforeShutdown.filter(
      (record) => record.type === 'set_model' && record.sessionId === workerAcpSessionId,
    );
    assert.deepEqual(
      modelCalls.map((record) => record.modelId),
      ['fake-model-b'],
      'the member model was applied through session/set_model',
    );
    assert.equal(
      beforeShutdown.filter((record) => record.type === 'set_config_option' && /model/i.test(record.configId))
        .length,
      0,
      'a model is never changed through session/set_config_option',
    );

    const pending = harness.swarm.listPendingRestores(started.swarm.id);
    assert.equal(pending.length, 1);
    assert.equal(pending[0].kind, 'model');
    assert.equal(pending[0].adapterId, 'worker');
    assert.equal(pending[0].previousValue, 'fake-model-a');
    assert.equal(pending[0].appliedValue, 'fake-model-b');

    const result = await harness.swarm.shutdown(started.swarm.id);
    assert.equal(result.restoreFailures.length, 0, JSON.stringify(result.restoreFailures));
    assert.equal(result.restored.length, 1);
    assert.ok(result.closedSessions.includes(worker.sessionId));
    assert.ok(result.keptWorktrees.some((entry) => norm(entry) === norm(worker.worktreePath)));
    assert.equal(result.storeClosed, true);

    const afterShutdown = await harness.logs();
    const restoreCalls = afterShutdown.filter(
      (record) => record.type === 'set_model' && record.sessionId === workerAcpSessionId,
    );
    assert.deepEqual(
      restoreCalls.map((record) => record.modelId),
      ['fake-model-b', 'fake-model-a'],
      'the original adapter model was restored before the session closed',
    );

    const workerView = harness.service.getSession(worker.sessionId);
    assert.ok(!workerView || workerView.session.status === 'closed');
    const coordinatorView = harness.service.getSession(coordinator.session.id);
    assert.ok(coordinatorView && coordinatorView.session.status !== 'closed', 'the entry session stays open');

    const worktreeStat = await fs.stat(worker.worktreePath);
    assert.ok(worktreeStat.isDirectory(), 'member worktrees survive shutdown');

    const persisted = JSON.parse(await fs.readFile(started.filePath, 'utf8'));
    assert.equal(persisted.swarm.status, 'closed');
    assert.ok(harness.events.some((event) => event.type === 'swarm_shutdown'));
  } finally {
    await harness.dispose();
  }
});

test('worker permission requests never reach the ask_user queue', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'ask_user',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'permission check\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const full = await spawnWorker(harness, started.swarm.id, {
      name: 'wfull',
      brief: 'write code\nREQUEST_PERMISSION@wfull',
      workspaceMode: 'inherit',
    });
    const readOnly = await spawnWorker(harness, started.swarm.id, {
      name: 'wro',
      brief: 'review code\nREQUEST_PERMISSION@wro',
      permission: 'read_only',
      workspaceMode: 'inherit',
    });
    await harness.swarm.idle(started.swarm.id);

    const permissionRecords = (await harness.logs()).filter((record) => record.type === 'permission');
    assert.equal(permissionRecords.length, 2);
    assert.deepEqual(
      permissionRecords.map((record) => record.outcome).sort(),
      ['allow_once', 'reject_once'],
      'auto_allow and read_only policies decided without asking the user',
    );

    assert.equal(harness.service.listPendingApprovals().length, 0);
    assert.equal(
      harness.events.filter((event) => event.type === 'approval_requested').length,
      0,
      'no approval was queued for a worker',
    );
    assert.ok(full.sessionId && readOnly.sessionId);
  } finally {
    await harness.dispose();
  }
});

test('web panel exposes the swarm routes and includes swarms in the SSE snapshot', async () => {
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

  const service = apply(ctx, { configFile: null });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const list = await fetch(`${baseUrl}/agent-mesh/api/swarms`);
    assert.equal(list.status, 200);
    assert.deepEqual((await list.json()).swarms, []);

    const missing = await fetch(`${baseUrl}/agent-mesh/api/swarms/swarm_missing`);
    assert.equal(missing.status, 404);

    const badStart = await fetch(`${baseUrl}/agent-mesh/api/swarms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ coordinatorSessionId: 'nope', goal: 'x' }),
    });
    assert.equal(badStart.status, 404);

    const abort = new AbortController();
    const sse = await fetch(`${baseUrl}/agent-mesh/api/events`, { signal: abort.signal });
    assert.equal(sse.status, 200);
    const reader = sse.body.getReader();
    const chunk = new TextDecoder().decode((await reader.read()).value ?? new Uint8Array());
    abort.abort();
    assert.match(chunk, /"swarms":\[\]/);
  } finally {
    for (const dispose of disposers) await dispose();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
  }
});
