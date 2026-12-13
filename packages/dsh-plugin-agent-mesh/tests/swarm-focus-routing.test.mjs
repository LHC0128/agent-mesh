// End-to-end seam for #15: the focused left-pane send must be one Plugin HTTP board post that
// wakes exactly its `mentions` through SwarmService + a Fake ACP member. A message posted while
// that member is working stays on the board cursor and is delivered on the follow-up turn, and a
// killed member is skipped instead of being silently dispatched to.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { apply } from '../dist/index.js';

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const fakeSwarmAgent = path.join(here, 'fixtures', 'fake-swarm-agent.mjs');

async function git(cwd, args) {
  // Worktree/session prewarm is fire-and-forget; git can report a transient lock race.
  let lastError;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const { stdout } = await execFileAsync('git', args, {
        cwd,
        windowsHide: true,
        encoding: 'utf8',
      });
      return stdout.trim();
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw lastError;
}

async function createTempRepo() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-focus-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Focus Routing Test']);
  await git(repo, ['config', 'user.email', 'focus-routing@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Focus routing\n', 'utf8');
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
      } catch (error) {
        // A child may be mid-write; only complete JSONL rows are evidence.
        assert.ok(error instanceof Error);
      }
    }
  }
  records.sort((a, b) => a.at - b.at);
  return records;
}

async function waitFor(predicate, { timeoutMs = 20_000, intervalMs = 20, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

function openSse(url) {
  const controller = new AbortController();
  let buffer = '';
  let failure = '';
  const ready = (async () => {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'text/event-stream' },
    });
    assert.equal(res.status, 200);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    void (async () => {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
        }
      } catch (error) {
        // Aborting the stream at dispose is expected; anything else stays visible.
        if (error instanceof Error) failure = error.message;
      }
    })();
    return res;
  })();
  return {
    ready,
    text: () => buffer,
    failure: () => failure,
    close: () => controller.abort(),
  };
}

