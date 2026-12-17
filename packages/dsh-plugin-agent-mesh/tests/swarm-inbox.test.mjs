import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { AgentMeshService, SwarmService, registerDshWebPanel } from '../dist/index.js';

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
  // Each harness owns a unique parent: createWorktree places worktrees beside the repo and
  // node --test runs test files in parallel.
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-inbox-root-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Agent Mesh Inbox Test']);
  await git(repo, ['config', 'user.email', 'inbox@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Inbox Repo\n', 'utf8');
  await git(repo, ['add', 'README.md']);
  await git(repo, ['commit', '-m', 'init']);
  return { repo, root };
}

function waitFor(predicate, options = {}) {
  const timeoutMs = options.timeoutMs ?? 20_000;
  const intervalMs = options.intervalMs ?? 25;
  const label = options.label ?? 'condition';
  const deadline = Date.now() + timeoutMs;
  return (async () => {
    for (;;) {
      const value = await predicate();
      if (value) return value;
      if (Date.now() > deadline) throw new Error('Timed out waiting for ' + label);
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  })();
}

function openSse(url) {
  const controller = new AbortController();
  let buffer = '';
  let failure = '';
  const ready = (async () => {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'text/event-stream' },
    });
    assert.equal(res.status, 200);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    void (async () => {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
        }
      } catch (error) {
        // Aborting the stream at dispose is expected; anything else stays visible.
        if (error instanceof Error) failure = error.message;
      }
    })();
    return res;
  })();
  return {
    ready,
    text: () => buffer,
    failure: () => failure,
    close: () => controller.abort(),
  };
}

