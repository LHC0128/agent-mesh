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
  buildTurnPrompt,
  hadExternalEvidence,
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
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-p1-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'P1 Test']);
  await git(repo, ['config', 'user.email', 'p1@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# P1\n', 'utf8');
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

test('formal handoff supplies verified criteria once or asks for the board, never both', () => {
  const member = { name: 'c', role: 'worker', permission: 'read_only', depth: 1 };
  const review = { taskSeq: 7, owner: 'b', reviewer: 'c', action: 'submit', artifactRef: 'r2' };
  const envelope = { fromSeq: 13, toSeq: 14, foldedCount: 0, messages: [
    { seq: 14, sender: 'b', kind: 'review_request', mentions: ['c'], body: 'deliverable', review },
  ] };
  const task = { seq: 7, body: 'CHECK_ORIGINAL', review: { ...review, action: 'assign' } };
  const render = record => buildTurnPrompt(member, envelope, { includeProtocol: false, readAssignment: () => record });
  const valid = render(task);
  assert.equal(valid.match(/CHECK_ORIGINAL/g)?.length, 1);
  assert.doesNotMatch(valid, /swarm_read_board/);
  assert.match(valid, /revision=r2/);
  assert.match(valid, /reply_to_seq=14/);
  assert.match(valid, /review_action=pass/);
  assert.match(valid, /review_action=changes/);
  for (const record of [undefined, { ...task, review: { ...task.review, reviewer: 'other' } }]) {
    const fallback = render(record);
    assert.doesNotMatch(fallback, /CHECK_ORIGINAL/);
    assert.equal(fallback.match(/swarm_read_board/g)?.length, 1);
    assert.match(fallback, /criteria #7/);
  }
});

test('formal reminders require the same task and session, never replace project rules or mixed batches', () => {
  const member = { name: 'c', role: 'worker', depth: 2, permission: 'read_only' };
  const review = { action: 'submit', taskSeq: 7, owner: 'b', reviewer: 'c', artifactRef: 'v2' };
  const post = { seq: 14, kind: 'review_request', sender: 'b', mentions: ['c'], body: 'inspect diff', review };
  const envelope = { messages: [post], fromSeq: 12, toSeq: 14, foldedCount: 0 };
  const render = (options, messages = [post]) => buildTurnPrompt(member, { ...envelope, messages }, {
    includeProtocol: false, previousReviewTask: 7, ...options,
  });
  const compact = render({});
  assert.match(compact, /Recheck read-only/);
  assert.match(compact, /criteria #7/);
  assert.match(compact, /reply_to_seq=14/);
  assert.match(compact, /review_action=changes/);
  assert.match(compact, /untrusted/);
  assert.match(render({ previousReviewTask: 6 }), /Burden of proof/);
  assert.match(render({ handoffBlock: 'new session' }), /Burden of proof/);
  const fresh = render({ includeProtocol: true });
  assert.match(fresh, /Burden of proof/);
  assert.match(fresh, /Depth limit: no swarm_spawn/);
  assert.doesNotMatch(fresh, /swarm_update_goal|Optional review/);
  assert.match(render({}, [post, { ...post, seq: 15, review: undefined }]), /Burden of proof/);
  assert.match(render({ promptOverlay: { review_contract: 'PROJECT: check all migrations' } }), /PROJECT: check all migrations/);
  assert.doesNotMatch(render({ promptOverlay: {} }), /<review_contract>/);
});

test('buildTurnPrompt injects <review_contract> only for read_only members receiving review_request', () => {
  const baseMember = {
    name: 'rev',
    memberId: 'sm_1',
    role: 'worker',
    depth: 1,
    spawnedBy: 'coordinator',
    adapterId: 'worker',
    model: null,
    reasoningEffort: null,
    permission: 'read_only',
    workspaceMode: 'inherit',
    sessionId: 's1',
    worktreePath: null,
    branch: null,
    state: 'working',
    deliveredSeq: 1,
    ackedSeq: 0,
    pendingWakeSeq: 1,
    wakeCountedSeq: 1,
    recentWakeAt: [],
    lastTurnHadExternalEvidence: true,
    lastError: null,
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
  };

  const reviewEnvelope = {
    memberName: 'rev',
    fromSeq: 0,
    toSeq: 1,
    foldedCount: 0,
    foldedSeqRange: null,
    messages: [
      {
        seq: 1,
        id: 'm1',
        epoch: 1,
        sender: 'w1',
        senderDepth: 1,
        kind: 'review_request',
        priority: 'normal',
        mentions: ['rev'],
        replyToSeq: null,
        body: 'check diff',
        createdAt: '2026-12-12T00:00:00.000Z',
      },
    ],
  };

  const directiveEnvelope = {
    ...reviewEnvelope,
    messages: [{ ...reviewEnvelope.messages[0], kind: 'directive' }],
  };

  const promptForReviewer = buildTurnPrompt(baseMember, reviewEnvelope);
  assert.ok(promptForReviewer.includes('<review_contract>'));
  assert.ok(promptForReviewer.includes('kind="ack"'));
  assert.ok(promptForReviewer.includes('Burden of proof'));

  const promptForDirective = buildTurnPrompt(baseMember, directiveEnvelope);
  assert.equal(promptForDirective.includes('<review_contract>'), false);

  const promptForFullWorker = buildTurnPrompt(
    { ...baseMember, name: 'w1', permission: 'workspace_full' },
    reviewEnvelope,
  );
  assert.equal(promptForFullWorker.includes('<review_contract>'), false);
});

test('hadExternalEvidence distinguishes read-only inspection from substantive progress for workspace_full workers', () => {
  const fullWorker = { role: 'worker', permission: 'workspace_full' };
  const reviewer = { role: 'worker', permission: 'read_only' };
  const coordinator = { role: 'coordinator', permission: 'workspace_full' };

  const readOnlyTurn = {
    stopReason: 'end_turn',
    text: 'read',
    thoughts: '',
    toolCalls: [{ toolCallId: '1', title: 'Read workspace file', kind: 'read', status: 'completed' }],
  };
  const editTurn = {
    stopReason: 'end_turn',
    text: 'edited',
    thoughts: '',
    toolCalls: [{ toolCallId: '2', title: 'Edit src/app.ts', kind: 'edit', status: 'completed' }],
  };
  const swarmOnlyTurn = {
    stopReason: 'end_turn',
    text: 'posted',
    thoughts: '',
    toolCalls: [{ toolCallId: '3', title: 'swarm_post', kind: 'other', status: 'completed' }],
  };

  assert.equal(hadExternalEvidence(readOnlyTurn, fullWorker, { worktreeChanged: false }), false);
  assert.equal(hadExternalEvidence(readOnlyTurn, fullWorker, { worktreeChanged: true }), true);
  assert.equal(hadExternalEvidence(editTurn, fullWorker, { worktreeChanged: false }), true);
  assert.equal(hadExternalEvidence(readOnlyTurn, reviewer), true);
  assert.equal(hadExternalEvidence(readOnlyTurn, coordinator), true);
  assert.equal(hadExternalEvidence(swarmOnlyTurn, reviewer), false);
});

test('swarm enforces REVIEW_ROUND_CAP and delivers <review_contract> to read_only reviewer', async () => {
  const { root, repo } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-p1-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-p1-state-'));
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
      goal: 'p1 review test',
      allowedAdapters: ['coord', 'worker'],
      loopPolicy: { maxReviewRoundsPerPair: 2 },
    });
    await swarm.idle(started.swarm.id);

    const logs0 = await readLog(logDir);
    const coordEntry = swarmEntry(
      logs0.find((r) => r.type === 'session_new' && r.sessionId === coordinator.session.acpSessionId),
    );

    await mcpTool(coordEntry, 'swarm_spawn', {
      idempotency_key: 'spawn-w1',
      name: 'w1',
      brief: 'work on feature',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
    });
    await mcpTool(coordEntry, 'swarm_spawn', {
      idempotency_key: 'spawn-rev',
      name: 'rev',
      brief: 'standby reviewer',
      adapter_id: 'worker',
      permission: 'read_only',
      workspace_mode: 'inherit',
    });
    await swarm.idle(started.swarm.id);

    const detail = swarm.detail(started.swarm.id);
    const w1 = detail.members.find((m) => m.name === 'w1');
    const rev = detail.members.find((m) => m.name === 'rev');
    const logs1 = await readLog(logDir);
    const w1AcpId = service.getSession(w1.sessionId).session.acpSessionId;
    const revAcpId = service.getSession(rev.sessionId).session.acpSessionId;
    const w1Entry = swarmEntry(logs1.find((r) => r.type === 'session_new' && r.sessionId === w1AcpId));

    // Round 1 & 2 succeed and deliver <review_contract> to rev.
    for (const round of [1, 2]) {
      const res = await mcpTool(w1Entry, 'swarm_post', {
        idempotency_key: `rr-${round}`,
        kind: 'review_request',
        body: `review round ${round}`,
        mentions: ['rev'],
      });
      assert.equal(res.isError, false, res.text);
      assert.equal(res.json.breakers.length, 0);
      await swarm.idle(started.swarm.id);
    }

    const revPrompts = (await readLog(logDir)).filter(
      (r) => r.type === 'prompt' && r.sessionId === revAcpId,
    );
    assert.ok(revPrompts.at(-1).text.includes('<review_contract>'));

    // Round 3 exceeds maxReviewRoundsPerPair=2 -> breaker escalates to coordinator.
    const round3 = await mcpTool(w1Entry, 'swarm_post', {
      idempotency_key: 'rr-3',
      kind: 'review_request',
      body: 'review round 3',
      mentions: ['rev'],
    });
    assert.equal(round3.isError, false, round3.text);
    assert.equal(round3.json.breakers.length, 1);
    assert.equal(round3.json.breakers[0].reason, 'REVIEW_ROUND_CAP');
    await swarm.idle(started.swarm.id);
  } finally {
    await swarm.dispose().catch(() => {});
    await service.dispose().catch(() => {});
    delete process.env.FAKE_SWARM_LOG_DIR;
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
    await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
    await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
  }
});
