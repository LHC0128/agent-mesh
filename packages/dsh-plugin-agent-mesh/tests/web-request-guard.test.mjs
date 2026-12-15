import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { apply } from '../dist/index.js';

function createFakeWebHost(peer, get) {
  const prefixes = new Map();
  const disposers = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    for (const [prefix, route] of prefixes) {
      if (url.pathname.startsWith(prefix)) {
        assert.equal(route.auth, 'required');
        await route.handler(req, res, peer);
        return;
      }
    }
    res.writeHead(404).end('not found');
  });
  const webServer = {
    register(route) {
      // Only the API prefix matters here; static assets are covered by web-panel.test.mjs.
      if (route.kind === 'prefix') prefixes.set(route.path, route);
      return () => prefixes.delete(route.path);
    },
  };
  const ctx = {
    webServer,
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
    inject(deps, cb) {
      if (deps.includes('webServer')) cb({ webServer, on: ctx.on, get });
      return () => {};
    },
  };
  return { server, ctx, disposers };
}

/** Raw request so the test controls every header (fetch would refuse to forge Origin/Sec-*). */
function request(port, method, pathname, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path: pathname, headers },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text.trim() ? JSON.parse(text) : null;
          } catch (error) {
            reject(new Error(`non-JSON body (${error.message}): ${text}`));
            return;
          }
          resolve({ status: res.statusCode, headers: res.headers, json });
        });
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

async function withPanel(run, { peer, trustedHosts, get } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-guard-'));
  const { server, ctx, disposers } = createFakeWebHost(peer, get);
  const service = apply(ctx, { trustedHosts, configFile: null, swarmDir: path.join(root, 'swarms') });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    await run({ port, service });
  } finally {
    for (const dispose of disposers) await dispose();
    await service.dispose();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(root, { recursive: true, force: true });
  }
}

test('native questions require an admitted owner, matching binding and exact live DSH agent', async () => {
  const controller = new AbortController();
  const peer = { signal: controller.signal, principal: { kind: 'reader' } };
  const live = { id: 'host' };
  let current;
  const asked = [];
  const services = {
    agents: { get: (id) => id === live.id ? current : undefined },
    userQuestions: { ask: async (request) => {
      asked.push(request);
      return { answers: [{ id: 'q', selected: [], custom: 'reply' }] };
    } },
  };
  await withPanel(async ({ port, service }) => {
    await service.upsertBinding('host', { adapterId: 'external', cwd: process.cwd() });
    service.getSession = (id) => ({ session: { id, adapterId: 'external' } });
    const turn = async (opts) => opts.askUser
      ? await opts.askUser([{ id: 'q', question: 'Which?' }], new AbortController().signal) : [];
    service.quickAsk = async (opts) => ({ turn: await turn(opts) });
    service.send = async (id, prompt, opts) => ({ turn: await turn(opts) });
    const post = async (path, extra = {}) => {
      const { status, json } = await request(port, 'POST', `/agent-mesh/api/${path}`, {
        headers: { 'content-type': 'application/json', 'x-owner': 'true' },
        body: JSON.stringify({ adapterId: 'external', prompt: 'hello', dshSessionId: 'host', ...extra }),
      });
      assert.equal(status, 200);
      return json.turn;
    };
    current = live;
    assert.deepEqual(await post('ask', { principal: { kind: 'owner' } }), []);
    peer.principal.kind = 'owner';
    current = undefined;
    assert.deepEqual(await post('ask'), []);
    current = { id: 'other' };
    assert.deepEqual(await post('ask'), []);
    current = live;
    assert.deepEqual(await post('ask', { adapterId: 'another' }), []);
    assert.deepEqual(await post('ask', { dshSessionId: undefined, requestKey: 'host:external' }), []);
    assert.deepEqual(await post('ask'), [{ id: 'q', selected: [], custom: 'reply' }]);
    await service.upsertBinding('host', { adapterId: 'external', acpSessionId: 'mesh' });
    assert.deepEqual(await post('sessions/wrong/send'), []);
    assert.deepEqual(await post('sessions/mesh/send'), [{ id: 'q', selected: [], custom: 'reply' }]);
    assert.equal(asked.length, 2);
    controller.abort();
    for (const entry of asked) {
      assert.equal(entry.agent, live);
      assert.equal(entry.signal.aborted, true);
    }
  }, { peer, get: (key) => services[key] });
});

