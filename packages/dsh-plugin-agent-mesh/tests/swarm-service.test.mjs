import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { AgentMeshService, SwarmService, apply, registerDshWebPanel } from '../dist/index.js';
import { waitFor } from '../../../tools/test-support/wait.mjs';

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const fakeSwarmAgent = path.join(here, 'fixtures', 'fake-swarm-agent.mjs');

async function git(cwd, args) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    windowsHide: true,
    encoding: 'utf8',
  });
  return stdout.trim();
}

async function createTempRepo() {
  // Each harness owns a unique parent directory: `createWorktree` places worktrees in
  // `<dirname(repo)>/.agent-mesh-worktrees`, and node --test runs test files in parallel.
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-swarm-root-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Agent Mesh Swarm Test']);
  await git(repo, ['config', 'user.email', 'swarm@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Swarm Repo\n', 'utf8');
  await git(repo, ['add', 'README.md']);
  await git(repo, ['commit', '-m', 'init']);
  return { repo, root };
}

function norm(value) {
  return path.resolve(value).replace(/\\/g, '/').toLowerCase();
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
        // A child may be mid-write; ignore the partial line.
      }
    }
  }
  records.sort((a, b) => a.at - b.at);
  return records;
}

function swarmEntry(record) {
  return (record.mcpServers ?? []).find((entry) => entry?.name === 'agent-mesh-swarm') ?? null;
}

function authHeader(entry) {
  const header = (entry.headers ?? []).find((h) => String(h.name).toLowerCase() === 'authorization');
  return header?.value ?? '';
}

async function mcpRpc(entry, method, params = {}) {
  const res = await fetch(entry.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: authHeader(entry) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function mcpTool(entry, name, args) {
  const res = await mcpRpc(entry, 'tools/call', { name, arguments: args });
  const result = res.body?.result;
  return {
    isError: Boolean(result?.isError),
    text: result?.content?.[0]?.text ?? '',
    json: result && !result.isError ? JSON.parse(result.content[0].text) : null,
  };
}

async function createHarness(options = {}) {
  const { repo, root } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-swarm-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-swarm-state-'));
  process.env.FAKE_SWARM_LOG_DIR = logDir;
  if (options.sessionNewDelayMs) {
    process.env.FAKE_SWARM_SESSION_NEW_DELAY_MS = String(options.sessionNewDelayMs);
  }

  let clock = Date.parse('2026-12-11T00:00:00.000Z');
  const now = () => new Date(clock);
  const steeringEnv = options.steering ? { FAKE_SWARM_ENABLE_STEERING: '1' } : null;
  const specEnv = steeringEnv ? { env: steeringEnv } : {};

  const service = new AgentMeshService({
    configFile: options.persistBindings ? path.join(swarmDir, 'config.json') : null,
    customSpecs: {
      coord: {
        id: 'coord',
        title: 'Fake Coordinator',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeSwarmAgent],
        ...specEnv,
      },
      worker: {
        id: 'worker',
        title: 'Fake Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeSwarmAgent],
        ...specEnv,
      },
      dshLike: {
        id: 'dshLike',
        title: 'Fake DSH-like Adapter',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeSwarmAgent, '--model-config-option'],
        ...specEnv,
      },
    },
  });
  const swarm = new SwarmService(service, { swarmDir, now });
  service.addSessionMcpProvider(swarm);

  const events = [];
  const unsubscribers = [
    swarm.subscribe((event) => events.push(event)),
    service.subscribe((event) => events.push(event)),
  ];

  return {
    repo,
    logDir,
    swarmDir,
    service,
    swarm,
    events,
    advance(ms) {
      clock += ms;
    },
    logs: () => readLog(logDir),
    async dispose() {
      for (const unsubscribe of unsubscribers) unsubscribe();
      await swarm.dispose().catch(() => {});
      await service.dispose().catch(() => {});
      delete process.env.FAKE_SWARM_LOG_DIR;
      delete process.env.FAKE_SWARM_SESSION_NEW_DELAY_MS;
      await fs.rm(root, { recursive: true, force: true }).catch(() => {});
      await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
      await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

async function coordinatorRecord(harness, sessionId) {
  return waitFor(
    async () => (await harness.logs()).find((r) => r.type === 'session_new' && r.sessionId === sessionId),
    { timeoutMs: 20_000, label: `session_new for ${sessionId}` },
  );
}

/** Asks the coordinator (through its own swarm MCP token) to spawn one worker. */
async function spawnWorker(harness, swarmId, options) {
  const args = {
    idempotency_key: `spawn-${options.name}`,
    name: options.name,
    brief: options.brief,
    adapter_id: 'worker',
    permission: options.permission ?? 'workspace_full',
    workspace_mode: options.workspaceMode ?? 'worktree',
  };
  if (options.model) args.model = options.model;
  if (options.wake) args.wake = options.wake;

  await harness.swarm.send(swarmId, {
    body: `NATIVE_TOOL@coordinator\nSWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(args)}`,
    mentions: ['coordinator'],
  });
  await harness.swarm.idle(swarmId);
  const member = harness.swarm.detail(swarmId).members.find((m) => m.name === options.name);
  assert.ok(member, `member ${options.name} was not created`);
  return member;
}

test('swarm coordinator answers and follow-ups survive a disconnected chat and a fresh binding load', async () => {
  const harness = await createHarness({ persistBindings: true });
  try {
    const goal = '解释方程';
    await harness.service.upsertBinding('chat', {
      adapterId: 'coord', messages: [{ id: 'u1', role: 'user', text: goal }],
    });
    const started = await harness.swarm.start({
      coordinatorAdapterId: 'coord', cwd: harness.repo, conversationId: 'chat',
      allowedAdapters: ['coord'], goal,
    });
    const id = started.swarm.id;
    await harness.swarm.idle(id);
    assert.equal(harness.service.getBinding('chat').acpSessionId, started.coordinatorSessionId);
    const followup = '举一个例子';
    await harness.swarm.send(id, { body: followup, fromConversation: true });
    await harness.swarm.idle(id);
    const disk = JSON.parse(await fs.readFile(path.join(harness.swarmDir, 'bindings.json'), 'utf8'));
    const messages = disk.chat.messages;
    assert.deepEqual(messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
    assert.equal(messages[0].text, goal);
    assert.equal(messages[2].text, followup);
    const prompts = (await harness.logs()).filter((record) => record.type === 'prompt');
    assert.equal(messages[1].text, 'echo:' + prompts[0].text);
    assert.equal(messages[3].text, 'echo:' + prompts[1].text);
    await harness.service.deleteBinding('chat');
    await harness.swarm.send(id, { body: '不要恢复已解绑的会话', fromConversation: true });
    await harness.swarm.idle(id);
    assert.equal(harness.service.getBinding('chat'), undefined);
  } finally {
    await harness.dispose();
  }
});

test('cold resume keeps one chat across coordinator attempts and never takes another binding', async (t) => {
  const harness = await createHarness({ persistBindings: true });
  t.after(() => harness.dispose());
  const { service, swarm, events } = harness;
  const goal = '继续原任务';
  await service.upsertBinding('chat', {
    adapterId: 'coord', messages: [{ id: 'u1', role: 'user', text: goal }],
  });
  const started = await swarm.start({
    coordinatorAdapterId: 'coord', cwd: harness.repo, conversationId: 'chat',
    allowedAdapters: ['coord'], goal,
  });
  const id = started.swarm.id;
  await swarm.idle(id);
  assert.equal(started.conversationId, 'chat');
  await swarm.hibernate(id);
  assert.equal(service.getBinding('chat').acpSessionId, undefined);
  const mounted = await swarm.resumeRecoveredSwarm(id);
  assert.equal(mounted.swarm.conversationId, 'chat');
  assert.equal(mounted.conversationId, 'chat');
  assert.equal(mounted.coordinatorSessionId, '');
  assert.deepEqual(events.filter((e) => e.type === 'swarm_started').map((e) => e.conversationId), ['chat', 'chat']);
  await swarm.send(id, { body: '继续吧', fromConversation: true });
  await swarm.idle(id);
  const current = swarm.detail(id).coordinatorSessionId;
  assert.ok(current && current !== started.coordinatorSessionId);
  const chat = service.getBinding('chat');
  assert.equal(chat.acpSessionId, current);
  assert.deepEqual(chat.messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.equal(chat.messages[2].text, '继续吧');
  assert.equal(swarm.list().length, 1);

  await swarm.hibernate(id);
  await swarm.resumeRecoveredSwarm(id);
  const other = await service.upsertBinding('chat', { adapterId: 'coord', acpSessionId: 'other' });
  await swarm.send(id, { body: '不能串台', fromConversation: true });
  await swarm.idle(id);
  assert.deepEqual(service.getBinding('chat'), other);
});

test('swarm start attaches the swarm MCP and dispatches a coordinator turn with the board delta', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'ask_user',
    });

    const created = await coordinatorRecord(harness, coordinator.session.acpSessionId);
    const entry = swarmEntry(created);
    assert.ok(entry, 'every plugin-created session carries the swarm MCP endpoint');
    assert.equal(entry.type, 'http');
    assert.match(authHeader(entry), /^Bearer \S+$/);

    const idle = await mcpRpc(entry, 'tools/list');
    assert.deepEqual(
      idle.body.result.tools.map((tool) => tool.name),
      ['swarm_status', 'swarm_post', 'swarm_read_board', 'swarm_spawn', 'swarm_update_goal', 'swarm_retire', 'swarm_restart'],
      'the tool list stays visible before a swarm is bound, so an agent that caches it at connect time still sees it',
    );
    const idleCall = await mcpTool(entry, 'swarm_status', {});
    assert.equal(idleCall.isError, true, 'calls without an active swarm must fail explicitly');
    assert.match(idleCall.text, /No Agent Mesh swarm is active/);

    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'ship the feature\nNATIVE_TOOL@coordinator',
      title: 'demo swarm',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const bound = await mcpRpc(entry, 'tools/list');
    assert.deepEqual(
      bound.body.result.tools.map((tool) => tool.name),
      ['swarm_status', 'swarm_post', 'swarm_read_board', 'swarm_spawn', 'swarm_update_goal', 'swarm_retire', 'swarm_restart'],
      'the coordinator token now exposes the swarm tools',
    );

    const prompts = (await harness.logs()).filter((record) => record.type === 'prompt');
    assert.equal(prompts.length, 1);
    assert.ok(prompts[0].text.includes('<swarm_protocol role="coordinator" name="coordinator" depth="0">'));
    assert.ok(prompts[0].text.includes('<swarm_board_delta from_seq="0" to_seq="1">'));
    assert.ok(prompts[0].text.includes('ship the feature'));
    assert.ok(prompts[0].text.includes('#1 · host · brief · coordinator'));

    const detail = harness.swarm.detail(started.swarm.id);
    assert.equal(detail.swarm.status, 'active');
    assert.equal(detail.swarm.maxActiveWorkers, 10, 'an omitted limit picks up the default ceiling');
    assert.equal(detail.swarm.goal, 'ship the feature\nNATIVE_TOOL@coordinator');
    assert.equal(detail.board.length, 1);
    assert.equal(detail.members[0].state, 'waiting');
    assert.ok(detail.filePath.startsWith(harness.swarmDir), 'swarm state never lands inside the repo');
    await fs.access(detail.filePath);

    assert.ok(harness.events.some((event) => event.type === 'swarm_started'));
    assert.ok(harness.events.some((event) => event.type === 'swarm_board_posted'));
  } finally {
    await harness.dispose();
  }
});

test('swarm start inherits the configured worker ceiling when the request omits maxActiveWorkers', async () => {
  const harness = await createHarness();
  try {
    await harness.service.updateSettings({ maxActiveWorkers: 3 });
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'ask_user',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'ceiling from settings',
      allowedAdapters: ['coord', 'worker'],
    });
    assert.equal(started.swarm.maxActiveWorkers, 3);
    await harness.swarm.idle(started.swarm.id);
    const entry = swarmEntry(await coordinatorRecord(harness, coordinator.session.acpSessionId));
    const status = await mcpTool(entry, 'swarm_status', {});
    assert.equal(status.isError, false, status.text);
    assert.equal(status.json.maxActiveWorkers, 3);
    assert.match(status.json.workerQuotaHint, /0\/3 active workers/);
  } finally {
    await harness.dispose();
  }
});