/** Parses complete SSE data frames out of a half-streamed buffer. */
function sseEvents(text) {
  const events = [];
  for (const block of text.split('\n\n')) {
    const line = block.split('\n').find((entry) => entry.startsWith('data: '));
    if (!line) continue;
    try {
      events.push(JSON.parse(line.slice(6)));
    } catch (error) {
      // A partial trailing frame is not evidence yet; only real syntax errors are bugs.
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  return events;
}

function inboxFrames(text) {
  return sseEvents(text)
    .filter((event) => event.type === 'swarm_inbox')
    .map((event) => event.inbox);
}

async function createHarness() {
  const { repo, root } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-inbox-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-inbox-state-'));
  process.env.FAKE_SWARM_LOG_DIR = logDir;

  let clock = Date.parse('2026-12-12T00:00:00.000Z');
  const now = () => new Date(clock);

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
  const swarm = new SwarmService(service, { swarmDir, now });
  service.addSessionMcpProvider(swarm);

  const events = [];
  const unsubscribers = [
    swarm.subscribe((event) => events.push(event)),
    service.subscribe((event) => events.push(event)),
  ];

  return {
    repo,
    root,
    logDir,
    swarmDir,
    service,
    swarm,
    events,
    advance(ms) {
      clock += ms;
    },
    async dispose() {
      for (const unsubscribe of unsubscribers) unsubscribe();
      await swarm.dispose().catch((error) => assert.ok(error instanceof Error));
      await service.dispose().catch((error) => assert.ok(error instanceof Error));
      delete process.env.FAKE_SWARM_LOG_DIR;
      await fs.rm(root, { recursive: true, force: true }).catch(() => {});
      await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
      await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

/** Wires the real routes behind an http.server so HTTP status codes and SSE are exercised. */
/**
 * A failed test must still tear the harness down: an unresolved permission keeps the fake agent
 * turn blocked, so disposal would wait forever. Cancelling pending approvals settles it.
 */
function releasePendingApprovals(harness) {
  for (const approval of harness.service.listPendingApprovals()) {
    harness.service.resolveApproval(approval.id, { outcome: 'cancelled' });
  }
}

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
    logger: {
      warn() {
        // Route warnings are asserted through events, never through stderr noise.
      },
    },
    on() {
      return () => {};
    },
    inject() {
      return () => {};
    },
  };
  disposers.push(...registerDshWebPanel(ctx, harness.service, { configFile: null }, harness.swarm));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = 'http://127.0.0.1:' + String(server.address().port);
  return {
    baseUrl,
    get(pathname) {
      return fetch(baseUrl + pathname);
    },
    post(pathname, body = {}) {
      return fetch(baseUrl + pathname, {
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

test('the attention inbox aggregates permissions, proposals, open blockers and passed-gate deliverables', async () => {
  const harness = await createHarness();
  let panel;
  let sse;
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'ask_user',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'attention inbox\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
      autonomyMode: 'autonomous',
      verifyCommands: ['node -e "1"'],
    });
    const swarmId = started.swarm.id;
    await harness.swarm.idle(swarmId);

    panel = await startPanelServer(harness);
    sse = openSse(panel.baseUrl + '/agent-mesh/api/events?lite=1');
    await sse.ready;

    // 1. a real worker, because a proposal alone can never own a blocker or a deliverable.
    const worker = await harness.swarm.spawnMember(swarmId, {
      adapterId: 'worker',
      name: 'w1',
      brief: 'deliver the parser result',
      permission: 'workspace_full',
      workspaceMode: 'worktree',
    });
    assert.ok(worker.worktreePath, 'the worker must own a real worktree for the gate');
    await harness.swarm.idle(swarmId);
    await fs.writeFile(path.join(worker.worktreePath, 'pending-change.txt'), 'needs merge\n', 'utf8');

    // 2. proposal: switch to supervised and let the coordinator record a ghost, no session.
    await harness.swarm.setAutonomyMode(swarmId, 'supervised');
    await harness.swarm.send(swarmId, {
      body:
        'SWARM_CALL@coordinator:swarm_spawn:{"idempotency_key":"inbox-proposal","name":"ghost","brief":"draft the migration plan","adapter_id":"worker","permission":"workspace_full","workspace_mode":"worktree"}',
      mentions: ['coordinator'],
    });
    await harness.swarm.idle(swarmId);

    // 3. deliverable: a passed gate whose worktree still holds unmerged work. This must run
    //    before the question: a later directive to the asker is an answer by the operator.
    await harness.swarm.send(swarmId, {
      body:
        'SWARM_CALL@w1:swarm_post:{"idempotency_key":"inbox-result","kind":"result","body":"work is done","mentions":["coordinator"]}',
      mentions: ['w1'],
    });
    await harness.swarm.idle(swarmId);

    // 4. open blocker: a question addressed to the coordinator, never answered afterwards.
    await harness.swarm.send(swarmId, {
      body:
        'SWARM_CALL@w1:swarm_post:{"idempotency_key":"inbox-question","kind":"question","body":"接口签名定了吗？","mentions":["coordinator"]}',
      mentions: ['w1'],
    });
    await harness.swarm.idle(swarmId);

    // 5. permission: the coordinator turn blocks on an ACP tool approval; do not idle yet.
    const approvalSeen = waitFor(
      () => harness.events.find((event) => event.type === 'approval_requested'),
      { label: 'approval_requested' },
    );
    await harness.swarm.send(swarmId, {
      body: 'REQUEST_PERMISSION@coordinator',
      mentions: ['coordinator'],
    });
    const approvalEvent = await approvalSeen;
    const approval = approvalEvent.approval;
    assert.equal(approval.sessionId, coordinator.session.id);

    const detail = harness.swarm.detail(swarmId);
    const question = detail.board.find(
      (message) => message.kind === 'question' && message.sender === 'w1',
    );
    assert.ok(question, 'the worker question must reach the board');
    const gate = detail.gates && detail.gates.w1;
    assert.ok(gate && gate.passed && gate.unmerged, 'the fixture needs a passed, unmerged gate');

    const inbox = harness.swarm.inbox();
    assert.deepEqual(inbox.counts, {
      permission: 1,
      blocker: 1,
      proposal: 1,
      deliverable: 1,
      total: 4,
    });
    assert.deepEqual(
      inbox.items.map((item) => item.kind),
      ['permission', 'blocker', 'proposal', 'deliverable'],
      'the projection sorts by the stable category priority',
    );
    assert.deepEqual(
      inbox.items.map((item) => item.id),
      [
        'permission:' + approval.id,
        'blocker:' + swarmId + ':' + String(question.seq),
        'proposal:' + swarmId + ':ghost',
        'deliverable:' + swarmId + ':w1',
      ],
      'ids are stable and derived only from the source state',
    );

    const permission = inbox.items[0];
    assert.equal(permission.memberName, 'coordinator');
    assert.equal(permission.adapterId, 'coord');
    assert.equal(
      permission.sessionId,
      coordinator.session.id,
      'the permission item keeps its ACP session so a conversation can scope host approvals',
    );
    assert.ok(
      permission.actions.some((action) => action.kind === 'approval' && action.tone === 'allow'),
      'a permission item must expose the allow option directly',
    );
    assert.ok(
      permission.actions.some((action) => action.kind === 'approval' && action.tone === 'deny'),
      'a permission item must expose the reject option directly',
    );
    assert.ok(
      permission.actions.some((action) => action.kind === 'locate'),
      'a mapped permission item can jump to its node',
    );
    const blocker = inbox.items[1];
    assert.equal(blocker.memberName, 'w1');
    assert.equal(blocker.adapterId, 'worker');
    assert.equal(blocker.sessionId, null, 'swarm-anchored rows carry no approval session');
    assert.ok(blocker.summary.includes('接口签名定了吗？'));
    assert.deepEqual(
      blocker.actions.map((action) => action.kind),
      ['reply_blocker', 'locate'],
    );
    const proposal = inbox.items[2];
    assert.equal(proposal.memberName, 'ghost');
    assert.equal(proposal.requestedBy, 'coordinator');
    assert.equal(proposal.sessionId, null);
    assert.deepEqual(
      proposal.actions.map((action) => action.label),
      ['批准并启动', '仅创建停驻', '驳回', '定位节点'],
    );
    const deliverable = inbox.items[3];
    assert.equal(deliverable.memberName, 'w1');
    assert.equal(deliverable.sessionId, null);
    assert.deepEqual(
      deliverable.actions.map((action) => action.kind),
      ['view_diff', 'merge_dry_run', 'locate'],
    );

    // Deterministic: two consecutive projections of unchanged state are deep-equal.
    assert.deepEqual(harness.swarm.inbox().items, inbox.items);

    // 6. HTTP projection (global, narrowed, unknown swarm).
    const globalRes = await panel.get('/agent-mesh/api/inbox');
    assert.equal(globalRes.status, 200);
    const httpInbox = await globalRes.json();
    assert.deepEqual(httpInbox.items, inbox.items);
    assert.deepEqual(httpInbox.counts, inbox.counts);
    assert.ok(httpInbox.generatedAt);
    const narrowed = await (await panel.get('/agent-mesh/api/inbox?swarmId=' + swarmId)).json();
    assert.deepEqual(narrowed.items, inbox.items);
    const unknown = await panel.get('/agent-mesh/api/inbox?swarmId=swarm_deadbeefdeadbeef');
    assert.equal(unknown.status, 404);

    // 7. SSE carries the same projection once per distinct state, never per token.
    await waitFor(() => {
      const frames = inboxFrames(sse.text());
      const last = frames[frames.length - 1];
      return last && last.counts.total === 4;
    }, { label: 'swarm_inbox with all four categories' });
    const frameCount = inboxFrames(sse.text()).length;
    assert.ok(frameCount >= 1);
    assert.equal(sse.failure(), '');

    // 8. Approving the permission through HTTP clears exactly that item and pushes a new frame.
    const allow = approval.options.find((option) => String(option.kind).startsWith('allow'));
    assert.ok(allow, 'the fake ACP agent offers an allow option');
    const decided = await panel.post('/agent-mesh/api/approvals/' + approval.id, {
      outcome: 'selected',
      optionId: allow.optionId,
    });
    assert.equal(decided.status, 200);
    await harness.swarm.idle(swarmId);
    await waitFor(() => {
      const frames = inboxFrames(sse.text());
      const last = frames[frames.length - 1];
      return last && last.counts.permission === 0 && last.counts.total === 3;
    }, { label: 'permission item cleared over SSE' });
    assert.equal(harness.swarm.inbox().counts.permission, 0);

    // 9. Parking the proposal clears the proposal category without a real spawn.
    const parked = await panel.post(
      '/agent-mesh/api/swarms/' + swarmId + '/proposals/approve',
      { names: ['ghost'], mode: 'waiting' },
    );
    assert.equal(parked.status, 200);
    await waitFor(() => harness.swarm.inbox().counts.proposal === 0, {
      label: 'proposal cleared after parking',
    });
    await waitFor(() => {
      const frames = inboxFrames(sse.text());
      const last = frames[frames.length - 1];
      return last && last.counts.proposal === 0 && last.counts.blocker === 1 && last.counts.deliverable === 1;
    }, { label: 'remaining blocker and deliverable survive' });
  } finally {
    sse?.close();
    releasePendingApprovals(harness);
    if (panel) await panel.dispose();
    await harness.dispose();
  }
});

test('a user message in one member session clears only that member open blocker over SSE', async () => {
  const harness = await createHarness();
  let panel;
  let sse;
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });
    const started = await harness.swarm.start({
      coordinatorSessionId: coordinator.session.id,
      goal: 'inbox auto resolve\nNATIVE_TOOL@coordinator',
      allowedAdapters: ['coord', 'worker'],
    });
    const swarmId = started.swarm.id;
    await harness.swarm.idle(swarmId);

    panel = await startPanelServer(harness);
    sse = openSse(panel.baseUrl + '/agent-mesh/api/events?lite=1');
    await sse.ready;

    await harness.swarm.spawnMember(swarmId, {
      adapterId: 'worker',
      name: 'w1',
      brief: 'ask the first question',
      permission: 'workspace_full',
      workspaceMode: 'inherit',
    });
    await harness.swarm.spawnMember(swarmId, {
      adapterId: 'worker',
      name: 'w2',
      brief: 'ask the second question',
      permission: 'workspace_full',
      workspaceMode: 'inherit',
    });
    await harness.swarm.idle(swarmId);

    await harness.swarm.send(swarmId, {
      body:
        'SWARM_CALL@w1:swarm_post:{"idempotency_key":"inbox-q1","kind":"question","body":"w1 needs a decision","mentions":["coordinator"]}',
      mentions: ['w1'],
    });
    await harness.swarm.idle(swarmId);
    await harness.swarm.send(swarmId, {
      body:
        'SWARM_CALL@w2:swarm_post:{"idempotency_key":"inbox-q2","kind":"blocker","body":"w2 needs a decision","mentions":["coordinator"]}',
      mentions: ['w2'],
    });
    await harness.swarm.idle(swarmId);

    assert.equal(harness.swarm.inbox().counts.blocker, 2);
    const before = harness.swarm.detail(swarmId);
    const w1Question = before.board.find(
      (message) => message.kind === 'question' && message.sender === 'w1',
    );
    const w2Question = before.board.find(
      (message) => message.kind === 'blocker' && message.sender === 'w2',
    );
    assert.ok(w1Question && w2Question);
    const w2Member = before.members.find((member) => member.name === 'w2');
    assert.ok(w2Member?.sessionId);

    // The operator types into w2's own conversation: only w2's blocker closes.
    const sent = await panel.post(
      '/agent-mesh/api/sessions/' + encodeURIComponent(w2Member.sessionId) + '/send',
      { prompt: '已在会话里回复：按 A 方案做。' },
    );
    assert.equal(sent.status, 200);

    const after = harness.swarm.inbox();
    assert.equal(after.counts.blocker, 1);
    assert.deepEqual(
      after.items.filter((item) => item.kind === 'blocker').map((item) => item.id),
      ['blocker:' + swarmId + ':' + String(w1Question.seq)],
      'a message to w2 must never close w1 pending question',
    );
    const board = harness.swarm.detail(swarmId).board;
    const acks = board.filter(
      (message) => message.kind === 'ack' && message.replyToSeq === w2Question.seq,
    );
    assert.equal(acks.length, 1, 'exactly one host ack closes the blocker');
    assert.equal(acks[0].sender, null, 'the ack is host origin, not a fake member reply');
    assert.ok(acks[0].body.includes('操作者已在 @w2 的会话中直接回复'));
    assert.deepEqual(acks[0].mentions, ['w2']);

    await waitFor(() => {
      const frames = inboxFrames(sse.text());
      const last = frames[frames.length - 1];
      return (
        last &&
        last.counts.blocker === 1 &&
        last.items.every((item) => item.id !== 'blocker:' + swarmId + ':' + String(w2Question.seq))
      );
    }, { label: 'SSE clears the w2 blocker' });

    // Repeating the same action is a no-op: the ack is already the answer.
    const again = await panel.post(
      '/agent-mesh/api/sessions/' + encodeURIComponent(w2Member.sessionId) + '/send',
      { prompt: '再补充一句。' },
    );
    assert.equal(again.status, 200);
    assert.equal(
      harness.swarm
        .detail(swarmId)
        .board.filter((message) => message.kind === 'ack' && message.replyToSeq === w2Question.seq)
        .length,
      1,
      'a repeated user message must never append a second ack',
    );
    assert.equal(harness.swarm.inbox().counts.blocker, 1);

    // A question the member posts *during* the operator's turn is new information: the cutoff
    // captured before the message must leave it open instead of pre-answering it.
    const followUp = await panel.post(
      '/agent-mesh/api/sessions/' + encodeURIComponent(w2Member.sessionId) + '/send',
      {
        prompt:
          '继续。SWARM_CALL@w2:swarm_post:{"idempotency_key":"inbox-q2-followup","kind":"question","body":"w2 follow-up question","mentions":["coordinator"]}',
      },
    );
    assert.equal(followUp.status, 200);
    await harness.swarm.idle(swarmId);
    const afterFollowUp = harness.swarm.detail(swarmId);
    const followUpQuestion = afterFollowUp.board.find(
      (message) => message.kind === 'question' && message.sender === 'w2',
    );
    assert.ok(followUpQuestion, 'the member can post a new question during its turn');
    assert.ok(followUpQuestion.seq > w2Question.seq);
    assert.equal(
      afterFollowUp.board.filter(
        (message) => message.kind === 'ack' && message.replyToSeq === followUpQuestion.seq,
      ).length,
      0,
      'a question newer than the operator message must stay open',
    );
    assert.equal(harness.swarm.inbox().counts.blocker, 2);

    // The other member's own conversation still clears its own item, leaving the new question.
    const w1Member = before.members.find((member) => member.name === 'w1');
    assert.ok(w1Member?.sessionId);
    const sentW1 = await panel.post(
      '/agent-mesh/api/sessions/' + encodeURIComponent(w1Member.sessionId) + '/send',
      { prompt: 'w1 也回复了。' },
    );
    assert.equal(sentW1.status, 200);
    assert.equal(harness.swarm.inbox().counts.blocker, 1);
    assert.deepEqual(
      harness.swarm.inbox().items
        .filter((item) => item.kind === 'blocker')
        .map((item) => item.id),
      ['blocker:' + swarmId + ':' + String(followUpQuestion.seq)],
    );
    assert.deepEqual(
      harness.swarm
        .detail(swarmId)
        .board.filter((message) => message.kind === 'ack' && message.replyToSeq === w1Question.seq)
        .map((message) => message.sender),
      [null],
    );

    // A final message to w2 answers the follow-up too.
    const finalSend = await panel.post(
      '/agent-mesh/api/sessions/' + encodeURIComponent(w2Member.sessionId) + '/send',
      { prompt: '补充回复。' },
    );
    assert.equal(finalSend.status, 200);
    assert.equal(harness.swarm.inbox().counts.blocker, 0);
    await waitFor(() => {
      const frames = inboxFrames(sse.text());
      const last = frames[frames.length - 1];
      return last && last.counts.blocker === 0;
    }, { label: 'SSE clears the last blocker' });
    assert.equal(sse.failure(), '');
  } finally {
    sse?.close();
    releasePendingApprovals(harness);
    if (panel) await panel.dispose();
    await harness.dispose();
  }
});

test('a paused pair edge is one inbox item that an operator release or a lifted cap closes', async () => {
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
      goal: 'pair breaker controls',
      loopPolicy: { pairHardCap: 1 },
      allowedAdapters: ['coord', 'worker'],
    });
    const swarmId = started.swarm.id;
    await harness.swarm.idle(swarmId);
    panel = await startPanelServer(harness);
    await harness.swarm.spawnMember(swarmId, {
      adapterId: 'worker',
      name: 'w1',
      brief: 'report back twice',
      permission: 'workspace_full',
      workspaceMode: 'inherit',
    });
    await harness.swarm.idle(swarmId);

    const handoff = async (key) => {
      await harness.swarm.send(swarmId, {
        body:
          'SWARM_CALL@w1:swarm_post:{"idempotency_key":"' + key +
          '","kind":"handoff","body":"w1 reports back","mentions":["coordinator"]}',
        mentions: ['w1'],
      });
      await harness.swarm.idle(swarmId);
    };
    const pairKey = 'coordinator|w1';
    const breakerId = 'breaker:' + swarmId + ':' + pairKey;
    const pausedEdge = () => harness.swarm.detail(swarmId).edges.find((edge) => edge.pairKey === pairKey);

    // Hop 2 exceeds the cap of 1: the edge pauses and surfaces as exactly one inbox item; the
    // host's breaker post on the board is history, never a second (unclosable) item.
    await handoff('pb-1');
    await handoff('pb-2');
    assert.equal(pausedEdge()?.paused, true);
    assert.equal(pausedEdge()?.pauseReason, 'PAIR_HARD_CAP');
    const tripped = harness.swarm.inbox();
    assert.equal(tripped.counts.blocker, 1);
    const item = tripped.items.find((entry) => entry.id === breakerId);
    assert.ok(item, 'the paused edge is an inbox item');
    assert.equal(item.memberName, 'w1');
    assert.deepEqual(
      item.actions.map((action) => action.kind),
      ['release_breaker', 'locate'],
    );
    assert.equal(item.actions[0].pairKey, pairKey);

    const released = await panel.post(
      '/agent-mesh/api/swarms/' + encodeURIComponent(swarmId) + '/edges/release',
      { pairKey },
    );
    assert.equal(released.status, 200);
    const releasedBody = await released.json();
    assert.deepEqual(releasedBody.releasedPairs, [pairKey]);
    assert.equal(releasedBody.edges.find((edge) => edge.pairKey === pairKey).paused, false);
    assert.equal(harness.swarm.inbox().counts.blocker, 0);
    const note = harness.swarm
      .detail(swarmId)
      .board.find((message) => message.kind === 'status_update' && message.sender === null);
    assert.ok(note?.body.includes('操作者已解除 @coordinator ↔ @w1 的熔断'));
    assert.deepEqual(note.mentions, ['coordinator']);
    assert.ok(harness.events.some((event) => event.type === 'swarm_edges' && event.swarmId === swarmId));

    // Trip it again, then turn the cap off at runtime: the edge reopens in the same call.
    await handoff('pb-3');
    await handoff('pb-4');
    assert.equal(pausedEdge()?.paused, true);
    const lifted = await panel.post(
      '/agent-mesh/api/swarms/' + encodeURIComponent(swarmId) + '/loop-policy',
      { pairHardCap: 0 },
    );
    assert.equal(lifted.status, 200);
    const liftedBody = await lifted.json();
    assert.equal(liftedBody.swarm.loopPolicy.pairHardCap, 0);
    assert.deepEqual(liftedBody.releasedPairs, [pairKey]);
    assert.equal(harness.swarm.inbox().counts.blocker, 0);
    await handoff('pb-5');
    await handoff('pb-6');
    assert.equal(pausedEdge()?.paused, false, 'no cap, no pair breaker');

    // Bad input fails closed instead of silently keeping (or dropping) a limit.
    for (const bad of [{ pairHardCap: 'many' }, { pairHardCap: -1 }, { bogus: 3 }]) {
      const res = await panel.post(
        '/agent-mesh/api/swarms/' + encodeURIComponent(swarmId) + '/loop-policy',
        bad,
      );
      assert.equal(res.status, 400, JSON.stringify(bad));
    }
    const ghost = await panel.post(
      '/agent-mesh/api/swarms/' + encodeURIComponent(swarmId) + '/edges/release',
      { pairKey: 'ghost|w1' },
    );
    assert.equal(ghost.status, 404);
  } finally {
    releasePendingApprovals(harness);
    if (panel) await panel.dispose();
    await harness.dispose();
  }
});
