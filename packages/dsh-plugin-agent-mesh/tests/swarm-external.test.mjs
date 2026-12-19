import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AGENT_MESH_MEMBER_ENV as ACP_MEMBER_ENV } from '@agent-mesh/acp-core';
import { AGENT_MESH_MEMBER_ENV as BRIDGE_MEMBER_ENV } from '@agent-mesh/swarm-mcp';
import { AgentMeshService, SwarmService } from '../dist/index.js';
import { waitFor } from '../../../tools/test-support/wait.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeSwarmAgent = path.join(here, 'fixtures', 'fake-swarm-agent.mjs');

async function readLog(logDir) {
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
  return records;
}

async function createHarness() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-external-'));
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
    },
  });
  const swarm = new SwarmService(service, { swarmDir });
  service.addSessionMcpProvider(swarm);
  const discoveryFile = await swarm.enableExternalCallers(path.join(root, 'external-gateway.json'));
  return {
    root,
    project,
    logDir,
    service,
    swarm,
    discoveryFile,
    async dispose() {
      await swarm.dispose();
      await service.dispose();
      delete process.env.FAKE_SWARM_LOG_DIR;
      await fs.rm(root, { recursive: true, force: true });
    },
  };
}

/** Speaks to the gateway exactly like the stdio bridge does. */
function externalClient(discovery, project, overrides = {}) {
  const callerId = 'callerId' in overrides ? overrides.callerId : randomUUID();
  let id = 0;
  const post = (body, token = discovery.token) =>
    fetch(discovery.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        ...(callerId ? { 'x-agent-mesh-caller': callerId } : {}),
        'x-agent-mesh-cwd': encodeURIComponent(project),
        'x-agent-mesh-client': 'test-cli',
      },
      body: JSON.stringify(body),
    });
  return {
    post,
    async call(name, args = {}) {
      const res = await post({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } });
      assert.equal(res.status, 200);
      const result = (await res.json()).result;
      const text = result.content[0].text;
      return { isError: result.isError, text, json: result.isError ? null : JSON.parse(text) };
    },
  };
}

test('both packages agree on the member marker env name', () => {
  assert.equal(ACP_MEMBER_ENV, BRIDGE_MEMBER_ENV);
});

