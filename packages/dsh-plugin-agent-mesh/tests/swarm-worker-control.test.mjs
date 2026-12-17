import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { AgentMeshService, SwarmService } from '../dist/index.js';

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
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-ctl-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Ctl Test']);
  await git(repo, ['config', 'user.email', 'ctl@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Ctl\n', 'utf8');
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
      } catch {
        // ignore partial lines
      }
    }
  }
  records.sort((a, b) => a.at - b.at);
  return records;
}

function swarmEntry(record) {
  return (record?.mcpServers ?? []).find((entry) => entry?.name === 'agent-mesh-swarm') ?? null;
}

function authHeader(entry) {
  const header = (entry.headers ?? []).find((h) => String(h.name).toLowerCase() === 'authorization');
  return header?.value ?? '';
}

function norm(p) {
  return path.resolve(p).replace(/\\/g, '/').toLowerCase();
}

async function mcpRpc(entry, method, params = {}) {
  const res = await fetch(entry.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: authHeader(entry) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return { status: res.status, body: await res.json() };
}

async function mcpTool(entry, name, args) {
  const res = await mcpRpc(entry, 'tools/call', { name, arguments: args });
  const result = res.body?.result;
  return {
    status: res.status,
    isError: Boolean(result?.isError),
    text: result?.content?.[0]?.text ?? '',
    json: result && !result.isError ? JSON.parse(result.content[0].text) : null,
  };
}

async function createHarness(options = {}) {
  const { root, repo } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-ctl-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-ctl-state-'));
  const spec = (id, title) => ({
    id,
    title,
    tier: 'native-acp',
    command: process.execPath,
    args: [fakeAgent],
    env: { FAKE_SWARM_LOG_DIR: logDir, ...(options.env ?? {}) },
  });
  const service = new AgentMeshService({
    configFile: null,
    customSpecs: {
      coord: spec('coord', 'Fake Coordinator'),
      worker: spec('worker', 'Fake Worker'),
    },
  });
  const swarm = new SwarmService(service, { swarmDir });
  service.addSessionMcpProvider(swarm);
  const events = [];
  const warnings = [];
  const unsub = swarm.subscribe((event) => {
    events.push(event);
    if (event.type === 'swarm_warning') warnings.push(event.message);
  });
  const coordinator = await service.spawnSession({
    adapterId: 'coord',
    cwd: repo,
    permissionPolicy: 'auto_allow',
  });
  const started = await swarm.start({
    coordinatorSessionId: coordinator.session.id,
    goal: 'worker control goal',
    allowedAdapters: ['coord', 'worker'],
    ...(options.maxActiveWorkers !== undefined ? { maxActiveWorkers: options.maxActiveWorkers } : {}),
    ...(options.autonomyMode ? { autonomyMode: options.autonomyMode } : {}),
  });
  const swarmId = started.swarm.id;
  await swarm.idle(swarmId);
  const logs = () => readLog(logDir);
  const coordEntry = swarmEntry(
    (await logs()).find(
      (record) => record.type === 'session_new' && record.sessionId === coordinator.session.acpSessionId,
    ),
  );
  assert.ok(coordEntry, 'coordinator MCP entry recorded');
  const member = (name) => swarm.detail(swarmId).members.find((entry) => entry.name === name);
  const entryFor = async (name) => {
    const record = member(name);
    assert.ok(record?.sessionId, `member ${name} has a session`);
    const acpSessionId = service.getSession(record.sessionId).session.acpSessionId;
    const sessionRecord = (await logs()).find(
      (entry) => entry.type === 'session_new' && entry.sessionId === acpSessionId,
    );
    return swarmEntry(sessionRecord);
  };
  const spawnWorker = async (name, { brief = `work for ${name}`, workspaceMode = 'worktree' } = {}) => {
    const spawned = await mcpTool(coordEntry, 'swarm_spawn', {
      idempotency_key: `spawn-${name}`,
      name,
      brief,
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: workspaceMode,
    });
    assert.equal(spawned.isError, false, spawned.text);
    await swarm.idle(swarmId);
    const record = member(name);
    assert.ok(record?.sessionId, `worker ${name} has a live session`);
    return record;
  };
  return {
    root,
    repo,
    service,
    swarm,
    swarmId,
    coordinator,
    coordEntry,
    events,
    warnings,
    logs,
    member,
    entryFor,
    spawnWorker,
    async dispose() {
      unsub();
      await swarm.dispose().catch(() => {});
      await service.dispose().catch(() => {});
      await fs.rm(root, { recursive: true, force: true }).catch(() => {});
      await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
      await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

test('coordinator swarm_retire retires a spawned worker and its descendants, closing sessions and keeping worktrees', async () => {
  const h = await createHarness();
  try {
    const coordinatorPrompt = (await h.logs()).find(
      (record) => record.type === 'prompt' && record.sessionId === h.coordinator.session.acpSessionId,
    );
    assert.ok(coordinatorPrompt?.text.includes('swarm_retire: retire a worker you spawned'));
    assert.ok(coordinatorPrompt.text.includes('swarm_restart: bring a retired worker back'));
    const list = await mcpRpc(h.coordEntry, 'tools/list');
    assert.deepEqual(
      list.body.result.tools.map((tool) => tool.name),
      ['swarm_status', 'swarm_post', 'swarm_read_board', 'swarm_spawn', 'swarm_update_goal', 'swarm_retire', 'swarm_restart'],
    );

    const w1 = await h.spawnWorker('w1');
    await fs.writeFile(path.join(w1.worktreePath, 'keep.txt'), 'retained\n', 'utf8');
    const w1Entry = await h.entryFor('w1');
    const workerList = await mcpRpc(w1Entry, 'tools/list');
    assert.deepEqual(
      workerList.body.result.tools.map((tool) => tool.name),
      ['swarm_status', 'swarm_post', 'swarm_read_board', 'swarm_spawn'],
      'workers never see retire or restart',
    );

    const helperSpawn = await mcpTool(w1Entry, 'swarm_spawn', {
      idempotency_key: 'spawn-h1',
      name: 'h1',
      brief: 'helper work',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
    });
    assert.equal(helperSpawn.isError, false, helperSpawn.text);
    await h.swarm.idle(h.swarmId);
    const h1 = h.member('h1');
    assert.ok(h1?.sessionId);

    const workerRetire = await mcpTool(w1Entry, 'swarm_retire', { name: 'w1' });
    assert.equal(workerRetire.isError, true);
    assert.match(workerRetire.text, /not available/);
    const coordRetire = await mcpTool(h.coordEntry, 'swarm_retire', { name: 'coordinator' });
    assert.equal(coordRetire.isError, true);
    assert.match(coordRetire.text, /Cannot retire the coordinator/);
    const unknownRetire = await mcpTool(h.coordEntry, 'swarm_retire', { name: 'ghost' });
    assert.equal(unknownRetire.isError, true);
    assert.match(unknownRetire.text, /Unknown member "ghost"/);
    const foreignRetire = await mcpTool(h.coordEntry, 'swarm_retire', { name: 'h1' });
    assert.equal(foreignRetire.isError, true);
    assert.match(foreignRetire.text, /was not spawned by "coordinator"/);
    assert.equal(h.member('h1').state, 'waiting');

    const retired = await mcpTool(h.coordEntry, 'swarm_retire', { name: 'w1' });
    assert.equal(retired.isError, false, retired.text);
    assert.deepEqual(retired.json.retired.slice().sort(), ['h1', 'w1']);
    assert.ok(retired.json.closedSessions.includes(w1.sessionId));
    assert.ok(retired.json.closedSessions.includes(h1.sessionId));
    assert.ok(retired.json.keptWorktrees.some((p) => norm(p) === norm(w1.worktreePath)));
    assert.match(retired.json.nextStep, /swarm_restart/);

    const stat = await fs.stat(w1.worktreePath);
    assert.ok(stat.isDirectory(), 'worktree survives retire');
    assert.equal(await fs.readFile(path.join(w1.worktreePath, 'keep.txt'), 'utf8'), 'retained\n');
    const detail = h.swarm.detail(h.swarmId);
    assert.equal(detail.swarm.status, 'active');
    assert.equal(detail.members.find((m) => m.name === 'w1').state, 'killed');
    assert.equal(detail.members.find((m) => m.name === 'h1').state, 'killed');
    assert.equal((await mcpTool(w1Entry, 'swarm_status', {})).status, 401, 'retired token is revoked');

    const again = await mcpTool(h.coordEntry, 'swarm_retire', { name: 'w1' });
    assert.equal(again.isError, false, again.text);
    assert.equal(again.json.alreadyRetired, true);
    assert.deepEqual(again.json.retired, []);

    const cannotRestartHelper = await mcpTool(h.coordEntry, 'swarm_restart', { name: 'h1' });
    assert.equal(cannotRestartHelper.isError, true);
    assert.match(cannotRestartHelper.text, /was not spawned by "coordinator"/);

    const status = await mcpTool(h.coordEntry, 'swarm_status', {});
    assert.equal(status.isError, false, status.text);
    assert.equal(status.json.activeWorkerCount, 0);
    assert.equal(status.json.maxActiveWorkers, 10);
    assert.equal(status.json.members.find((m) => m.name === 'w1').spawnedBy, 'coordinator');
    assert.equal(status.json.members.find((m) => m.name === 'h1').spawnedBy, 'w1');
    assert.ok(
      h.events.some(
        (event) =>
          event.type === 'swarm_member_state' &&
          event.member.name === 'w1' &&
          event.member.state === 'killed',
      ),
    );
  } finally {
    await h.dispose();
  }
});

test('coordinator swarm_restart reattaches the retired worker session on its retained worktree and cursor', async () => {
  const h = await createHarness({ env: { FAKE_SWARM_ENABLE_RESUME: '1' } });
  try {
    const w1 = await h.spawnWorker('w1', { brief: 'original brief for w1' });
    const filePath = path.join(w1.worktreePath, 'progress.txt');
    await fs.writeFile(filePath, 'step1\n', 'utf8');
    const w1Acp = h.service.getSession(w1.sessionId).session.acpSessionId;
    const beforeCursor = { deliveredSeq: w1.deliveredSeq, ackedSeq: w1.ackedSeq };
    assert.equal(w1.sessionHistory.length, 1);
    assert.equal(w1.sessionHistory[0].nativeSessionId, w1Acp);

    const notRetired = await mcpTool(h.coordEntry, 'swarm_restart', { name: 'w1' });
    assert.equal(notRetired.isError, true);
    assert.match(notRetired.text, /only a retired \(killed\) worker can be restarted/);
    const coordRestart = await mcpTool(h.coordEntry, 'swarm_restart', { name: 'coordinator' });
    assert.equal(coordRestart.isError, true);
    assert.match(coordRestart.text, /Cannot restart the coordinator/);
    const unknown = await mcpTool(h.coordEntry, 'swarm_restart', { name: 'ghost' });
    assert.equal(unknown.isError, true);
    assert.match(unknown.text, /Unknown member "ghost"/);

    const retired = await mcpTool(h.coordEntry, 'swarm_retire', { name: 'w1' });
    assert.equal(retired.isError, false, retired.text);
    const restarted = await mcpTool(h.coordEntry, 'swarm_restart', { name: 'w1' });
    assert.equal(restarted.isError, false, restarted.text);
    assert.equal(restarted.json.name, 'w1');
    assert.equal(restarted.json.state, 'waiting');
    assert.equal(restarted.json.reattached, true);
    assert.notEqual(restarted.json.sessionId, w1.sessionId);
    assert.equal(norm(restarted.json.worktreePath), norm(w1.worktreePath));
    assert.equal(restarted.json.branch, w1.branch);
    assert.equal(
      h.service.getSession(restarted.json.sessionId).session.acpSessionId,
      w1Acp,
      'native session was reattached',
    );

    const logs = await h.logs();
    const resumes = logs.filter((r) => r.type === 'session_resume' && r.sessionId === w1Acp);
    assert.equal(resumes.length, 1);
    assert.equal(norm(resumes[0].cwd), norm(w1.worktreePath));
    assert.equal(
      logs.filter((r) => r.type === 'session_new' && norm(r.cwd) === norm(w1.worktreePath)).length,
      1,
      'no second ACP session was created',
    );
    const after = h.member('w1');
    assert.equal(after.state, 'waiting');
    assert.equal(after.sessionId, restarted.json.sessionId);
    assert.equal(after.activeVersion, 1);
    assert.equal(after.sessionHistory.length, 1);
    assert.equal(after.sessionHistory[0].sessionId, restarted.json.sessionId);
    assert.equal(after.sessionHistory[0].nativeSessionId, w1Acp);
    assert.equal(after.deliveredSeq, beforeCursor.deliveredSeq);
    assert.equal(after.ackedSeq, beforeCursor.ackedSeq);
    assert.equal(after.sessionTurnCount, 0);
    assert.equal(await fs.readFile(filePath, 'utf8'), 'step1\n');
    assert.deepEqual(h.warnings.filter((w) => /empty context/.test(w)), []);

    await h.swarm.send(h.swarmId, {
      kind: 'directive',
      body: 'NEXT_TASK_AFTER_RESTART SWARM_CALL@w1:swarm_status:{}',
      mentions: ['w1'],
    });
    await h.swarm.idle(h.swarmId);
    const afterLogs = await h.logs();
    const latestPrompt = afterLogs
      .filter((r) => r.type === 'prompt' && r.sessionId === w1Acp)
      .at(-1);
    assert.ok(latestPrompt?.text.includes('NEXT_TASK_AFTER_RESTART'));
    assert.ok(latestPrompt.text.includes('<swarm_protocol role="worker" name="w1" depth="1">'));
    assert.equal(
      latestPrompt.text.includes('original brief for w1'),
      false,
      'board cursor preserved: the old brief is not re-delivered',
    );
    const workerStatus = afterLogs
      .filter((r) => r.type === 'swarm_call' && r.sessionId === w1Acp && r.tool === 'swarm_status')
      .at(-1);
    assert.ok(workerStatus, 'the restarted worker holds a working swarm token');
    assert.equal(workerStatus.isError, false, workerStatus.text);
    assert.match(workerStatus.text, /"name": "w1"/);
  } finally {
    await h.dispose();
  }
});

test('swarm_restart falls back to a fresh context when native reattach fails', async () => {
  const h = await createHarness({
    env: { FAKE_SWARM_ENABLE_RESUME: '1', FAKE_SWARM_FAIL_RESUME: '1' },
  });
  try {
    const w1 = await h.spawnWorker('w1', { brief: 'fallback brief' });
    const w1Acp = h.service.getSession(w1.sessionId).session.acpSessionId;
    await fs.writeFile(path.join(w1.worktreePath, 'progress.txt'), 'keep\n', 'utf8');
    assert.equal((await mcpTool(h.coordEntry, 'swarm_retire', { name: 'w1' })).isError, false);
    const restarted = await mcpTool(h.coordEntry, 'swarm_restart', { name: 'w1' });
    assert.equal(restarted.isError, false, restarted.text);
    assert.equal(restarted.json.reattached, false);
    const newAcp = h.service.getSession(restarted.json.sessionId).session.acpSessionId;
    assert.notEqual(newAcp, w1Acp);
    assert.ok(
      h.warnings.some((w) =>
        /Could not reattach the previous session of "w1"; it restarted in a new, empty context/.test(w),
      ),
    );
    const after = h.member('w1');
    assert.equal(after.state, 'waiting');
    assert.equal(after.activeVersion, 2);
    assert.equal(after.sessionHistory.length, 2);
    assert.equal(after.sessionHistory[0].reason, 'retired');
    assert.equal(after.sessionHistory[1].reason, 'restart');
    assert.equal(after.sessionHistory[1].nativeSessionId, newAcp);
    assert.equal(norm(after.worktreePath), norm(w1.worktreePath));
    assert.equal(await fs.readFile(path.join(w1.worktreePath, 'progress.txt'), 'utf8'), 'keep\n');
    const logs = await h.logs();
    assert.ok(logs.some((r) => r.type === 'session_resume' && r.sessionId === w1Acp));
    assert.equal(
      logs.filter((r) => r.type === 'session_new' && norm(r.cwd) === norm(w1.worktreePath)).length,
      2,
      'initial session plus the fresh fallback session',
    );
    await h.swarm.send(h.swarmId, {
      kind: 'directive',
      body: 'fallback after restart',
      mentions: ['w1'],
    });
    await h.swarm.idle(h.swarmId);
    const prompt = (await h.logs()).find((r) => r.type === 'prompt' && r.sessionId === newAcp);
    assert.ok(prompt?.text.includes('fallback after restart'));
    assert.ok(prompt.text.includes('<swarm_protocol role="worker" name="w1" depth="1">'));
  } finally {
    await h.dispose();
  }
});

test('swarm_restart refuses a missing worktree without touching the retired member', async () => {
  const h = await createHarness();
  try {
    const w1 = await h.spawnWorker('w1');
    assert.equal((await mcpTool(h.coordEntry, 'swarm_retire', { name: 'w1' })).isError, false);
    await fs.rm(w1.worktreePath, { recursive: true, force: true });
    const restarted = await mcpTool(h.coordEntry, 'swarm_restart', { name: 'w1' });
    assert.equal(restarted.isError, true);
    assert.match(restarted.text, /Refusing to restart "w1"/);
    const after = h.member('w1');
    assert.equal(after.state, 'killed');
    assert.equal(after.sessionId, w1.sessionId, 'no new session was bound');
    assert.ok(h.warnings.some((w) => /w1/.test(w) && /worktree/i.test(w)));
  } finally {
    await h.dispose();
  }
});

test('swarm_restart enforces the active-worker quota and only restarts retired workers', async () => {
  const h = await createHarness({ maxActiveWorkers: 1 });
  try {
    const w1 = await h.spawnWorker('w1');
    const w1Worktree = w1.worktreePath;
    assert.equal((await mcpTool(h.coordEntry, 'swarm_retire', { name: 'w1' })).isError, false);
    const w2 = await h.spawnWorker('w2');
    assert.equal(w2.state, 'waiting');

    const blocked = await mcpTool(h.coordEntry, 'swarm_restart', { name: 'w1' });
    assert.equal(blocked.isError, true);
    assert.match(blocked.text, /Active worker capacity exhausted: 1\/1 active workers/);
    assert.equal(h.member('w1').state, 'killed');
    assert.equal(h.member('w2').state, 'waiting');

    const notRetired = await mcpTool(h.coordEntry, 'swarm_restart', { name: 'w2' });
    assert.equal(notRetired.isError, true);
    assert.match(notRetired.text, /only a retired \(killed\) worker can be restarted/);

    assert.equal((await mcpTool(h.coordEntry, 'swarm_retire', { name: 'w2' })).isError, false);
    const restarted = await mcpTool(h.coordEntry, 'swarm_restart', { name: 'w1' });
    assert.equal(restarted.isError, false, restarted.text);
    assert.equal(restarted.json.state, 'waiting');
    assert.equal(norm(restarted.json.worktreePath), norm(w1Worktree));
    const status = await mcpTool(h.coordEntry, 'swarm_status', {});
    assert.equal(status.json.activeWorkerCount, 1);
    assert.equal(status.json.maxActiveWorkers, 1);
    assert.equal(h.member('w1').state, 'waiting');
    assert.equal(h.member('w2').state, 'killed');
  } finally {
    await h.dispose();
  }
});

test('swarm_retire refuses a proposal and leaves operator approval in control', async () => {
  const h = await createHarness({ autonomyMode: 'supervised' });
  try {
    const proposed = await mcpTool(h.coordEntry, 'swarm_spawn', {
      idempotency_key: 'propose-ghost',
      name: 'ghost',
      brief: 'proposal work',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
    });
    assert.equal(proposed.isError, false, proposed.text);
    assert.equal(proposed.json.state, 'proposed');
    const retire = await mcpTool(h.coordEntry, 'swarm_retire', { name: 'ghost' });
    assert.equal(retire.isError, true);
    assert.match(retire.text, /still a proposal/);
    const restart = await mcpTool(h.coordEntry, 'swarm_restart', { name: 'ghost' });
    assert.equal(restart.isError, true);
    assert.match(restart.text, /only a retired \(killed\) worker can be restarted/);
    assert.equal(h.member('ghost').state, 'proposed');
    assert.equal(h.service.listSessions().length, 1, 'no session started for the proposal');
  } finally {
    await h.dispose();
  }
});