test('swarm_spawn creates a real worktree session that carries the swarm MCP entry', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'parallel work\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const worker = await spawnWorker(harness, started.swarm.id, {
      name: 'w1',
      brief: 'implement the parser',
    });

    assert.equal(worker.depth, 1);
    assert.ok(worker.sessionId, 'the worker owns a real ACP session');
    assert.ok(worker.worktreePath, 'the worker runs in an isolated worktree');
    assert.ok(worker.branch);

    const worktreeStat = await fs.stat(worker.worktreePath);
    assert.ok(worktreeStat.isDirectory());
    const worktrees = (await git(harness.repo, ['worktree', 'list', '--porcelain']))
      .replace(/\\/g, '/')
      .toLowerCase();
    assert.ok(worktrees.includes(norm(worker.worktreePath)), 'git knows the worker worktree');

    const logs = await harness.logs();
    const workerSession = logs.find(
      (record) => record.type === 'session_new' && norm(record.cwd) === norm(worker.worktreePath),
    );
    assert.ok(workerSession, 'the worker session was created inside the worktree');
    assert.ok(swarmEntry(workerSession), 'the worker session carries the swarm MCP entry');

    const workerPrompts = logs.filter(
      (record) => record.type === 'prompt' && record.sessionId === workerSession.sessionId,
    );
    assert.equal(workerPrompts.length, 1);
    assert.ok(workerPrompts[0].text.includes('<swarm_protocol role="worker" name="w1" depth="1">'));
    assert.ok(workerPrompts[0].text.includes('implement the parser'));
    assert.match(workerPrompts[0].text, /mentions=\["coordinator"\]/);
    const briefs = harness.events.filter((event) =>
      event.type === 'swarm_board_posted' && event.message.kind === 'brief' &&
      event.message.mentions.includes('w1'));
    assert.equal(briefs.length, 1, 'the live board must receive the worker assignment once');
    assert.equal(briefs[0].message.body, 'implement the parser');
    assert.equal(briefs[0].boardHeadSeq, briefs[0].message.seq);
  } finally {
    await harness.dispose();
  }
});

test('a worker swarm_post mentioning the coordinator schedules a coordinator turn', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'report back\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    await spawnWorker(harness, started.swarm.id, {
      name: 'w1',
      brief:
        'do the work\nSWARM_CALL@w1:swarm_post:{"idempotency_key":"p1","kind":"result","body":"parser is done","mentions":["coordinator"]}',
      workspaceMode: 'inherit',
    });
    await harness.swarm.idle(started.swarm.id);

    const logs = await harness.logs();
    const coordinatorPrompts = logs.filter(
      (record) => record.type === 'prompt' && record.sessionId === coordinator.session.acpSessionId,
    );
    assert.equal(coordinatorPrompts.length, 3, 'start turn, spawn turn, and the worker report turn');
    assert.ok(coordinatorPrompts[2].text.includes('parser is done'));
    assert.ok(coordinatorPrompts[2].text.includes('· w1 · result · coordinator'));

    const detail = harness.swarm.detail(started.swarm.id);
    assert.ok(detail.board.some((message) => message.body === 'parser is done' && message.sender === 'w1'));
  } finally {
    await harness.dispose();
  }
});

test('a mention that arrives mid-turn requeues the member for an immediate next turn', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'requeue check\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const args = {
      idempotency_key: 'spawn-w1',
      name: 'w1',
      brief: 'slow work\nSLEEP_MS@w1:1500',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
    };
    await harness.swarm.send(started.swarm.id, {
      body: `NATIVE_TOOL@coordinator\nSWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(args)}`,
      mentions: ['coordinator'],
    });

    const worker = await waitFor(
      async () =>
        harness.swarm
          .detail(started.swarm.id)
          .members.find((member) => member.name === 'w1' && member.sessionId),
      { timeoutMs: 20_000, label: 'the worker session' },
    );
    const workerAcpSessionId = harness.service.getSession(worker.sessionId).session.acpSessionId;

    // The worker's first turn sleeps for 1.5s, so it is still running when the host
    // posts a new mention for it.
    await waitFor(
      async () =>
        (await harness.logs()).find(
          (record) => record.type === 'prompt' && record.sessionId === workerAcpSessionId,
        ),
      { timeoutMs: 20_000, label: 'the worker turn to start' },
    );
    await harness.swarm.send(started.swarm.id, {
      body: 'also update the README',
      mentions: ['w1'],
    });
    await harness.swarm.idle(started.swarm.id);

    const workerPrompts = (await harness.logs()).filter(
      (record) => record.type === 'prompt' && record.sessionId === workerAcpSessionId,
    );
    assert.equal(workerPrompts.length, 2, 'the mid-turn mention produced a second turn');
    assert.ok(workerPrompts[1].text.includes('also update the README'));
  } finally {
    await harness.dispose();
  }
});

test('native steering reaches a working member mid-turn without cancelling its turn', async () => {
  const harness = await createHarness({ steering: true });
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'steering check\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const args = {
      idempotency_key: 'spawn-steer-w1',
      name: 'w1',
      brief: 'long work\nSLEEP_MS@w1:1200',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
    };
    await harness.swarm.send(started.swarm.id, {
      body: `NATIVE_TOOL@coordinator\nSWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(args)}`,
      mentions: ['coordinator'],
    });
    const worker = await waitFor(
      async () =>
        harness.swarm
          .detail(started.swarm.id)
          .members.find((member) => member.name === 'w1' && member.sessionId),
      { timeoutMs: 20_000, label: 'the worker session' },
    );
    const workerAcpSessionId = harness.service.getSession(worker.sessionId).session.acpSessionId;
    await waitFor(
      async () =>
        (await harness.logs()).find(
          (record) => record.type === 'prompt' && record.sessionId === workerAcpSessionId,
        ),
      { timeoutMs: 20_000, label: 'the worker turn to start' },
    );

    await harness.swarm.send(started.swarm.id, {
      body: 'urgent: change direction now',
      mentions: ['w1'],
      priority: 'urgent',
    });

    const steered = await waitFor(
      async () =>
        (await harness.logs()).find(
          (record) => record.type === 'steering' && record.sessionId === workerAcpSessionId,
        ),
      { timeoutMs: 20_000, label: 'native steering injection' },
    );
    assert.equal(steered.outcome, 'injected');
    assert.match(steered.text, /<swarm_board_notice>/);
    assert.match(steered.text, /swarm_read_board/);

    await harness.swarm.idle(started.swarm.id);
    const logs = await harness.logs();
    assert.equal(
      logs.some((record) => record.type === 'cancel' && record.sessionId === workerAcpSessionId),
      false,
      'native steering must not cancel the running turn',
    );
    const workerPrompts = logs.filter(
      (record) => record.type === 'prompt' && record.sessionId === workerAcpSessionId,
    );
    assert.equal(workerPrompts.length, 2, 'the formal delta still arrives on the next turn');
    assert.ok(workerPrompts[1].text.includes('urgent: change direction now'));
    assert.equal(
      workerPrompts[1].text.includes('<swarm_turn_notice>'),
      false,
      'a steered turn was not interrupted',
    );
  } finally {
    await harness.dispose();
  }
});

test('an urgent message interrupts and requeues a working member when steering is unsupported', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'interrupt check\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const args = {
      idempotency_key: 'spawn-interrupt-w1',
      name: 'w1',
      brief: 'long work\nSLEEP_MS@w1:1500',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
    };
    await harness.swarm.send(started.swarm.id, {
      body: `NATIVE_TOOL@coordinator\nSWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(args)}`,
      mentions: ['coordinator'],
    });
    const worker = await waitFor(
      async () =>
        harness.swarm
          .detail(started.swarm.id)
          .members.find((member) => member.name === 'w1' && member.sessionId),
      { timeoutMs: 20_000, label: 'the worker session' },
    );
    const workerAcpSessionId = harness.service.getSession(worker.sessionId).session.acpSessionId;
    await waitFor(
      async () =>
        (await harness.logs()).find(
          (record) => record.type === 'prompt' && record.sessionId === workerAcpSessionId,
        ),
      { timeoutMs: 20_000, label: 'the worker turn to start' },
    );

    await harness.swarm.send(started.swarm.id, {
      body: 'stop now: revert the parser change',
      mentions: ['w1'],
      priority: 'urgent',
    });
    await waitFor(
      async () =>
        (await harness.logs()).find(
          (record) => record.type === 'cancel' && record.sessionId === workerAcpSessionId,
        ),
      { timeoutMs: 20_000, label: 'the worker turn to be cancelled' },
    );
    await harness.swarm.idle(started.swarm.id);

    const logs = await harness.logs();
    assert.equal(
      logs.some((record) => record.type === 'steering' && record.sessionId === workerAcpSessionId),
      false,
      'an adapter without native steering must not receive _session/steering',
    );
    const workerPrompts = logs.filter(
      (record) => record.type === 'prompt' && record.sessionId === workerAcpSessionId,
    );
    assert.equal(workerPrompts.length, 2, 'the interrupted member is requeued immediately');
    assert.ok(workerPrompts[1].text.includes('stop now: revert the parser change'));
    assert.match(workerPrompts[1].text, /<swarm_turn_notice>/);
    assert.match(workerPrompts[1].text, /previous turn was cancelled/);
  } finally {
    await harness.dispose();
  }
});