async function createHarness() {
  const { root, repo } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-focus-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-focus-state-'));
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
  const api = async (method, pathname, body) => {
    const res = await fetch(`${baseUrl}${pathname}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };

  const coordinator = await service.spawnSession({
    adapterId: 'coord',
    cwd: repo,
    permissionPolicy: 'auto_allow',
  });
  const startRes = await api('POST', '/agent-mesh/api/swarms', {
    coordinatorSessionId: coordinator.session.id,
    goal: 'focus routing goal',
    allowedAdapters: ['coord', 'worker'],
    autonomyMode: 'autonomous',
  });
  assert.equal(startRes.status, 201, JSON.stringify(startRes.body));
  const swarmId = startRes.body.swarm.id;
  await swarmServiceRef.idle(swarmId);

  // The worker is created through the same explicit member form the right pane keeps for #15.
  const spawned = await api('POST', `/agent-mesh/api/swarms/${swarmId}/members`, {
    adapterId: 'worker',
    name: 'worker',
    brief: '先确认就绪，然后等待运营指令。',
    permission: 'workspace_full',
    workspaceMode: 'inherit',
  });
  assert.equal(spawned.status, 201, JSON.stringify(spawned.body));
  await swarmServiceRef.idle(swarmId);

  return {
    root,
    repo,
    service,
    swarm: swarmServiceRef,
    swarmId,
    api,
    logs: () => readLog(logDir),
    sseUrl: `${baseUrl}/agent-mesh/api/events?lite=1`,
    member: (name) => swarmServiceRef.detail(swarmId).members.find((entry) => entry.name === name),
    // The ACP session id (`swarm-sess-*`) is what the Fake ACP log records; the managed id is a UUID.
    acpSessionId: (sessionId) => service.getSession(sessionId)?.session.acpSessionId || '',
    async dispose(sse) {
      sse?.close();
      for (const dispose of disposers) await dispose();
      await service.dispose().catch(() => {});
      await new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(resolve);
      });
      delete process.env.FAKE_SWARM_LOG_DIR;
      await fs.rm(root, { recursive: true, force: true }).catch(() => {});
      await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
      await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

test('a focused /send wakes exactly its mention and reaches the Fake ACP member over HTTP and SSE', async () => {
  const harness = await createHarness();
  const sse = openSse(harness.sseUrl);
  try {
    await sse.ready;
    const marker = 'FOCUS_TARGETED_WAKE';
    const sent = await harness.api('POST', `/agent-mesh/api/swarms/${harness.swarmId}/send`, {
      body: `${marker} 请确认收到这条定向消息`,
      mentions: ['worker'],
    });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    assert.deepEqual(sent.body.plannedWakes.map((wake) => wake.memberName), ['worker']);
    assert.equal(sent.body.plannedWakes[0].reason, 'user');
    assert.equal(sent.body.plannedWakes[0].delayMs, 0, 'an operator send wakes immediately');
    assert.deepEqual(sent.body.skipped, []);

    await harness.swarm.idle(harness.swarmId);
    const worker = harness.member('worker');
    assert.ok(worker?.sessionId, 'the spawned worker owns a Fake ACP session');
    const workerAcpId = harness.acpSessionId(worker.sessionId);
    assert.ok(workerAcpId, 'the managed member session maps to an ACP session');
    const prompts = (await harness.logs()).filter(
      (record) => record.type === 'prompt' && record.sessionId === workerAcpId,
    );
    assert.ok(
      prompts.some((record) => String(record.text).includes(marker)),
      'the targeted board message must reach the worker session as a prompt',
    );
    const after = harness.member('worker');
    assert.ok(after.deliveredSeq >= sent.body.seq);
    assert.ok(after.ackedSeq >= sent.body.seq, 'the fake turn succeeded and acknowledged the message');
    assert.ok(
      harness
        .swarm
        .detail(harness.swarmId)
        .board.some(
          (message) =>
            message.seq === sent.body.seq &&
            message.mentions.includes('worker') &&
            message.body.includes(marker),
        ),
      'the board keeps the operator post as the wake source',
    );
    await waitFor(() => sse.text().includes(marker), { label: 'swarm_board_posted SSE frame' });
    assert.equal(sse.failure(), '');
  } finally {
    await harness.dispose(sse);
  }
});

test('a focused /send while the member works is queued until the turn ends, and a killed member is skipped', async () => {
  const harness = await createHarness();
  try {
    const sleepMarker = `FOCUS_SLEEP_${Date.now()}`;
    const queueMarker = 'FOCUS_QUEUED_AFTER_TURN';
    const first = await harness.api('POST', `/agent-mesh/api/swarms/${harness.swarmId}/send`, {
      body: `SLEEP_MS@worker:1500\n${sleepMarker}`,
      mentions: ['worker'],
    });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    await waitFor(() => harness.member('worker')?.state === 'working', {
      label: 'the worker to start its slow turn',
    });

    const queued = await harness.api('POST', `/agent-mesh/api/swarms/${harness.swarmId}/send`, {
      body: `${queueMarker} 本轮结束后再处理`,
      mentions: ['worker'],
    });
    assert.equal(queued.status, 200, JSON.stringify(queued.body));
    assert.deepEqual(queued.body.plannedWakes.map((wake) => wake.memberName), ['worker']);
    assert.equal(
      harness.member('worker')?.state,
      'working',
      'the target must still be executing its current turn when the message is queued',
    );

    await harness.swarm.idle(harness.swarmId);
    const worker = harness.member('worker');
    assert.ok(worker?.sessionId);
    const workerAcpId = harness.acpSessionId(worker.sessionId);
    assert.ok(workerAcpId, 'the managed member session maps to an ACP session');
    const prompts = (await harness.logs()).filter(
      (record) => record.type === 'prompt' && record.sessionId === workerAcpId,
    );
    assert.ok(
      prompts.some((record) => String(record.text).includes(queueMarker)),
      'the queued message must be delivered in the turn that starts after the running one ends',
    );
    assert.ok(worker.deliveredSeq >= queued.body.seq);
    assert.equal(worker.state, 'waiting', 'the member settles back to waiting after consuming the backlog');

    const retired = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/members/worker/retire`,
      {},
    );
    assert.equal(retired.status, 200, JSON.stringify(retired.body));
    assert.deepEqual(retired.body.retired, ['worker']);
    const deadLetter = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/send`,
      { body: '这条不该唤醒已终止成员', mentions: ['worker'] },
    );
    assert.equal(deadLetter.status, 200, JSON.stringify(deadLetter.body));
    assert.deepEqual(deadLetter.body.plannedWakes, [], 'a killed member is never woken');
    assert.deepEqual(deadLetter.body.skipped, [{ memberName: 'worker', reason: 'killed' }]);
  } finally {
    await harness.dispose();
  }
});
