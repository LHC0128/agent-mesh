import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { SwarmStore } from '@agent-mesh/swarm';
import { apply } from '../dist/index.js';

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const fakeSwarmAgent = path.join(here, 'fixtures', 'fake-swarm-agent.mjs');

async function git(cwd, args) {
  const { stdout } = await execFileAsync('git', args, { cwd, windowsHide: true, encoding: 'utf8' });
  return stdout.trim();
}

async function createTempRepo() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-history-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'History Test']);
  await git(repo, ['config', 'user.email', 'history@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# History\n', 'utf8');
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
        // ignore partial lines written while the fake agent is still flushing
      }
    }
  }
  records.sort((a, b) => a.at - b.at);
  return records;
}

function swarmEntry(record) {
  return (record?.mcpServers ?? []).find((entry) => entry?.name === 'agent-mesh-swarm') ?? null;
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

async function createWebHarness(repo, swarmDir, logDir) {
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
      coord: { id: 'coord', title: 'Fake Coordinator', tier: 'native-acp', command: process.execPath, args: [fakeSwarmAgent] },
      worker: { id: 'worker', title: 'Fake Worker', tier: 'native-acp', command: process.execPath, args: [fakeSwarmAgent] },
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const events = [];
  const unsub = swarmServiceRef.subscribe((event) => events.push(event));
  return {
    baseUrl,
    service,
    swarm: swarmServiceRef,
    events,
    logs: () => readLog(logDir),
    async dispose() {
      unsub();
      for (const dispose of disposers) await dispose();
      await swarmServiceRef.dispose().catch(() => {});
      await service.dispose().catch(() => {});
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

function detailMember(swarm, swarmId, name) {
  return swarm.detail(swarmId).members.find((member) => member.name === name);
}

test('rolloverMember appends session versions and serves read-only transcripts with commit anchors', async () => {
  const { root, repo } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-history-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-history-state-'));
  process.env.FAKE_SWARM_LOG_DIR = logDir;
  const harness = await createWebHarness(repo, swarmDir, logDir);
  try {
    const startRes = await fetch(`${harness.baseUrl}/agent-mesh/api/swarms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        coordinatorAdapterId: 'coord',
        cwd: repo,
        goal: 'session history goal',
        allowedAdapters: ['coord', 'worker'],
      }),
    });
    assert.equal(startRes.status, 201);
    const started = await startRes.json();
    const swarmId = started.swarm.id;
    await harness.swarm.idle(swarmId);

    const coordAcpId = harness.service.getSession(started.coordinatorSessionId).session.acpSessionId;
    const coordRec = (await harness.logs()).find(
      (record) => record.type === 'session_new' && record.sessionId === coordAcpId,
    );
    assert.ok(coordRec, 'coordinator session/new must be logged');

    const spawned = await mcpTool(swarmEntry(coordRec), 'swarm_spawn', {
      idempotency_key: 'history-w1',
      name: 'w1',
      brief: 'build parser module',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
    });
    assert.equal(spawned.isError, false, spawned.text);
    await harness.swarm.idle(swarmId);

    const before = detailMember(harness.swarm, swarmId, 'w1');
    assert.equal(before.activeVersion, 1);
    assert.equal(before.sessionHistory.length, 1);
    assert.equal(before.sessionHistory[0].sessionId, before.sessionId);
    const oldSessionId = before.sessionId;
    const oldAcpId = harness.service.getSession(oldSessionId).session.acpSessionId;

    // A second turn gives the old session a transcript that must survive the rollover.
    await harness.swarm.send(swarmId, {
      kind: 'directive',
      body: 'history evidence turn',
      mentions: ['w1'],
    });
    await harness.swarm.idle(swarmId);
    const oldView = harness.service.getSession(oldSessionId);
    assert.ok(
      oldView.session.recentEvents.some(
        (event) => event.type === 'text_delta' && event.text.includes('history evidence turn'),
      ),
      'the old ACP session must hold turn events before rollover',
    );

    const headBefore = await git(before.worktreePath, ['rev-parse', 'HEAD']);
    const rolloverRes = await fetch(
      `${harness.baseUrl}/agent-mesh/api/swarms/${swarmId}/members/w1/rollover`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          handoff: 'parser tokens done',
          reason: 'context-window-full',
        }),
      },
    );
    assert.equal(rolloverRes.status, 200);
    const rolled = await rolloverRes.json();
    assert.equal(rolled.previousSessionId, oldSessionId);
    assert.notEqual(rolled.sessionId, oldSessionId);
    assert.equal(rolled.member.name, 'w1');
    assert.equal(rolled.member.spawnedBy, 'coordinator');
    assert.equal(rolled.member.worktreePath, before.worktreePath);
    assert.equal(rolled.member.branch, before.branch);
    assert.equal(rolled.member.sessionTurnCount, 0);
    assert.equal(rolled.member.activeVersion, 2);
    assert.equal(rolled.member.sessionId, rolled.sessionId);
    assert.equal(rolled.member.sessionHistory.length, 2);
    const [v1, v2] = rolled.member.sessionHistory;
    assert.equal(v1.version, 1);
    assert.equal(v1.sessionId, oldSessionId);
    assert.equal(v1.worktreeCommit, headBefore);
    assert.equal(v2.version, 2);
    assert.equal(v2.sessionId, rolled.sessionId);
    assert.equal(v2.worktreeCommit, headBefore);
    assert.equal(v2.reason, 'context-window-full');
    assert.equal(v2.createdAt >= v1.createdAt, true);

    await harness.swarm.idle(swarmId);
    const reopenedOld = harness.service.getSession(oldSessionId);
    assert.ok(!reopenedOld || reopenedOld.session.status === 'closed');

    const rolloverEvent = harness.events.find(
      (event) => event.type === 'swarm_member_rollover' && event.member.name === 'w1',
    );
    assert.ok(rolloverEvent, 'rollover must be observable over SSE');
    assert.equal(rolloverEvent.member.activeVersion, 2);
    assert.equal(rolloverEvent.member.sessionHistory.length, 2);
    assert.equal(rolloverEvent.previousSessionId, oldSessionId);
    assert.equal(rolloverEvent.sessionId, rolled.sessionId);

    const versionsRes = await fetch(
      `${harness.baseUrl}/agent-mesh/api/swarms/${swarmId}/members/w1/versions`,
    );
    assert.equal(versionsRes.status, 200);
    const versionsJson = await versionsRes.json();
    assert.equal(versionsJson.activeVersion, 2);
    assert.equal(versionsJson.currentSessionId, rolled.sessionId);
    assert.deepEqual(
      versionsJson.versions.map((entry) => entry.version),
      [1, 2],
    );
    assert.equal(versionsJson.versions[0].sessionId, oldSessionId);

    const v1Res = await fetch(
      `${harness.baseUrl}/agent-mesh/api/swarms/${swarmId}/members/w1/versions/1`,
    );
    assert.equal(v1Res.status, 200);
    const v1Json = await v1Res.json();
    assert.equal(v1Json.version, 1);
    assert.equal(v1Json.sessionId, oldSessionId);
    assert.equal(v1Json.active, false);
    assert.equal(v1Json.source, 'archive');
    assert.equal(v1Json.worktreeCommit, headBefore);
    assert.ok(
      v1Json.events.some(
        (event) => event.type === 'text_delta' && event.text.includes('history evidence turn'),
      ),
      'the archived transcript must contain the old turn',
    );

    const v2Res = await fetch(
      `${harness.baseUrl}/agent-mesh/api/swarms/${swarmId}/members/w1/versions/2`,
    );
    assert.equal(v2Res.status, 200);
    const v2Json = await v2Res.json();
    assert.equal(v2Json.active, true);
    assert.equal(v2Json.source, 'live');
    assert.equal(v2Json.sessionId, rolled.sessionId);

    for (const badVersion of ['999', '0', 'abc', '1.5', '01']) {
      const res = await fetch(
        `${harness.baseUrl}/agent-mesh/api/swarms/${swarmId}/members/w1/versions/${badVersion}`,
      );
      assert.ok(res.status === 400 || res.status === 404, `version ${badVersion} must be a 4xx`);
      const body = await res.json();
      assert.equal(typeof body.error, 'string');
      assert.ok(body.error.length > 0, `version ${badVersion} must return a structured error`);
    }

    const ghostRes = await fetch(
      `${harness.baseUrl}/agent-mesh/api/swarms/${swarmId}/members/ghost/versions`,
    );
    assert.equal(ghostRes.status, 404);
    const ghostBody = await ghostRes.json();
    assert.equal(ghostBody.code, 'NOT_FOUND');

    const state = JSON.parse(await fs.readFile(path.join(swarmDir, `${swarmId}.json`), 'utf8'));
    const stateWorker = state.members.find((member) => member.name === 'w1');
    assert.equal(stateWorker.activeVersion, 2);
    assert.equal(stateWorker.sessionHistory.length, 2);
    assert.equal(stateWorker.sessionId, rolled.sessionId);


    const statePath = path.join(swarmDir, `${swarmId}.json`);
    const reopenedStore = await SwarmStore.open({ filePath: statePath });
    const reopenedWorker = reopenedStore.getMember('w1');
    assert.equal(reopenedWorker.activeVersion, 2);
    assert.deepEqual(
      reopenedWorker.sessionHistory.map((entry) => [entry.version, entry.sessionId]),
      [
        [1, oldSessionId],
        [2, rolled.sessionId],
      ],
      'a live swarm state file with versions must reopen cleanly',
    );
    const reopenedCoordinator = reopenedStore.getMember('coordinator');
    assert.equal(reopenedCoordinator.activeVersion, 1);
    assert.equal(reopenedCoordinator.sessionHistory.length, 1);
    assert.equal(
      reopenedCoordinator.sessionHistory[0].sessionId,
      started.coordinatorSessionId,
      'the coordinator history row must point at the managed session, not the ACP id',
    );

    const sidecarPath = path.join(swarmDir, `${swarmId}.sessions`, 'w1-v1.json');
    const sidecar = JSON.parse(await fs.readFile(sidecarPath, 'utf8'));
    assert.equal(sidecar.version, 1);
    assert.equal(sidecar.sessionId, oldSessionId);
    assert.equal(sidecar.worktreeCommit, headBefore);
    assert.ok(sidecar.events.length > 0);
  } finally {
    await harness.dispose();
    delete process.env.FAKE_SWARM_LOG_DIR;
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
    await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
    await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
  }
});
