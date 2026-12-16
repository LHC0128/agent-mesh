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
const fakeAgent = path.join(here, 'fixtures', 'fake-swarm-agent.mjs');

async function git(cwd, args) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    windowsHide: true,
    encoding: 'utf8',
  });
  return stdout.trim();
}

async function createTempRepo() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-lite-root-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Agent Mesh Lite Test']);
  await git(repo, ['config', 'user.email', 'lite@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Lite Repo\n', 'utf8');
  await git(repo, ['add', 'README.md']);
  await git(repo, ['commit', '-m', 'init']);
  return { repo, root };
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
      if (deps.includes('webServer')) {
        cb({ webServer, on: ctx.on });
      }
      return () => {};
    },
  };

  return { server, ctx, disposers };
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

test('?lite=1 drops recentEvents and binding messages while the default shape is untouched', async () => {
  const { repo, root } = await createTempRepo();
  const { server, ctx, disposers } = createFakeWebHost();
  const service = apply(ctx, {
    configFile: null,
    customSpecs: {
      worker: {
        id: 'worker',
        title: 'Fake Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAgent],
      },
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const postJson = (url, body) =>
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  try {
    const spawned = await postJson(`${baseUrl}/agent-mesh/api/sessions`, {
      adapterId: 'worker',
      cwd: repo,
      workspaceMode: 'inherit',
      permissionPolicy: 'auto_allow',
    });
    assert.equal(spawned.status, 201);
    const view = await spawned.json();
    const sessionId = view.session.id;

    const sent = await postJson(`${baseUrl}/agent-mesh/api/sessions/${sessionId}/send`, {
      prompt: 'produce some turn events',
    });
    assert.equal(sent.status, 200);

    const binding = await postJson(`${baseUrl}/agent-mesh/api/bindings/dsh-sess-1`, {
      adapterId: 'worker',
      acpSessionId: sessionId,
      title: 'Lite Binding',
      cwd: repo,
      workspaceMode: 'inherit',
      messages: [{ id: '1', role: 'user', text: 'hello' }],
    });
    assert.equal(binding.status, 200);

    const full = await (await fetch(`${baseUrl}/agent-mesh/api/state`)).json();
    const lite = await (await fetch(`${baseUrl}/agent-mesh/api/state?lite=1`)).json();

    assert.deepEqual(Object.keys(lite), Object.keys(full), 'lite keeps every top-level field');
    const fullSession = full.sessions.find((item) => item.session.id === sessionId);
    const liteSession = lite.sessions.find((item) => item.session.id === sessionId);
    assert.ok(fullSession && liteSession);
    assert.ok(Array.isArray(fullSession.session.recentEvents), 'the default shape still carries recentEvents');
    assert.equal('recentEvents' in liteSession.session, false, 'lite drops recentEvents');
    assert.deepEqual(
      { ...liteSession.session, recentEvents: fullSession.session.recentEvents },
      fullSession.session,
      'lite changes nothing else on the session',
    );
    assert.deepEqual(liteSession.worktree, fullSession.worktree);
    assert.equal(liteSession.workspaceMode, fullSession.workspaceMode);

    assert.ok(Array.isArray(full.bindings['dsh-sess-1'].messages));
    assert.equal('messages' in lite.bindings['dsh-sess-1'], false, 'lite drops binding messages');
    const { hasMessages, ...metadata } = lite.bindings['dsh-sess-1'];
    assert.equal(hasMessages, true, 'a fresh sidebar can distinguish started chats without reading history');
    assert.deepEqual(
      { ...metadata, messages: full.bindings['dsh-sess-1'].messages },
      full.bindings['dsh-sess-1'],
      'lite keeps every other binding field',
    );
    assert.deepEqual(lite.adapters, full.adapters);
    assert.deepEqual(lite.settings, full.settings);
    assert.deepEqual(lite.pendingApprovals, full.pendingApprovals);
  } finally {
    for (const dispose of disposers) await dispose();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('SSE session events carry a view, and GET /api/swarms inlines the swarm detail', async () => {
  const { repo, root } = await createTempRepo();
  const { server, ctx, disposers } = createFakeWebHost();
  const service = apply(ctx, {
    configFile: null,
    customSpecs: {
      worker: {
        id: 'worker',
        title: 'Fake Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAgent],
      },
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const postJson = (url, body) =>
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  const abort = new AbortController();
  const frames = [];
  try {
    const spawned = await postJson(`${baseUrl}/agent-mesh/api/sessions`, {
      adapterId: 'worker',
      cwd: repo,
      workspaceMode: 'inherit',
      permissionPolicy: 'auto_allow',
    });
    const view = await spawned.json();
    const sessionId = view.session.id;

    const stream = await fetch(`${baseUrl}/agent-mesh/api/events`, { signal: abort.signal });
    const reader = stream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const pump = (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split('\n\n');
          buffer = parts.pop() ?? '';
          for (const part of parts) {
            for (const line of part.split('\n')) {
              if (line.startsWith('data: ')) frames.push(JSON.parse(line.slice(6)));
            }
          }
        }
      } catch {
        // Closed via abort.
      }
    })();

    await postJson(`${baseUrl}/agent-mesh/api/sessions/${sessionId}/send`, {
      prompt: 'trigger a status event',
    });

    const statusFrame = await waitFor(
      () => frames.find((frame) => frame.type === 'session_status' && frame.view),
      { label: 'a session_status frame with a view' },
    );
    assert.equal(statusFrame.view.session.id, sessionId);
    assert.equal(
      'recentEvents' in statusFrame.view.session,
      false,
      'the streamed view stays small',
    );
    assert.equal(statusFrame.status, statusFrame.view.session.status);

    const started = await postJson(`${baseUrl}/agent-mesh/api/swarms`, {
      coordinatorSessionId: sessionId,
      goal: 'inline detail',
      allowedAdapters: ['worker'],
    });
    assert.equal(started.status, 201);

    const list = await (await fetch(`${baseUrl}/agent-mesh/api/swarms`)).json();
    assert.equal(list.swarms.length, 1);
    const [swarm] = list.swarms;
    assert.ok(swarm.swarm && swarm.members && swarm.budget, 'the list entry keeps its fields');
    assert.ok(Array.isArray(swarm.board), 'detail is inlined: no N+1 detail request');
    assert.ok(Array.isArray(swarm.edges));
    assert.ok(Array.isArray(swarm.pendingRestores));
    assert.equal(typeof swarm.coordinatorSessionId, 'string');
    assert.equal(typeof swarm.filePath, 'string');

    abort.abort();
    await pump;
  } finally {
    abort.abort();
    for (const dispose of disposers) await dispose();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});