test('a member holding an open coordinator blocker keeps queued wakes pending until answered', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'blocker hold\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const args = {
      idempotency_key: 'spawn-hold-w1',
      name: 'w1',
      brief:
        'work then escalate\nSLEEP_MS@w1:600\nSWARM_CALL@w1:swarm_post:{"idempotency_key":"hold-blocker","kind":"blocker","body":"need coordinator ruling","mentions":["coordinator"]}',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
    };
    await harness.swarm.send(started.swarm.id, {
      body: `NATIVE_TOOL@coordinator\nSWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(args)}`,
      mentions: ['coordinator'],
    });
    const worker = await waitFor(
      async () =>
        harness.swarm
          .detail(started.swarm.id)
          .members.find((member) => member.name === 'w1' && member.sessionId),
      { timeoutMs: 20_000, label: 'the worker session' },
    );
    const workerAcpSessionId = harness.service.getSession(worker.sessionId).session.acpSessionId;
    await waitFor(
      async () =>
        (await harness.logs()).find(
          (record) => record.type === 'prompt' && record.sessionId === workerAcpSessionId,
        ),
      { timeoutMs: 20_000, label: 'the worker turn to start' },
    );
    await harness.swarm.send(started.swarm.id, {
      body: 'queued follow-up while busy',
      mentions: ['w1'],
    });
    await harness.swarm.idle(started.swarm.id);

    const board = harness.swarm.detail(started.swarm.id).board;
    const blocker = board.find((message) => message.kind === 'blocker' && message.sender === 'w1');
    assert.ok(blocker, 'the worker posted its blocker');
    assert.ok(
      harness.events.some(
        (event) =>
          event.type === 'swarm_warning' &&
          /stays idle until the coordinator answers/.test(event.message) &&
          event.message.includes(`#${blocker.seq}`),
      ),
      'the hold emits a diagnostic swarm_warning',
    );
    const heldPrompts = (await harness.logs()).filter(
      (record) => record.type === 'prompt' && record.sessionId === workerAcpSessionId,
    );
    assert.equal(heldPrompts.length, 1, 'the queued wake is held while the blocker is open');

    await harness.swarm.send(started.swarm.id, {
      body: 'coordinator ruling: proceed with plan B',
      mentions: ['w1'],
    });
    await harness.swarm.idle(started.swarm.id);
    const workerPrompts = (await harness.logs()).filter(
      (record) => record.type === 'prompt' && record.sessionId === workerAcpSessionId,
    );
    assert.equal(workerPrompts.length, 2, 'the answer resumes the held member');
    assert.ok(workerPrompts[1].text.includes('queued follow-up while busy'));
    assert.ok(workerPrompts[1].text.includes('coordinator ruling: proceed with plan B'));
  } finally {
    await harness.dispose();
  }
});

test('swarm_post rejects headless waking posts and guides plain results', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'post guard\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const worker = await spawnWorker(harness, started.swarm.id, {
      name: 'w1',
      brief: 'ready',
      workspaceMode: 'inherit',
    });
    const workerAcpId = harness.service.getSession(worker.sessionId).session.acpSessionId;
    const workerEntry = swarmEntry(
      (await harness.logs()).find(
        (record) => record.type === 'session_new' && record.sessionId === workerAcpId,
      ),
    );
    assert.ok(workerEntry);

    const headless = await mcpTool(workerEntry, 'swarm_post', {
      idempotency_key: 'no-mention-blocker',
      kind: 'blocker',
      body: 'need a decision',
      mentions: [],
    });
    assert.equal(headless.isError, true, 'a blocker with no mention is rejected');
    assert.match(headless.text, /must mention at least one member/);
    assert.match(headless.text, /coordinator/);

    const mistakenArtifact = await mcpTool(workerEntry, 'swarm_post', {
      idempotency_key: 'plain-result-with-artifact',
      kind: 'result',
      body: 'done; commits abc123',
      mentions: ['coordinator'],
      artifact_ref: 'abc123',
    });
    assert.equal(mistakenArtifact.isError, true, 'artifact_ref outside a review step is rejected');
    assert.match(mistakenArtifact.text, /artifact_ref only applies to a review step/);
    assert.match(mistakenArtifact.text, /plain result/);

    const plain = await mcpTool(workerEntry, 'swarm_post', {
      idempotency_key: 'plain-result-ok',
      kind: 'result',
      body: 'done; commits abc123',
      mentions: ['coordinator'],
    });
    assert.equal(plain.isError, false);
    assert.deepEqual(plain.json.plannedWakes.map((wake) => wake.memberName), ['coordinator']);
    await harness.swarm.idle(started.swarm.id);
  } finally {
    await harness.dispose();
  }
});

test('budget exhaustion surfaces needs_attention and a refill recovers the swarm', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'budget check\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    // wake="each": these workers stay silent, so no batch-completion turn follows the spawn turn
    // and the coordinator's last turn keeps its tool evidence; the text-only breaker stays out
    // of the way of the budget under test.
    await spawnWorker(harness, started.swarm.id, { name: 'w1', brief: 'work one', workspaceMode: 'inherit', wake: 'each' });
    await spawnWorker(harness, started.swarm.id, { name: 'w2', brief: 'work two', workspaceMode: 'inherit', wake: 'each' });

    const coordinatorLog = await coordinatorRecord(harness, coordinator.session.acpSessionId);
    const entry = swarmEntry(coordinatorLog);
    assert.ok(entry);

    let exhausted = false;
    for (let i = 0; i < 80 && !exhausted; i += 1) {
      harness.advance(61_000);
      await mcpTool(entry, 'swarm_post', {
        idempotency_key: `budget-${i}`,
        kind: 'directive',
        body: `task ${i}`,
        mentions: [i % 2 === 0 ? 'w1' : 'w2'],
      });
      exhausted = harness.swarm.detail(started.swarm.id).swarm.status === 'needs_attention';
    }

    assert.ok(exhausted, 'the epoch wake budget must run out');
    const detail = harness.swarm.detail(started.swarm.id);
    assert.equal(detail.swarm.attentionReason, 'EPOCH_WAKE_BUDGET_EXHAUSTED');
    assert.ok(
      harness.events.some(
        (event) =>
          event.type === 'swarm_budget' &&
          event.status === 'needs_attention' &&
          event.attentionReason === 'EPOCH_WAKE_BUDGET_EXHAUSTED',
      ),
      'the budget/attention change is streamed to subscribers',
    );

    const blocked = await mcpTool(entry, 'swarm_post', {
      idempotency_key: 'budget-blocked',
      kind: 'directive',
      body: 'more work',
      mentions: ['w1'],
    });
    assert.equal(blocked.isError, true, 'a paused swarm refuses new board posts');

    const refilled = await harness.swarm.refill(started.swarm.id);
    assert.equal(refilled.swarm.status, 'active');
    assert.equal(refilled.swarm.attentionReason, null);

    const resumed = await mcpTool(entry, 'swarm_post', {
      idempotency_key: 'budget-resumed',
      kind: 'directive',
      body: 'work again',
      mentions: ['w1'],
    });
    assert.equal(resumed.isError, false);
    assert.equal(resumed.json.plannedWakes.length, 1);
  } finally {
    await harness.dispose();
  }
});

test('shutdown restores changed models, closes member sessions and keeps worktrees', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'model restore\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const worker = await spawnWorker(harness, started.swarm.id, {
      name: 'w1',
      brief: 'model work',
      model: 'fake-model-b',
    });
    assert.ok(worker.sessionId);

    const beforeShutdown = await harness.logs();
    const workerAcpSessionId = beforeShutdown.find(
      (record) => record.type === 'session_new' && norm(record.cwd) === norm(worker.worktreePath),
    ).sessionId;
    const modelCalls = beforeShutdown.filter(
      (record) => record.type === 'set_model' && record.sessionId === workerAcpSessionId,
    );
    assert.deepEqual(
      modelCalls.map((record) => record.modelId),
      ['fake-model-b'],
      'the member model was applied through session/set_model',
    );
    assert.equal(
      beforeShutdown.filter((record) => record.type === 'set_config_option' && /model/i.test(record.configId))
        .length,
      0,
      'this adapter has no model config option, so its model must go through session/set_model',
    );

    const pending = harness.swarm.listPendingRestores(started.swarm.id);
    assert.equal(pending.length, 1);
    assert.equal(pending[0].kind, 'model');
    assert.equal(pending[0].adapterId, 'worker');
    assert.equal(pending[0].previousValue, 'fake-model-a');
    assert.equal(pending[0].appliedValue, 'fake-model-b');

    const result = await harness.swarm.shutdown(started.swarm.id);
    assert.equal(result.restoreFailures.length, 0, JSON.stringify(result.restoreFailures));
    assert.equal(result.restored.length, 1);
    assert.ok(result.closedSessions.includes(worker.sessionId));
    assert.ok(result.keptWorktrees.some((entry) => norm(entry) === norm(worker.worktreePath)));
    assert.equal(result.storeClosed, true);

    const afterShutdown = await harness.logs();
    const restoreCalls = afterShutdown.filter(
      (record) => record.type === 'set_model' && record.sessionId === workerAcpSessionId,
    );
    assert.deepEqual(
      restoreCalls.map((record) => record.modelId),
      ['fake-model-b', 'fake-model-a'],
      'the original adapter model was restored before the session closed',
    );

    const workerView = harness.service.getSession(worker.sessionId);
    assert.ok(!workerView || workerView.session.status === 'closed');
    const coordinatorView = harness.service.getSession(coordinator.session.id);
    assert.ok(coordinatorView && coordinatorView.session.status !== 'closed', 'the entry session stays open');

    const worktreeStat = await fs.stat(worker.worktreePath);
    assert.ok(worktreeStat.isDirectory(), 'member worktrees survive shutdown');

    const persisted = JSON.parse(await fs.readFile(started.filePath, 'utf8'));
    assert.equal(persisted.swarm.status, 'closed');
    assert.ok(harness.events.some((event) => event.type === 'swarm_shutdown'));
  } finally {
    await harness.dispose();
  }
});