test('remote hosts follow DSH admission unless pinned; headers never grant access', async () => {
  const peer = new AbortController();
  const headers = { host: 'mesh.example:8443', origin: 'https://mesh.example:8443' };
  const state = (port, extra) => request(port, 'GET', '/agent-mesh/api/state?lite=1', { headers: { ...headers, ...extra } });
  await withPanel(async ({ port }) => {
    assert.equal((await state(port, { 'x-forwarded-host': 'localhost', 'sec-fetch-site': 'same-origin' })).status, 403);
  });
  await withPanel(async ({ port }) => {
    assert.equal((await state(port)).status, 403);
  }, { peer, trustedHosts: [] });
  await withPanel(async ({ port }) => {
    assert.equal((await state(port)).status, 200);
  }, { trustedHosts: ['mesh.example'] });
  await withPanel(async ({ port }) => {
    assert.equal((await state(port)).status, 200);
    assert.equal((await state(port, { origin: 'https://other.example' })).status, 403);
    assert.equal((await state(port, { 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await request(port, 'POST', '/agent-mesh/api/config', { headers })).status, 415);
    await new Promise((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port, path: '/agent-mesh/api/events?lite=1', headers }, (res) => {
        assert.equal(res.statusCode, 200);
        assert.equal(res.headers['x-accel-buffering'], 'no');
        res.once('data', () => peer.abort());
        res.on('end', resolve).on('error', reject);
      });
      req.on('error', reject).setTimeout(3000, () => req.destroy(new Error('stream did not close')));
    });
    assert.equal((await state(port)).status, 401);
  }, { peer });
});

const JSON_TYPE = { 'content-type': 'application/json' };
const configBody = (cwd) => JSON.stringify({ defaultCwd: cwd });

