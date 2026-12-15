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
const fakeAcpServer = path.resolve(here, '..', '..', 'acp-core', 'tests', 'fixtures', 'fake-acp-server.mjs');
const fakeWorktreeWorker = path.join(here, 'fixtures', 'fake-worktree-worker.mjs');

async function git(cwd, args) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    windowsHide: true,
    encoding: 'utf8',
  });
  return stdout.trim();
}

async function createTempRepo() {
  const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-web-repo-'));
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Agent Mesh Web Test']);
  await git(repo, ['config', 'user.email', 'web@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Web Panel Test\n', 'utf8');
  await git(repo, ['add', 'README.md']);
  await git(repo, ['commit', '-m', 'init']);
  return repo;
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
        cb({
          webServer,
          on: ctx.on,
        });
      }
      return () => {};
    },
  };

  return { server, ctx, disposers };
}

test('web-panel serves UI, rejects untrusted Host, streams SSE, resolves ask_user approvals, diffs, and merges', async () => {
  const repo = await createTempRepo();
  const { server, ctx, disposers } = createFakeWebHost();

  const cfgDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-web-cfg-'));
  const configFile = path.join(cfgDir, 'config.json');

  const service = apply(ctx, {
    configFile,
    customSpecs: {
      'perm-worker': {
        id: 'perm-worker',
        title: 'Fake Perm Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAcpServer],
      },
      'wt-worker': {
        id: 'wt-worker',
        title: 'Fake Worktree Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeWorktreeWorker],
      },
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Static UI + redirect
    const redirRes = await fetch(`${baseUrl}/agent-mesh`, { redirect: 'manual' });
    assert.equal(redirRes.status, 302);
    assert.equal(redirRes.headers.get('location'), '/agent-mesh/');

    const htmlRes = await fetch(`${baseUrl}/agent-mesh/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('Agent Mesh'));

    const jsRes = await fetch(`${baseUrl}/agent-mesh/app.js`);
    assert.equal(jsRes.status, 200);
    const cssRes = await fetch(`${baseUrl}/agent-mesh/styles.css`);
    assert.equal(cssRes.status, 200);

    // 2. Host header DNS-rebinding defense
    const untrustedStatus = await new Promise((resolve, reject) => {
      const req = http.request(
        `${baseUrl}/agent-mesh/api/state`,
        { headers: { host: 'evil.example.com' } },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(untrustedStatus, 403);

    // 3. Initial state + config + quickAsk + skills status
    const stateRes = await fetch(`${baseUrl}/agent-mesh/api/state`);
    assert.equal(stateRes.status, 200);
    const stateJson = await stateRes.json();
    const permAdapter = stateJson.adapters.find((a) => a.id === 'perm-worker');
    assert.ok(permAdapter);
    assert.equal(permAdapter.protocol, 'ACP v1 (JSON-RPC over stdio)');

    const cfgPost = await fetch(`${baseUrl}/agent-mesh/api/config`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ defaultCwd: repo, defaultPermissionPolicy: 'auto_allow' }),
    });
    assert.equal(cfgPost.status, 200);
    const cfgGet = await (await fetch(`${baseUrl}/agent-mesh/api/config`)).json();
    assert.equal(cfgGet.defaultCwd, repo);
    assert.equal(cfgGet.defaultPermissionPolicy, 'auto_allow');

    const askRes = await fetch(`${baseUrl}/agent-mesh/api/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        adapterId: 'perm-worker',
        prompt: 'hello-via-http-ask',
        modelId: 'fake-model-b',
        modeId: 'plan',
        reasoningEffort: 'high',
      }),
    });
    assert.equal(askRes.status, 200);
    const askJson = await askRes.json();
    assert.equal(askJson.turn.text, 'echo:hello-via-http-ask');

    // Verify capability cache in /api/state and live session control endpoints
    const probeAfter = await fetch(`${baseUrl}/agent-mesh/api/adapters/perm-worker/probe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(probeAfter.status, 200);
    const stateWithCaps = await (await fetch(`${baseUrl}/agent-mesh/api/state`)).json();
    const cachedAdapter = stateWithCaps.adapters.find((a) => a.id === 'perm-worker');
    assert.ok(cachedAdapter?.capabilities?.models?.availableModels?.length >= 2);
    assert.ok(cachedAdapter?.capabilities?.modes?.availableModes?.length >= 2);
    assert.ok(cachedAdapter?.capabilities?.configOptions?.length >= 1);

    const modeRes = await fetch(`${baseUrl}/agent-mesh/api/sessions/${askJson.sessionId}/mode`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ modeId: 'default' }),
    });
    assert.equal(modeRes.status, 200);

    const modelRes = await fetch(`${baseUrl}/agent-mesh/api/sessions/${askJson.sessionId}/model`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ modelId: 'fake-model-a' }),
    });
    assert.equal(modelRes.status, 200);

    const cfgOptRes = await fetch(
      `${baseUrl}/agent-mesh/api/sessions/${askJson.sessionId}/config-option`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ configId: 'thought_level', value: 'low' }),
      },
    );
    assert.equal(cfgOptRes.status, 200);

    // Verify session binding persistence CRUD
    const bindPost = await fetch(`${baseUrl}/agent-mesh/api/bindings/dsh-sess-1`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        adapterId: 'perm-worker',
        acpSessionId: askJson.sessionId,
        title: 'Test Binding',
        cwd: repo,
        workspaceMode: 'inherit',
        modelId: 'fake-model-a',
        messages: [{ id: '1', role: 'user', text: 'hi' }],
      }),
    });
    assert.equal(bindPost.status, 200);
    const bindList = await (await fetch(`${baseUrl}/agent-mesh/api/bindings`)).json();
    assert.equal(bindList.bindings['dsh-sess-1']?.adapterId, 'perm-worker');
    assert.equal(bindList.bindings['dsh-sess-1']?.title, 'Test Binding');

    // Every state-changing method must carry JSON (the panel's apiJson always sends it).
    const bindDel = await fetch(`${baseUrl}/agent-mesh/api/bindings/dsh-sess-1`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
    });
    assert.equal(bindDel.status, 200);
    assert.equal((await bindDel.json()).deleted, true);

    const skillsRes = await fetch(`${baseUrl}/agent-mesh/api/skills/status`);
    assert.equal(skillsRes.status, 200);
    const skillsJson = await skillsRes.json();
    assert.equal(skillsJson.scope, 'global');

    // 4. Open SSE stream and collect live events
    const sseAbort = new AbortController();
    const sseEvents = [];
    const sseRes = await fetch(`${baseUrl}/agent-mesh/api/events`, {
      signal: sseAbort.signal,
    });
    assert.equal(sseRes.status, 200);
    const sseReader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = '';

    const sseLoop = (async () => {
      try {
        while (true) {
          const { value, done } = await sseReader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const frames = sseBuffer.split('\n\n');
          sseBuffer = frames.pop() ?? '';
          for (const frame of frames) {
            for (const line of frame.split('\n')) {
              if (line.startsWith('data: ')) {
                sseEvents.push(JSON.parse(line.slice(6)));
              }
            }
          }
        }
      } catch {
        // Closed via sseAbort
      }
    })();

    // 5. Spawn ask_user session and approve via HTTP API
    const spawnPermRes = await fetch(`${baseUrl}/agent-mesh/api/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        adapterId: 'perm-worker',
        cwd: repo,
        workspaceMode: 'inherit',
        permissionPolicy: 'ask_user',
      }),
    });
    assert.equal(spawnPermRes.status, 201);
    const permView = await spawnPermRes.json();

    const sendPromise = fetch(`${baseUrl}/agent-mesh/api/sessions/${permView.session.id}/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'NEED_PERMISSION_WRITE' }),
    });

    // Wait for approval_requested event
    let approvalId;
    for (let i = 0; i < 40; i++) {
      const reqEv = sseEvents.find((e) => e.type === 'approval_requested');
      if (reqEv) {
        approvalId = reqEv.approval.id;
        break;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(approvalId, 'expected approval_requested over SSE');

    const approveRes = await fetch(`${baseUrl}/agent-mesh/api/approvals/${approvalId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: 'selected', optionId: 'allow_once' }),
    });
    assert.equal(approveRes.status, 200);

    const sendDone = await sendPromise;
    assert.equal(sendDone.status, 200);

    // 5b. Switch live session permissionPolicy from ask_user -> auto_allow (full access)
    const badPolicyRes = await fetch(
      `${baseUrl}/agent-mesh/api/sessions/${permView.session.id}/permission-policy`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ permissionPolicy: 'invalid_policy' }),
      },
    );
    assert.equal(badPolicyRes.status, 400);

    const switchPolicyRes = await fetch(
      `${baseUrl}/agent-mesh/api/sessions/${permView.session.id}/permission-policy`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ permissionPolicy: 'auto_allow' }),
      },
    );
    assert.equal(switchPolicyRes.status, 200);
    const switchPolicyJson = await switchPolicyRes.json();
    assert.equal(switchPolicyJson.session.session.metadata.permissionPolicy, 'auto_allow');

    const autoSendRes = await fetch(
      `${baseUrl}/agent-mesh/api/sessions/${permView.session.id}/send`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: 'NEED_PERMISSION_WRITE' }),
      },
    );
    assert.equal(autoSendRes.status, 200);
    const turnJson = await sendDone.json();
    assert.equal(turnJson.text, 'permission:allow_once');

    // 6. Spawn worktree worker, write file, inspect diff, dry-run & real merge, then close
    const spawnWtRes = await fetch(`${baseUrl}/agent-mesh/api/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        adapterId: 'wt-worker',
        cwd: repo,
        workspaceMode: 'worktree',
        label: 'web-feat',
      }),
    });
    assert.equal(spawnWtRes.status, 201);
    const wtView = await spawnWtRes.json();

    const wtSend = await fetch(`${baseUrl}/agent-mesh/api/sessions/${wtView.session.id}/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'WRITE_FILE:panel.txt=from-web-panel' }),
    });
    assert.equal(wtSend.status, 200);

    const diffRes = await fetch(`${baseUrl}/agent-mesh/api/sessions/${wtView.session.id}/diff`);
    assert.equal(diffRes.status, 200);
    const diffJson = await diffRes.json();
    assert.ok(diffJson.untrackedFiles.includes('panel.txt'));

    const dryMerge = await fetch(`${baseUrl}/agent-mesh/api/sessions/${wtView.session.id}/merge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dryRun: true }),
    });
    assert.equal(dryMerge.status, 200);
    assert.equal((await dryMerge.json()).ok, true);

    // Omitting dryRun must be preflight-only (safe default), never a real merge.
    const implicitMerge = await fetch(`${baseUrl}/agent-mesh/api/sessions/${wtView.session.id}/merge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(implicitMerge.status, 200);
    const implicitMergeJson = await implicitMerge.json();
    assert.equal(implicitMergeJson.merged, false);
    assert.equal(implicitMergeJson.dryRun, true);

    const realMerge = await fetch(`${baseUrl}/agent-mesh/api/sessions/${wtView.session.id}/merge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        dryRun: false,
        autoCommitDirty: true,
        commitMessage: 'Merge from web panel',
      }),
    });
    assert.equal(realMerge.status, 200);
    assert.equal((await realMerge.json()).merged, true);

    const mergedContent = await fs.readFile(path.join(repo, 'panel.txt'), 'utf8');
    assert.equal(mergedContent.trim(), 'from-web-panel');

    await fetch(`${baseUrl}/agent-mesh/api/sessions/${wtView.session.id}/close`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ removeWorktree: true, deleteBranch: true, force: true }),
    });

    assert.ok(sseEvents.some((e) => e.type === 'session_merged'));
    assert.ok(sseEvents.some((e) => e.type === 'session_closed'));

    sseAbort.abort();
    await sseLoop;
  } finally {
    for (const fn of disposers) await fn();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(path.join(path.dirname(repo), '.agent-mesh-worktrees'), {
      recursive: true,
      force: true,
    }).catch(() => {});
    await fs.rm(repo, { recursive: true, force: true }).catch(() => {});
    await fs.rm(cfgDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('web-panel forwards attachment content blocks and rejects unsupported ones', async () => {
  const { server, ctx, disposers } = createFakeWebHost();
  const cfgDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-web-cfg-'));
  const configFile = path.join(cfgDir, 'config.json');

  const service = apply(ctx, {
    configFile,
    customSpecs: {
      'echo-worker': {
        id: 'echo-worker',
        title: 'Echo Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAcpServer],
      },
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const ask = (body) =>
    fetch(`${baseUrl}/agent-mesh/api/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  try {
    // A ~200 KB payload: the old 64 KB body cap rejected attachments with 413.
    const okRes = await ask({
      adapterId: 'echo-worker',
      prompt: 'REPORT_BLOCKS',
      content: [
        { type: 'image', data: 'A'.repeat(200 * 1024), mimeType: 'image/png' },
        { type: 'resource_link', uri: 'file:///tmp/a.txt', name: 'a.txt' },
      ],
    });
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.turn.text, 'blocks:text,image,resource_link');

    const badMime = await ask({
      adapterId: 'echo-worker',
      prompt: 'REPORT_BLOCKS',
      content: [{ type: 'image', data: 'AAAA', mimeType: 'application/pdf' }],
    });
    assert.equal(badMime.status, 400);
    assert.match((await badMime.json()).error, /mimeType/);

    const badType = await ask({
      adapterId: 'echo-worker',
      prompt: 'REPORT_BLOCKS',
      content: [{ type: 'video', data: 'AAAA' }],
    });
    assert.equal(badType.status, 400);
    assert.match((await badType.json()).error, /not supported/);

    const emptyPrompt = await ask({ adapterId: 'echo-worker', prompt: '   ' });
    assert.equal(emptyPrompt.status, 400);
    assert.match((await emptyPrompt.json()).error, /prompt/);
  } finally {
    for (const fn of disposers) await fn();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(cfgDir, { recursive: true, force: true }).catch(() => {});
  }
});
test('web-panel cancels the first turn of a conversation through its request key', async () => {
  const { server, ctx, disposers } = createFakeWebHost();
  const cfgDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-web-cfg-'));
  const configFile = path.join(cfgDir, 'config.json');

  const service = apply(ctx, {
    configFile,
    customSpecs: {
      'slow-worker': {
        id: 'slow-worker',
        title: 'Slow Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAcpServer],
      },
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const post = (target, body) =>
    fetch(`${baseUrl}${target}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const runningSessionId = async () => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const state = await (await fetch(`${baseUrl}/agent-mesh/api/state`)).json();
      const running = state.sessions.find((view) => view.session.status === 'running');
      if (running) return running.session.id;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return '';
  };
  const settleToIdle = async () => {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const state = await (await fetch(`${baseUrl}/agent-mesh/api/state`)).json();
      if (!state.sessions.some((view) => view.session.status === 'running')) return true;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return false;
  };

  try {
    // A conversation's first turn has no ACP session id in the panel yet, so the request key is
    // the only handle the stop button has. Without it the click was a silent no-op.
    const pendingAsk = post('/agent-mesh/api/ask', {
      adapterId: 'slow-worker',
      prompt: 'SLOW_CANCEL',
      requestKey: 'dsh-session:slow-worker',
    });
    const sessionId = await runningSessionId();
    assert.ok(sessionId, 'the slow turn must be running before it is cancelled');

    const cancelRes = await post('/agent-mesh/api/ask/cancel', {
      requestKey: 'dsh-session:slow-worker',
    });
    assert.equal(cancelRes.status, 200);
    assert.equal((await cancelRes.json()).cancelled, true);

    const askJson = await (await pendingAsk).json();
    assert.equal(askJson.turn.stopReason, 'cancelled');
    assert.equal(askJson.sessionId, sessionId);
    assert.match(askJson.turn.thoughts, /working/);

    const unknown = await post('/agent-mesh/api/ask/cancel', { requestKey: 'nobody' });
    assert.equal((await unknown.json()).cancelled, false);

    // A page that reloads mid-turn closes the request; the agent must not keep working unwatched.
    // The response headers arrive before the turn runs, so the abort surfaces while the body is
    // being read rather than as a rejected `fetch`.
    const abandoned = new AbortController();
    const abandonedAsk = await fetch(`${baseUrl}/agent-mesh/api/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        adapterId: 'slow-worker',
        prompt: 'SLOW_CANCEL',
        requestKey: 'dsh-session:reloaded',
      }),
      signal: abandoned.signal,
    });
    assert.ok(await runningSessionId(), 'the abandoned turn must be running first');
    abandoned.abort();
    await assert.rejects(() => abandonedAsk.text());
    assert.equal(await settleToIdle(), true, 'a closed ask must cancel its turn');
  } finally {
    for (const fn of disposers) await fn();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(cfgDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('web-panel keeps a long ask alive with heartbeats and reports late failures in the body', async () => {
  const { server, ctx, disposers } = createFakeWebHost();
  const cfgDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-web-cfg-'));
  const configFile = path.join(cfgDir, 'config.json');

  const service = apply(ctx, {
    configFile,
    customSpecs: {
      'slow-worker': {
        id: 'slow-worker',
        title: 'Slow Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAcpServer],
      },
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const post = (target, body) =>
    fetch(`${baseUrl}${target}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const runningSessionId = async () => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const state = await (await fetch(`${baseUrl}/agent-mesh/api/state`)).json();
      const running = state.sessions.find((view) => view.session.status === 'running');
      if (running) return running.session.id;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return '';
  };

  try {
    // A turn with nothing to say for minutes used to leave the response silent for its whole
    // duration; transports that time out idle connections dropped it, and the panel showed
    // 发送失败：连不上本地服务 for a turn that was still running. Headers now go out before the
    // turn starts, and a newline keeps the body alive while it runs.
    const askRes = await fetch(`${baseUrl}/agent-mesh/api/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        adapterId: 'slow-worker',
        prompt: 'SLOW_HOLD',
        requestKey: 'dsh-session:heartbeat',
      }),
    });
    assert.equal(askRes.status, 200);
    assert.equal(askRes.headers.get('content-type'), 'application/json; charset=utf-8');

    const reader = askRes.body.getReader();
    const decoder = new TextDecoder();
    let body = '';
    const firstChunk = await reader.read();
    assert.equal(firstChunk.done, false, 'the running turn must not leave the body silent');
    body += decoder.decode(firstChunk.value);
    assert.ok(body.includes('\n'), 'a heartbeat newline arrives while the turn is still running');
    assert.ok(await runningSessionId(), 'the turn is still running when the heartbeat arrives');

    const cancelled = await post('/agent-mesh/api/ask/cancel', { requestKey: 'dsh-session:heartbeat' });
    assert.equal((await cancelled.json()).cancelled, true);
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      body += decoder.decode(next.value);
    }
    // Leading whitespace is legal JSON, so a client that predates the heartbeat (an
    // already-loaded tab) still reads the same document.
    const payload = JSON.parse(body);
    assert.equal(payload.turn.stopReason, 'cancelled');

    // Once the headers are gone, a failure travels in the body: the fetch itself succeeded.
    const lateFailure = await post('/agent-mesh/api/ask', {
      adapterId: 'slow-worker',
      prompt: 'hello',
      sessionId: 'missing-session',
    });
    assert.equal(lateFailure.status, 200);
    assert.match((await lateFailure.json()).error, /not found/i);
  } finally {
    for (const fn of disposers) await fn();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(cfgDir, { recursive: true, force: true }).catch(() => {});
  }
});
test('rejects shell-syntax verifyCommands at swarm start with a clear 400', async () => {
  const { server, ctx, disposers } = createFakeWebHost();
  const service = apply(ctx, { configFile: null });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const post = (verifyCommands) =>
      fetch(`${baseUrl}/agent-mesh/api/swarms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          coordinatorSessionId: 'missing-session',
          goal: 'gate validation',
          verifyCommands,
        }),
      });

    const shellSyntax = await post(['echo hi; rm -rf /']);
    assert.equal(shellSyntax.status, 400);
    const shellBody = await shellSyntax.json();
    assert.match(shellBody.error, /把命令拆成 commands 数组的多条/);
    assert.match(shellBody.error, /不要用 shell 语法/);

    const empty = await post(['']);
    assert.equal(empty.status, 400);
    assert.match((await empty.json()).error, /空命令/);
  } finally {
    for (const fn of disposers) await fn();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
  }
});

test('web-panel emits ask_bound before live turn_event frames on first and reused asks', async () => {
  const { server, ctx, disposers } = createFakeWebHost();
  const cfgDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-web-cfg-'));
  const configFile = path.join(cfgDir, 'config.json');

  const service = apply(ctx, {
    configFile,
    customSpecs: {
      'perm-worker': {
        id: 'perm-worker',
        title: 'Fake Perm Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAcpServer],
      },
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const sseAbort = new AbortController();
  const sseEvents = [];
  let sseLoop;

  try {
    const sseRes = await fetch(`${baseUrl}/agent-mesh/api/events?lite=1`, {
      signal: sseAbort.signal,
    });
    assert.equal(sseRes.status, 200);
    const sseReader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = '';

    sseLoop = (async () => {
      try {
        while (true) {
          const { value, done } = await sseReader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const frames = sseBuffer.split('\n\n');
          sseBuffer = frames.pop() ?? '';
          for (const frame of frames) {
            for (const line of frame.split('\n')) {
              if (line.startsWith('data: ')) {
                sseEvents.push(JSON.parse(line.slice(6)));
              }
            }
          }
        }
      } catch {
        // Closed via sseAbort
      }
    })();

    // Wait for initial snapshot so SSE is subscribed before the first ask.
    for (let i = 0; i < 40; i++) {
      if (sseEvents.some((e) => e.type === 'snapshot')) break;
      await new Promise((r) => setTimeout(r, 25));
    }

    // 1. First unbound ask (SLOW_CANCEL, no sessionId): ask_bound + thought_delta must arrive while /ask is still in flight.
    const firstAskRes = await fetch(`${baseUrl}/agent-mesh/api/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        adapterId: 'perm-worker',
        prompt: 'SLOW_CANCEL',
        requestKey: 'dsh-first:perm-worker',
      }),
    });
    assert.equal(firstAskRes.status, 200);
    const firstBodyPromise = firstAskRes.json();

    let firstBoundIdx = -1;
    let firstThoughtIdx = -1;
    for (let i = 0; i < 80; i++) {
      firstBoundIdx = sseEvents.findIndex(
        (e) => e.type === 'ask_bound' && e.requestKey === 'dsh-first:perm-worker',
      );
      if (firstBoundIdx >= 0) {
        const sid = sseEvents[firstBoundIdx].sessionId;
        firstThoughtIdx = sseEvents.findIndex(
          (e, idx) =>
            idx > firstBoundIdx &&
            e.type === 'turn_event' &&
            e.sessionId === sid &&
            e.event?.type === 'thought_delta',
        );
        if (firstThoughtIdx > firstBoundIdx) break;
      }
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.notEqual(firstBoundIdx, -1, 'ask_bound must be emitted before SLOW_CANCEL completes');
    assert.ok(
      firstThoughtIdx > firstBoundIdx,
      'live thought_delta must follow ask_bound while /ask is still running',
    );
    const firstBound = sseEvents[firstBoundIdx];
    assert.equal(firstBound.reused, false);
    assert.ok(firstBound.sessionId);
    assert.equal(firstBound.view?.session?.id, firstBound.sessionId);

    const cancelRes = await fetch(`${baseUrl}/agent-mesh/api/ask/cancel`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestKey: 'dsh-first:perm-worker' }),
    });
    assert.equal((await cancelRes.json()).cancelled, true);
    const firstJson = await firstBodyPromise;
    assert.equal(firstJson.turn.stopReason, 'cancelled');

    // 2. Second ask on a new requestKey with no sessionId reuses the idle session and emits ask_bound(reused=true) first.
    const mark = sseEvents.length;
    const secondAskRes = await fetch(`${baseUrl}/agent-mesh/api/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        adapterId: 'perm-worker',
        prompt: 'hello-reused-ask',
        requestKey: 'dsh-second:perm-worker',
      }),
    });
    assert.equal(secondAskRes.status, 200);
    const secondJson = await secondAskRes.json();
    assert.equal(secondJson.reused, true);
    assert.equal(secondJson.sessionId, firstBound.sessionId);

    for (let i = 0; i < 40; i++) {
      const tail = sseEvents.slice(mark);
      if (
        tail.some(
          (e) =>
            e.type === 'turn_event' &&
            e.sessionId === firstBound.sessionId &&
            e.event?.type === 'text_delta',
        )
      ) {
        break;
      }
      await new Promise((r) => setTimeout(r, 25));
    }

    const tail = sseEvents.slice(mark);
    const secondBoundIdx = tail.findIndex(
      (e) => e.type === 'ask_bound' && e.requestKey === 'dsh-second:perm-worker',
    );
    assert.notEqual(secondBoundIdx, -1, 'reused ask must also emit ask_bound');
    assert.equal(tail[secondBoundIdx].reused, true);
    assert.equal(tail[secondBoundIdx].sessionId, firstBound.sessionId);

    const firstTurnEventAfterMark = tail.findIndex(
      (e) => e.type === 'turn_event' && e.sessionId === firstBound.sessionId,
    );
    assert.ok(
      firstTurnEventAfterMark > secondBoundIdx,
      'ask_bound for reused session must arrive strictly before its turn_event frames',
    );
    for (const kind of ['thought_delta', 'tool_call', 'tool_update', 'text_delta']) {
      assert.ok(
        tail.some(
          (e, idx) =>
            idx > secondBoundIdx &&
            e.type === 'turn_event' &&
            e.sessionId === firstBound.sessionId &&
            e.event?.type === kind,
        ),
        `expected ${kind} after ask_bound`,
      );
    }
  } finally {
    sseAbort.abort();
    await sseLoop?.catch(() => {});
    for (const fn of disposers) await fn();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(cfgDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('worker session model and permission routes sync to swarm member and enforce permissionCeiling', async () => {
  const { server, ctx, disposers } = createFakeWebHost();
  const cfgDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-web-cfg-'));
  const configFile = path.join(cfgDir, 'config.json');
  const repo = await createTempRepo();

  const service = apply(ctx, {
    configFile,
    customSpecs: {
      'sync-worker': {
        id: 'sync-worker',
        title: 'Sync Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAcpServer],
      },
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const post = (target, body) =>
    fetch(`${baseUrl}${target}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  try {
    // 1. workspace_full swarm: model & permission changes sync back onto the swarm member record
    const startRes = await post('/agent-mesh/api/swarms', {
      coordinatorAdapterId: 'sync-worker',
      cwd: repo,
      goal: 'sync model and permission',
      autonomyMode: 'autonomous',
      permissionCeiling: 'workspace_full',
      allowedAdapters: ['sync-worker'],
    });
    assert.equal(startRes.status, 201);
    const started = await startRes.json();
    const swarmId = started.swarm.id;
    const metricsUrl = `${baseUrl}/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/metrics`;
    const metricsRes = await fetch(metricsUrl);
    assert.equal(metricsRes.status, 200);
    const metrics = await metricsRes.json();
    assert.equal(metrics.swarmId, swarmId);
    assert.equal(metrics.reviews.assigned, 0);
    assert.equal(metrics.runtime.totals.reportedUsage, null);
    assert.doesNotMatch(JSON.stringify(metrics), /sync model and permission/);

    const spawnRes = await post(`/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members`, {
      adapterId: 'sync-worker',
      name: 'worker-sync',
      brief: 'check runtime sync',
      workspaceMode: 'inherit',
      permission: 'workspace_full',
    });
    assert.equal(spawnRes.status, 201);

    let workerSessionId = '';
    for (let i = 0; i < 60; i += 1) {
      const detail = await (await fetch(`${baseUrl}/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}`)).json();
      const member = detail.members.find((m) => m.name === 'worker-sync');
      if (member?.sessionId) {
        workerSessionId = member.sessionId;
        break;
      }
      await new Promise((r) => setTimeout(r, 30));
    }
    assert.ok(workerSessionId, 'worker session should be created');

    const modelRes = await post(`/agent-mesh/api/sessions/${encodeURIComponent(workerSessionId)}/model`, {
      modelId: 'fake-model-pro',
    });
    assert.equal(modelRes.status, 200);

    const policyRes = await post(
      `/agent-mesh/api/sessions/${encodeURIComponent(workerSessionId)}/permission-policy`,
      { permissionPolicy: 'read_only' },
    );
    assert.equal(policyRes.status, 200);

    const detailAfter = await (await fetch(`${baseUrl}/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}`)).json();
    const syncedMember = detailAfter.members.find((m) => m.name === 'worker-sync');
    assert.equal(syncedMember.model, 'fake-model-pro');
    assert.equal(syncedMember.permission, 'read_only');

    await post(`/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/shutdown`, {});
    assert.equal((await fetch(metricsUrl)).status, 404);

    // 2. read_only swarm: widening permission beyond read_only is rejected with 403 SCOPE_DENIED
    const roStartRes = await post('/agent-mesh/api/swarms', {
      coordinatorAdapterId: 'sync-worker',
      cwd: repo,
      goal: 'enforce read-only ceiling',
      autonomyMode: 'autonomous',
      permissionCeiling: 'read_only',
      allowedAdapters: ['sync-worker'],
    });
    assert.equal(roStartRes.status, 201);
    const roSwarm = await roStartRes.json();

    const roSpawnRes = await post(`/agent-mesh/api/swarms/${encodeURIComponent(roSwarm.swarm.id)}/members`, {
      adapterId: 'sync-worker',
      name: 'worker-ro',
      brief: 'stay read-only',
      workspaceMode: 'inherit',
      permission: 'read_only',
    });
    assert.equal(roSpawnRes.status, 201);

    let roSessionId = '';
    for (let i = 0; i < 60; i += 1) {
      const detail = await (
        await fetch(`${baseUrl}/agent-mesh/api/swarms/${encodeURIComponent(roSwarm.swarm.id)}`)
      ).json();
      const member = detail.members.find((m) => m.name === 'worker-ro');
      if (member?.sessionId) {
        roSessionId = member.sessionId;
        break;
      }
      await new Promise((r) => setTimeout(r, 30));
    }
    assert.ok(roSessionId, 'read-only worker session should be created');

    for (const widened of ['auto_allow', 'ask_user']) {
      const deniedRes = await post(
        `/agent-mesh/api/sessions/${encodeURIComponent(roSessionId)}/permission-policy`,
        { permissionPolicy: widened },
      );
      assert.equal(deniedRes.status, 403);
      const deniedBody = await deniedRes.json();
      assert.equal(deniedBody.code, 'SCOPE_DENIED');
    }
    const sessionCheck = await (
      await fetch(`${baseUrl}/agent-mesh/api/sessions/${encodeURIComponent(roSessionId)}`)
    ).json();
    assert.equal(sessionCheck.session.metadata.permissionPolicy, 'read_only');

    await post(`/agent-mesh/api/swarms/${encodeURIComponent(roSwarm.swarm.id)}/shutdown`, {});
  } finally {
    for (const fn of disposers) await fn();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(cfgDir, { recursive: true, force: true }).catch(() => {});
    await fs.rm(repo, { recursive: true, force: true }).catch(() => {});
  }
});

test('re-detect drops the discovery cache and answers with the adapter list behind the same request guard', async () => {
  const { server, ctx, disposers } = createFakeWebHost();
  const service = apply(ctx, { configFile: null });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const res = await fetch(`${baseUrl}/agent-mesh/api/adapters/rediscover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.adapters));
    const ids = body.adapters.map((adapter) => adapter.id);
    const state = await (await fetch(`${baseUrl}/agent-mesh/api/state?lite=1`)).json();
    assert.deepEqual(ids, state.adapters.map((adapter) => adapter.id));

    // A state change: a forged form post or a cross-site page never reaches discovery.
    const forged = await fetch(`${baseUrl}/agent-mesh/api/adapters/rediscover`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
    });
    assert.equal(forged.status, 415);
  } finally {
    for (const fn of disposers) await fn();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
  }
});
