import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { SwarmMcpHttpServer } from '@agent-mesh/swarm-mcp';
import { AgentMeshService, SwarmService, createSwarmMcpDispatcher } from '../dist/index.js';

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
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-wp3-root-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Agent Mesh WP3 Test']);
  await git(repo, ['config', 'user.email', 'wp3@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# WP3 Repo\n', 'utf8');
  await git(repo, ['add', 'README.md']);
  await git(repo, ['commit', '-m', 'init']);
  return { repo, root };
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

async function waitFor(predicate, { timeoutMs = 20_000, intervalMs = 25, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

/** Posts JSON without touching `fetch`, so a test can count the plugin's own HTTP hops. */
function postJson(url, headers, body) {
  const target = new URL(url);
  const payload = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: target.hostname,
        port: target.port,
        path: target.pathname + target.search,
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'content-length': Buffer.byteLength(payload),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null });
        });
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
}

function swarmEntry(record) {
  return (record.mcpServers ?? []).find((entry) => entry?.name === 'agent-mesh-swarm') ?? null;
}

function authHeader(entry) {
  const header = (entry.headers ?? []).find(
    (h) => String(h.name).toLowerCase() === 'authorization',
  );
  return header?.value ?? '';
}

async function mcpTool(entry, name, args) {
  const res = await postJson(entry.url, { authorization: authHeader(entry) }, {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: args },
  });
  const result = res.body?.result;
  return {
    isError: Boolean(result?.isError),
    text: result?.content?.[0]?.text ?? '',
    json: result && !result.isError ? JSON.parse(result.content[0].text) : null,
  };
}

function spawnArgs(name, overrides = {}) {
  return {
    idempotency_key: `spawn-${name}`,
    name,
    brief: `brief for ${name}`,
    adapter_id: 'worker',
    permission: 'workspace_full',
    workspace_mode: 'inherit',
    ...overrides,
  };
}

