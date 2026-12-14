import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { apply } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeAcpServer = path.resolve(here, '..', '..', 'acp-core', 'tests', 'fixtures', 'fake-acp-server.mjs');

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
  const ctx = {
    webServer: {
      register(route) {
        const table = route.kind === 'exact' ? exact : prefixes;
        table.set(route.path, route);
        return () => table.delete(route.path);
      },
    },
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
    inject(deps, cb) {
      if (deps.includes('webServer')) cb({ webServer: ctx.webServer, on: ctx.on });
      return () => {};
    },
  };
  return { server, ctx, disposers };
}

async function createRouteFixture(env = {}) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-routes-home-'));
  const project = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-routes-proj-'));
  const saved = {};
  for (const key of ['HOME', 'USERPROFILE', 'DSH_HOME']) saved[key] = process.env[key];
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.DSH_HOME = path.join(home, '.dsh');

  const { server, ctx, disposers } = createFakeWebHost();
  const service = apply(ctx, {
    configFile: null,
    customSpecs: {
      'fake-controls': {
        id: 'fake-controls',
        title: 'Fake Controls Agent',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAcpServer],
        env,
      },
    },
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    baseUrl,
    project,
    service,
    async close() {
      for (const dispose of disposers) await dispose();
      await service.dispose();
      await new Promise((resolve) => server.close(resolve));
      for (const key of Object.keys(saved)) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
      await fs.rm(home, { recursive: true, force: true });
      await fs.rm(project, { recursive: true, force: true });
    },
  };
}

test('POST /sessions/:id/steer, /rewind, and /fork work end-to-end and fail closed when unsupported', async () => {
  const fixture = await createRouteFixture({
    FAKE_ACP_ENABLE_STEERING: '1',
    FAKE_ACP_ENABLE_FORK: '1',
    FAKE_ACP_ENABLE_CURSORS: '1',
  });
  try {
    const view = await fixture.service.spawnSession({
      adapterId: 'fake-controls',
      cwd: fixture.project,
      permissionPolicy: 'deny_all',
    });
    const sid = view.session.id;

    // 1. Steer while idle with promptRequired returns 200 promptRequired
    const idleSteer = await fetch(`${fixture.baseUrl}/agent-mesh/api/sessions/${sid}/steer`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'ping', idleBehavior: 'promptRequired' }),
    });
    assert.equal(idleSteer.status, 200);
    assert.equal((await idleSteer.json()).outcome, 'promptRequired');

    // 2. Run two turns so cursors accumulate, then rewind to the second cursor
    await fixture.service.send(sid, 'first');
    await fixture.service.send(sid, 'second');

    const rewindRes = await fetch(`${fixture.baseUrl}/agent-mesh/api/sessions/${sid}/rewind`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cursorId: 'before-msg-2' }),
    });
    assert.equal(rewindRes.status, 200);
    const rewindBody = await rewindRes.json();
    assert.equal(rewindBody.ok, true);
    assert.notEqual(rewindBody.session.session.acpSessionId, view.session.acpSessionId);

    // 3. Fork creates a separate managed session via loadSession
    const forkRes = await fetch(`${fixture.baseUrl}/agent-mesh/api/sessions/${sid}/fork`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(forkRes.status, 201);
    const forkBody = await forkRes.json();
    assert.equal(forkBody.ok, true);
    assert.notEqual(forkBody.session.session.id, sid);
  } finally {
    await fixture.close();
  }
});

test('POST /sessions/:id/steer and /fork return 409 when adapter does not advertise support', async () => {
  const fixture = await createRouteFixture({});
  try {
    const view = await fixture.service.spawnSession({
      adapterId: 'fake-controls',
      cwd: fixture.project,
      permissionPolicy: 'deny_all',
    });
    const sid = view.session.id;
    const steerRes = await fetch(`${fixture.baseUrl}/agent-mesh/api/sessions/${sid}/steer`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'ping' }),
    });
    assert.equal(steerRes.status, 409);

    const forkRes = await fetch(`${fixture.baseUrl}/agent-mesh/api/sessions/${sid}/fork`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(forkRes.status, 409);
  } finally {
    await fixture.close();
  }
});
