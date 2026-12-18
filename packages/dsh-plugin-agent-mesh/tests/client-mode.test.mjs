import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { apply, readOwnerLock } from '../dist/index.js';
import { startMeshHost } from '../dist/mesh-host.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeSwarmAgent = path.join(here, 'fixtures', 'fake-swarm-agent.mjs');

async function waitFor(predicate, label, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/** A DSH-shaped context whose web routes are served by a real loopback server (DSH admits as owner). */
async function createDshFront() {
  const routes = [];
  const tools = new Map();
  const commands = new Map();
  const sections = [];
  const providers = [];
  const disposers = [];
  const owner = new AbortController();
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    const route = routes
      .filter((r) => (r.kind === 'exact' ? r.path === pathname : pathname === r.path || pathname.startsWith(`${r.path}/`)))
      .sort((a, b) => b.path.length - a.path.length)[0];
    if (!route) {
      res.writeHead(404).end();
      return;
    }
    const peer = route.auth === 'required' ? { principal: { kind: 'owner' }, signal: owner.signal } : undefined;
    Promise.resolve(route.handler(req, res, peer)).catch((error) => {
      res.writeHead(500).end(String(error));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const remove = (list, item) => () => list.splice(list.indexOf(item), 1);
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    tools,
    commands,
    sections,
    providers,
    ctx: {
      on: (event, listener) => {
        if (event === 'dispose') disposers.push(listener);
        return () => undefined;
      },
      webServer: { register: (route) => (routes.push(route), remove(routes, route)) },
      tools: { register: (def) => (tools.set(def.name, def), () => tools.delete(def.name)) },
      commands: { register: (def) => (commands.set(def.name, def), () => commands.delete(def.name)) },
      systemPrompt: { section: (def) => (sections.push(def), remove(sections, def)) },
      subagents: { registerProvider: (provider) => (providers.push(provider), remove(providers, provider)) },
    },
    async dispose() {
      for (const listener of disposers.splice(0)) await listener();
      owner.abort();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

test('with agent-mesh-host owning the state, DSH runs its panel and integrations against the host', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-client-'));
  const configFile = path.join(root, 'config.json');
  const project = path.join(root, 'project');
  await fs.mkdir(project);
  const host = await startMeshHost({
    configFile,
    serviceConfig: {
      customSpecs: {
        worker: { id: 'worker', title: 'Fake Worker', tier: 'native-acp', command: process.execPath, args: [fakeSwarmAgent] },
      },
    },
  });
  const front = await createDshFront();
  try {
    assert.equal(apply(front.ctx, { configFile }), undefined, 'no local service in client mode');
    assert.equal(readOwnerLock(host.lockFile).kind, 'daemon', 'the host keeps the lock');

    // Integrations register once the host snapshot arrives.
    await waitFor(() => front.tools.has('agent_list') && front.commands.has('swarm'), 'DSH integrations');
    assert.ok(front.providers.some((provider) => provider.name === 'acp:worker'));
    assert.match(front.sections[0].text(), /worker/);

    const listed = await front.tools.get('agent_list').execute({}, {});
    assert.ok(listed.adapters.some((adapter) => adapter.id === 'worker'));
    assert.deepEqual(listed.sessions, []);

    const spawned = await front.tools.get('agent_spawn').execute(
      { adapter_id: 'worker', cwd: project, workspace_mode: 'inherit', permission_policy: 'deny_all' },
      {},
    );
    const sessionId = spawned.session.id;
    assert.ok(host.service.getSession(sessionId), 'the session lives in the host');
    const turn = await front.tools.get('agent_send').execute({ session_id: sessionId, prompt: 'ping-over-rpc' }, {});
    assert.match(turn.text, /ping-over-rpc/);
    await front.tools.get('agent_close').execute({ session_id: sessionId }, {});

    const help = await front.commands.get('swarm').handler({ rawInput: 'help' });
    assert.equal(help.kind, 'success');

    // Panel: assets and API answered by the host through DSH's origin and admission.
    const page = await fetch(`${front.base}/agent-mesh/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<html/i);
    const state = await fetch(`${front.base}/agent-mesh/api/state`);
    assert.equal(state.status, 200);
    assert.ok(Array.isArray((await state.json()).sessions));

    const events = new AbortController();
    const stream = await fetch(`${front.base}/agent-mesh/api/events`, { signal: events.signal });
    assert.equal(stream.status, 200);
    assert.match(stream.headers.get('content-type'), /text\/event-stream/);
    const reader = stream.body.getReader();
    const first = await reader.read();
    assert.ok(first.value && first.value.length > 0, 'SSE frames stream through the proxy');
    events.abort();
  } finally {
    await front.dispose();
    await host.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('when the host is gone, client-mode calls fail fast with a clear message', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-client-gone-'));
  const configFile = path.join(root, 'config.json');
  const host = await startMeshHost({ configFile });
  const front = await createDshFront();
  try {
    apply(front.ctx, { configFile });
    await waitFor(() => front.tools.has('agent_list'), 'DSH integrations');
    await host.stop();
    await assert.rejects(front.tools.get('agent_list').execute({}, {}).then(() => front.tools.get('agent_spawn').execute(
      { adapter_id: 'x', cwd: root, workspace_mode: 'inherit' }, {})), /not running/);
    const api = await fetch(`${front.base}/agent-mesh/api/state`);
    assert.equal(api.status, 502);
    assert.match((await api.json()).error, /not running/);
  } finally {
    await front.dispose();
    await fs.rm(root, { recursive: true, force: true });
  }
});
