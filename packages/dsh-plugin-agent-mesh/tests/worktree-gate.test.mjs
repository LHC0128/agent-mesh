import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  AgentMeshService,
  SwarmService,
  runWorktreeGate,
} from '../dist/index.js';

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

async function createTempRepo(prefix = 'agent-mesh-gate-') {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  const repo = path.join(root, 'repo 空间');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Gate Test']);
  await git(repo, ['config', 'user.email', 'gate@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'app.txt'), 'hello\n', 'utf8');
  await git(repo, ['add', 'app.txt']);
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
        // Ignore partial lines.
      }
    }
  }
  records.sort((a, b) => a.at - b.at);
  return records;
}

async function createSwarmHarness(verifyCommands, verifyTimeoutMs) {
  const { root, repo } = await createTempRepo('agent-mesh-gate-swarm-');
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-gate-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-gate-state-'));
  process.env.FAKE_SWARM_LOG_DIR = logDir;

  const service = new AgentMeshService({
    configFile: null,
    customSpecs: {
      coord: {
        id: 'coord',
        title: 'Fake Coordinator',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeSwarmAgent],
      },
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

  const events = [];
  const unsub = swarm.subscribe((event) => events.push(event));

  const coordinator = await service.spawnSession({
    adapterId: 'coord',
    cwd: repo,
    permissionPolicy: 'auto_allow',
  });
  const started = await swarm.start({
    coordinatorSessionId: coordinator.session.id,
    goal: 'gate test goal',
    allowedAdapters: ['coord', 'worker'],
    verifyCommands,
    verifyTimeoutMs,
  });
  await swarm.idle(started.swarm.id);

  return {
    root,
    repo,
    service,
    swarm,
    swarmId: started.swarm.id,
    coordinator,
    events,
    logs: () => readLog(logDir),
    async dispose() {
      unsub();
      await swarm.dispose().catch(() => {});
      await service.dispose().catch(() => {});
      delete process.env.FAKE_SWARM_LOG_DIR;
      await fs.rm(root, { recursive: true, force: true }).catch(() => {});
      await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
      await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

function swarmEntry(record) {
  return (record.mcpServers ?? []).find((entry) => entry?.name === 'agent-mesh-swarm') ?? null;
}

function authHeader(entry) {
  const header = (entry.headers ?? []).find((h) => String(h.name).toLowerCase() === 'authorization');
  return header?.value ?? '';
}

async function mcpTool(entry, name, args) {
  const res = await fetch(entry.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: authHeader(entry) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  const body = await res.json();
  const result = body?.result;
  return {
    isError: Boolean(result?.isError),
    text: result?.content?.[0]?.text ?? '',
    json: result && !result.isError ? JSON.parse(result.content[0].text) : null,
  };
}

test('runWorktreeGate passes commands, collects diffStat, fails fast with bounded tail, and enforces timeout', async () => {
  const { root, repo } = await createTempRepo();
  try {
    await fs.writeFile(path.join(repo, 'app.txt'), 'hello\nworld\n', 'utf8');
    const ok = await runWorktreeGate({
      cwd: repo,
      commands: [
        `"${process.execPath}" -e "console.log('step1 ok')"`,
        `"${process.execPath}" -e "console.log('step2 ok')"`,
      ],
    });
    assert.equal(ok.passed, true);
    assert.equal(ok.failedCommand, null);
    assert.equal(ok.commands.length, 2);
    assert.ok(ok.changedFiles.includes('app.txt'));
    assert.match(ok.diffStat, /app\.txt/);

    const fail = await runWorktreeGate({
      cwd: repo,
      commands: [
        `"${process.execPath}" -e "console.error('A'.repeat(6000) + 'TAIL_MARKER'); process.exit(2)"`,
        `"${process.execPath}" -e "console.log('must not run')"`,
      ],
      maxOutputTailBytes: 512,
    });
    assert.equal(fail.passed, false);
    assert.equal(fail.commands.length, 1, 'fails fast without running later commands');
    assert.equal(fail.commands[0].exitCode, 2);
    assert.ok(Buffer.byteLength(fail.commands[0].outputTail, 'utf8') <= 512);
    assert.match(fail.commands[0].outputTail, /TAIL_MARKER/);

    const timedOut = await runWorktreeGate({
      cwd: repo,
      commands: [`"${process.execPath}" -e "setTimeout(() => {}, 10000)"`],
      timeoutMs: 250,
    });
    assert.equal(timedOut.passed, false);
    assert.equal(timedOut.commands[0].timedOut, true);
  } finally {
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('host gate short-circuits failed review_request (0 reviewer prompts) and attaches evidence when passing', async () => {
  const checkCmd = `"${process.execPath}" -e "const fs = require('node:fs'); if (!fs.existsSync('READY.txt')) { console.error('MISSING_READY_FILE'); process.exit(1); }"`;
  const harness = await createSwarmHarness([checkCmd], 10_000);
  try {
    const logs0 = await harness.logs();
    const coordRec = logs0.find(
      (r) => r.type === 'session_new' && r.sessionId === harness.coordinator.session.acpSessionId,
    );
    const coordEntry = swarmEntry(coordRec);

    const wSpawn = await mcpTool(coordEntry, 'swarm_spawn', {
      idempotency_key: 'spawn-w1',
      name: 'w1',
      brief: 'edit worktree',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
    });
    assert.equal(wSpawn.isError, false, wSpawn.text);

    const rSpawn = await mcpTool(coordEntry, 'swarm_spawn', {
      idempotency_key: 'spawn-rev',
      name: 'rev',
      brief: 'standby reviewer',
      adapter_id: 'worker',
      permission: 'read_only',
      workspace_mode: 'inherit',
    });
    assert.equal(rSpawn.isError, false, rSpawn.text);
    await harness.swarm.idle(harness.swarmId);

    const detail1 = harness.swarm.detail(harness.swarmId);
    const w1 = detail1.members.find((m) => m.name === 'w1');
    const rev = detail1.members.find((m) => m.name === 'rev');
    const logs1 = await harness.logs();
    const w1AcpId = harness.service.getSession(w1.sessionId).session.acpSessionId;
    const revAcpId = harness.service.getSession(rev.sessionId).session.acpSessionId;
    const w1Entry = swarmEntry(logs1.find((r) => r.type === 'session_new' && r.sessionId === w1AcpId));

    const revPromptsBefore = logs1.filter((r) => r.type === 'prompt' && r.sessionId === revAcpId).length;

    // 1) Gate fails because READY.txt does not exist in w1's worktree.
    const failedPost = await mcpTool(w1Entry, 'swarm_post', {
      idempotency_key: 'rev-1',
      kind: 'review_request',
      body: 'please review my changes',
      mentions: ['rev'],
    });
    assert.equal(failedPost.isError, false, failedPost.text);
    assert.equal(failedPost.json.gate.passed, false);
    assert.equal(failedPost.json.plannedWakes.length, 0, 'downstream reviewer wake must be suppressed');
    assert.match(failedPost.json.gate.outputTail, /MISSING_READY_FILE/);
    assert.ok(typeof failedPost.json.gate.blockerSeq === 'number');

    // Idempotent replay must succeed without duplicating or throwing CONFLICT.
    const replayFailed = await mcpTool(w1Entry, 'swarm_post', {
      idempotency_key: 'rev-1',
      kind: 'review_request',
      body: 'please review my changes',
      mentions: ['rev'],
    });
    assert.equal(replayFailed.isError, false, replayFailed.text);
    assert.equal(replayFailed.json.seq, failedPost.json.seq);
    assert.equal(replayFailed.json.gate.passed, false);

    await harness.swarm.idle(harness.swarmId);

    const logs2 = await harness.logs();
    const revPromptsAfterFail = logs2.filter((r) => r.type === 'prompt' && r.sessionId === revAcpId).length;
    assert.equal(revPromptsAfterFail, revPromptsBefore, 'reviewer must receive 0 prompts on gate failure');
    const w1PromptsAfterFail = logs2.filter((r) => r.type === 'prompt' && r.sessionId === w1AcpId);
    assert.ok(
      w1PromptsAfterFail.at(-1).text.includes('MISSING_READY_FILE'),
      'worker receives the host blocker with failure tail',
    );

    // 2) Create READY.txt in w1 worktree -> gate passes, attaches evidence, and wakes reviewer.
    await fs.writeFile(path.join(w1.worktreePath, 'READY.txt'), 'ok\n', 'utf8');
    const passedPost = await mcpTool(w1Entry, 'swarm_post', {
      idempotency_key: 'rev-2',
      kind: 'review_request',
      body: 'fixed, please review now',
      mentions: ['rev'],
    });
    assert.equal(passedPost.isError, false, passedPost.text);
    assert.equal(passedPost.json.gate.passed, true);
    assert.equal(passedPost.json.plannedWakes.length, 1);
    assert.equal(passedPost.json.plannedWakes[0].memberName, 'rev');

    await harness.swarm.idle(harness.swarmId);

    const logs3 = await harness.logs();
    const revPromptsAfterPass = logs3.filter((r) => r.type === 'prompt' && r.sessionId === revAcpId);
    assert.equal(revPromptsAfterPass.length, revPromptsBefore + 1);
    assert.ok(revPromptsAfterPass.at(-1).text.includes('<host_gate_evidence status="passed"'));
    assert.ok(revPromptsAfterPass.at(-1).text.includes('READY.txt'));

    const gateEvents = harness.events.filter((e) => e.type === 'swarm_gate');
    assert.equal(gateEvents.length, 2);
    assert.equal(gateEvents[0].passed, false);
    assert.equal(gateEvents[1].passed, true);
  } finally {
    await harness.dispose();
  }
});
