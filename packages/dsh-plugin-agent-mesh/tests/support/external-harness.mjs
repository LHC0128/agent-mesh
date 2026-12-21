import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AgentMeshService, SwarmService } from '../../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeSwarmAgent = path.join(here, '..', 'fixtures', 'fake-swarm-agent.mjs');

/** Everything the fake agents recorded, oldest first. */
export async function readLog(logDir) {
  const records = [];
  for (const entry of await fs.readdir(logDir).catch(() => [])) {
    const text = await fs.readFile(path.join(logDir, entry), 'utf8');
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        records.push(JSON.parse(line));
      } catch {
        // A child may be mid-write; the next read sees the full line.
      }
    }
  }
  return records.sort((a, b) => a.at - b.at);
}

/**
 * One Agent Mesh host with external callers enabled and fake agents only. `root` + `keep` let a
 * test dispose a host and start the next one on the same state, like a restart of dsh web. `specs`
 * adds fake agents next to `worker`.
 */
export async function createHarness({ root: existingRoot, now, verifyWaitMs, specs = {} } = {}) {
  const root = existingRoot ?? await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-external-'));
  const project = path.join(root, '项目 dir');
  const logDir = path.join(root, 'log');
  const swarmDir = path.join(root, 'swarms');
  await fs.mkdir(project, { recursive: true });
  await fs.mkdir(logDir, { recursive: true });
  process.env.FAKE_SWARM_LOG_DIR = logDir;
  const service = new AgentMeshService({
    configFile: path.join(root, 'config.json'),
    customSpecs: {
      worker: {
        id: 'worker',
        title: 'Fake Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeSwarmAgent],
      },
      ...specs,
    },
  });
  const swarm = new SwarmService(service, {
    swarmDir, ...(now ? { now } : {}), ...(verifyWaitMs === undefined ? {} : { verifyWaitMs }),
  });
  service.addSessionMcpProvider(swarm);
  const discoveryFile = await swarm.enableExternalCallers(path.join(root, 'external-gateway.json'));
  return {
    root,
    project,
    logDir,
    swarmDir,
    service,
    swarm,
    discoveryFile,
    client: async (overrides) =>
      externalClient(JSON.parse(await fs.readFile(discoveryFile, 'utf8')), project, overrides),
    async dispose({ keep = false } = {}) {
      await swarm.dispose();
      await service.dispose();
      delete process.env.FAKE_SWARM_LOG_DIR;
      if (!keep) await fs.rm(root, { recursive: true, force: true });
    },
  };
}

/** Speaks to the gateway exactly like the stdio bridge does. */
export function externalClient(discovery, project, overrides = {}) {
  const callerId = 'callerId' in overrides ? overrides.callerId : randomUUID();
  let id = 0;
  const post = (body, token = discovery.token) =>
    fetch(discovery.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        ...(callerId ? { 'x-agent-mesh-caller': callerId } : {}),
        'x-agent-mesh-cwd': encodeURIComponent(overrides.cwd ?? project),
        'x-agent-mesh-client': 'test-cli',
        ...(overrides.pid ? { 'x-agent-mesh-pid': String(overrides.pid) } : {}),
      },
      body: JSON.stringify(body),
    });
  return {
    callerId,
    post,
    /** What the bridge sends when its client closes stdin. */
    close: () => post({ jsonrpc: '2.0', method: 'notifications/agent_mesh/caller_closed', params: {} }),
    async call(name, args = {}) {
      const res = await post({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } });
      assert.equal(res.status, 200);
      const result = (await res.json()).result;
      const text = result.content[0].text;
      return { isError: result.isError, text, json: result.isError ? null : JSON.parse(text) };
    },
  };
}

/** Calls swarm_wait until something is delivered; returns every message body it carried. */
export async function waitForDelivery(client, label) {
  for (let i = 0; i < 20; i += 1) {
    const waited = await client.call('swarm_wait', { timeout_seconds: 5 });
    assert.equal(waited.isError, false, waited.text);
    if (waited.json.status === 'delivered') {
      return waited.json.deliveries.flatMap((delivery) => delivery.messages.map((message) => message.body));
    }
    assert.notEqual(waited.json.status, 'idle', `${label}: nothing in flight before the delivery`);
  }
  assert.fail(`${label}: no delivery`);
}

export function sleepyWorker(name, sleepMs, kind = 'result') {
  const reply = JSON.stringify({ idempotency_key: `r-${name}`, kind, body: `done-${name}`, mentions: ['coordinator'] });
  return {
    idempotency_key: `spawn-${name}`,
    name,
    brief: `SLEEP_MS@${name}:${sleepMs}\nSWARM_CALL@${name}:swarm_post:${reply}`,
    adapter_id: 'worker',
    permission: 'read_only',
  };
}
