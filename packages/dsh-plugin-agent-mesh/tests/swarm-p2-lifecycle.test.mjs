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
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-p2-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'P2 Test']);
  await git(repo, ['config', 'user.email', 'p2@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# P2\n', 'utf8');
  await git(repo, ['add', 'README.md']);
  await git(repo, ['commit', '-m', 'init']);
  return { root, repo };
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
        // ignore partial lines
      }
    }
  }
  records.sort((a, b) => a.at - b.at);
  return records;
}

function swarmEntry(record) {
  return (record.mcpServers ?? []).find((entry) => entry?.name === 'agent-mesh-swarm') ?? null;
}

function authHeader(entry) {
  const header = (entry.headers ?? []).find((h) => String(h.name).toLowerCase() === 'authorization');
  return header?.value ?? '';
}

async function mcpTool(entry, name, args) {
  const res = await fetch(entry.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: authHeader(entry) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  const body = await res.json();
  const result = body?.result;
  return {
    status: res.status,
    isError: Boolean(result?.isError),
    text: result?.content?.[0]?.text ?? '',
    json: result && !result.isError ? JSON.parse(result.content[0].text) : null,
  };
}

function norm(p) {
  return path.resolve(p).replace(/\\/g, '/').toLowerCase();
}

async function createHarness() {
  const { root, repo } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-p2-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-p2-state-'));
  process.env.FAKE_SWARM_LOG_DIR = logDir;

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
  const swarm = new SwarmService(service, { swarmDir });
  service.addSessionMcpProvider(swarm);

  const events = [];
  const unsub = swarm.subscribe((event) => events.push(event));

  const coordinator = await service.spawnSession({
    adapterId: 'coord',
    cwd: repo,
    permissionPolicy: 'auto_allow',
  });
  const started = await swarm.start({
    coordinatorSessionId: coordinator.session.id,
    goal: 'p2 lifecycle goal',
    allowedAdapters: ['coord', 'worker'],
  });
  await swarm.idle(started.swarm.id);

  const logs0 = await readLog(logDir);
  const coordEntry = swarmEntry(
    logs0.find((r) => r.type === 'session_new' && r.sessionId === coordinator.session.acpSessionId),
  );

  return {
    root,
    repo,
    service,
    swarm,
    swarmId: started.swarm.id,
    coordinator,
    coordEntry,
    events,
    logs: () => readLog(logDir),
    async dispose() {
      unsub();
      await swarm.dispose().catch(() => {});
      await service.dispose().catch(() => {});
      delete process.env.FAKE_SWARM_LOG_DIR;
      await fs.rm(root, { recursive: true, force: true }).catch(() => {});
      await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
      await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

test('subsequent turns omit <swarm_protocol> for prompt-cache hygiene', async () => {
  const harness = await createHarness();
  try {
    const spawned = await mcpTool(harness.coordEntry, 'swarm_spawn', {
      idempotency_key: 'spawn-w1',
      name: 'w1',
      brief: 'build parser module',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
    });
    assert.equal(spawned.isError, false, spawned.text);
    await harness.swarm.idle(harness.swarmId);

    // Send a second directive to w1 on the SAME session.
    await harness.swarm.send(harness.swarmId, {
      kind: 'directive',
      body: 'second turn work',
      mentions: ['w1'],
    });
    await harness.swarm.idle(harness.swarmId);

    const w1 = harness.swarm.detail(harness.swarmId).members.find((m) => m.name === 'w1');
    assert.equal(w1.sessionTurnCount, 2);
    const acpId = harness.service.getSession(w1.sessionId).session.acpSessionId;

    const prompts = (await harness.logs()).filter(
      (r) => r.type === 'prompt' && r.sessionId === acpId,
    );
    assert.equal(prompts.length, 2);
    assert.ok(prompts[0].text.includes('<swarm_protocol role="worker" name="w1" depth="1">'));
    assert.equal(
      prompts[1].text.includes('<swarm_protocol'),
      false,
      'turn 2 on the same session must omit <swarm_protocol> to protect prompt cache',
    );
    assert.ok(prompts[1].text.includes('second turn work'));

  } finally {
    await harness.dispose();
  }
});

test('retireMember closes the worker session mid-swarm while preserving its worktree', async () => {
  const harness = await createHarness();
  try {
    await mcpTool(harness.coordEntry, 'swarm_spawn', {
      idempotency_key: 'spawn-w1',
      name: 'w1',
      brief: 'parent worker',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
    });
    await harness.swarm.idle(harness.swarmId);

    const w1 = harness.swarm.detail(harness.swarmId).members.find((m) => m.name === 'w1');
    const w1AcpId = harness.service.getSession(w1.sessionId).session.acpSessionId;
    const w1Rec = (await harness.logs()).find((r) => r.type === 'session_new' && r.sessionId === w1AcpId);
    const w1Entry = swarmEntry(w1Rec);

    await assert.rejects(
      () => harness.swarm.retireMember(harness.swarmId, 'coordinator'),
      /Cannot retire the coordinator/,
    );

    const retired = await harness.swarm.retireMember(harness.swarmId, 'w1');
    assert.deepEqual(retired.retired, ['w1']);
    assert.ok(retired.closedSessions.includes(w1.sessionId));
    assert.ok(retired.keptWorktrees.some((p) => norm(p) === norm(w1.worktreePath)));

    const stat = await fs.stat(w1.worktreePath);
    assert.ok(stat.isDirectory(), 'worktree survives mid-swarm retire');

    // Retired token is revoked completely (HTTP 401 unauthorized).
    const afterRetireCall = await mcpTool(w1Entry, 'swarm_status', {});
    assert.equal(afterRetireCall.status, 401);

    const detail = harness.swarm.detail(harness.swarmId);
    assert.equal(detail.swarm.status, 'active', 'swarm stays active after retiring a worker');
    assert.equal(detail.members.find((m) => m.name === 'w1').state, 'killed');
  } finally {
    await harness.dispose();
  }
});

test('web panel exposes member retire and restart endpoints with proper HTTP status codes', async () => {
  const { root, repo } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-p2-web-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-p2-web-state-'));
  process.env.FAKE_SWARM_LOG_DIR = logDir;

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

  let swarmServiceRef;
  const ctx = {
    webServer,
    provide(name, value) {
      if (name === 'agentMeshSwarm') swarmServiceRef = value;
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

  const service = apply(ctx, {
    configFile: null,
    swarmDir,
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
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const coord = await service.spawnSession({
      adapterId: 'coord',
      cwd: repo,
      permissionPolicy: 'auto_allow',
    });
    const startRes = await fetch(`${baseUrl}/agent-mesh/api/swarms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        coordinatorSessionId: coord.session.id,
        goal: 'web p2 test',
        allowedAdapters: ['coord', 'worker'],
      }),
    });
    assert.equal(startRes.status, 201);
    const started = await startRes.json();
    const swarmId = started.swarm.id;
    await swarmServiceRef.idle(swarmId);

    const coordRec = (await readLog(logDir)).find(
      (r) => r.type === 'session_new' && r.sessionId === coord.session.acpSessionId,
    );
    await mcpTool(swarmEntry(coordRec), 'swarm_spawn', {
      idempotency_key: 'web-w1',
      name: 'w1',
      brief: 'web worker',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
    });
    await swarmServiceRef.idle(swarmId);

    const { sessionId: retiredSession } = swarmServiceRef.detail(swarmId).members.find((m) => m.name === 'w1');
    const okRetire = await fetch(
      `${baseUrl}/agent-mesh/api/swarms/${swarmId}/members/w1/retire`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    );
    assert.equal(okRetire.status, 200);
    const retireBody = await okRetire.json();
    assert.deepEqual(retireBody.retired, ['w1']);

    const badCoordRestart = await fetch(
      `${baseUrl}/agent-mesh/api/swarms/${swarmId}/members/coordinator/restart`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    );
    assert.equal(badCoordRestart.status, 400);
    const missingRestart = await fetch(
      `${baseUrl}/agent-mesh/api/swarms/${swarmId}/members/ghost/restart`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    );
    assert.equal(missingRestart.status, 404);
    const okRestart = await fetch(
      `${baseUrl}/agent-mesh/api/swarms/${swarmId}/members/w1/restart`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    );
    assert.equal(okRestart.status, 200);
    const restartBody = await okRestart.json();
    assert.equal(restartBody.member.name, 'w1');
    assert.equal(restartBody.member.state, 'waiting');
    assert.ok(restartBody.sessionId);
    assert.notEqual(restartBody.sessionId, retiredSession);
    const conflictRestart = await fetch(
      `${baseUrl}/agent-mesh/api/swarms/${swarmId}/members/w1/restart`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    );
    assert.equal(conflictRestart.status, 409);

    // Direct host member spawn via POST /api/swarms/:id/members
    const hostSpawnRes = await fetch(`${baseUrl}/agent-mesh/api/swarms/${swarmId}/members`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        adapterId: 'worker',
        name: 'frontend',
        brief: 'build button component',
        permission: 'workspace_full',
        workspaceMode: 'worktree',
      }),
    });
    assert.equal(hostSpawnRes.status, 201);
    const hostSpawnJson = await hostSpawnRes.json();
    assert.equal(hostSpawnJson.name, 'frontend');
    await swarmServiceRef.idle(swarmId);

    // Fetch single session detail including recentEvents for right-pane live inspector
    const frontendMember = swarmServiceRef
      .detail(swarmId)
      .members.find((m) => m.name === 'frontend');
    assert.ok(frontendMember?.sessionId);
    const sessionDetailRes = await fetch(
      `${baseUrl}/agent-mesh/api/sessions/${encodeURIComponent(frontendMember.sessionId)}`,
    );
    assert.equal(sessionDetailRes.status, 200);
    const sessionDetailJson = await sessionDetailRes.json();
    assert.equal(sessionDetailJson.session.id, frontendMember.sessionId);
    assert.ok(Array.isArray(sessionDetailJson.session.recentEvents));

    // Auto-spawn coordinator via coordinatorAdapterId + slots without pre-creating a session
    const quickStartRes = await fetch(`${baseUrl}/agent-mesh/api/swarms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        coordinatorAdapterId: 'coord',
        cwd: repo,
        goal: 'quick start swarm with slot preferences',
        allowedAdapters: ['coord', 'worker'],
        slots: [
          {
            adapterId: 'worker',
            name: 'qa',
            permission: 'read_only',
            workspaceMode: 'inherit',
          },
        ],
      }),
    });
    assert.equal(quickStartRes.status, 201);
    const quickStarted = await quickStartRes.json();
    assert.ok(quickStarted.coordinatorSessionId);
    assert.ok(quickStarted.board[0].body.includes('<user_assigned_agents>'));
    assert.ok(quickStarted.board[0].body.includes('adapter_id="worker"'));
    await swarmServiceRef.idle(quickStarted.swarm.id);
    await swarmServiceRef.shutdown(quickStarted.swarm.id);
  } finally {
    for (const dispose of disposers) await dispose();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    delete process.env.FAKE_SWARM_LOG_DIR;
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
    await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
    await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
  }
});