test('a model advertised as a config option is applied and restored through session/set_config_option', async () => {
  const harness = await createHarness();
  try {
    await harness.service.updateSettings({
      defaultPermissionPolicy: 'auto_allow',
      defaultWorkspaceMode: 'inherit',
      adapters: {
        dshLike: {
          defaultModelId: 'fake-model-b',
          workspaceMode: 'inherit',
        },
      },
    });
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'config-option model\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'dshLike'],
    });
    await harness.swarm.idle(started.swarm.id);

    const coordinatorLog = await coordinatorRecord(harness, coordinator.session.acpSessionId);
    const entry = swarmEntry(coordinatorLog);
    assert.ok(entry, 'expected the coordinator swarm MCP endpoint');
    const spawned = await mcpTool(entry, 'swarm_spawn', {
      idempotency_key: 'config-option-model',
      name: 'w-cfg',
      brief: 'cfg model work',
      adapter_id: 'dshLike',
      permission: 'workspace_full',
      model: '',
    });
    assert.equal(spawned.isError, false, spawned.text);
    await harness.swarm.idle(started.swarm.id);

    const member = harness.swarm.detail(started.swarm.id).members.find((m) => m.name === 'w-cfg');
    assert.ok(member, 'the worker must exist');
    assert.notEqual(member.state, 'failed', member.lastError ?? 'member failed');
    assert.equal(member.model, 'fake-model-b', 'an empty model must fall back to the adapter default');

    const memberView = harness.service.getSession(member.sessionId);
    assert.ok(memberView, 'the member session must still be open');
    const acpSessionId = memberView.session.acpSessionId;
    const logs = await harness.logs();
    const modelOptionCalls = logs.filter(
      (record) =>
        record.type === 'set_config_option' &&
        record.sessionId === acpSessionId &&
        record.configId === 'model',
    );
    assert.deepEqual(
      modelOptionCalls.map((record) => record.value),
      ['fake-model-b'],
      'the model must be applied through the advertised config option',
    );
    assert.equal(
      logs.filter((record) => record.type === 'set_model' && record.sessionId === acpSessionId).length,
      0,
      'session/set_model must not be sent to an adapter that only advertises a model config option',
    );

    const pending = harness.swarm.listPendingRestores(started.swarm.id);
    assert.equal(pending.length, 1);
    assert.equal(pending[0].kind, 'model');
    assert.equal(pending[0].previousValue, 'fake-model-a');
    assert.equal(pending[0].appliedValue, 'fake-model-b');

    const result = await harness.swarm.shutdown(started.swarm.id);
    assert.equal(result.restoreFailures.length, 0, JSON.stringify(result.restoreFailures));
    assert.equal(result.restored.length, 1);

    const after = await harness.logs();
    assert.deepEqual(
      after
        .filter(
          (record) =>
            record.type === 'set_config_option' &&
            record.sessionId === acpSessionId &&
            record.configId === 'model',
        )
        .map((record) => record.value),
      ['fake-model-b', 'fake-model-a'],
      'the original config-option model must be restored',
    );
    assert.equal(
      after.filter((record) => record.type === 'set_model' && record.sessionId === acpSessionId).length,
      0,
      'restore must use the same capability-aware transport',
    );
  } finally {
    await harness.dispose();
  }
});

test('worker permission requests never reach the ask_user queue', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'ask_user',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'permission check\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const full = await spawnWorker(harness, started.swarm.id, {
      name: 'wfull',
      brief: 'write code\nREQUEST_PERMISSION@wfull',
      workspaceMode: 'inherit',
    });
    const readOnly = await spawnWorker(harness, started.swarm.id, {
      name: 'wro',
      brief: 'review code\nREQUEST_PERMISSION@wro',
      permission: 'read_only',
      workspaceMode: 'inherit',
    });
    await harness.swarm.idle(started.swarm.id);

    const permissionRecords = (await harness.logs()).filter((record) => record.type === 'permission');
    assert.equal(permissionRecords.length, 2);
    assert.deepEqual(
      permissionRecords.map((record) => record.outcome).sort(),
      ['allow_once', 'reject_once'],
      'auto_allow and read_only policies decided without asking the user',
    );

    assert.equal(harness.service.listPendingApprovals().length, 0);
    assert.equal(
      harness.events.filter((event) => event.type === 'approval_requested').length,
      0,
      'no approval was queued for a worker',
    );
    assert.ok(full.sessionId && readOnly.sessionId);
  } finally {
    await harness.dispose();
  }
});

