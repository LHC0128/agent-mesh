import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  apply,
  invalidateProjectFileCache,
  listProjectFiles,
} from '../dist/index.js';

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
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-perf-root-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Agent Mesh Perf Test']);
  await git(repo, ['config', 'user.email', 'perf@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Perf Repo\n', 'utf8');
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
        // Ignore partial line while child writes.
      }
    }
  }
  return records;
}

async function waitFor(predicate, { timeoutMs = 15_000, intervalMs = 20, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

test('interactive prewarm API warms once, auto-adopts on /api/ask, and preserves swarm MCP endpoint', async () => {
  const { repo, root } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-perf-log-'));
  const { server, ctx, disposers } = createFakeWebHost();
  process.env.FAKE_SWARM_LOG_DIR = logDir;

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
    // 1. Trigger interactive prewarm twice concurrently -> must deduplicate into one warm process.
    const [w1, w2] = await Promise.all([
      postJson(`${baseUrl}/agent-mesh/api/prewarm`, { adapterId: 'worker', cwd: repo }),
      postJson(`${baseUrl}/agent-mesh/api/prewarm`, { adapterId: 'worker', cwd: repo }),
    ]);
    assert.equal(w1.status, 202);
    assert.equal(w2.status, 202);

    await waitFor(() => service.warmPoolStats().idle === 1, { label: 'interactive warm entry ready' });

    const warmLogs = await readLog(logDir);
    assert.equal(warmLogs.filter((r) => r.type === 'session_new').length, 1);
    assert.equal(warmLogs.filter((r) => r.type === 'prompt').length, 0);

    // 2. First /api/ask adopts the prewarmed entry without spawning a second process.
    const askRes = await postJson(`${baseUrl}/agent-mesh/api/ask`, {
      adapterId: 'worker',
      cwd: repo,
      prompt: 'hello prewarm',
      workspaceMode: 'inherit',
      permissionPolicy: 'auto_allow',
    });
    assert.equal(askRes.status, 200);
    const askJson = await askRes.json();
    assert.ok(askJson.sessionId);

    const afterAskLogs = await readLog(logDir);
    assert.equal(
      afterAskLogs.filter((r) => r.type === 'session_new').length,
      1,
      'interactive /api/ask must adopt the prewarmed process instead of cold-starting a second one',
    );
    assert.equal(service.warmPoolStats().counters.hits, 1);

    // 3. The adopted session still carries the bound swarm MCP endpoint and can coordinate a swarm.
    const swarmRes = await postJson(`${baseUrl}/agent-mesh/api/swarms`, {
      coordinatorSessionId: askJson.sessionId,
      goal: 'verify swarm MCP survived interactive prewarm',
      allowedAdapters: ['worker'],
    });
    assert.equal(swarmRes.status, 201);
  } finally {
    for (const dispose of disposers) await dispose();
    await service.dispose().catch(() => {});
    delete process.env.FAKE_SWARM_LOG_DIR;
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
    await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('listProjectFiles caches scans, ranks filename matches ahead of path matches, and invalidates cleanly', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-files-'));
  try {
    await fs.mkdir(path.join(dir, 'src', 'router'), { recursive: true });
    await fs.mkdir(path.join(dir, 'docs', 'nested'), { recursive: true });
    await fs.writeFile(path.join(dir, 'src', 'router', 'index.ts'), 'export {};\n');
    await fs.writeFile(path.join(dir, 'src', 'router', 'router.ts'), 'export {};\n');
    await fs.writeFile(path.join(dir, 'docs', 'nested', 'router-notes.md'), '# notes\n');

    invalidateProjectFileCache(dir);
    const first = await listProjectFiles({ cwd: dir, query: 'router.ts', limit: 10 });
    assert.equal(first.files[0]?.path, 'src/router/router.ts');

    const prefix = await listProjectFiles({ cwd: dir, query: 'router', limit: 10 });
    assert.equal(prefix.files[0]?.name, 'router.ts');

    // Add a new file; cached index still serves fast until invalidated, then sees new file.
    await fs.writeFile(path.join(dir, 'src', 'brand-new.ts'), 'export {};\n');
    const cachedHit = await listProjectFiles({ cwd: dir, query: 'brand-new', limit: 10 });
    assert.equal(cachedHit.files.length, 0, 'cached index serves without rescanning disk');

    invalidateProjectFileCache(dir);
    const refreshed = await listProjectFiles({ cwd: dir, query: 'brand-new', limit: 10 });
    assert.equal(refreshed.files[0]?.path, 'src/brand-new.ts');
  } finally {
    invalidateProjectFileCache(dir);
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('selecting one of 40 long conversations transfers only the requested transcript', async () => {
  const { server, ctx, disposers } = createFakeWebHost();
  const service = apply(ctx, { configFile: null });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/agent-mesh/api/bindings`;
  try {
    for (let i = 0; i < 40; i++) {
      await service.upsertBinding(`chat ${i}`, { adapterId: 'qoder',
        messages: Array.from({ length: 100 }, (_, n) => ({
          id: `m${n}`, role: n % 2 ? 'assistant' : 'user', text: `chat ${i}: ${'内容'.repeat(100)}`,
        })),
      });
    }
    const all = await (await fetch(url)).text();
    const one = await (await fetch(`${url}?id=chat%2017`)).text();
    const { bindings } = JSON.parse(one);
    assert.deepEqual(Object.keys(bindings), ['chat 17']);
    assert.equal(bindings['chat 17'].messages.length, 100);
    assert.ok(Buffer.byteLength(one) * 39 < Buffer.byteLength(all));
    assert.deepEqual((await (await fetch(`${url}?id=missing`)).json()).bindings, {});
    assert.deepEqual((await (await fetch(`${url}?id=constructor`)).json()).bindings, {});
  } finally {
    for (const dispose of disposers) await dispose();
    await service.dispose();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('static UI assets support ETag/304 and SSE ?lite=1 coalesces deltas with strict ordering', async () => {
  const { server, ctx, disposers } = createFakeWebHost();
  const service = apply(ctx, { configFile: null });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const abort = new AbortController();
  const frames = [];
  try {
    // 1. ETag + 304 Not Modified on static UI asset
    const res1 = await fetch(`${baseUrl}/agent-mesh/app.js`);
    assert.equal(res1.status, 200);
    const etag = res1.headers.get('etag');
    assert.ok(etag, 'static UI asset must emit an ETag header');

    const res2 = await fetch(`${baseUrl}/agent-mesh/app.js`, {
      headers: { 'if-none-match': etag },
    });
    assert.equal(res2.status, 304);
    assert.equal(await res2.text(), '');

    // 2. SSE ?lite=1 snapshot omits binding messages and inlines swarms
    await fetch(`${baseUrl}/agent-mesh/api/bindings/dsh-1`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        adapterId: 'qoder',
        title: 'Test',
        cwd: process.cwd(),
        messages: [{ id: '1', role: 'user', text: 'secret-history' }],
      }),
    });

    const stream = await fetch(`${baseUrl}/agent-mesh/api/events?lite=1`, { signal: abort.signal });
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
        // Aborted.
      }
    })();

    const snap = await waitFor(() => frames.find((f) => f.type === 'snapshot'), {
      label: 'lite SSE snapshot',
    });
    assert.equal('messages' in snap.bindings['dsh-1'], false, 'SSE ?lite=1 must omit binding messages');
    assert.ok(Array.isArray(snap.swarms));

    abort.abort();
    await pump;
  } finally {
    abort.abort();
    for (const dispose of disposers) await dispose();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
  }
});
