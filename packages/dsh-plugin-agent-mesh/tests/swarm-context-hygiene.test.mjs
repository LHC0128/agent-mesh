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
  formatSwarmCharterBlock,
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

async function createTempRepo() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-ctx-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Context Hygiene Test']);
  await git(repo, ['config', 'user.email', 'ctx@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Context Repo\n', 'utf8');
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
        // ignore partial line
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

test('formatSwarmCharterBlock avoids stale roster snapshots, skips coordinator goal duplication, and caps worker goal background', () => {
  // Coordinator gets null when no explicit charter is set (no redundant goal duplication).
  assert.equal(
    formatSwarmCharterBlock({ goal: 'Ship unified telemetry pipeline', charter: null }, 'coordinator'),
    null,
  );

  // Coordinator gets charter + discipline without repeating goal when explicit charter is set.
  const coordWithCharter = formatSwarmCharterBlock(
    {
      goal: 'Ship unified telemetry pipeline',
      charter: 'Shared types live in packages/core/types.ts',
    },
    'coordinator',
  );
  assert.ok(coordWithCharter);
  assert.ok(coordWithCharter.includes('packages/core/types.ts'));
  assert.ok(coordWithCharter.includes('Coordinator discipline:'));
  assert.equal(coordWithCharter.includes('Ship unified telemetry pipeline'), false);

  // Worker gets capped goal background + anti-scope-creep notice + explicit charter, and NO team division snapshot.
  const longGoal = 'G'.repeat(500);
  const workerBlock = formatSwarmCharterBlock(
    {
      goal: longGoal,
      charter: 'Shared types live in packages/core/types.ts',
    },
    'backend',
  );
  assert.ok(workerBlock);
  assert.ok(workerBlock.includes('<swarm_charter>'));
  assert.ok(workerBlock.includes('scope edits strictly to your brief'));
  assert.ok(workerBlock.includes('packages/core/types.ts'));
  assert.equal(workerBlock.includes('G'.repeat(350)), false, 'worker goal background must be capped at 300 chars');
  assert.equal(workerBlock.includes('Team division:'), false, 'never embed stale team division snapshots');
  assert.equal(workerBlock.includes('Coordinator discipline:'), false);
});

test('workers receive slim <swarm_charter> on turn 1 only without leaking peer scopes, narrow inbox filters peer chatter, and rollover re-injects charter', async () => {
  const { root, repo } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-ctx-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-ctx-state-'));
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

  try {
    const coordinator = await service.spawnSession({
      adapterId: 'coord',
      cwd: repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'Unified goal: build multi-agent sync engine',
      charter: 'Shared schema: docs/CONTRACT.md; internal calls trust TypeScript types.',
      allowedAdapters: ['coord', 'worker'],
    });
    await swarm.idle(started.swarm.id);

    const logs0 = await readLog(logDir);
    const coordEntry = swarmEntry(
      logs0.find((r) => r.type === 'session_new' && r.sessionId === coordinator.session.acpSessionId),
    );
    const coordTurn1 = logs0.find(
      (r) => r.type === 'prompt' && r.sessionId === coordinator.session.acpSessionId,
    );
    assert.ok(coordTurn1.text.includes('Shared schema: docs/CONTRACT.md'));
    assert.equal(
      coordTurn1.text.includes('Goal background'),
      false,
      'coordinator does not duplicate goal inside <swarm_charter>',
    );

    await mcpTool(coordEntry, 'swarm_spawn', {
      idempotency_key: 'spawn-w1',
      name: 'w1',
      brief: 'SECRET_APPROACH_W1: Implement storage layer in packages/storage',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
    });
    await mcpTool(coordEntry, 'swarm_spawn', {
      idempotency_key: 'spawn-w2',
      name: 'w2',
      brief: 'SECRET_APPROACH_W2: Implement UI panel in packages/ui',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
    });
    await swarm.idle(started.swarm.id);

    const detail = swarm.detail(started.swarm.id);
    const w1 = detail.members.find((m) => m.name === 'w1');
    const w2 = detail.members.find((m) => m.name === 'w2');
    const w1AcpId = service.getSession(w1.sessionId).session.acpSessionId;
    const w2AcpId = service.getSession(w2.sessionId).session.acpSessionId;
    const logs1 = await readLog(logDir);
    const w2Entry = swarmEntry(logs1.find((r) => r.type === 'session_new' && r.sessionId === w2AcpId));

    // Turn 1 for w2 carries slim <swarm_charter> (goal + contract) and does NOT leak w1's approach.
    const w2Prompts1 = logs1.filter((r) => r.type === 'prompt' && r.sessionId === w2AcpId);
    assert.equal(w2Prompts1.length, 1);
    assert.ok(w2Prompts1[0].text.includes('<swarm_charter>'));
    assert.ok(w2Prompts1[0].text.includes('Unified goal: build multi-agent sync engine'));
    assert.ok(w2Prompts1[0].text.includes('Shared schema: docs/CONTRACT.md'));
    assert.equal(
      w2Prompts1[0].text.includes('SECRET_APPROACH_W1'),
      false,
      'blind-box isolation: w2 turn 1 must not receive peer scope snapshots',
    );

    // Live roster scopeSummary remains available on demand via swarm_status.
    const liveStatus = await mcpTool(coordEntry, 'swarm_status', {});
    assert.equal(liveStatus.isError, false);
    assert.match(
      liveStatus.json.members.find((m) => m.name === 'w1').scopeSummary,
      /SECRET_APPROACH_W1/,
    );

    // w2 posts unrelated chatter (does NOT mention w1), then coordinator messages w1.
    await mcpTool(w2Entry, 'swarm_post', {
      idempotency_key: 'w2-noise-1',
      kind: 'status_update',
      body: 'W2_PRIVATE_NOISE_SHOULD_BE_FOLDED',
      mentions: [],
    });
    await swarm.send(started.swarm.id, {
      kind: 'directive',
      body: 'W1_DIRECT_NEXT_STEP',
      mentions: ['w1'],
    });
    await swarm.idle(started.swarm.id);

    const logs2 = await readLog(logDir);
    const w1Prompts2 = logs2.filter((r) => r.type === 'prompt' && r.sessionId === w1AcpId);
    assert.equal(w1Prompts2.length, 2);
    assert.equal(
      w1Prompts2[1].text.includes('<swarm_charter>'),
      false,
      'turn 2 omits <swarm_charter> to protect prompt cache',
    );
    assert.ok(w1Prompts2[1].text.includes('W1_DIRECT_NEXT_STEP'));
    assert.equal(
      w1Prompts2[1].text.includes('W2_PRIVATE_NOISE_SHOULD_BE_FOLDED'),
      false,
      'worker narrow inbox must fold unrelated peer chatter',
    );
    assert.ok(w1Prompts2[1].text.includes('unrelated/older posts'));

    // Rollover w1 -> fresh session receives <swarm_charter> again alongside <rollover_handoff>.
    const rolled = await swarm.rolloverMember(started.swarm.id, 'w1', {
      handoff: 'Storage schema done; next add index.',
      resumePrompt: 'continue indexing',
    });
    await swarm.idle(started.swarm.id);

    const newAcpId = service.getSession(rolled.sessionId).session.acpSessionId;
    const rolledPrompts = (await readLog(logDir)).filter(
      (r) => r.type === 'prompt' && r.sessionId === newAcpId,
    );
    assert.equal(rolledPrompts.length, 1);
    assert.ok(rolledPrompts[0].text.includes('<swarm_charter>'));
    assert.ok(rolledPrompts[0].text.includes('Shared schema: docs/CONTRACT.md'));
    assert.ok(rolledPrompts[0].text.includes('<rollover_handoff member="w1"'));
  } finally {
    await swarm.dispose().catch(() => {});
    await service.dispose().catch(() => {});
    delete process.env.FAKE_SWARM_LOG_DIR;
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
    await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
    await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
  }
});