test('web panel exposes the swarm routes and includes swarms in the SSE snapshot', async () => {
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
      if (deps.includes('webServer')) cb({ webServer, on: ctx.on });
      return () => {};
    },
  };

  const service = apply(ctx, { configFile: null });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const list = await fetch(`${baseUrl}/agent-mesh/api/swarms`);
    assert.equal(list.status, 200);
    assert.deepEqual((await list.json()).swarms, []);

    const missing = await fetch(`${baseUrl}/agent-mesh/api/swarms/swarm_missing`);
    assert.equal(missing.status, 404);

    const badStart = await fetch(`${baseUrl}/agent-mesh/api/swarms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ coordinatorSessionId: 'nope', goal: 'x' }),
    });
    assert.equal(badStart.status, 404);

    const abort = new AbortController();
    const sse = await fetch(`${baseUrl}/agent-mesh/api/events`, { signal: abort.signal });
    assert.equal(sse.status, 200);
    const reader = sse.body.getReader();
    const chunk = new TextDecoder().decode((await reader.read()).value ?? new Uint8Array());
    abort.abort();
    assert.match(chunk, /"swarms":\[\]/);
  } finally {
    for (const dispose of disposers) await dispose();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
  }
});

test('swarm protocol warns against wait_agent and tool results include async nextStep hints', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'check protocol\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const logs = await harness.logs();
    const firstPrompt = logs.find(
      (record) => record.type === 'prompt' && record.sessionId === coordinator.session.acpSessionId,
    );
    assert.ok(firstPrompt, 'expected coordinator prompt');
    assert.match(firstPrompt.text, /END YOUR TURN immediately/i);
    assert.match(firstPrompt.text, /MAY spawn your own host-native subagents/i);
    assert.match(firstPrompt.text, /NEVER call wait_agent/i);

    const coordRecord = await coordinatorRecord(harness, coordinator.session.acpSessionId);
    const entry = swarmEntry(coordRecord);
    assert.ok(entry);

    const spawned = await mcpTool(entry, 'swarm_spawn', {
      idempotency_key: 'spawn-hint-w1',
      name: 'w1',
      brief: 'do something',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
    });
    assert.equal(spawned.isError, false);
    assert.match(spawned.json.nextStep, /End your turn now/i);
    await harness.swarm.idle(started.swarm.id);

    const posted = await mcpTool(entry, 'swarm_post', {
      idempotency_key: 'post-hint-1',
      kind: 'directive',
      body: 'follow up',
      mentions: ['w1'],
    });
    assert.equal(posted.isError, false);
    assert.match(posted.json.nextStep, /End your turn now/i);
    await harness.swarm.idle(started.swarm.id);
  } finally {
    await harness.dispose();
  }
});

test('cancels an open host wait_agent tool call immediately when a swarm wake arrives', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'init\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const spawnArgs = {
      idempotency_key: 'spawn-calc-w1',
      name: 'w1',
      brief:
        'SLEEP_MS@w1:80\nSWARM_CALL@w1:swarm_post:{"idempotency_key":"calc-1","kind":"result","body":"1+1=2","mentions":["coordinator"]}',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
    };

    const t0 = Date.now();
    await harness.swarm.send(started.swarm.id, {
      body: `SWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(spawnArgs)}\nWAIT_AGENT@coordinator:120000`,
      mentions: ['coordinator'],
    });
    await harness.swarm.idle(started.swarm.id);
    const elapsedMs = Date.now() - t0;

    assert.ok(
      elapsedMs < 10_000,
      `expected wait_agent deadlock to be unblocked immediately, but took ${elapsedMs}ms`,
    );

    const logs = await harness.logs();
    const coordPrompts = logs.filter(
      (record) => record.type === 'prompt' && record.sessionId === coordinator.session.acpSessionId,
    );
    assert.ok(
      coordPrompts.some((record) => record.text.includes('1+1=2')),
      'coordinator received the worker result on its immediate follow-up turn',
    );
    assert.ok(
      harness.events.some(
        (event) => event.type === 'swarm_warning' && /wait_agent/i.test(event.message),
      ),
      'unblocking emits a diagnostic swarm_warning',
    );
  } finally {
    await harness.dispose();
  }
});

test('cancels wait_agent immediately if a swarm wake was already queued before wait_agent started', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'init\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const worker = await spawnWorker(harness, started.swarm.id, {
      name: 'w1',
      brief: 'ready',
      workspaceMode: 'inherit',
    });
    const logsBefore = await harness.logs();
    const workerAcpId = harness.service.getSession(worker.sessionId).session.acpSessionId;
    const workerEntry = swarmEntry(
      logsBefore.find((r) => r.type === 'session_new' && r.sessionId === workerAcpId),
    );
    assert.ok(workerEntry);

    const t0 = Date.now();
    // Coordinator sleeps 250ms first, then enters a 120s wait_agent.
    await harness.swarm.send(started.swarm.id, {
      body: 'SLEEP_MS@coordinator:250\nWAIT_AGENT@coordinator:120000',
      mentions: ['coordinator'],
    });
    await waitFor(
      () =>
        harness.swarm
          .detail(started.swarm.id)
          .members.find((m) => m.name === 'coordinator')?.state === 'working',
      { timeoutMs: 20_000, label: 'coordinator working' },
    );
    // Worker posts result while coordinator is still in SLEEP_MS (before wait_agent begins).
    const posted = await mcpTool(workerEntry, 'swarm_post', {
      idempotency_key: 'early-result',
      kind: 'result',
      body: '2+2=4',
      mentions: ['coordinator'],
    });
    assert.equal(posted.isError, false);

    await harness.swarm.idle(started.swarm.id);
    const elapsedMs = Date.now() - t0;

    assert.ok(
      elapsedMs < 10_000,
      `expected already-queued wake to unblock wait_agent immediately, took ${elapsedMs}ms`,
    );
    const coordPrompts = (await harness.logs()).filter(
      (record) => record.type === 'prompt' && record.sessionId === coordinator.session.acpSessionId,
    );
    assert.ok(
      coordPrompts.some((record) => record.text.includes('2+2=4')),
      'coordinator received the early worker result immediately after wait_agent started',
    );
  } finally {
    await harness.dispose();
  }
});

test('does not cancel host wait_agent when a member legitimately spawned a native subagent in the same turn', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'init\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const worker = await spawnWorker(harness, started.swarm.id, {
      name: 'w1',
      brief: 'ready',
      workspaceMode: 'inherit',
    });
    const workerAcpId = harness.service.getSession(worker.sessionId).session.acpSessionId;

    const t0 = Date.now();
    await harness.swarm.send(started.swarm.id, {
      body: 'SPAWN_NATIVE_SUBAGENT@w1\nWAIT_AGENT@w1:350',
      mentions: ['w1'],
    });
    await waitFor(
      () =>
        harness.swarm
          .detail(started.swarm.id)
          .members.find((m) => m.name === 'w1')?.state === 'working',
      { timeoutMs: 20_000, label: 'worker working on native subagent' },
    );

    // A concurrent swarm wake arrives while w1 is waiting on its own native subagent.
    await harness.swarm.send(started.swarm.id, {
      body: 'follow-up while waiting',
      mentions: ['w1'],
    });

    await harness.swarm.idle(started.swarm.id);
    const elapsedMs = Date.now() - t0;

    assert.ok(
      elapsedMs >= 250,
      `expected native subagent wait_agent to run to completion instead of being cancelled (elapsed ${elapsedMs}ms)`,
    );
    assert.equal(
      harness.events.some(
        (event) => event.type === 'swarm_warning' && /wait_agent/i.test(event.message),
      ),
      false,
      'legitimate native subagent wait must not emit a deadlock cancellation warning',
    );

    const logs = await harness.logs();
    const workerDone = logs.filter(
      (record) => record.type === 'turn_done' && record.sessionId === workerAcpId,
    );
    assert.ok(
      workerDone.every((record) => record.cancelled === false),
      'worker turns must not be cancelled while waiting for a native subagent',
    );
    const workerPrompts = logs.filter(
      (record) => record.type === 'prompt' && record.sessionId === workerAcpId,
    );
    assert.ok(
      workerPrompts.some((record) => record.text.includes('follow-up while waiting')),
      'concurrent swarm wake is delivered cleanly on the next turn once the native wait completes',
    );
  } finally {
    await harness.dispose();
  }
});

test('still unblocks host wait_agent on a later turn after a previous native subagent wait completed', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'init\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    // Turn 1: coordinator legitimately uses a native subagent and waits for it to finish.
    await harness.swarm.send(started.swarm.id, {
      body: 'SPAWN_NATIVE_SUBAGENT@coordinator\nWAIT_AGENT@coordinator:40',
      mentions: ['coordinator'],
    });
    await harness.swarm.idle(started.swarm.id);

    // Turn 2: coordinator spawns a swarm worker and mistakenly calls wait_agent for it.
    const spawnArgs = {
      idempotency_key: 'spawn-after-native-w1',
      name: 'w1',
      brief:
        'SLEEP_MS@w1:80\nSWARM_CALL@w1:swarm_post:{"idempotency_key":"res-after-native","kind":"result","body":"done-after-native","mentions":["coordinator"]}',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
    };
    const t0 = Date.now();
    await harness.swarm.send(started.swarm.id, {
      body: `SWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(spawnArgs)}\nWAIT_AGENT@coordinator:120000`,
      mentions: ['coordinator'],
    });
    await harness.swarm.idle(started.swarm.id);
    const elapsedMs = Date.now() - t0;

    assert.ok(
      elapsedMs < 10_000,
      `expected stale native subagent history not to block wait_agent unblocking (took ${elapsedMs}ms)`,
    );
    assert.ok(
      harness.events.some(
        (event) => event.type === 'swarm_warning' && /wait_agent/i.test(event.message),
      ),
      'deadlock cancellation warning should still fire on subsequent turn without native subagents',
    );
    const coordPrompts = (await harness.logs()).filter(
      (record) => record.type === 'prompt' && record.sessionId === coordinator.session.acpSessionId,
    );
    assert.ok(
      coordPrompts.some((record) => record.text.includes('done-after-native')),
      'coordinator received the swarm worker result after unblocking',
    );
  } finally {
    await harness.dispose();
  }
});

test('wake="all" batches every dispatch in one coordinator turn and wakes once with all results', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'init\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const spawns = [
      { name: 'w1', sleepMs: 60, result: 'alpha=10' },
      { name: 'w2', sleepMs: 180, result: 'beta=20' },
      { name: 'w3', sleepMs: 320, result: 'gamma=30' },
    ].map(({ name, sleepMs, result }) => ({
      idempotency_key: `fj-${name}`,
      name,
      brief: `SLEEP_MS@${name}:${sleepMs}\nSWARM_CALL@${name}:swarm_post:{"idempotency_key":"res-${name}","kind":"result","body":"${result}","mentions":["coordinator"]}`,
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
      wake: 'all',
    }));

    const fanoutBody = spawns
      .map((args) => `SWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(args)}`)
      .join('\n');

    await harness.swarm.send(started.swarm.id, {
      body: `NATIVE_TOOL@coordinator\n${fanoutBody}`,
      mentions: ['coordinator'],
    });
    await harness.swarm.idle(started.swarm.id);

    const logs = await harness.logs();
    const coordPrompts = logs.filter(
      (record) => record.type === 'prompt' && record.sessionId === coordinator.session.acpSessionId,
    );
    // Turn 1: initial goal; Turn 2: fan-out spawn turn; Turn 3: SINGLE joined wake with all 3 results!
    assert.equal(
      coordPrompts.length,
      3,
      `expected exactly 1 joined wake after 3 staggered workers (3 total prompts), got ${coordPrompts.length}`,
    );
    const joinedPrompt = coordPrompts[2].text;
    assert.ok(joinedPrompt.includes('alpha=10'), 'joined delta includes w1');
    assert.ok(joinedPrompt.includes('beta=20'), 'joined delta includes w2');
    assert.ok(joinedPrompt.includes('gamma=30'), 'joined delta includes w3');

    const detail = harness.swarm.detail(started.swarm.id);
    assert.equal(detail.joinGroups.length, 0, 'completed wake batch is cleaned up');
  } finally {
    await harness.dispose();
  }
});

test('spawns batch by default, explicit wake="each" wakes per reply, and a batch never spans coordinator turns', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'init\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    const id = started.swarm.id;
    await harness.swarm.idle(id);
    const coordPrompts = async () => (await harness.logs()).filter(
      (record) => record.type === 'prompt' && record.sessionId === coordinator.session.acpSessionId,
    );

    // e2 reports only after the test has seen e1's wake: ordering by an event, not by a sleep margin
    // that a slow machine eats (with wake="each", a reply already on the board joins the same wake).
    const e2Gate = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'am-gate-')), 'e2-go').replace(/\\/g, '/');
    const individual = [
      { name: 'e1', hold: 'SLEEP_MS@e1:60', result: 'each-one' },
      { name: 'e2', hold: `WAIT_FILE@e2:${e2Gate}`, result: 'each-two' },
    ].map(({ name, hold, result }) => ({
      wake: 'each',
      idempotency_key: `each-${name}`,
      name,
      brief: `${hold}\nSWARM_CALL@${name}:swarm_post:{"idempotency_key":"res-${name}","kind":"result","body":"${result}","mentions":["coordinator"]}`,
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
    }));
    await harness.swarm.send(id, {
      body: individual
        .map((args) => `SWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(args)}`)
        .join('\n'),
      mentions: ['coordinator'],
    });
    await waitFor(async () => (await coordPrompts()).length >= 3, { timeoutMs: 20_000, label: 'first wake="each" worker wake' });
    const afterFirst = await coordPrompts();
    assert.ok(afterFirst[2].text.includes('each-one'));
    assert.equal(afterFirst[2].text.includes('each-two'), false, 'the slower worker has not reported yet');
    assert.equal(harness.swarm.detail(id).joinGroups.length, 0, 'wake="each" creates no wake batch');
    await fs.writeFile(e2Gate, '');
    await waitFor(async () => (await coordPrompts()).length >= 4, { timeoutMs: 20_000, label: 'second wake="each" worker wake' });
    await harness.swarm.idle(id);
    const afterEach = await coordPrompts();
    assert.equal(afterEach.length, 4, 'two staggered wake="each" workers wake the coordinator separately');
    assert.ok(afterEach[3].text.includes('each-two'));

    const slow = {
      idempotency_key: 'round-a-w1',
      name: 'a1',
      brief:
        'SLEEP_MS@a1:3500\nSWARM_CALL@a1:swarm_post:{"idempotency_key":"res-a1","kind":"result","body":"slow-a1","mentions":["coordinator"]}',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
    };
    await harness.swarm.send(id, {
      body: `SWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(slow)}`,
      mentions: ['coordinator'],
    });
    await waitFor(() => {
      const detail = harness.swarm.detail(id);
      return detail.members.find((member) => member.name === 'a1')?.state === 'working' &&
        detail.members.find((member) => member.name === 'coordinator')?.state === 'waiting';
    }, { timeoutMs: 20_000, label: 'a1 running while coordinator waits in its default wake="all" batch' });

    const fast = {
      idempotency_key: 'round-b-w2',
      name: 'b1',
      brief:
        'SLEEP_MS@b1:80\nSWARM_CALL@b1:swarm_post:{"idempotency_key":"res-b1","kind":"result","body":"fast-b1","mentions":["coordinator"]}',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
    };
    await harness.swarm.send(id, {
      body: `SWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(fast)}`,
      mentions: ['coordinator'],
    });
    await waitFor(async () => (await coordPrompts()).some((prompt) => prompt.text.includes('fast-b1')), {
      timeoutMs: 20_000,
      label: 'b1 batch wake while a1 is still pending',
    });
    const fastPrompt = (await coordPrompts()).find((prompt) => prompt.text.includes('fast-b1'));
    assert.ok(fastPrompt);
    assert.equal(fastPrompt.text.includes('slow-a1'), false, 'a1 from the earlier turn is not in b1 batch');

    await harness.swarm.idle(id);
    const finalPrompts = await coordPrompts();
    assert.equal(finalPrompts.length, 8, 'goal + each turn + a1 spawn + b1 turn + b1 wake + a1 wake');
    assert.ok(finalPrompts[7].text.includes('slow-a1'), 'a1 later wakes in its own batch');
    assert.equal(harness.swarm.detail(id).joinGroups.length, 0, 'all wake batches are cleaned up');
  } finally {
    await harness.dispose();
  }
});

test('a wake="all" batch releases coordinator when the last pending worker is retired mid-flight', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'init\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    const w1Args = {
      idempotency_key: 'fj-retire-w1',
      name: 'w1',
      brief:
        'SWARM_CALL@w1:swarm_post:{"idempotency_key":"res-retire-w1","kind":"result","body":"w1-ready","mentions":["coordinator"]}',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
      wake: 'all',
    };
    const w2Args = {
      idempotency_key: 'fj-retire-w2',
      name: 'w2',
      brief: 'SLEEP_MS@w2:15000',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
      wake: 'all',
    };

    await harness.swarm.send(started.swarm.id, {
      body: `SWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(w1Args)}\nSWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(w2Args)}`,
      mentions: ['coordinator'],
    });

    // Wait until w1 has completed (held in barrier) and w2 is actively working.
    await waitFor(
      () => {
        const d = harness.swarm.detail(started.swarm.id);
        const group = d.joinGroups.find((g) => g.pendingMembers.includes('w2'));
        return Boolean(
          group &&
            group.completedMembers.includes('w1') &&
            group.pendingMembers.length === 1 &&
            group.pendingMembers[0] === 'w2' &&
            d.members.find((m) => m.name === 'coordinator')?.state === 'waiting',
        );
      },
      { timeoutMs: 20_000, label: 'barrier holding w1 while waiting on w2' },
    );

    // Retiring w2 must immediately release the barrier and wake coordinator with w1's result.
    await harness.swarm.retireMember(started.swarm.id, 'w2');
    await harness.swarm.idle(started.swarm.id);

    const coordPrompts = (await harness.logs()).filter(
      (record) => record.type === 'prompt' && record.sessionId === coordinator.session.acpSessionId,
    );
    assert.equal(coordPrompts.length, 3);
    assert.ok(coordPrompts[2].text.includes('w1-ready'));
    assert.equal(harness.swarm.detail(started.swarm.id).joinGroups.length, 0);
  } finally {
    await harness.dispose();
  }
});

test('silent wake="all" workers wake a caught-up coordinator with completion notices and no board posts', async () => {
  const harness = await createHarness();
  const priorEcho = process.env.FAKE_SWARM_ECHO;
  process.env.FAKE_SWARM_ECHO = '0';
  const coordinatorPrompts = async (sessionId) =>
    (await harness.logs()).filter(
      (record) => record.type === 'prompt' && record.sessionId === sessionId,
    );
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'wait for silent workers',
      allowedAdapters: ['coord', 'worker'],
    });
    const id = started.swarm.id;
    const promptsFor = () => coordinatorPrompts(coordinator.session.acpSessionId);
    await harness.swarm.idle(id);

    const spawns = [
      { name: 'w1', sleepMs: 2500, marker: 'w1-silent-summary' },
      { name: 'w2', sleepMs: 3300, marker: 'w2-silent-summary' },
    ].map(({ name, sleepMs, marker }) => ({
      idempotency_key: `silent-${name}`,
      name,
      brief: `SLEEP_MS@${name}:${sleepMs}\nSUMMARY@${name}:${marker}`,
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
      wake: 'all',
    }));
    await harness.swarm.send(id, {
      body: spawns
        .map((args) => `SWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(args)}`)
        .join('\n'),
      mentions: ['coordinator'],
    });

    // Both workers are inside their sleeps with no result post queued, and the coordinator's
    // spawn turn has yielded. This alone is not the regression condition (its cursor still
    // predates the spawn briefs).
    await waitFor(async () => {
      const detail = harness.swarm.detail(id);
      const state = (name) => detail.members.find((member) => member.name === name)?.state;
      return (await promptsFor()).length >= 2 &&
        state('coordinator') === 'waiting' && state('w1') === 'working' && state('w2') === 'working';
    }, { timeoutMs: 20_000, label: 'silent workers running after the coordinator spawn turn' });

    // A normal status message runs one coordinator turn while both workers still sleep. That
    // turn consumes the board head, so from here on silent completions advance no board seq.
    await harness.swarm.send(id, { body: 'plain status check', mentions: ['coordinator'] });
    await waitFor(async () => {
      const detail = harness.swarm.detail(id);
      const coord = detail.members.find((member) => member.name === 'coordinator');
      const prompts = await promptsFor();
      return prompts.length >= 3 && coord?.state === 'waiting' &&
        coord.deliveredSeq === detail.swarm.boardHeadSeq &&
        coord.pendingWakeSeq === coord.deliveredSeq;
    }, { timeoutMs: 20_000, label: 'coordinator caught up to the board head while workers sleep' });
    const before = harness.swarm.detail(id);
    const caughtUpPrompts = await promptsFor();
    assert.equal(caughtUpPrompts.length, 3);
    assert.doesNotMatch(
      caughtUpPrompts[2].text,
      /<swarm_join_completions>/,
      'the status turn must precede the completion wake',
    );
    assert.equal(
      before.members.find((member) => member.name === 'w1').pendingJoinCompletions,
      undefined,
    );

    await harness.swarm.idle(id);

    const prompts = await promptsFor();
    assert.equal(
      prompts.length,
      4,
      'the last silent worker must still trigger exactly one completion wake after the cursor was caught up',
    );
    const completionPrompt = prompts[3].text;
    assert.match(completionPrompt, /<swarm_join_completions>/);
    assert.match(
      completionPrompt,
      /- w1: ended its turn without posting a result; last recorded summary\/error: "w1-silent-summary"/,
    );
    assert.match(
      completionPrompt,
      /- w2: ended its turn without posting a result; last recorded summary\/error: "w2-silent-summary"/,
    );
    const after = harness.swarm.detail(id);
    assert.equal(after.joinGroups.length, 0);
    assert.equal(after.swarm.boardHeadSeq, before.swarm.boardHeadSeq, 'notices add no synthetic board posts');
    assert.equal(after.board.length, before.board.length);
    for (const member of after.members.filter((entry) => entry.role === 'worker')) {
      assert.equal(member.state, 'waiting', `${member.name} finished its turn without a post`);
      assert.equal(member.lastError, null);
    }
  } finally {
    await harness.dispose();
    if (priorEcho === undefined) delete process.env.FAKE_SWARM_ECHO;
    else process.env.FAKE_SWARM_ECHO = priorEcho;
  }
});

test('same-adapter multi-slot dispatch (e.g. DSH -> DSH) preserves distinct model/effort/workspace preferences per worker', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'dispatch to two same-adapter workers\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord'],
      slots: [
        {
          adapterId: 'coord',
          name: 'dsh-1',
          model: 'model-b',
          permission: 'workspace_full',
          workspaceMode: 'inherit',
        },
        {
          adapterId: 'coord',
          name: 'dsh-2',
          model: 'model-a',
          reasoningEffort: 'high',
          permission: 'read_only',
          workspaceMode: 'worktree',
        },
      ],
    });
    await harness.swarm.idle(started.swarm.id);

    const logs = await harness.logs();
    const firstPrompt = logs.find(
      (record) => record.type === 'prompt' && record.sessionId === coordinator.session.acpSessionId,
    );
    assert.ok(firstPrompt, 'expected coordinator prompt');
    assert.match(firstPrompt.text, /suggested_name="dsh-1"/);
    assert.match(firstPrompt.text, /suggested_name="dsh-2"/);
    assert.match(
      firstPrompt.text,
      /one worker per entry/,
      'two explicitly named same-vendor slots must map one-to-one, not act as one fan-out template',
    );
    assert.doesNotMatch(
      firstPrompt.text,
      /NOT a headcount cap/,
      'distinct named slots must not advertise fan-out beyond the list',
    );

    const spawn1 = {
      idempotency_key: 'same-adapter-1',
      name: 'dsh-1',
      brief:
        'SWARM_CALL@dsh-1:swarm_post:{"idempotency_key":"res-dsh-1","kind":"result","body":"1+1=2","mentions":["coordinator"]}',
      adapter_id: 'coord',
      permission: 'workspace_full',
    };
    const spawn2 = {
      idempotency_key: 'same-adapter-2',
      name: 'dsh-2',
      brief:
        'SWARM_CALL@dsh-2:swarm_post:{"idempotency_key":"res-dsh-2","kind":"result","body":"verified 2","mentions":["coordinator"]}',
      adapter_id: 'coord',
      permission: 'read_only',
    };
    await harness.swarm.send(started.swarm.id, {
      body: `SWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(spawn1)}\nSWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(spawn2)}`,
      mentions: ['coordinator'],
    });
    await harness.swarm.idle(started.swarm.id);

    const detail = harness.swarm.detail(started.swarm.id);
    const m1 = detail.members.find((m) => m.name === 'dsh-1');
    const m2 = detail.members.find((m) => m.name === 'dsh-2');
    assert.ok(m1 && m2, 'both same-adapter workers must be spawned');
    assert.equal(m1.adapterId, 'coord');
    assert.equal(m2.adapterId, 'coord');
    assert.equal(m1.model, 'model-b', 'first slot keeps its own model');
    assert.equal(m2.model, 'model-a', 'second slot keeps its own model without overwriting first');
    assert.equal(m2.reasoningEffort, 'high', 'second slot keeps its own reasoningEffort');
    assert.equal(m2.workspaceMode, 'inherit', 'read_only worker ignores worktree slot preference');
    assert.notEqual(m1.sessionId, m2.sessionId);
    assert.notEqual(m1.sessionId, coordinator.session.id);
  } finally {
    await harness.dispose();
  }
});

test('one @Agent capsule fans out homogeneous workers: warm adoption, parallel cold starts, inherited params, one batch wake', async () => {
  const harness = await createHarness({ sessionNewDelayMs: 500 });
  let panel;
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    panel = await startPanelServer(harness);

    // Operator dispatch goes through the plugin HTTP route with a single @Agent capsule.
    const startedResponse = await panel.post('/agent-mesh/api/swarms', {
      coordinatorSessionId: coordinator.session.id,
      goal: 'fan out one vendor capsule\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
      slots: [
        {
          adapterId: 'worker',
          model: 'fake-model-b',
          reasoningEffort: 'high',
          permission: 'workspace_full',
          workspaceMode: 'worktree',
        },
      ],
    });
    assert.equal(startedResponse.status, 201);
    const started = await startedResponse.json();
    await harness.swarm.idle(started.swarm.id);

    const startPrompt = (await harness.logs()).find(
      (record) => record.type === 'prompt' && record.sessionId === coordinator.session.acpSessionId,
    );
    assert.ok(startPrompt, 'expected the coordinator start prompt');
    assert.match(startPrompt.text, /<user_assigned_agents>/);
    assert.match(startPrompt.text, /NOT a headcount cap/);
    assert.match(startPrompt.text, /same-turn spawns batch by default/);
    assert.match(
      startPrompt.text,
      /inherits the capsule's model, reasoning_effort, permission and workspace_mode/,
    );
    assert.doesNotMatch(
      startPrompt.text,
      /Spawn a separate worker via swarm_spawn for each entry above/,
      'a single capsule must never be described as one worker per entry',
    );

    // Only the requested worker capsule adapter is prewarmed; unmentioned allowed adapters stay cold.
    await waitFor(() => harness.service.warmPoolStats().idle === 1, {
      timeoutMs: 20_000,
      label: 'prewarmed requested worker slot',
    });
    const warmAfterStart = harness.service.warmPoolStats();
    assert.equal(warmAfterStart.perAdapter.worker?.idle, 1);
    assert.equal(warmAfterStart.perAdapter.coord, undefined);
    const preexistingSessionIds = new Set(
      (await harness.logs())
        .filter((record) => record.type === 'session_new')
        .map((record) => record.sessionId),
    );

    const coordRecord = await coordinatorRecord(harness, coordinator.session.acpSessionId);
    const entry = swarmEntry(coordRecord);
    assert.ok(entry);
    const toolList = await mcpRpc(entry, 'tools/list');
    assert.deepEqual(
      toolList.body.result.tools.map((tool) => tool.name),
      ['swarm_status', 'swarm_post', 'swarm_read_board', 'swarm_spawn', 'swarm_update_goal', 'swarm_retire', 'swarm_restart'],
      'the coordinator gets the goal tool',
    );

    // The coordinator repeats swarm_spawn for the same adapter and marks every spawn wake="all".
    const spawns = [1, 2, 3].map((index) => {
      const name = `capsule-${index}`;
      return {
        idempotency_key: `capsule-spawn-${index}`,
        name,
        brief: [
          `SLEEP_MS@${name}:${500 + index * 100}`,
          `SWARM_CALL@${name}:swarm_post:{"idempotency_key":"capsule-res-${index}","kind":"result","body":"${name}-done","mentions":["coordinator"]}`,
        ].join('\n'),
        adapter_id: 'worker',
        permission: 'workspace_full',
        wake: 'all',
      };
    });
    const spawned = await Promise.all(spawns.map((args) => mcpTool(entry, 'swarm_spawn', args)));
    for (const result of spawned) assert.equal(result.isError, false, result.text);
    await harness.swarm.idle(started.swarm.id);

    const detail = harness.swarm.detail(started.swarm.id);
    const workers = detail.members
      .filter((member) => member.role === 'worker')
      .sort((a, b) => a.name.localeCompare(b.name));
    assert.equal(workers.length, 3, 'one capsule produced three homogeneous workers');
    for (const worker of workers) {
      assert.notEqual(worker.state, 'failed', `${worker.name}: ${worker.lastError}`);
      assert.equal(worker.model, 'fake-model-b', `${worker.name} inherits the capsule model`);
      assert.equal(worker.reasoningEffort, 'high', `${worker.name} inherits the capsule effort`);
      assert.equal(worker.permission, 'workspace_full', `${worker.name} keeps the capsule permission`);
      assert.equal(worker.workspaceMode, 'worktree', `${worker.name} inherits the capsule workspace mode`);
      assert.ok(worker.sessionId && worker.worktreePath, `${worker.name} has a real session and worktree`);
    }
    assert.equal(new Set(workers.map((worker) => worker.sessionId)).size, 3);
    assert.equal(
      new Set(workers.map((worker) => worker.worktreePath)).size,
      3,
      'every extra cold start owns its own worktree',
    );

    const workerAcpIds = workers.map(
      (worker) => harness.service.getSession(worker.sessionId).session.acpSessionId,
    );
    const logs = await harness.logs();
    for (const acpSessionId of workerAcpIds) {
      assert.deepEqual(
        logs
          .filter((record) => record.type === 'set_model' && record.sessionId === acpSessionId)
          .map((record) => record.modelId),
        ['fake-model-b'],
        'the inherited model was applied to the member ACP session',
      );
      assert.deepEqual(
        logs
          .filter((record) => record.type === 'set_config_option' && record.sessionId === acpSessionId)
          .map((record) => record.value),
        ['high'],
        'the inherited reasoning effort was applied to the member ACP session',
      );
    }

    const warmStats = harness.service.warmPoolStats();
    assert.equal(warmStats.counters.hits, 1, 'exactly one worker adopts the prewarmed slot');
    const adopted = workerAcpIds.filter((sessionId) => preexistingSessionIds.has(sessionId));
    assert.equal(adopted.length, 1, 'the first worker reuses a session that existed before the fan-out');
    const coldRecords = logs.filter(
      (record) =>
        record.type === 'session_new' &&
        workerAcpIds.includes(record.sessionId) &&
        !preexistingSessionIds.has(record.sessionId),
    );
    assert.equal(coldRecords.length, 2, 'the other two homogeneous workers cold-start their own sessions');
    const coldSpread =
      Math.max(...coldRecords.map((record) => record.at)) -
      Math.min(...coldRecords.map((record) => record.at));
    assert.ok(
      coldSpread < 500,
      `extra workers must cold-start in parallel, not one after another (spread ${coldSpread}ms)`,
    );

    const coordinatorPrompts = logs.filter(
      (record) => record.type === 'prompt' && record.sessionId === coordinator.session.acpSessionId,
    );
    assert.equal(
      coordinatorPrompts.length,
      2,
      'one start turn plus exactly one joined wake after all three workers completed',
    );
    const joinedText = coordinatorPrompts[1].text;
    assert.ok(joinedText.includes('capsule-1-done'));
    assert.ok(joinedText.includes('capsule-2-done'));
    assert.ok(joinedText.includes('capsule-3-done'));
    assert.equal(detail.joinGroups.length, 0, 'the completed wake batch is cleaned up');

    // Plugin HTTP + SSE expose the finished fan-out without another model turn.
    const httpDetail = await fetch(`${panel.baseUrl}/agent-mesh/api/swarms/${started.swarm.id}`);
    assert.equal(httpDetail.status, 200);
    const detailBody = await httpDetail.json();
    assert.equal(detailBody.members.filter((member) => member.role === 'worker').length, 3);

    const abort = new AbortController();
    const sse = await fetch(`${panel.baseUrl}/agent-mesh/api/events`, { signal: abort.signal });
    assert.equal(sse.status, 200);
    const reader = sse.body.getReader();
    let sseText = '';
    for (let attempt = 0; attempt < 20 && !sseText.includes('"type":"snapshot"'); attempt += 1) {
      const chunk = await reader.read();
      if (chunk.done) break;
      sseText += new TextDecoder().decode(chunk.value);
    }
    abort.abort();
    const snapshotLine = sseText.split('\n').find((line) => line.startsWith('data: '));
    assert.ok(snapshotLine, 'the plugin SSE endpoint sends a snapshot frame');
    const snapshot = JSON.parse(snapshotLine.slice('data: '.length));
    const snapshotSwarm = snapshot.swarms.find((view) => view.swarm.id === started.swarm.id);
    assert.ok(snapshotSwarm, 'the SSE snapshot carries the live swarm');
    assert.equal(snapshotSwarm.members.filter((member) => member.role === 'worker').length, 3);
  } finally {
    if (panel) await panel.dispose();
    await harness.dispose();
  }
});

test('concurrent same-adapter spawns and mid-spawn @all wakes never fail with "Member has no ACP session."', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'concurrent spawn race guard\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord'],
    });
    await harness.swarm.idle(started.swarm.id);

    // Fire two concurrent same-adapter host spawns AND immediately post an @all wake while
    // both workers are still spawning / contending on the warm slot.
    const spawn1 = harness.swarm.spawnMember(started.swarm.id, {
      adapterId: 'coord',
      name: 'sh1',
      brief:
        'SWARM_CALL@sh1:swarm_post:{"idempotency_key":"race-sh1","kind":"result","body":"sh1-ok","mentions":["coordinator"]}',
      permission: 'workspace_full',
      workspaceMode: 'inherit',
    });
    const spawn2 = harness.swarm.spawnMember(started.swarm.id, {
      adapterId: 'coord',
      name: 'sh2',
      brief:
        'SWARM_CALL@sh2:swarm_post:{"idempotency_key":"race-sh2","kind":"result","body":"sh2-ok","mentions":["coordinator"]}',
      permission: 'workspace_full',
      workspaceMode: 'inherit',
    });
    const midWake = harness.swarm.send(started.swarm.id, {
      body: 'mid-spawn ping to all members',
      mentions: ['all'],
    });

    await Promise.all([spawn1, spawn2, midWake]);
    await harness.swarm.idle(started.swarm.id);

    const detail = harness.swarm.detail(started.swarm.id);
    const sh1 = detail.members.find((m) => m.name === 'sh1');
    const sh2 = detail.members.find((m) => m.name === 'sh2');
    assert.ok(sh1 && sh2, 'both concurrent workers must exist');
    assert.notEqual(sh1.state, 'failed', `sh1 failed unexpectedly: ${sh1.lastError}`);
    assert.notEqual(sh2.state, 'failed', `sh2 failed unexpectedly: ${sh2.lastError}`);
    assert.ok(sh1.sessionId && sh2.sessionId, 'both workers must have bound ACP sessions');
    assert.notEqual(sh1.sessionId, sh2.sessionId, 'concurrent workers must not share a session');
    assert.ok(
      detail.board.some((m) => m.sender === 'sh1' && m.body.includes('sh1-ok')),
      'sh1 must complete and post its result',
    );
    assert.ok(
      detail.board.some((m) => m.sender === 'sh2' && m.body.includes('sh2-ok')),
      'sh2 must complete and post its result',
    );
    assert.equal(
      harness.events.some(
        (ev) => ev.type === 'swarm_turn' && ev.phase === 'failed' && /no ACP session/i.test(ev.error || ''),
      ),
      false,
      'must never emit a failed turn with "Member has no ACP session."',
    );
  } finally {
    await harness.dispose();
  }
});
test('a member with no explicit preference inherits the adapter/global defaults ("跟随全局")', async () => {
  const harness = await createHarness();
  try {
    // Global workspace mode is 当前目录 while this adapter overrides 独立工作树 + model + effort:
    // the adapter layer must win, and a member that was never configured must not silently keep
    // whatever the CLI session happened to start with.
    await harness.service.updateSettings({
      defaultPermissionPolicy: 'auto_allow',
      defaultWorkspaceMode: 'inherit',
      adapters: {
        worker: {
          defaultModelId: 'fake-model-b',
          defaultReasoningEffort: 'high',
          workspaceMode: 'worktree',
        },
      },
    });
    const settings = harness.service.getSettings();
    assert.equal(settings.adapters.worker.defaultReasoningEffort, 'high');

    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'inherit global defaults\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
      slots: [{ adapterId: 'worker' }],
    });
    await harness.swarm.idle(started.swarm.id);

    const producer = await harness.logs();
    const coordinatorPrompt = producer.find(
      (record) => record.type === 'prompt' && record.sessionId === coordinator.session.acpSessionId,
    );
    assert.ok(coordinatorPrompt, 'expected a coordinator prompt');
    assert.match(
      coordinatorPrompt.text,
      /workspace_mode="worktree"/,
      'the dispatch prompt must state the resolved workspace mode instead of leaving it to the coordinator',
    );

    const spawned = await harness.swarm.spawnMember(started.swarm.id, {
      adapterId: 'worker',
      name: 'w-inherit',
      brief: 'work with inherited defaults',
      permission: 'workspace_full',
    });
    await harness.swarm.idle(started.swarm.id);

    const member = harness.swarm.detail(started.swarm.id).members.find((m) => m.name === 'w-inherit');
    assert.ok(member && spawned, 'the inherited-default worker must be spawned');
    assert.equal(member.model, 'fake-model-b', 'the adapter default model is applied');
    assert.equal(member.reasoningEffort, 'high', 'the adapter default reasoning effort is applied');
    assert.equal(member.workspaceMode, 'worktree', 'the adapter default workspace mode is applied');

    const logs = await harness.logs();
    const memberSession = logs.find(
      (record) => record.type === 'session_new' && norm(record.cwd) === norm(member.worktreePath),
    );
    assert.ok(memberSession, 'expected the member worktree session');
    assert.deepEqual(
      logs
        .filter((record) => record.type === 'set_config_option' && record.sessionId === memberSession.sessionId)
        .map((record) => record.value),
      ['high'],
      'the inherited reasoning effort is applied through session/set_config_option',
    );
  } finally {
    await harness.dispose();
  }
});

/** Wires the real swarm routes behind an http.server so HTTP status codes are exercised end to end. */
async function startPanelServer(harness) {
  const exactRoutes = new Map();
  const prefixRoutes = new Map();
  const disposers = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const exact = exactRoutes.get(url.pathname);
    if (exact) {
      await exact.handler(req, res);
      return;
    }
    for (const [prefix, route] of prefixRoutes) {
      if (url.pathname.startsWith(prefix)) {
        await route.handler(req, res);
        return;
      }
    }
    res.writeHead(404).end('not found');
  });
  const webServer = {
    register(route) {
      const table = route.kind === 'exact' ? exactRoutes : prefixRoutes;
      table.set(route.path, route);
      return () => table.delete(route.path);
    },
  };
  const ctx = {
    webServer,
    logger: { warn() {} },
    on() {
      return () => {};
    },
    inject() {
      return () => {};
    },
  };
  disposers.push(...registerDshWebPanel(ctx, harness.service, { configFile: null }, harness.swarm));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    post(path, body = {}) {
      return fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    },
    async dispose() {
      for (const dispose of disposers) dispose();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

test('pausing a working member cancels its ACP turn, stops it and blocks every later wake', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'pause control plane\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);

    // Host-side spawn (no idle wait): the point is to pause the member *while* its turn runs.
    await harness.swarm.spawnMember(started.swarm.id, {
      adapterId: 'worker',
      name: 'w1',
      brief: 'long running work\nSLEEP_MS@w1:5000',
      permission: 'workspace_full',
      workspaceMode: 'inherit',
    });
    const worker = await waitFor(
      async () =>
        harness.swarm
          .detail(started.swarm.id)
          .members.find((member) => member.name === 'w1' && member.sessionId),
      { timeoutMs: 20_000, label: 'the worker session' },
    );
    const workerAcpSessionId = harness.service.getSession(worker.sessionId).session.acpSessionId;
    // The pause must land while the turn is really running, otherwise "cancel first" proves nothing.
    await waitFor(
      async () =>
        (await harness.logs()).find(
          (record) => record.type === 'prompt' && record.sessionId === workerAcpSessionId,
        ),
      { timeoutMs: 20_000, label: 'the worker turn to start' },
    );
    assert.equal(harness.swarm.detail(started.swarm.id).members.find((m) => m.name === 'w1').state, 'working');

    const paused = await harness.swarm.pauseMember(started.swarm.id, 'w1');
    assert.equal(paused.member.state, 'stopped', 'a paused member is stopped');
    assert.equal(paused.cancelledTurn, true, 'the in-flight ACP turn must be cancelled before the state flips');
    assert.equal(
      harness.swarm.detail(started.swarm.id).members.find((m) => m.name === 'w1').state,
      'stopped',
    );
    await waitFor(
      async () =>
        (await harness.logs()).find(
          (record) => record.type === 'cancel' && record.sessionId === workerAcpSessionId,
        ),
      { timeoutMs: 20_000, label: 'the ACP session/cancel of the paused member' },
    );
    assert.ok(
      harness.events.some(
        (event) =>
          event.type === 'swarm_member_state' &&
          event.member.name === 'w1' &&
          event.member.state === 'stopped',
      ),
      'the stop is streamed as the existing member_state event',
    );

    // A mention that arrives while the member is paused must arm no wake at all.
    await harness.swarm.send(started.swarm.id, {
      body: 'new task for the paused member',
      mentions: ['w1'],
    });
    await harness.swarm.idle(started.swarm.id);
    const pausedPrompts = (await harness.logs()).filter(
      (record) => record.type === 'prompt' && record.sessionId === workerAcpSessionId,
    );
    assert.equal(pausedPrompts.length, 1, 'a stopped member must never be woken by a board post');

    const swarmRecord = harness.swarm.detail(started.swarm.id).swarm;
    assert.ok(
      (swarmRecord.structureEvents ?? []).some(
        (event) => event.kind === 'paused' && event.memberName === 'w1',
      ),
      'the pause is recorded as a #9 structure event',
    );

    // Idempotent: a double click on 暂停 keeps the same state and cancels nothing.
    const again = await harness.swarm.pauseMember(started.swarm.id, 'w1');
    assert.equal(again.member.state, 'stopped');
    assert.equal(again.cancelledTurn, false);

    // Resume continues from the suspended cursor: the undelivered message wakes the member once.
    const resumed = await harness.swarm.resumeMember(started.swarm.id, 'w1');
    assert.equal(resumed.member.state, 'waiting');
    assert.equal(resumed.wakeScheduled, true, 'an undelivered message must re-arm exactly one wake');
    await harness.swarm.idle(started.swarm.id);
    const resumedPrompts = (await harness.logs()).filter(
      (record) => record.type === 'prompt' && record.sessionId === workerAcpSessionId,
    );
    assert.equal(resumedPrompts.length, 2, 'the paused backlog is delivered on resume');
    assert.ok(resumedPrompts[1].text.includes('new task for the paused member'));
    assert.ok(
      harness.swarm.detail(started.swarm.id).swarm.structureEvents.some(
        (event) => event.kind === 'resumed' && event.memberName === 'w1',
      ),
      'the resume is recorded as a #9 structure event',
    );
    assert.equal(
      harness.swarm.detail(started.swarm.id).members.find((m) => m.name === 'w1').state,
      'waiting',
    );
  } finally {
    await harness.dispose();
  }
});

test('pause/resume fail closed for the coordinator, an unknown member, a killed member and a non-paused resume', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'pause guards\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);
    const swarmId = started.swarm.id;

    await assert.rejects(
      () => harness.swarm.pauseMember(swarmId, 'coordinator'),
      (error) => error.code === 'INVALID_REQUEST' && /coordinator/.test(error.message),
      'the operator entry conversation must never be paused',
    );
    await assert.rejects(
      () => harness.swarm.resumeMember(swarmId, 'coordinator'),
      (error) => error.code === 'INVALID_REQUEST',
    );
    await assert.rejects(
      () => harness.swarm.pauseMember(swarmId, 'ghost'),
      (error) => error.code === 'NOT_FOUND',
    );

    const worker = await harness.swarm.spawnMember(swarmId, {
      adapterId: 'worker',
      name: 'w1',
      brief: 'idle worker',
      permission: 'workspace_full',
      workspaceMode: 'inherit',
    });
    assert.ok(worker && worker.name === 'w1');
    await harness.swarm.idle(swarmId);

    await assert.rejects(
      () => harness.swarm.resumeMember(swarmId, 'w1'),
      (error) => error.code === 'STATE_CONFLICT',
      'resuming a member that was never paused is a state conflict, not a silent no-op',
    );

    await harness.swarm.pauseMember(swarmId, 'w1');
    await harness.swarm.retireMember(swarmId, 'w1');
    await assert.rejects(
      () => harness.swarm.pauseMember(swarmId, 'w1'),
      (error) => error.code === 'STATE_CONFLICT',
      'a killed member is terminal',
    );
  } finally {
    await harness.dispose();
  }
});

test('pause/resume HTTP routes reuse the same state machine with fail-closed status codes', async () => {
  const harness = await createHarness();
  let panel;
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'pause routes\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);
    const swarmId = started.swarm.id;
    const base = `/agent-mesh/api/swarms/${swarmId}/members`;

    await harness.swarm.spawnMember(swarmId, {
      adapterId: 'worker',
      name: 'w1',
      brief: 'idle worker',
      permission: 'workspace_full',
      workspaceMode: 'inherit',
    });
    await harness.swarm.idle(swarmId);
    panel = await startPanelServer(harness);

    const unknown = await panel.post(`${base}/ghost/pause`);
    assert.equal(unknown.status, 404, 'an unknown member is a 404');
    assert.equal((await unknown.json()).code, 'NOT_FOUND');

    const coordinatorPause = await panel.post(`${base}/coordinator/pause`);
    assert.equal(coordinatorPause.status, 400, 'the coordinator pause is a structured 400');
    assert.equal((await coordinatorPause.json()).code, 'INVALID_REQUEST');

    const nonPausedResume = await panel.post(`${base}/w1/resume`);
    assert.equal(nonPausedResume.status, 409, 'resuming a running member is a state conflict');

    const pause = await panel.post(`${base}/w1/pause`);
    assert.equal(pause.status, 200);
    const paused = await pause.json();
    assert.equal(paused.member.state, 'stopped');
    assert.equal(paused.cancelledTurn, false);

    const resume = await panel.post(`${base}/w1/resume`);
    assert.equal(resume.status, 200);
    assert.equal((await resume.json()).member.state, 'waiting');

    await harness.swarm.retireMember(swarmId, 'w1');
    const killed = await panel.post(`${base}/w1/pause`);
    assert.equal(killed.status, 409, 'a killed member cannot be paused');
    assert.equal((await killed.json()).code, 'STATE_CONFLICT');
  } finally {
    if (panel) await panel.dispose();
    await harness.dispose();
  }
});

test('a passed worktree gate with unmerged work is exposed as detail evidence, never as a member field', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'gate evidence\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
      verifyCommands: ['node -e "1"'],
    });
    await harness.swarm.idle(started.swarm.id);

    const worker = await spawnWorker(harness, started.swarm.id, {
      name: 'w1',
      brief: 'idle work',
      workspaceMode: 'worktree',
    });
    await harness.swarm.idle(started.swarm.id);
    assert.ok(worker.worktreePath, 'the worker must own an isolated worktree');
    await fs.writeFile(path.join(worker.worktreePath, 'pending-change.txt'), 'needs merge\n', 'utf8');

    await harness.swarm.send(started.swarm.id, {
      body: 'SWARM_CALL@w1:swarm_post:{"idempotency_key":"result-w1","kind":"result","body":"work is done","mentions":["coordinator"]}',
      mentions: ['w1'],
    });
    await harness.swarm.idle(started.swarm.id);

    const detail = harness.swarm.detail(started.swarm.id);
    const gate = detail.gates?.w1;
    assert.ok(gate, 'the gate evidence must reach the detail view');
    assert.equal(gate.passed, true);
    assert.equal(gate.unmerged, true, 'the worktree still holds work that needs a diff/merge');
    assert.ok(gate.changedFiles >= 1);
    assert.equal(gate.kind, 'result');

    const memberRecord = detail.members.find((member) => member.name === 'w1');
    assert.equal('gates' in memberRecord, false, 'gate evidence must not become a member field');
    const stateRaw = await fs.readFile(detail.filePath, 'utf8');
    assert.equal(stateRaw.includes('unmerged'), false, 'gate evidence is never persisted');
  } finally {
    await harness.dispose();
  }
});

test('host spawn accepts spawnedBy so a node card can add a child at depth 2', async () => {
  const harness = await createHarness();
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'child nodes\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    await harness.swarm.idle(started.swarm.id);
    const swarmId = started.swarm.id;

    const parent = await harness.swarm.spawnMember(swarmId, {
      adapterId: 'worker',
      name: 'w1',
      brief: 'parent work',
      permission: 'workspace_full',
      workspaceMode: 'inherit',
    });
    assert.equal(parent.spawnedBy, 'coordinator');

    const child = await harness.swarm.spawnMember(swarmId, {
      adapterId: 'worker',
      name: 'w1-child',
      brief: 'child work',
      permission: 'workspace_full',
      workspaceMode: 'inherit',
      spawnedBy: 'w1',
    });
    assert.equal(child.spawnedBy, 'w1');
    assert.equal(child.depth, 2, 'a child of a depth-1 member is depth 2');

    await assert.rejects(
      () =>
        harness.swarm.spawnMember(swarmId, {
          adapterId: 'worker',
          name: 'too-deep',
          brief: 'depth limit',
          permission: 'workspace_full',
          workspaceMode: 'inherit',
          spawnedBy: 'w1-child',
        }),
      (error) => error.code === 'DEPTH_LIMIT',
      'depth 2 can never spawn another member',
    );
    await assert.rejects(
      () =>
        harness.swarm.spawnMember(swarmId, {
          adapterId: 'worker',
          name: 'orphan',
          brief: 'unknown parent',
          permission: 'workspace_full',
          workspaceMode: 'inherit',
          spawnedBy: 'ghost',
        }),
      (error) => error.code === 'NOT_FOUND',
    );
    await harness.swarm.idle(swarmId);
    const members = harness.swarm.detail(swarmId).members;
    assert.equal(
      members.find((member) => member.name === 'w1-child').spawnedBy,
      'w1',
      'the parent edge is kept so the graph stays layered by actual spawns',
    );
  } finally {
    await harness.dispose();
  }
});