test('state-changing API requests a foreign page could forge are rejected before any route runs', async () => {
  await withPanel(async ({ port, service }) => {
    const before = service.getSettings().defaultCwd;
    const host = `127.0.0.1:${port}`;

    const crossOrigin = await request(port, 'POST', '/agent-mesh/api/config', {
      headers: { ...JSON_TYPE, origin: 'https://evil.example' },
      body: configBody('/cross-origin'),
    });
    assert.equal(crossOrigin.status, 403);
    assert.match(crossOrigin.json.error, /Origin does not match Host/);

    // Same host name, other port: a different local app is a different origin.
    const otherPort = await request(port, 'POST', '/agent-mesh/api/config', {
      headers: { ...JSON_TYPE, origin: `http://127.0.0.1:${port + 1}` },
      body: configBody('/other-port'),
    });
    assert.equal(otherPort.status, 403);

    const nullOrigin = await request(port, 'POST', '/agent-mesh/api/config', {
      headers: { ...JSON_TYPE, origin: 'null' },
      body: configBody('/null-origin'),
    });
    assert.equal(nullOrigin.status, 403, 'a sandboxed frame or file:// page is never this host');

    // The CORS "simple request" shape: text/plain needs no preflight, so it must never act.
    const textPlain = await request(port, 'POST', '/agent-mesh/api/ask', {
      headers: { 'content-type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ adapterId: 'claude', prompt: 'hi' }),
    });
    assert.equal(textPlain.status, 415);

    const formPost = await request(port, 'POST', '/agent-mesh/api/sessions', {
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: `http://${host}` },
      body: 'adapterId=claude&cwd=.',
    });
    assert.equal(formPost.status, 415, 'same origin still needs JSON to change state');

    const noBodyType = await request(port, 'DELETE', '/agent-mesh/api/bindings/x');
    assert.equal(noBodyType.status, 415, 'every state-changing method needs JSON, body or not');

    const fetchSite = await request(port, 'POST', '/agent-mesh/api/config', {
      headers: { ...JSON_TYPE, 'sec-fetch-site': 'cross-site' },
      body: configBody('/sec-fetch'),
    });
    assert.equal(fetchSite.status, 403);

    const fetchSiteGet = await request(port, 'GET', '/agent-mesh/api/state', {
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    assert.equal(fetchSiteGet.status, 403, 'a cross-site page gets nothing, reads included');

    assert.equal(service.getSettings().defaultCwd, before, 'no rejected request reached the route');
  });
});

test('same-origin JSON and non-browser JSON requests pass; GET and SSE stay open', async () => {
  await withPanel(async ({ port, service }) => {
    const host = `127.0.0.1:${port}`;
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-guard-cwd-'));
    try {
      const sameOrigin = await request(port, 'POST', '/agent-mesh/api/config', {
        headers: {
          'content-type': 'application/json; charset=utf-8',
          origin: `http://${host}`,
          'sec-fetch-site': 'same-origin',
        },
        body: configBody(cwd),
      });
      assert.equal(sameOrigin.status, 200);
      assert.equal(service.getSettings().defaultCwd, cwd);

      const noOrigin = await request(port, 'POST', '/agent-mesh/api/ask/cancel', {
        headers: JSON_TYPE,
        body: JSON.stringify({ requestKey: 'none' }),
      });
      assert.equal(noOrigin.status, 200);
      assert.deepEqual(noOrigin.json, { ok: true, cancelled: false });

      const plainGet = await request(port, 'GET', '/agent-mesh/api/config');
      assert.equal(plainGet.status, 200, 'reads need no content type');

      const sse = await new Promise((resolve, reject) => {
        const req = http.get(
          { host: '127.0.0.1', port, path: '/agent-mesh/api/events?lite=1', headers: { 'sec-fetch-site': 'same-origin' } },
          (res) => {
            res.once('data', (chunk) => {
              resolve({ status: res.statusCode, type: res.headers['content-type'], first: chunk.toString('utf8') });
              req.destroy();
            });
          },
        );
        req.on('error', reject);
      });
      assert.equal(sse.status, 200);
      assert.match(sse.type, /text\/event-stream/);
      assert.match(sse.first, /connected/);
    } finally {
      await fs.rm(cwd, { recursive: true, force: true });
    }
  });
});

test('the route table answers 404 for unknown paths, 405 with Allow for a wrong method, typed errors by type', async () => {
  await withPanel(async ({ port }) => {
    const unknown = await request(port, 'GET', '/agent-mesh/api/nope');
    assert.equal(unknown.status, 404);
    assert.match(unknown.json.error, /Unknown Agent Mesh endpoint: GET \/agent-mesh\/api\/nope/);

    const wrongMethod = await request(port, 'GET', '/agent-mesh/api/ask');
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.headers.allow, 'POST');

    const both = await request(port, 'PUT', '/agent-mesh/api/config', { headers: JSON_TYPE, body: '{}' });
    assert.equal(both.status, 405);
    assert.deepEqual(both.headers.allow.split(', ').sort(), ['GET', 'POST']);

    const swarmWrongMethod = await request(port, 'GET', '/agent-mesh/api/swarms/swarm_x/shutdown');
    assert.equal(swarmWrongMethod.status, 405);
    assert.equal(swarmWrongMethod.headers.allow, 'POST');

    // NotFoundError (service) -> 404 without reading the message.
    const missingSession = await request(port, 'POST', '/agent-mesh/api/sessions/ghost/merge', {
      headers: JSON_TYPE,
      body: '{}',
    });
    assert.equal(missingSession.status, 404);
    assert.match(missingSession.json.error, /Managed session not found: ghost/);

    const missingAdapter = await request(port, 'POST', '/agent-mesh/api/sessions', {
      headers: JSON_TYPE,
      body: JSON.stringify({ adapterId: 'no-such-adapter', cwd: os.tmpdir() }),
    });
    assert.equal(missingAdapter.status, 404);
    assert.match(missingAdapter.json.error, /not available on this machine/);

    // A malformed `%` escape in a path segment is the client's mistake, not a 500.
    const malformed = await request(port, 'GET', '/agent-mesh/api/sessions/%E0%A4%A');
    assert.equal(malformed.status, 400);

    const missingField = await request(port, 'POST', '/agent-mesh/api/sessions', {
      headers: JSON_TYPE,
      body: JSON.stringify({ cwd: os.tmpdir() }),
    });
    assert.equal(missingField.status, 400);

    // SwarmError carries its code; an unknown swarm id is a 404 (legacy message fallback).
    const unknownSwarm = await request(port, 'POST', '/agent-mesh/api/swarms/swarm_missing/shutdown', {
      headers: JSON_TYPE,
      body: '{}',
    });
    assert.equal(unknownSwarm.status, 404);
  });
});