test('an external caller spawns a mesh worker and collects its reply with swarm_wait', async () => {
  const harness = await createHarness();
  try {
    assert.ok(harness.discoveryFile, 'discovery file is published while external callers are enabled');
    const discovery = JSON.parse(await fs.readFile(harness.discoveryFile, 'utf8'));
    assert.match(discovery.url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
    const client = externalClient(discovery, harness.project);

    const preflight = await client.call('swarm_status');
    assert.equal(preflight.json.swarm, null);
    assert.equal(preflight.json.permissionCeiling, 'read_only');
    const workerChoices = preflight.json.adapters.find((adapter) => adapter.id === 'worker');
    assert.ok(workerChoices);
    assert.ok(Array.isArray(workerChoices.models), 'each adapter lists the models a spawn may pick');
    assert.ok('defaultModel' in workerChoices && 'reasoningEfforts' in workerChoices && 'defaultWorkspaceMode' in workerChoices);

    const early = await client.call('swarm_wait', { timeout_seconds: 1 });
    assert.equal(early.isError, true);
    assert.match(early.text, /swarm_spawn/);

    const reply = JSON.stringify({ idempotency_key: 'r1', kind: 'result', body: 'answer-42', mentions: ['coordinator'] });
    const spawned = await client.call('swarm_spawn', {
      idempotency_key: 'spawn-w1',
      name: 'w1',
      brief: `Find the answer.\nSWARM_CALL@w1:swarm_post:${reply}`,
      adapter_id: 'worker',
      permission: 'read_only',
    });
    assert.equal(spawned.isError, false, spawned.text);
    assert.match(spawned.json.nextStep, /swarm_wait/);

    const details = harness.swarm.listDetails();
    assert.equal(details.length, 1);
    const swarmId = details[0].swarm.id;
    assert.equal(path.resolve(details[0].swarm.projectId), path.resolve(harness.project));

    let delivered = null;
    for (let i = 0; i < 10 && !delivered; i += 1) {
      const waited = await client.call('swarm_wait', { timeout_seconds: 5 });
      assert.equal(waited.isError, false, waited.text);
      if (waited.json.status === 'delivered') delivered = waited.json;
    }
    assert.ok(delivered, 'the worker result reached the external mailbox');
    const messages = delivered.deliveries.flatMap((delivery) => delivery.messages);
    assert.ok(messages.some((message) => message.sender === 'w1' && message.body === 'answer-42'));

    const board = harness.swarm.listDetails()[0].board;
    assert.ok(!board.some((message) => message.body.startsWith('Host relay')), 'a worker that posted is not relayed');

    const status = await client.call('swarm_status');
    assert.ok(status.json.adapterChoices.some((adapter) => adapter.id === 'worker'), 'a live swarm keeps showing the choices');

    await harness.swarm.idle(swarmId);
    const settled = await client.call('swarm_wait', { timeout_seconds: 2 });
    assert.equal(settled.json.status, 'idle');

    const overCeiling = await client.call('swarm_spawn', {
      idempotency_key: 'spawn-w2',
      name: 'w2',
      brief: 'write things',
      adapter_id: 'worker',
      permission: 'workspace_full',
    });
    assert.equal(overCeiling.isError, true, 'the read_only ceiling is enforced');

    const sessions = (await readLog(harness.logDir)).filter((record) => record.type === 'session_new');
    assert.ok(sessions.length > 0);
    for (const record of sessions) assert.equal(record.memberEnv, '1', 'every mesh-started agent carries the marker');
  } finally {
    await harness.dispose();
  }
});

test('an invalid first swarm_spawn is rejected before it creates a live swarm', async () => {
  // Arguments used to be validated only after ensureSwarm() had already started the swarm.
  const harness = await createHarness();
  try {
    const discovery = JSON.parse(await fs.readFile(harness.discoveryFile, 'utf8'));
    const client = externalClient(discovery, harness.project);
    const valid = { idempotency_key: 'k', name: 'w1', brief: 'do it', adapter_id: 'worker', permission: 'read_only' };
    for (const args of [
      { ...valid, brief: undefined },
      { ...valid, brief: '   ' },
      { ...valid, brief: 42 },
      { ...valid, wake: 'later' },
      { ...valid, permission: 'root' },
      { ...valid, typo_field: true },
    ]) {
      const res = await client.call('swarm_spawn', args);
      assert.equal(res.isError, true, JSON.stringify(args));
      assert.match(res.text, /Invalid swarm_spawn arguments/);
      assert.equal(harness.swarm.listDetails().length, 0, 'no swarm was created for ' + JSON.stringify(args));
    }
    const status = await client.call('swarm_status');
    assert.equal(status.json.swarm, null);
  } finally {
    await harness.dispose();
  }
});

/** Calls swarm_wait until something is delivered; returns every message body it carried. */
async function waitForDelivery(client, label) {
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

test('a worker that ends its turn without posting still reaches the board through a host relay', async () => {
  // Regression: an Antigravity read_only reviewer briefed to run `rg` had that execute call refused
  // by the read_only policy; Antigravity then cancels the whole turn, so it never called
  // swarm_post and the board kept only the brief. The external caller saw nothing to read.
  const harness = await createHarness();
  try {
    const discovery = JSON.parse(await fs.readFile(harness.discoveryFile, 'utf8'));
    const client = externalClient(discovery, harness.project);
    for (const [name, brief] of [
      ['quiet', 'Answer in chat.\nSUMMARY@quiet:final-answer-7'],
      ['refused', 'Run a command.\nREQUEST_PERMISSION@refused'],
    ]) {
      const spawned = await client.call('swarm_spawn', {
        idempotency_key: `spawn-${name}`, name, brief, adapter_id: 'worker', permission: 'read_only',
      });
      assert.equal(spawned.isError, false, spawned.text);
    }

    let messages = [];
    for (let i = 0; i < 20 && messages.filter((m) => m.body.startsWith('Host relay')).length < 2; i += 1) {
      const waited = await client.call('swarm_wait', { timeout_seconds: 5 });
      assert.equal(waited.isError, false, waited.text);
      if (waited.json.status === 'delivered') {
        messages = messages.concat(waited.json.deliveries.flatMap((delivery) => delivery.messages));
      }
    }
    const relayOf = (name) => messages.find((m) => m.body.startsWith(`Host relay: @${name} `));
    const quiet = relayOf('quiet');
    assert.ok(quiet, 'the silent worker is relayed into the delivery');
    assert.equal(quiet.sender, null);
    assert.equal(quiet.kind, 'status_update', 'a relay wakes nobody');
    assert.deepEqual(quiet.mentions, ['coordinator']);
    assert.match(quiet.body, /Its final reply:\n\nfinal-answer-7/);
    const refused = relayOf('refused');
    assert.ok(refused, 'the worker whose tool call was refused is relayed too');
    assert.match(refused.body, /"Write file" \(kind edit\) was refused by its read_only permission/);

    const board = harness.swarm.listDetails()[0].board;
    for (const name of ['quiet', 'refused']) {
      assert.ok(board.some((m) => m.sender === null && m.body.startsWith(`Host relay: @${name} `)), `${name} relay is on the board`);
    }
  } finally {
    await harness.dispose();
  }
});

function sleepyWorker(name, sleepMs, kind = 'result') {
  const reply = JSON.stringify({ idempotency_key: `r-${name}`, kind, body: `done-${name}`, mentions: ['coordinator'] });
  return {
    idempotency_key: `spawn-${name}`,
    name,
    brief: `SLEEP_MS@${name}:${sleepMs}\nSWARM_CALL@${name}:swarm_post:${reply}`,
    adapter_id: 'worker',
    permission: 'read_only',
  };
}

test('external spawns batch until swarm_wait: one delivery per batch, and a timed-out wait still closes it', async () => {
  const harness = await createHarness();
  try {
    const discovery = JSON.parse(await fs.readFile(harness.discoveryFile, 'utf8'));
    const client = externalClient(discovery, harness.project);

    // Two staggered spawns before one swarm_wait share the default batch: one delivery with both.
    for (const args of [sleepyWorker('f1', 50), sleepyWorker('f2', 900)]) {
      const spawned = await client.call('swarm_spawn', args);
      assert.equal(spawned.isError, false, spawned.text);
    }
    const first = await waitForDelivery(client, 'batched pair');
    assert.deepEqual(first.sort(), ['done-f1', 'done-f2'], 'the faster reply waits for its batch mate');

    // A wait that times out still closes the batch: a later spawn never joins the earlier one.
    assert.equal((await client.call('swarm_spawn', sleepyWorker('slow', 4000))).isError, false);
    const timedOut = await client.call('swarm_wait', { timeout_seconds: 1 });
    assert.equal(timedOut.json.status, 'timeout');
    assert.equal((await client.call('swarm_spawn', sleepyWorker('fast', 50))).isError, false);
    assert.deepEqual(await waitForDelivery(client, 'fast batch'), ['done-fast'], 'fast is not held by slow');
    assert.deepEqual(await waitForDelivery(client, 'slow batch'), ['done-slow']);

    // A question bypasses the batch and is delivered without a swarm_wait; that delivery must not
    // split the batch: a spawn made before the next swarm_wait still joins it.
    assert.equal((await client.call('swarm_spawn', sleepyWorker('slow2', 3000))).isError, false);
    assert.equal((await client.call('swarm_spawn', sleepyWorker('asker', 50, 'question'))).isError, false);
    // The question is on the board (and so already delivered) before `late` is spawned.
    await waitFor(
      () =>
        harness.swarm
          .listDetails()
          .some((detail) => detail.board.some((m) => m.sender === 'asker' && m.kind === 'question')),
      { label: "asker's question on the board" },
    );
    assert.equal((await client.call('swarm_spawn', sleepyWorker('late', 50))).isError, false);
    assert.deepEqual(await waitForDelivery(client, 'question'), ['done-asker'], 'the question is not held');
    assert.deepEqual(
      (await waitForDelivery(client, 'joined batch')).sort(),
      ['done-late', 'done-slow2'],
      'a spawn before the next swarm_wait joins the open batch',
    );
  } finally {
    await harness.dispose();
  }
});

test('the external door is closed to unknown tokens, anonymous callers and after dispose', async () => {
  const harness = await createHarness();
  const discovery = JSON.parse(await fs.readFile(harness.discoveryFile, 'utf8'));
  try {
    const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'swarm_status', arguments: {} } };
    assert.equal((await externalClient(discovery, harness.project).post(call, 'f'.repeat(48))).status, 401);
    assert.equal((await externalClient(discovery, harness.project, { callerId: null }).post(call)).status, 401);
  } finally {
    await harness.dispose();
  }
  await assert.rejects(fs.access(harness.discoveryFile), 'dispose removes its own discovery file');
});