async function createHarness(options = {}) {
  const { repo, root } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-wp3-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-wp3-state-'));
  process.env.FAKE_SWARM_LOG_DIR = logDir;
  if (options.sessionNewDelayMs) {
    process.env.FAKE_SWARM_SESSION_NEW_DELAY_MS = String(options.sessionNewDelayMs);
  }
  if (options.sessionCloseDelayMs) {
    process.env.FAKE_SWARM_SESSION_CLOSE_DELAY_MS = String(options.sessionCloseDelayMs);
  }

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
  if (options.registerProvider !== false) {
    service.addSessionMcpProvider(swarm);
  }
  const events = [];
  const unsubscribers = [
    swarm.subscribe((event) => events.push(event)),
    service.subscribe((event) => events.push(event)),
  ];

  return {
    repo,
    service,
    swarm,
    events,
    logs: () => readLog(logDir),
    async dispose() {
      for (const unsubscribe of unsubscribers) unsubscribe();
      await swarm.dispose().catch(() => {});
      await service.dispose().catch(() => {});
      delete process.env.FAKE_SWARM_LOG_DIR;
      delete process.env.FAKE_SWARM_SESSION_NEW_DELAY_MS;
      delete process.env.FAKE_SWARM_SESSION_CLOSE_DELAY_MS;
      await fs.rm(root, { recursive: true, force: true }).catch(() => {});
      await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
      await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

async function startSwarm(harness, loopPolicy) {
  const coordinator = await harness.service.spawnSession({
    adapterId: 'coord',
    cwd: harness.repo,
    permissionPolicy: 'auto_allow',
  });
  const started = await harness.swarm.start({
    coordinatorSessionId: coordinator.session.id,
    goal: 'wp3 goal',
    ...(loopPolicy ? { loopPolicy } : {}),
    allowedAdapters: ['coord', 'worker'],
  });
  await harness.swarm.idle(started.swarm.id);
  const record = await waitFor(
    async () =>
      (await harness.logs()).find(
        (r) => r.type === 'session_new' && r.sessionId === coordinator.session.acpSessionId,
      ),
    { label: 'the coordinator session record' },
  );
  return { coordinator, swarmId: started.swarm.id, entry: swarmEntry(record) };
}

test('a session without the swarm endpoint cannot start a swarm and is never killed and respawned', async () => {
  // The session is created while no swarm provider is registered, so it has no gateway entry.
  const harness = await createHarness({ registerProvider: false });
  try {
    const coordinator = await harness.service.spawnSession({
      adapterId: 'coord',
      cwd: harness.repo,
      permissionPolicy: 'auto_allow',
    });

    await assert.rejects(
      () =>
        harness.swarm.start({
          coordinatorSessionId: coordinator.session.id,
          goal: 'must fail explicitly',
          allowedAdapters: ['coord'],
        }),
      /no Agent Mesh swarm MCP endpoint/,
    );

    assert.equal(
      harness.events.filter((event) => event.type === 'session_closed').length,
      0,
      'the historical session must not be killed',
    );
    assert.equal(
      harness.events.filter((event) => event.type === 'session_spawned').length,
      1,
      'only the entry session itself was ever spawned; no replacement session may appear',
    );
    const view = harness.service.getSession(coordinator.session.id);
    assert.equal(view.session.status, 'idle', 'the entry session stays alive');
  } finally {
    await harness.dispose();
  }
});

test('a worktree member adopts the prewarmed slot: real worktree, rebound slot token, one process', async () => {
  const harness = await createHarness();
  try {
    const { swarmId, entry } = await startSwarm(harness);
    // One slot per allowed adapter; both must be warm before the member takes one.
    await waitFor(() => harness.service.warmPoolStats().idle >= 2, {
      label: 'both prewarmed slots',
    });
    const before = await git(harness.repo, ['worktree', 'list', '--porcelain']);

    const spawned = await mcpTool(entry, 'swarm_spawn', spawnArgs('w1', { workspace_mode: 'worktree' }));
    assert.equal(spawned.isError, false, spawned.text);

    const member = harness.swarm.detail(swarmId).members.find((m) => m.name === 'w1');
    assert.ok(member.sessionId, 'the member owns a real ACP session');
    assert.ok(member.worktreePath && member.branch);
    assert.ok(
      before.replace(/\\/g, '/').toLowerCase().includes(member.worktreePath.replace(/\\/g, '/').toLowerCase()),
      'the member runs in the worktree that was prebuilt at swarm start',
    );

    const stats = harness.service.warmPoolStats();
    assert.equal(stats.counters.hits, 1, 'the member took the warm entry');
    assert.equal(stats.counters.misses, 0);

    const logs = await harness.logs();
    const memberRecords = logs.filter(
      (r) =>
        r.type === 'session_new' &&
        r.cwd &&
        path.resolve(r.cwd).toLowerCase() === path.resolve(member.worktreePath).toLowerCase(),
    );
    assert.equal(memberRecords.length, 1, 'the adopted process started exactly one session');

    // The slot token was issued unbound; after the handoff it must resolve to this member.
    const memberEntry = swarmEntry(memberRecords[0]);
    assert.ok(memberEntry);
    const status = await mcpTool(memberEntry, 'swarm_status', {});
    assert.equal(status.isError, false, status.text);
    assert.equal(status.json.you.name, 'w1');

    await harness.swarm.idle(swarmId);
  } finally {
    await harness.dispose();
  }
});

test('standby ACP peers start without prompts and complete a four-turn direct review', async () => {
  const harness = await createHarness();
  try {
    const { swarmId, entry } = await startSwarm(harness);
    const stats = () => harness.swarm.metrics(swarmId);
    const detail = () => harness.swarm.detail(swarmId);
    const before = detail().budget.used;
    const invalid = await mcpTool(entry, 'swarm_spawn', spawnArgs('bad', { standby: 'true' }));
    assert.equal(invalid.isError, true);
    for (const name of ['c', 'b']) {
      const args = spawnArgs(name, { permission: 'read_only', standby: true, brief: `ROLE_${name}` });
      const created = await mcpTool(entry, 'swarm_spawn', args);
      assert.equal(created.isError, false, created.text);
      assert.equal(created.json.state, 'waiting');
      const retry = await mcpTool(entry, 'swarm_spawn', args);
      assert.equal(retry.json.replayed, true);
      const conflict = await mcpTool(entry, 'swarm_spawn', { ...args, standby: false });
      assert.equal(conflict.isError, true);
    }
    await harness.swarm.idle(swarmId);
    const logs = await harness.logs();
    assert.equal(logs.filter(x => x.type === 'prompt').length, 1);
    assert.equal(detail().budget.used, before);
    const id = name => harness.service.getSession(detail().members.find(m => m.name === name).sessionId).session.acpSessionId;
    const actor = name => swarmEntry(logs.find(x => x.type === 'session_new' && x.sessionId === id(name)));
    const prompts = async name => (await harness.logs()).filter(x => x.type === 'prompt' && x.sessionId === id(name));
    const post = async (from, kind, body, params) => {
      const out = await mcpTool(from, 'swarm_post', { kind, body, idempotency_key: body, ...params });
      assert.equal(out.isError, false, out.text);
      await harness.swarm.idle(swarmId);
      return out.json.seq;
    };
    await post(entry, 'status_update', 'quiet', { mentions: ['b'] });
    assert.equal(stats().runtime.totals.attempts, 1);
    const assignment = await post(entry, 'directive', 'CHECK_SUM', { mentions: ['b'], reviewer: 'c' });
    const work = await prompts('b');
    assert.equal(work.length, 1);
    assert.match(work[0].text, /ROLE_b.*CHECK_SUM/s);
    assert.equal((await prompts('c')).length, 0);
    const submission = await post(actor('b'), 'review_request', 'SUM_19', {
      reply_to_seq: assignment, review_action: 'submit', artifact_ref: 'rev1',
    });
    const review = await prompts('c');
    assert.equal(review.length, 1);
    assert.match(review[0].text, /ROLE_c.*SUM_19.*<review_contract>/s);
    await post(actor('c'), 'result', 'PASS_19', { reply_to_seq: submission, review_action: 'pass' });
    assert.equal(stats().reviews.firstPass, 1);
    assert.equal(stats().runtime.totals.attempts, 4);
    assert.equal(stats().runtime.totals.dispatches, 4);
    assert.equal(stats().runtime.totals.startups, 2);
    assert.equal((await prompts('coordinator')).length, 2);
  } finally {
    await harness.dispose();
  }
});

test('failed criteria lookup keeps the unsent review pending for retry', async t => {
  const harness = await createHarness();
  try {
    const { swarmId, entry } = await startSwarm(harness);
    const detail = () => harness.swarm.detail(swarmId);
    for (const name of ['owner', 'judge']) {
      const r = await mcpTool(entry, 'swarm_spawn', spawnArgs(name, { permission: 'read_only', standby: true }));
      assert.equal(r.isError, false, r.text);
    }
    const sessionOf = name => detail().members.find(m => m.name === name).sessionId;
    const nativeId = name => harness.service.getSession(sessionOf(name)).session.acpSessionId;
    const actor = async name => {
      const id = nativeId(name);
      return swarmEntry((await harness.logs()).find(x => x.type === 'session_new' && x.sessionId === id));
    };
    const post = async (from, kind, body, options) => {
      const r = await mcpTool(from, 'swarm_post', { kind, body, idempotency_key: body, ...options });
      assert.equal(r.isError, false, r.text);
      await harness.swarm.idle(swarmId);
      return r.json.seq;
    };
    const task = await post(entry, 'directive', 'verify retry', { mentions: ['owner'], reviewer: 'judge' });
    const store = harness.swarm.runtimes.get(swarmId).store;
    const judge = () => store.getMember('judge');
    const before = judge().deliveredSeq;
    const native = nativeId('judge');
    const prompts = async () => (await harness.logs()).filter(x => x.type === 'prompt' && x.sessionId === native);
    const read = store.readMessage.bind(store);
    const lookup = t.mock.method(store, 'readMessage', seq => {
      if (seq === task && judge().state === 'working') throw new Error('criteria archive unavailable');
      return read(seq);
    });
    const step = await post(await actor('owner'), 'review_request', 'evidence-retry', {
      review_action: 'submit', reply_to_seq: task, artifact_ref: 'v1',
    });
    lookup.mock.restore();
    assert.match(judge().lastError, /criteria archive unavailable/);
    assert.equal((await prompts()).length, 0);
    assert.equal(judge().deliveredSeq, before);
    await post(entry, 'directive', 'please retry', { mentions: ['judge'] });
    const delivered = await prompts();
    assert.equal(delivered.length, 1);
    assert.match(delivered[0].text, /verify retry/);
    assert.match(delivered[0].text, /evidence-retry/);
    assert.ok(delivered[0].text.includes(`reply_to_seq=${step}`));
  } finally {
    await harness.dispose();
  }
});

test('manual rollover does not carry a prior review into a different assignment', async () => {
  const harness = await createHarness();
  try {
    const { swarmId, entry } = await startSwarm(harness);
    const detail = () => harness.swarm.detail(swarmId);
    for (const name of ['owner', 'judge']) {
      const r = await mcpTool(entry, 'swarm_spawn', spawnArgs(name, { permission: 'read_only', standby: true }));
      assert.equal(r.isError, false, r.text);
    }
    const sessionOf = name => detail().members.find(m => m.name === name).sessionId;
    const nativeId = name => harness.service.getSession(sessionOf(name)).session.acpSessionId;
    const actor = async name => {
      const id = nativeId(name);
      return swarmEntry((await harness.logs()).find(x => x.type === 'session_new' && x.sessionId === id));
    };
    const post = async (from, kind, body, options) => {
      const r = await mcpTool(from, 'swarm_post', { kind, body, idempotency_key: body, ...options });
      assert.equal(r.isError, false, r.text);
      await harness.swarm.idle(swarmId);
      return r.json.seq;
    };
    const assign = label => post(entry, 'directive', `criteria-${label}`, { mentions: ['owner'], reviewer: 'judge' });
    const submit = async (task, label) => post(await actor('owner'), 'review_request', `work-${label}`, {
      review_action: 'submit', reply_to_seq: task, artifact_ref: `${label}-v1`,
    });
    const first = await submit(await assign('first'), 'first');
    await post(await actor('judge'), 'result', 'pass-first', { review_action: 'pass', reply_to_seq: first });
    await harness.swarm.rolloverMember(swarmId, 'judge', { handoff: 'OLD_REVIEW_ONLY' });
    const id = nativeId('judge');
    await submit(await assign('second'), 'second');
    const turns = (await harness.logs()).filter(x => x.type === 'prompt' && x.sessionId === id);
    assert.equal(turns.length, 1);
    assert.match(turns[0].text, /criteria-second/);
    assert.match(turns[0].text, /work-second/);
    assert.doesNotMatch(turns[0].text, /OLD_REVIEW_ONLY|criteria-first|pass-first/);
  } finally {
    await harness.dispose();
  }
});

test('two owners and two independent reviewers see their own evidence, not peer reasoning', async () => {
  const harness = await createHarness();
  try {
    const { swarmId, entry } = await startSwarm(harness);
    const detail = () => harness.swarm.detail(swarmId);
    for (const name of ['owner1', 'owner2', 'judge1', 'judge2']) {
      const r = await mcpTool(entry, 'swarm_spawn', spawnArgs(name, { permission: 'read_only', standby: true }));
      assert.equal(r.isError, false, r.text);
    }
    const sessionOf = name => detail().members.find(m => m.name === name).sessionId;
    const nativeId = name => harness.service.getSession(sessionOf(name)).session.acpSessionId;
    const firstJudgeSession = sessionOf('judge1');
    const firstJudgeNative = nativeId('judge1');
    const actor = async name => {
      const id = nativeId(name);
      return swarmEntry((await harness.logs()).find(x => x.type === 'session_new' && x.sessionId === id));
    };
    const post = async (from, kind, body, options) => {
      const r = await mcpTool(from, 'swarm_post', { kind, body, idempotency_key: body, ...options });
      assert.equal(r.isError, false, r.text);
      await harness.swarm.idle(swarmId);
      return r.json.seq;
    };
    const checks = [
      ['owner1', 'judge1', 'functional'],
      ['owner2', 'judge1', 'integration'],
      ['owner1', 'judge2', 'compatibility'],
    ];
    for (const [owner, reviewer, scope] of checks) {
      const task = await post(entry, 'directive', `criteria-${scope}`, { mentions: [owner], reviewer });
      const submit = await post(await actor(owner), 'review_request', `work-${scope}`, {
        review_action: 'submit', reply_to_seq: task, artifact_ref: `${owner}-v1`,
      });
      await post(await actor(reviewer), 'result', `pass-${scope}`, { review_action: 'pass', reply_to_seq: submit });
    }
    const trace = await harness.logs();
    const prompts = name => {
      const id = harness.service.getSession(detail().members.find(m => m.name === name).sessionId).session.acpSessionId;
      return trace.filter(x => x.type === 'prompt' && x.sessionId === id).map(x => x.text);
    };
    assert.notEqual(sessionOf('judge1'), firstJudgeSession);
    assert.notEqual(nativeId('judge1'), firstJudgeNative);
    const previous = trace.filter(x => x.type === 'prompt' && x.sessionId === firstJudgeNative);
    assert.equal(previous.length, 1);
    const first = previous[0].text;
    const [second] = prompts('judge1');
    assert.equal(prompts('judge1').length, 1);
    assert.match(second, /Fresh independent review/);
    assert.match(second, /<review_contract>/);
    assert.equal(detail().members.find(m => m.name === 'judge1').sessionHistory.length, 2);
    assert.match(first, /criteria-functional/);
    assert.match(second, /criteria-integration/);
    assert.doesNotMatch(second, /criteria-functional|work-functional|pass-functional/);
    const [independent] = prompts('judge2');
    assert.match(independent, /criteria-compatibility/);
    assert.match(independent, /work-compatibility/);
    assert.doesNotMatch(independent, /(?:pass|work|criteria)-(?:functional|integration)/);
    assert.doesNotMatch(prompts('coordinator').join(' '), /work-(?:functional|integration|compatibility)/);
    const reviews = harness.swarm.metrics(swarmId).reviews;
    assert.equal(reviews.firstPass, 3);
    assert.equal(reviews.pending, 0);
    assert.equal(detail().members.length, 5);
  } finally {
    await harness.dispose();
  }
});

async function runReviewPath(viaCoordinator, rounds = 2) {
  const harness = await createHarness();
  try {
    // Only the extended fixture opts into extra reviews. Keep all production defaults and breakers.
    const policy = rounds > 2 ? { maxReviewRoundsPerPair: rounds } : undefined;
    const { swarmId, entry, coordinator } = await startSwarm(harness, policy);
    const idle = () => harness.swarm.idle(swarmId);
    for (const name of ['b', 'c']) {
      const args = spawnArgs(name, name === 'c' ? { permission: 'read_only' } : {});
      const created = await mcpTool(entry, 'swarm_spawn', args);
      assert.equal(created.isError, false, created.text);
    }
    await idle();
    const logs = await harness.logs();
    const id = (name) => harness.service.getSession(harness.swarm.detail(swarmId).members
      .find((m) => m.name === name).sessionId).session.acpSessionId;
    const token = (name) => swarmEntry(logs.find((r) => r.type === 'session_new' && r.sessionId === id(name)));
    const b = token('b'), c = token('c');
    const post = async (actor, body, kind, fields) => {
      const result = await mcpTool(actor, 'swarm_post', { idempotency_key: body, kind, body, ...fields });
      assert.equal(result.isError, false, result.text);
      await idle();
      return result.json;
    };
    const prompts = async (sessionId) => (await harness.logs()).filter((r) => r.type === 'prompt' && r.sessionId === sessionId);
    const coord = coordinator.session.acpSessionId;
    const before = (await prompts(coord)).length;
    const metrics = () => harness.swarm.metrics(swarmId);
    const coordStats = () => metrics().runtime.members.find((m) => m.role === 'coordinator');
    const sample = () => ({
      sends: metrics().runtime.totals.attempts,
      prompts: metrics().runtime.totals.promptChars,
      coordinator: coordStats()?.attempts ?? 0,
      coordinatorChars: coordStats()?.promptChars ?? 0,
      coordinatorBody: coordStats()?.bodyChars ?? 0,
    });
    const difference = (initial) => Object.fromEntries(Object.entries(sample()).map(([k,v]) => [k, v - initial[k]]));
    const initial = sample();
    // Simulate independent checks on the long path; use identical payloads on both routes.
    const submission = (n) => `PRIVATE_rev${n}${rounds > 2 ? ' NATIVE_TOOL@c' : ''}`;
    const defect = (n) => rounds > 2 ? `PRIVATE_DEFECT_${n} NATIVE_TOOL@coordinator` : 'PRIVATE_DEFECT';
    if (viaCoordinator) {
      const forward = async (actor, to, kind, body, key) => post(actor, body, kind, {
        mentions: [to], idempotency_key: key,
      });
      await forward(entry, 'b', 'directive', 'CHECK_LOGIN', 'assign');
      for (let n = 1; n <= rounds; n++) {
        await forward(b, 'coordinator', 'result', submission(n), `v${n}`);
        await forward(entry, 'c', 'review_request', submission(n), `relay${n}`);
        if (n === rounds) break;
        await forward(c, 'coordinator', 'handoff', defect(n), `defect${n}`);
        await forward(entry, 'b', 'handoff', defect(n), `relay-defect${n}`);
      }
      await forward(c, 'coordinator', 'result', 'CHECK_PASSED', 'pass');
      const relay = difference(initial);
      assert.equal(relay.sends, 4 * rounds);
      assert.equal(relay.coordinator, 2 * rounds);
      assert.match((await prompts(coord)).at(-1).text, /CHECK_PASSED/);
      return relay;
    }
    const task = await post(entry, 'CHECK_LOGIN', 'directive', { mentions: ['b'], reviewer: 'c' });
    let step = task;
    for (let n = 1; n <= rounds; n++) {
      step = await post(b, submission(n), 'review_request', {
        reply_to_seq: step.seq, review_action: 'submit', artifact_ref: `rev${n}`,
      });
      assert.deepEqual(step.plannedWakes.map((w) => w.memberName), ['c']);
      const reviewPrompt = (await prompts(id('c'))).at(-1).text;
      assert.ok(reviewPrompt.includes(`Review #${task.seq} submit b→c revision=rev${n}`));
      assert.ok(reviewPrompt.includes('review_action=pass'));
      assert.ok(reviewPrompt.includes(`reply_to_seq=${step.seq}`));
      assert.ok(reviewPrompt.includes(`criteria #${task.seq}`));
      assert.ok(reviewPrompt.includes('review_action=changes'));
      assert.equal(reviewPrompt.includes('Burden of proof'), n === 1);
      assert.equal(reviewPrompt.includes('Recheck read-only'), n > 1);
      assert.equal((await prompts(coord)).length, before);
      if (n === rounds) break;
      step = await post(c, defect(n), 'handoff', { reply_to_seq: step.seq, review_action: 'changes' });
      assert.deepEqual(step.plannedWakes.map((w) => w.memberName), ['b']);
    }
    const result = await post(c, 'CHECK_PASSED', 'result', { reply_to_seq: step.seq, review_action: 'pass' });
    assert.deepEqual(result.plannedWakes.map((w) => w.memberName), ['coordinator']);
    const turns = await prompts(coord);
    assert.equal(turns.length, before + 1);
    assert.match(turns.at(-1).text, new RegExp(`revision=rev${rounds}\\b.*CHECK_PASSED`, 's'));
    assert.doesNotMatch(turns.at(-1).text, /PRIVATE_/);
    const original = await mcpTool(c, 'swarm_read_board', { from_seq: task.seq, to_seq: task.seq });
    assert.equal(original.json[0].body, 'CHECK_LOGIN');
    const direct = difference(initial);
    assert.equal(direct.sends, 2 * rounds + 1);
    assert.equal(direct.coordinator, 1);
    assert.equal(direct.coordinatorBody, 'CHECK_PASSED'.length);
    const { reviews, runtime } = metrics();
    assert.equal(reviews.passedAfterRework, 1);
    assert.equal(reviews.firstPass, 0);
    assert.equal(reviews.submitted, rounds);
    assert.equal(reviews.returned, rounds - 1);
    assert.equal(reviews.pending, 0);
    assert.ok(reviews.meanAssignmentToPassMs >= 0);
    assert.equal(runtime.totals.reportedUsage, null);
    assert.equal(runtime.totals.inFlight, 0);
    assert.doesNotMatch(JSON.stringify(metrics()), /CHECK_LOGIN|PRIVATE_|CHECK_PASSED/);
    assert.equal(coordStats().promptChars, turns.reduce((n, turn) => n + turn.text.length, 0));
    assert.equal(runtime.totals.promptChars, (await harness.logs())
      .filter((row) => row.type === 'prompt').reduce((n, row) => n + row.text.length, 0));
    return direct;
  } finally {
    await harness.dispose();
  }
}

test('assigned MCP review delivers revision and feedback only to peers, then wakes coordinator once', async () => {
  const direct = await runReviewPath(false);
  const relay = await runReviewPath(true);
  assert.ok(direct.coordinatorBody < relay.coordinatorBody);
  assert.ok(direct.prompts < 4591, 'same one-return fixture before protocol compaction');
  console.info('METRICS_SAMPLE', JSON.stringify({ direct, relay }));
});

test('three returns keep review traffic between peers until the exact last revision passes', async () => {
  const direct = await runReviewPath(false, 4);
  const relay = await runReviewPath(true, 4);
  assert.ok(direct.coordinatorBody < relay.coordinatorBody);
  assert.ok(direct.prompts < 8803, 'same three-return fixture before protocol compaction');
  assert.ok(direct.prompts < relay.prompts);
  console.info('REWORK_SAMPLE', JSON.stringify({ direct, relay }));
});

test('three concurrent swarm_spawn calls create their sessions in parallel', async () => {
  const harness = await createHarness({ sessionNewDelayMs: 500 });
  try {
    const { swarmId, entry } = await startSwarm(harness);

    const results = await Promise.all(
      ['w1', 'w2', 'w3'].map((name) => mcpTool(entry, 'swarm_spawn', spawnArgs(name))),
    );
    for (const result of results) {
      assert.equal(result.isError, false, result.text);
    }

    const members = harness.swarm.detail(swarmId).members.filter((m) => m.role === 'worker');
    assert.equal(members.length, 3);
    const acpIds = members.map((m) => harness.service.getSession(m.sessionId).session.acpSessionId);
    const records = (await harness.logs()).filter(
      (r) => r.type === 'session_new' && acpIds.includes(r.sessionId),
    );
    assert.equal(records.length, 3);

    const spread = Math.max(...records.map((r) => r.at)) - Math.min(...records.map((r) => r.at));
    assert.ok(
      spread < 500,
      `the three sessions must start together, not one after another (spread ${spread}ms)`,
    );
  } finally {
    await harness.dispose();
  }
});

test('shutdown closes member sessions in parallel', async () => {
  const harness = await createHarness({ sessionCloseDelayMs: 400 });
  try {
    const { swarmId, entry } = await startSwarm(harness);
    for (const name of ['w1', 'w2', 'w3']) {
      const result = await mcpTool(entry, 'swarm_spawn', spawnArgs(name));
      assert.equal(result.isError, false, result.text);
    }
    await harness.swarm.idle(swarmId);

    const members = harness.swarm.detail(swarmId).members.filter((m) => m.role === 'worker');
    const acpIds = members.map((m) => harness.service.getSession(m.sessionId).session.acpSessionId);

    await harness.swarm.shutdown(swarmId);

    const records = (await harness.logs()).filter(
      (r) => r.type === 'session_close' && acpIds.includes(r.sessionId),
    );
    assert.equal(records.length, 3, 'every member session was closed');
    const spread = Math.max(...records.map((r) => r.at)) - Math.min(...records.map((r) => r.at));
    assert.ok(
      spread < 400,
      `member sessions must be closed together, not one after another (spread ${spread}ms)`,
    );
  } finally {
    await harness.dispose();
  }
});

test('a duplicate member name with a new idempotency key still fails with CONFLICT and creates no second session', async () => {
  const harness = await createHarness();
  try {
    const { swarmId, entry } = await startSwarm(harness);
    const first = await mcpTool(entry, 'swarm_spawn', spawnArgs('w1'));
    assert.equal(first.isError, false, first.text);

    const sessionsBefore = harness.service.listSessions().length;
    // #12: the identical key+payload is an idempotent replay; a fresh key is what still conflicts.
    const replay = await mcpTool(
      entry,
      'swarm_spawn',
      spawnArgs('w1', { idempotency_key: 'spawn-w1-again' }),
    );
    assert.equal(replay.isError, true, 'a second spawn of the same name must fail');
    assert.match(replay.text, /already exists/);

    assert.equal(
      harness.swarm.detail(swarmId).members.filter((m) => m.role === 'worker').length,
      1,
    );
    assert.equal(harness.service.listSessions().length, sessionsBefore);
  } finally {
    await harness.dispose();
  }
});

test('swarm events carry the appended incremental payload', async () => {
  const harness = await createHarness();
  try {
    const { swarmId, entry } = await startSwarm(harness);
    await mcpTool(entry, 'swarm_spawn', spawnArgs('w1'));
    await harness.swarm.idle(swarmId);

    const started = harness.events.find((event) => event.type === 'swarm_started');
    assert.ok(started);
    assert.ok(Array.isArray(started.members) && started.members.length >= 1);
    assert.equal(typeof started.budget.remaining, 'number');
    assert.equal(typeof started.coordinatorSessionId, 'string');

    const posted = harness.events.filter((event) => event.type === 'swarm_board_posted');
    assert.ok(posted.length >= 1);
    for (const event of posted) {
      assert.ok(Array.isArray(event.breakerMessages));
      assert.equal(typeof event.boardHeadSeq, 'number');
    }

    const turns = harness.events.filter((event) => event.type === 'swarm_turn');
    assert.ok(turns.length >= 1);
    for (const event of turns) {
      assert.ok('sessionId' in event, 'every turn event names the session it ran on');
    }
    assert.ok(harness.swarm.detail(swarmId).members.length >= 2);
  } finally {
    await harness.dispose();
  }
});

test('a bound member tool call is dispatched in-process, with no second HTTP hop', async () => {
  const harness = await createHarness();
  try {
    const { entry } = await startSwarm(harness);

    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (...args) => {
      fetchCalls += 1;
      return originalFetch(...args);
    };
    try {
      const status = await mcpTool(entry, 'swarm_status', {});
      assert.equal(status.isError, false, status.text);
      assert.equal(status.json.swarmId.length > 0, true);
      assert.equal(
        fetchCalls,
        0,
        'the gateway must answer member calls in-process instead of fetching an upstream server',
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  } finally {
    await harness.dispose();
  }
});

test('the in-process dispatcher answers exactly like SwarmMcpHttpServer', async () => {
  let ctx = { swarmId: 'swarm_x', memberName: 'w1', role: 'worker', depth: 1 };
  const backend = {
    resolve: () => ctx,
    status: async () => ({ swarmId: 'swarm_x', members: [] }),
    post: async (_ctx, input) => ({ seq: 7, echoed: input }),
    readBoard: async (_ctx, input) => ({ messages: [], query: input }),
    spawn: async (_ctx, input) => ({ name: input.name }),
  };
  const dispatcher = createSwarmMcpDispatcher(backend);
  const server = new SwarmMcpHttpServer({ backend });
  const baseUrl = await server.listen('127.0.0.1', 0);

  const messages = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { jsonrpc: '2.0', id: 2, method: 'ping', params: {} },
    { jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'swarm_status', arguments: {} } },
    {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'swarm_post',
        arguments: { idempotency_key: 'k1', kind: 'result', body: 'done', mentions: ['w2'] },
      },
    },
    {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'swarm_post', arguments: { kind: 'result', body: 'missing key' } },
    },
    { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'swarm_unknown', arguments: {} } },
    { jsonrpc: '2.0', id: 8, method: 'nope/method', params: {} },
  ];

  try {
    for (const message of messages) {
      const direct = await dispatcher(ctx, message);
      const overHttp = await postJson(`${baseUrl}/mcp`, { authorization: 'Bearer t' }, message);
      assert.deepEqual(
        direct,
        overHttp.body,
        `the in-process dispatcher drifted from SwarmMcpHttpServer on ${message.method}`,
      );
    }

    // A depth-2 member must not see swarm_spawn in either implementation.
    ctx = { swarmId: 'swarm_x', memberName: 'w2', role: 'worker', depth: 2 };
    const spawnCall = {
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name: 'swarm_spawn', arguments: spawnArgs('w3') },
    };
    const direct = await dispatcher(ctx, spawnCall);
    const overHttp = await postJson(`${baseUrl}/mcp`, { authorization: 'Bearer t' }, spawnCall);
    assert.deepEqual(direct, overHttp.body);
    assert.equal(direct.result.isError, true);
  } finally {
    await server.close();
  }
});
