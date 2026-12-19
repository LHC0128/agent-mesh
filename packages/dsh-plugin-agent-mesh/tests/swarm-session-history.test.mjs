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

test('a restarted member keeps its session versions, and legacy transcript sidecars stay readable', async () => {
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

    await harness.swarm.send(swarmId, { kind: 'directive', body: 'history evidence turn', mentions: ['w1'] });
    await harness.swarm.idle(swarmId);
    const api = async (suffix) => (await fetch(`${harness.baseUrl}/agent-mesh/api/swarms/${swarmId}/members/w1/versions${suffix}`)).json();
    const live = await api('/1');
    assert.equal(live.source, 'live');
    assert.equal(live.active, true);
    assert.ok(live.events.some((event) => event.type === 'text_delta' && event.text.includes('history evidence turn')));

    await harness.swarm.retireMember(swarmId, 'w1');
    await harness.swarm.restartMember(swarmId, 'w1');
    const restarted = detailMember(harness.swarm, swarmId, 'w1');
    assert.notEqual(restarted.sessionId, oldSessionId);
    const listed = await api('');
    assert.equal(listed.activeVersion, restarted.activeVersion);
    assert.equal(listed.currentSessionId, restarted.sessionId);
    assert.deepEqual(listed.versions, restarted.sessionHistory);

    // Written by the manual rollover that older builds had.
    await fs.mkdir(path.join(swarmDir, `${swarmId}.sessions`), { recursive: true });
    await fs.writeFile(path.join(swarmDir, `${swarmId}.sessions`, 'w1-v1.json'), JSON.stringify({
      ...listed.versions[0],
      events: [{ type: 'text_delta', sessionId: listed.versions[0].sessionId, text: 'archived evidence' }],
    }), 'utf8');
    const archived = await api('/1');
    assert.equal(archived.source, 'archive');
    assert.equal(archived.events[0].text, 'archived evidence');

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

    const reopenedStore = await SwarmStore.open({ filePath: path.join(swarmDir, `${swarmId}.json`) });
    const reopenedCoordinator = reopenedStore.getMember('coordinator');
    assert.equal(reopenedCoordinator.activeVersion, 1);
    assert.equal(reopenedCoordinator.sessionHistory.length, 1);
    assert.equal(
      reopenedCoordinator.sessionHistory[0].sessionId,
      started.coordinatorSessionId,
      'the coordinator history row must point at the managed session, not the ACP id',
    );
  } finally {
    await harness.dispose();
    delete process.env.FAKE_SWARM_LOG_DIR;
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
    await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
    await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
  }
});