test('external callers can be switched off, and an in-memory config publishes nothing', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-external-off-'));
  const service = new AgentMeshService({ configFile: path.join(root, 'config.json') });
  await service.updateSettings({ externalCallerCeiling: 'off' });
  const swarm = new SwarmService(service, { swarmDir: path.join(root, 'swarms') });
  const memory = new AgentMeshService({ configFile: null });
  const memorySwarm = new SwarmService(memory, { swarmDir: path.join(root, 'swarms-mem') });
  try {
    assert.equal(await swarm.enableExternalCallers(path.join(root, 'external-gateway.json')), null);
    await assert.rejects(fs.access(path.join(root, 'external-gateway.json')));
    assert.equal(await memorySwarm.enableExternalCallers(), null);
  } finally {
    await swarm.dispose();
    await service.dispose();
    await memorySwarm.dispose();
    await memory.dispose();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('adapter choices list visible models, reasoning efforts and the defaults a spawn falls back to', async () => {
  const { adapterChoices } = await import('../dist/adapter-choices.js');
  const probed = adapterChoices(
    {
      id: 'codex',
      title: 'Codex',
      visibleModelIds: ['gpt-a', 'gpt-b'],
      defaultReasoningEffort: 'high',
      capabilities: {
        models: {
          currentModelId: 'gpt-a',
          availableModels: [
            { modelId: 'gpt-a', name: 'GPT A' },
            { modelId: 'gpt-b', name: 'gpt-b' },
            { modelId: 'hidden', name: 'Hidden' },
          ],
        },
        configOptions: [
          {
            id: 'reasoning_effort',
            category: 'thought_level',
            type: 'select',
            currentValue: 'medium',
            options: [{ group: 'g', name: 'G', options: [{ value: 'low', name: 'Low' }, { value: 'medium', name: 'Medium' }] }, { value: 'high', name: 'High' }],
          },
        ],
        modes: null,
        updatedAt: new Date(0).toISOString(),
      },
    },
    'worktree',
  );
  assert.deepEqual(probed.models, [{ id: 'gpt-a', name: 'GPT A' }, { id: 'gpt-b' }]);
  assert.equal(probed.defaultModel, 'gpt-a');
  assert.deepEqual(probed.reasoningEfforts, ['low', 'medium', 'high']);
  assert.equal(probed.defaultReasoningEffort, 'high', 'the panel default wins over the agent current value');
  assert.equal(probed.defaultWorkspaceMode, 'worktree');
  assert.equal(probed.unprobed, undefined);

  const configured = adapterChoices(
    {
      id: 'claude',
      title: 'Claude',
      capabilities: {
        models: { currentModelId: 'ignored', availableModels: [{ modelId: 'ignored' }] },
        configOptions: [
          { id: 'model', category: 'model', type: 'select', currentValue: 'opus', options: [{ value: 'opus', name: 'Opus' }, { value: 'sonnet', name: 'Sonnet' }] },
        ],
        modes: null,
        updatedAt: new Date(0).toISOString(),
      },
    },
    'inherit',
  );
  assert.deepEqual(configured.models, [{ id: 'opus', name: 'Opus' }, { id: 'sonnet', name: 'Sonnet' }], 'a model config option wins, like the panel picker');
  assert.equal(configured.defaultModel, 'opus');

  const unprobed = adapterChoices({ id: 'qoder', title: 'Qoder', workspaceMode: 'inherit' }, 'worktree');
  assert.deepEqual(unprobed.models, []);
  assert.equal(unprobed.reasoningEfforts, null);
  assert.equal(unprobed.defaultWorkspaceMode, 'inherit');
  assert.equal(unprobed.unprobed, true);
});

test('the project verify commands gate an external swarm, and still do after it is cold-resumed', async () => {
  const harness = await createHarness();
  try {
    const git = (...args) => execFileSync('git', args, { cwd: harness.project, windowsHide: true });
    git('init', '-b', 'main');
    git('-c', 'user.name=T', '-c', 'user.email=t@local', 'commit', '--allow-empty', '-m', 'init');
    await harness.service.updateSettings({
      externalCallerCeiling: 'workspace_full',
      verifyCommands: { [harness.project]: [`"${process.execPath}" -e "process.exit(3)"`] },
    });
    const gates = [];
    harness.swarm.subscribe((event) => { if (event.type === 'swarm_gate') gates.push(event); });
    const post = (key) =>
      `SWARM_CALL@w1:swarm_post:${JSON.stringify({ idempotency_key: key, kind: 'result', body: 'done', mentions: ['coordinator'] })}`;

    const client = externalClient(JSON.parse(await fs.readFile(harness.discoveryFile, 'utf8')), harness.project);
    const spawned = await client.call('swarm_spawn', {
      idempotency_key: 'spawn-w1', name: 'w1', brief: post('r1'),
      adapter_id: 'worker', permission: 'workspace_full', workspace_mode: 'worktree',
    });
    assert.equal(spawned.isError, false, spawned.text);
    const swarmId = harness.swarm.listDetails()[0].swarm.id;
    await harness.swarm.idle(swarmId);
    assert.deepEqual(gates.map((gate) => gate.passed), [false], 'the external swarm is gated');

    await harness.swarm.hibernate(swarmId);
    await harness.swarm.resumeRecoveredSwarm(swarmId);
    await harness.swarm.send(swarmId, { body: post('r2'), mentions: ['w1'] });
    await harness.swarm.idle(swarmId);
    assert.deepEqual(gates.map((gate) => gate.passed), [false, false], 'the resumed swarm is gated');
  } finally {
    await harness.dispose();
  }
});
