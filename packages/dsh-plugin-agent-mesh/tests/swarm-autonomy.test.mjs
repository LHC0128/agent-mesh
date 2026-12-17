import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { apply } from '../dist/index.js';

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const fakeSwarmAgent = path.join(here, 'fixtures', 'fake-swarm-agent.mjs');

async function git(cwd, args) {
  // Prewarm creates/removes worktrees concurrently; git can report a transient lock race.
  let lastError;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const { stdout } = await execFileAsync('git', args, {
        cwd,
        windowsHide: true,
        encoding: 'utf8',
      });
      return stdout.trim();
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw lastError;
}

async function createTempRepo() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-autonomy-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Autonomy Test']);
  await git(repo, ['config', 'user.email', 'autonomy@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Autonomy\n', 'utf8');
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
      } catch (error) {
        // A child may be mid-write; only complete JSONL rows are evidence.
        assert.ok(error instanceof Error);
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

async function waitFor(predicate, { timeoutMs = 20_000, intervalMs = 25, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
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

async function stableRepoEvidence(repo, harness) {
  // Prewarm is fire-and-forget at start: wait until worktrees and session/new stop changing.
  let previousKey = '';
  let settled = 0;
  let snapshot = { worktrees: '', sessions: 0 };
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const worktrees = await git(repo, ['worktree', 'list', '--porcelain']);
    const sessions = (await harness.logs()).filter((record) => record.type === 'session_new').length;
    const key = `${worktrees}\u0000${sessions}`;
    snapshot = { worktrees, sessions };
    if (key === previousKey) {
      settled += 1;
      if (settled >= 2) return snapshot;
    } else {
      settled = 0;
    }
    previousKey = key;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return snapshot;
}

async function createHarness(options = {}) {
  const { root, repo } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-autonomy-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-autonomy-state-'));
  process.env.FAKE_SWARM_LOG_DIR = logDir;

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

  let swarmServiceRef;
  const ctx = {
    webServer,
    provide(name, value) {
      if (name === 'agentMeshSwarm') swarmServiceRef = value;
    },
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
    inject(deps, cb) {
      if (deps.includes('webServer')) cb({ webServer, on: ctx.on });
      return () => {};
    },
  };

  const service = apply(ctx, {
    configFile: null,
    swarmDir,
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
      broken: {
        id: 'broken',
        title: 'Broken Worker',
        tier: 'native-acp',
        // Deterministic session-creation failure: the process exits before the ACP handshake.
        command: process.execPath,
        args: ['-e', 'process.exit(1)'],
      },
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const api = async (method, pathname, body) => {
    // State-changing requests must carry JSON even without a body (cross-site request defense).
    const res = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };

  const coordinator = await service.spawnSession({
    adapterId: 'coord',
    cwd: repo,
    permissionPolicy: 'auto_allow',
  });
  const startRes = await api('POST', '/agent-mesh/api/swarms', {
    coordinatorSessionId: coordinator.session.id,
    goal: 'autonomy goal NATIVE_TOOL@coordinator',
    allowedAdapters: options.allowedAdapters ?? ['coord', 'worker'],
    autonomyMode: options.autonomyMode ?? 'autonomous',
    ...(options.permissionCeiling ? { permissionCeiling: options.permissionCeiling } : {}),
    ...(options.maxActiveWorkers ? { maxActiveWorkers: options.maxActiveWorkers } : {}),
  });
  assert.equal(startRes.status, 201, JSON.stringify(startRes.body));
  const swarmId = startRes.body.swarm.id;
  await swarmServiceRef.idle(swarmId);

  const logs = () => readLog(logDir);
  // Both allowed adapters prewarm a worktree session; wait for that fire-and-forget work so the
  // zero-worktree/zero-session assertions compare against a settled baseline.
  await waitFor(
    async () => (await logs()).filter((record) => record.type === 'session_new').length >= 3,
    { label: 'prewarm sessions', timeoutMs: 30_000 },
  );
  async function coordinatorEntry() {
    return waitFor(
      async () => {
        const record = (await logs()).find(
          (entry) => entry.type === 'session_new' && entry.sessionId === coordinator.session.acpSessionId,
        );
        return record ? swarmEntry(record) : null;
      },
      { label: 'coordinator session_new with swarm MCP entry' },
    );
  }

  return {
    root,
    repo,
    logDir,
    service,
    swarm: swarmServiceRef,
    swarmId,
    coordinator,
    api,
    sseUrl: `${baseUrl}/agent-mesh/api/events?lite=1`,
    logs,
    coordinatorEntry,
    async dispose(sse) {
      sse?.close();
      for (const dispose of disposers) await dispose();
      await service.dispose().catch(() => {});
      await new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(resolve);
      });
      delete process.env.FAKE_SWARM_LOG_DIR;
      await fs.rm(root, { recursive: true, force: true }).catch(() => {});
      await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
      await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

test('supervised swarm_spawn only records a proposed ghost member: no session, worktree, wake or extra tool', async () => {
  const harness = await createHarness({ autonomyMode: 'supervised' });
  const sse = openSse(harness.sseUrl);
  try {
    await sse.ready;
    const entry = await harness.coordinatorEntry();
    const beforeEvidence = await stableRepoEvidence(harness.repo, harness);
    const beforeBoardLength = harness.swarm.detail(harness.swarmId).board.length;

    const spawnArgs = {
      idempotency_key: 'ghost-1',
      name: 'ghost',
      brief: 'draft the migration plan',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
      wake: 'all',
    };
    const send = await harness.api('POST', `/agent-mesh/api/swarms/${harness.swarmId}/send`, {
      body: `SWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(spawnArgs)}`,
      mentions: ['coordinator'],
    });
    assert.equal(send.status, 200);
    await harness.swarm.idle(harness.swarmId);

    const logs = await harness.logs();
    const call = logs.find((record) => record.type === 'swarm_call' && record.tool === 'swarm_spawn');
    assert.ok(call, 'the fake coordinator must have called swarm_spawn through its own MCP endpoint');
    assert.equal(call.isError, false, call.text);
    assert.deepEqual(call.toolNames, ['swarm_status', 'swarm_post', 'swarm_read_board', 'swarm_spawn', 'swarm_update_goal', 'swarm_retire', 'swarm_restart']);
    const toolResult = JSON.parse(call.text);
    assert.equal(toolResult.state, 'proposed');
    assert.equal(toolResult.proposed, true);
    assert.equal(toolResult.wake, 'all');
    assert.equal(toolResult.joinGroup, undefined);
    assert.equal(toolResult.worktreePath, undefined);
    assert.equal(toolResult.briefSeq, undefined);

    const detail = harness.swarm.detail(harness.swarmId);
    const ghost = detail.members.find((member) => member.name === 'ghost');
    assert.ok(ghost);
    assert.equal(ghost.state, 'proposed');
    assert.equal(ghost.sessionId, null);
    assert.equal(ghost.worktreePath, null);
    assert.equal(ghost.branch, null);
    assert.equal(ghost.brief, 'draft the migration plan');
    assert.match(ghost.joinGroup ?? '', /^wake-/, 'the proposal keeps its host-generated wake batch');
    assert.equal(
      detail.board.filter((message) => message.mentions.includes('ghost')).length,
      0,
      'proposing must not append a brief to the board',
    );
    assert.equal(
      detail.board.length,
      beforeBoardLength + 1,
      'only the coordinator directive itself lands on the board',
    );
    assert.equal(detail.joinGroups.length, 0, 'the wake batch is only registered on approval');

    const afterEvidence = await stableRepoEvidence(harness.repo, harness);
    assert.equal(afterEvidence.worktrees, beforeEvidence.worktrees, 'no worktree may be created for a proposal');
    assert.equal(afterEvidence.sessions, beforeEvidence.sessions, 'no ACP session may be created for a proposal');
    assert.equal(
      logs.filter(
        (record) =>
          record.type === 'prompt' &&
          String(record.text).includes('<swarm_protocol role="worker" name="ghost"'),
      ).length,
      0,
      'a proposal must never be woken or run a first turn',
    );
    const list = await mcpRpc(entry, 'tools/list');
    assert.deepEqual(
      list.body.result.tools.map((tool) => tool.name),
      ['swarm_status', 'swarm_post', 'swarm_read_board', 'swarm_spawn', 'swarm_update_goal', 'swarm_retire', 'swarm_restart'],
      'the coordinator can maintain the goal even in supervised mode',
    );

    await waitFor(() => sse.text().includes('"state":"proposed"'), {
      label: 'the proposed member_state SSE frame',
    });
    assert.equal(sse.failure(), '');
  } finally {
    await harness.dispose(sse);
  }
});

test('approving proposals created with wake="all" starts every worker in one batch and wakes the coordinator once', async () => {
  const harness = await createHarness({ autonomyMode: 'supervised' });
  try {
    const entry = await harness.coordinatorEntry();
    const propose = async (name, brief) => {
      const result = await mcpTool(entry, 'swarm_spawn', {
        idempotency_key: `propose-${name}`,
        name,
        brief,
        adapter_id: 'worker',
        permission: 'workspace_full',
        workspace_mode: 'worktree',
        wake: 'all',
      });
      assert.equal(result.isError, false, result.text);
      assert.equal(result.json.state, 'proposed');
      assert.equal(result.json.wake, 'all');
    };
    await propose(
      'w1',
      'parser work SWARM_CALL@w1:swarm_post:{"idempotency_key":"r1","kind":"result","body":"parser done","mentions":["coordinator"]}',
    );
    await propose(
      'w2',
      'lexer work SWARM_CALL@w2:swarm_post:{"idempotency_key":"r2","kind":"result","body":"lexer done","mentions":["coordinator"]}',
    );

    const approved = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/proposals/approve`,
      { names: ['w1', 'w2'], mode: 'start' },
    );
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.equal(approved.body.joinGroupIds.length, 1, 'both proposals share one host-generated wake batch');
    assert.match(approved.body.joinGroupIds[0], /^wake-/, 'the batch id is host-generated, not coordinator-supplied');
    assert.equal(approved.body.failed.length, 0, JSON.stringify(approved.body.failed));
    assert.equal(approved.body.briefMessages.length, 2);
    await harness.swarm.idle(harness.swarmId);

    const detail = harness.swarm.detail(harness.swarmId);
    for (const name of ['w1', 'w2']) {
      const member = detail.members.find((item) => item.name === name);
      assert.ok(member.sessionId, `${name} must own a real ACP session after approval`);
      assert.ok(member.worktreePath, `${name} must run in a real worktree after approval`);
      const stat = await fs.stat(member.worktreePath);
      assert.ok(stat.isDirectory());
      const acpSessionId = harness.service.getSession(member.sessionId).session.acpSessionId;
      const prompts = (await harness.logs()).filter(
        (record) => record.type === 'prompt' && record.sessionId === acpSessionId,
      );
      assert.equal(prompts.length, 1, `${name} must run exactly its first turn`);
      assert.ok(prompts[0].text.includes(`<swarm_protocol role="worker" name="${name}"`));
    }
    assert.equal(detail.joinGroups.length, 0, 'the wake batch is released once both members completed');

    const coordinatorPrompts = (await harness.logs()).filter(
      (record) =>
        record.type === 'prompt' && record.sessionId === harness.coordinator.session.acpSessionId,
    );
    assert.equal(
      coordinatorPrompts.length,
      2,
      'start turn plus exactly one batch wake: the held wake must not wake the coordinator per member',
    );
    const joined = coordinatorPrompts[1].text;
    assert.ok(joined.includes('parser done'));
    assert.ok(joined.includes('lexer done'));
    assert.equal(joined.match(/<swarm_board_delta[^>]*>/g).length, 1, 'both results arrive in one delta');
  } finally {
    await harness.dispose();
  }
});

function normalizedPath(value) {
  return path.resolve(String(value)).toLowerCase();
}

function assertProposalFailure(response, status, code) {
  assert.equal(response.status, status, JSON.stringify(response.body));
  assert.equal(response.body?.code, code, JSON.stringify(response.body));
}

async function proposeGhost(entry, name, brief, extra = {}) {
  const result = await mcpTool(entry, 'swarm_spawn', {
    idempotency_key: `proposal-${name}`,
    name,
    brief,
    adapter_id: 'worker',
    permission: 'workspace_full',
    workspace_mode: 'worktree',
    ...extra,
  });
  assert.equal(result.isError, false, result.text);
  assert.equal(result.json.state, 'proposed', result.text);
  return result.json;
}

test('proposal PATCH edits every field atomically while single DELETE removes only one ghost', async () => {
  const harness = await createHarness({ autonomyMode: 'supervised' });
  try {
    const entry = await harness.coordinatorEntry();
    // The operator's "+ 派发新成员" form uses this host route; in a controlled mode it must only
    // add a proposal, with the same zero-session/zero-worktree guarantee as a member proposal.
    const manualDraft = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/members`,
      {
        adapterId: 'worker',
        brief: 'manual draft brief',
        name: 'manual-draft',
        permission: 'workspace_full',
        workspaceMode: 'worktree',
      },
    );
    assert.equal(manualDraft.status, 201, JSON.stringify(manualDraft.body));
    assert.equal(manualDraft.body.state, 'proposed');
    const manualMember = harness.swarm
      .detail(harness.swarmId)
      .members.find((member) => member.name === 'manual-draft');
    assert.ok(manualMember);
    assert.equal(manualMember.sessionId, null);
    assert.equal(manualMember.worktreePath, null);

    await proposeGhost(entry, 'alpha', 'alpha initial brief', { wake: 'all' });
    await proposeGhost(entry, 'beta', 'beta initial brief', { wake: 'all' });
    const proposalUrl = (name) =>
      `/agent-mesh/api/swarms/${harness.swarmId}/members/${name}/proposal`;
    const beforeEdit = await stableRepoEvidence(harness.repo, harness);

    const patched = await harness.api('PATCH', proposalUrl('alpha'), {
      adapterId: 'coord',
      model: 'fake-model-b',
      reasoningEffort: 'high',
      permission: 'read_only',
      workspaceMode: 'inherit',
      brief: 'alpha revised brief',
    });
    assert.equal(patched.status, 200, JSON.stringify(patched.body));
    assert.equal(patched.body.member.adapterId, 'coord');
    assert.equal(patched.body.member.model, 'fake-model-b');
    assert.equal(patched.body.member.reasoningEffort, 'high');
    assert.equal(patched.body.member.permission, 'read_only');
    assert.equal(patched.body.member.workspaceMode, 'inherit');
    assert.equal(patched.body.member.brief, 'alpha revised brief');
    assert.equal(patched.body.member.state, 'proposed');

    const alpha = harness.swarm
      .detail(harness.swarmId)
      .members.find((member) => member.name === 'alpha');
    assert.equal(alpha.brief, 'alpha revised brief', 'the edit must be persisted, not only returned');
    assert.equal(alpha.adapterId, 'coord');
    assert.equal(alpha.model, 'fake-model-b');
    assert.equal(alpha.reasoningEffort, 'high');
    assert.equal(alpha.permission, 'read_only');
    assert.equal(alpha.workspaceMode, 'inherit');
    assert.equal(alpha.sessionId, null, 'editing a proposal never creates a session');
    assert.equal(alpha.worktreePath, null, 'editing a proposal never creates a worktree');

    // A rejected multi-field patch must not leave the earlier valid field applied in memory.
    const atomic = await harness.api('PATCH', proposalUrl('alpha'), {
      brief: 'atomic brief must not stick',
      adapterId: 'missing-adapter',
    });
    assertProposalFailure(atomic, 400, 'INVALID_REQUEST');
    const afterAtomic = harness.swarm
      .detail(harness.swarmId)
      .members.find((member) => member.name === 'alpha');
    assert.equal(afterAtomic.brief, 'alpha revised brief', 'a rejected patch must be atomic');
    assert.equal(afterAtomic.adapterId, 'coord');

    const invalidCases = [
      [{ permission: 'root' }, 'invalid permission enum'],
      [{ workspaceMode: 'sandbox' }, 'invalid workspace enum'],
      [{ brief: '' }, 'empty brief'],
      [{ name: 'renamed' }, 'name is immutable'],
      [{ joinGroup: 'other-batch' }, 'unknown field is not silently dropped'],
      [{ model: '' }, 'empty model'],
      [{ reasoningEffort: '' }, 'empty effort'],
      [{ adapterId: 'missing-adapter' }, 'adapter outside allowedAdapters'],
      [{ permission: 'read_only', workspaceMode: 'worktree' }, 'read_only cannot use a worktree'],
      [{}, 'empty patch'],
    ];
    for (const [body, label] of invalidCases) {
      const failed = await harness.api('PATCH', proposalUrl('alpha'), body);
      assertProposalFailure(failed, 400, 'INVALID_REQUEST');
      assert.ok(failed.body.error, label);
    }
    assertProposalFailure(
      await harness.api('PATCH', proposalUrl('coordinator'), { brief: 'not a proposal' }),
      409,
      'STATE_CONFLICT',
    );

    const beforeDelete = await stableRepoEvidence(harness.repo, harness);
    const deleted = await harness.api('DELETE', proposalUrl('beta'));
    assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
    assert.deepEqual(deleted.body.discardedNames, ['beta']);
    const afterDelete = await stableRepoEvidence(harness.repo, harness);
    assert.equal(afterDelete.sessions, beforeDelete.sessions);
    assert.equal(afterDelete.worktrees, beforeDelete.worktrees);
    const roster = harness.swarm.detail(harness.swarmId).members;
    assert.ok(
      roster.some((member) => member.name === 'alpha'),
      'deleting one ghost must not touch the rest of the batch',
    );
    assert.equal(roster.some((member) => member.name === 'beta'), false);
    assertProposalFailure(await harness.api('DELETE', proposalUrl('beta')), 404, 'NOT_FOUND');
    assertProposalFailure(
      await harness.api('DELETE', proposalUrl('coordinator')),
      409,
      'STATE_CONFLICT',
    );

    // A manual_step approval parks the ghost; a single-card delete no longer applies to it.
    await proposeGhost(entry, 'parked-one', 'parked brief');
    const parked = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/proposals/approve`,
      { names: ['parked-one'], mode: 'waiting' },
    );
    assert.equal(parked.status, 200, JSON.stringify(parked.body));
    assertProposalFailure(
      await harness.api('DELETE', proposalUrl('parked-one')),
      409,
      'STATE_CONFLICT',
    );
    assertProposalFailure(
      await harness.api('PATCH', proposalUrl('parked-one'), { brief: 'too late' }),
      409,
      'STATE_CONFLICT',
    );
    assert.equal(beforeEdit.sessions, afterDelete.sessions);
  } finally {
    await harness.dispose();
  }
});

test('approval starts an edited ghost with its edited adapter, model, effort, permission, workspace and brief', async () => {
  const harness = await createHarness({ autonomyMode: 'supervised' });
  try {
    const entry = await harness.coordinatorEntry();
    await proposeGhost(entry, 'edited-inherit', 'initial inherit brief', {
      model: 'fake-model-a',
      reasoning_effort: 'low',
    });
    await proposeGhost(entry, 'edited-worktree', 'initial worktree brief', {
      adapter_id: 'coord',
      permission: 'read_only',
      workspace_mode: 'inherit',
    });
    const proposalUrl = (name) =>
      `/agent-mesh/api/swarms/${harness.swarmId}/members/${name}/proposal`;

    const inheritPatch = await harness.api('PATCH', proposalUrl('edited-inherit'), {
      adapterId: 'coord',
      model: 'fake-model-b',
      reasoningEffort: 'high',
      permission: 'read_only',
      workspaceMode: 'inherit',
      brief: 'edited inherit brief v2',
    });
    assert.equal(inheritPatch.status, 200, JSON.stringify(inheritPatch.body));
    const inheritApproval = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/proposals/approve`,
      { names: ['edited-inherit'], mode: 'start' },
    );
    assert.equal(inheritApproval.status, 200, JSON.stringify(inheritApproval.body));
    assert.deepEqual(inheritApproval.body.failed, []);
    await harness.swarm.idle(harness.swarmId);

    const afterInherit = harness.swarm.detail(harness.swarmId);
    const inherited = afterInherit.members.find((member) => member.name === 'edited-inherit');
    assert.ok(inherited.sessionId, 'approval must create the ACP session');
    assert.equal(inherited.adapterId, 'coord');
    assert.equal(inherited.model, 'fake-model-b');
    assert.equal(inherited.reasoningEffort, 'high');
    assert.equal(inherited.permission, 'read_only');
    assert.equal(inherited.workspaceMode, 'inherit');
    assert.equal(inherited.brief, 'edited inherit brief v2');
    assert.equal(inherited.worktreePath, null, 'the edited inherit mode must not create a worktree');

    const inheritedView = harness.service.getSession(inherited.sessionId);
    assert.equal(inheritedView.session.adapterId, 'coord', 'the edited adapter must own the session');
    assert.equal(inheritedView.workspaceMode, 'inherit');
    assert.equal(inheritedView.worktree, undefined);
    assert.equal(normalizedPath(inheritedView.session.cwd), normalizedPath(harness.repo));
    assert.equal(inheritedView.session.metadata?.permissionPolicy, 'read_only');
    const logsAfterInherit = await harness.logs();
    const acpInherit = inheritedView.session.acpSessionId;
    assert.ok(
      logsAfterInherit.some(
        (record) =>
          record.type === 'set_model' &&
          record.sessionId === acpInherit &&
          record.modelId === 'fake-model-b',
      ),
      'the edited model must be applied through the real ACP set_model seam',
    );
    assert.ok(
      logsAfterInherit.some(
        (record) =>
          record.type === 'set_config_option' &&
          record.sessionId === acpInherit &&
          record.configId === 'thought_level' &&
          record.value === 'high',
      ),
      'the edited reasoning effort must be applied through the real ACP config seam',
    );
    const inheritPrompts = logsAfterInherit.filter(
      (record) => record.type === 'prompt' && record.sessionId === acpInherit,
    );
    assert.equal(inheritPrompts.length, 1);
    assert.match(inheritPrompts[0].text, /edited inherit brief v2/);
    assert.doesNotMatch(inheritPrompts[0].text, /initial inherit brief/);
    const inheritBriefs = afterInherit.board.filter(
      (message) => message.kind === 'brief' && message.mentions.includes('edited-inherit'),
    );
    assert.ok(inheritBriefs.some((message) => message.body.includes('edited inherit brief v2')));
    assert.ok(inheritBriefs.every((message) => !message.body.includes('initial inherit brief')));

    const worktreePatch = await harness.api('PATCH', proposalUrl('edited-worktree'), {
      adapterId: 'worker',
      model: 'fake-model-b',
      reasoningEffort: 'high',
      permission: 'workspace_full',
      workspaceMode: 'worktree',
      brief: 'edited worktree brief v2',
    });
    assert.equal(worktreePatch.status, 200, JSON.stringify(worktreePatch.body));
    const worktreeApproval = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/proposals/approve`,
      { names: ['edited-worktree'], mode: 'start' },
    );
    assert.equal(worktreeApproval.status, 200, JSON.stringify(worktreeApproval.body));
    assert.deepEqual(worktreeApproval.body.failed, []);
    await harness.swarm.idle(harness.swarmId);

    const afterWorktree = harness.swarm.detail(harness.swarmId);
    const worktreeMember = afterWorktree.members.find((member) => member.name === 'edited-worktree');
    assert.ok(worktreeMember.sessionId);
    assert.equal(worktreeMember.adapterId, 'worker');
    assert.equal(worktreeMember.model, 'fake-model-b');
    assert.equal(worktreeMember.reasoningEffort, 'high');
    assert.equal(worktreeMember.permission, 'workspace_full');
    assert.equal(worktreeMember.workspaceMode, 'worktree');
    assert.equal(worktreeMember.brief, 'edited worktree brief v2');
    assert.ok(worktreeMember.worktreePath, 'the edited worktree mode must create a real worktree');
    assert.ok(worktreeMember.branch);
    const worktreeStat = await fs.stat(worktreeMember.worktreePath);
    assert.equal(worktreeStat.isDirectory(), true);
    const worktreeView = harness.service.getSession(worktreeMember.sessionId);
    assert.equal(worktreeView.session.adapterId, 'worker');
    assert.equal(worktreeView.workspaceMode, 'worktree');
    assert.ok(worktreeView.worktree);
    assert.equal(
      normalizedPath(worktreeView.session.cwd),
      normalizedPath(worktreeMember.worktreePath),
      'the session must run inside the real temporary Git worktree',
    );
    assert.equal(
      worktreeView.session.metadata?.permissionPolicy,
      'auto_allow',
      'workspace_full maps to the ACP auto_allow policy on the real session',
    );
    const porcelain = await git(harness.repo, ['worktree', 'list', '--porcelain']);
    const worktreePaths = porcelain
      .split(/\r?\n/)
      .filter((line) => line.startsWith('worktree '))
      .map((line) => normalizedPath(line.slice('worktree '.length).trim()));
    assert.ok(
      worktreePaths.includes(normalizedPath(worktreeMember.worktreePath)),
      'the approved member worktree must exist in the real Git repository',
    );
    const worktreeLogs = await harness.logs();
    const acpWorktree = worktreeView.session.acpSessionId;
    assert.ok(
      worktreeLogs.some(
        (record) =>
          record.type === 'set_model' &&
          record.sessionId === acpWorktree &&
          record.modelId === 'fake-model-b',
      ),
    );
    assert.ok(
      worktreeLogs.some(
        (record) =>
          record.type === 'set_config_option' &&
          record.sessionId === acpWorktree &&
          record.configId === 'thought_level' &&
          record.value === 'high',
      ),
    );
    const worktreePrompts = worktreeLogs.filter(
      (record) => record.type === 'prompt' && record.sessionId === acpWorktree,
    );
    assert.equal(worktreePrompts.length, 1);
    assert.match(worktreePrompts[0].text, /edited worktree brief v2/);
  } finally {
    await harness.dispose();
  }
});

test('a proposal permission cannot exceed the swarm ceiling and is rejected as INVALID_REQUEST', async () => {
  const harness = await createHarness({ autonomyMode: 'supervised', permissionCeiling: 'read_only' });
  try {
    const entry = await harness.coordinatorEntry();
    await proposeGhost(entry, 'capped', 'capped brief', {
      permission: 'read_only',
      workspace_mode: 'inherit',
    });
    const proposalUrl = `/agent-mesh/api/swarms/${harness.swarmId}/members/capped/proposal`;
    const escalated = await harness.api('PATCH', proposalUrl, { permission: 'workspace_full' });
    assertProposalFailure(escalated, 400, 'INVALID_REQUEST');
    const capped = harness.swarm
      .detail(harness.swarmId)
      .members.find((member) => member.name === 'capped');
    assert.equal(capped.permission, 'read_only', 'the refused escalation must not be stored');
    const harmless = await harness.api('PATCH', proposalUrl, { brief: 'capped brief v2' });
    assert.equal(harmless.status, 200, JSON.stringify(harmless.body));
  } finally {
    await harness.dispose();
  }
});


test('manual_step approval parks the member in waiting with no session and no first turn', async () => {
  const harness = await createHarness({ autonomyMode: 'manual_step' });
  try {
    const entry = await harness.coordinatorEntry();
    const before = await stableRepoEvidence(harness.repo, harness);
    const proposed = await mcpTool(entry, 'swarm_spawn', {
      idempotency_key: 'park-me',
      name: 'parked',
      brief: 'hold until the operator steps',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
    });
    assert.equal(proposed.json.state, 'proposed');

    const parked = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/proposals/approve`,
      { names: ['parked'], mode: 'waiting' },
    );
    assert.equal(parked.status, 200, JSON.stringify(parked.body));
    assert.equal(parked.body.members[0].state, 'waiting');
    assert.equal(parked.body.members[0].sessionId, null);
    assert.equal(parked.body.briefMessages.length, 0);

    const afterPark = await stableRepoEvidence(harness.repo, harness);
    assert.equal(afterPark.sessions, before.sessions, 'parking must not create an ACP session');
    assert.equal(afterPark.worktrees, before.worktrees, 'parking must not create a worktree');
    assert.equal(
      (await harness.logs()).filter(
        (record) =>
          record.type === 'prompt' &&
          String(record.text).includes('<swarm_protocol role="worker" name="parked"'),
      ).length,
      0,
      'parking must not trigger the first turn',
    );

    const started = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/proposals/approve`,
      { names: ['parked'], mode: 'start' },
    );
    assert.equal(started.status, 200, JSON.stringify(started.body));
    await harness.swarm.idle(harness.swarmId);
    const member = harness.swarm.detail(harness.swarmId).members.find((item) => item.name === 'parked');
    assert.ok(member.sessionId, 'a parked member starts on a later explicit start approval');
    assert.ok(member.worktreePath);
    const acpSessionId = harness.service.getSession(member.sessionId).session.acpSessionId;
    const prompts = (await harness.logs()).filter(
      (record) => record.type === 'prompt' && record.sessionId === acpSessionId,
    );
    assert.equal(prompts.length, 1);
    assert.ok(prompts[0].text.includes('hold until the operator steps'));
  } finally {
    await harness.dispose();
  }
});

test('discarding a proposal removes it atomically and re-plans the coordinator with the operator feedback', async () => {
  const harness = await createHarness({ autonomyMode: 'supervised' });
  try {
    const entry = await harness.coordinatorEntry();
    const before = await stableRepoEvidence(harness.repo, harness);
    await mcpTool(entry, 'swarm_spawn', {
      idempotency_key: 'discard-me',
      name: 'draft',
      brief: 'one giant refactor',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
      wake: 'all',
    });
    const promptsBefore = (await harness.logs()).filter(
      (record) =>
        record.type === 'prompt' && record.sessionId === harness.coordinator.session.acpSessionId,
    ).length;
    const feedback = '拆成三个可独立验收的小任务后再提案';
    const discarded = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/proposals/discard`,
      { names: ['draft'], feedback },
    );
    assert.equal(discarded.status, 200, JSON.stringify(discarded.body));
    assert.deepEqual(discarded.body.discardedNames, ['draft']);
    assert.ok(discarded.body.directiveMessage);
    assert.deepEqual(discarded.body.directiveMessage.mentions, ['coordinator']);
    assert.ok(discarded.body.directiveMessage.body.includes(feedback));
    await harness.swarm.idle(harness.swarmId);

    const detail = harness.swarm.detail(harness.swarmId);
    assert.equal(detail.members.some((member) => member.name === 'draft'), false);
    assert.equal(detail.joinGroups.length, 0);
    const prompts = (await harness.logs()).filter(
      (record) =>
        record.type === 'prompt' && record.sessionId === harness.coordinator.session.acpSessionId,
    );
    assert.equal(prompts.length, promptsBefore + 1, 'the feedback directive must wake the proposer');
    assert.ok(prompts[prompts.length - 1].text.includes(feedback));
    const after = await stableRepoEvidence(harness.repo, harness);
    assert.equal(after.sessions, before.sessions);
    assert.equal(after.worktrees, before.worktrees);

    const ghost = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/proposals/discard`,
      { names: ['missing'] },
    );
    assert.equal(ghost.status, 404);
  } finally {
    await harness.dispose();
  }
});

test('autonomy can switch mid-run, validates enums fail-closed and keeps autonomous spawns unchanged', async () => {
  const harness = await createHarness({ autonomyMode: 'autonomous' });
  try {
    const entry = await harness.coordinatorEntry();
    const switched = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/autonomy`,
      { mode: 'supervised' },
    );
    assert.equal(switched.status, 200, JSON.stringify(switched.body));
    assert.equal(switched.body.autonomyMode, 'supervised');
    const detail = harness.swarm.detail(harness.swarmId);
    assert.equal(detail.swarm.autonomyMode, 'supervised');

    const badMode = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/autonomy`,
      { mode: 'yolo' },
    );
    assert.equal(badMode.status, 400);
    const missingMode = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/autonomy`,
      {},
    );
    assert.equal(missingMode.status, 400);

    const proposed = await mcpTool(entry, 'swarm_spawn', {
      idempotency_key: 'switch-1',
      name: 'edited',
      brief: 'initial brief',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
    });
    assert.equal(proposed.json.state, 'proposed');

    const patched = await harness.api(
      'PATCH',
      `/agent-mesh/api/swarms/${harness.swarmId}/members/edited/proposal`,
      { brief: 'revised brief', permission: 'read_only', workspaceMode: 'inherit' },
    );
    assert.equal(patched.status, 200, JSON.stringify(patched.body));
    assert.equal(patched.body.member.brief, 'revised brief');
    assert.equal(patched.body.member.permission, 'read_only');
    const badPermission = await harness.api(
      'PATCH',
      `/agent-mesh/api/swarms/${harness.swarmId}/members/edited/proposal`,
      { permission: 'root' },
    );
    assert.equal(badPermission.status, 400);
    const notProposal = await harness.api(
      'PATCH',
      `/agent-mesh/api/swarms/${harness.swarmId}/members/coordinator/proposal`,
      { brief: 'nope' },
    );
    assert.equal(notProposal.status, 409);
    const emptyPatch = await harness.api(
      'PATCH',
      `/agent-mesh/api/swarms/${harness.swarmId}/members/edited/proposal`,
      {},
    );
    assert.equal(emptyPatch.status, 400);

    const badApprove = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/proposals/approve`,
      { mode: 'maybe' },
    );
    assert.equal(badApprove.status, 400);
    const emptyDiscard = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/proposals/discard`,
      { names: [] },
    );
    assert.equal(emptyDiscard.status, 400);

    const backToAuto = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/autonomy`,
      { mode: 'autonomous' },
    );
    assert.equal(backToAuto.status, 200);
    const direct = await mcpTool(entry, 'swarm_spawn', {
      idempotency_key: 'switch-2',
      name: 'direct',
      brief: 'run immediately',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
    });
    assert.equal(direct.isError, false, direct.text);
    assert.notEqual(direct.json.state, 'proposed');
    assert.ok(direct.json.worktreePath, 'autonomous spawn must still create its worktree immediately');
    await harness.swarm.idle(harness.swarmId);

    const started = harness.swarm
      .detail(harness.swarmId)
      .members.find((member) => member.name === 'direct');
    assert.ok(started.sessionId);
    const acpSessionId = harness.service.getSession(started.sessionId).session.acpSessionId;
    const prompts = (await harness.logs()).filter(
      (record) => record.type === 'prompt' && record.sessionId === acpSessionId,
    );
    assert.equal(prompts.length, 1);
    const list = await mcpRpc(entry, 'tools/list');
    assert.deepEqual(
      list.body.result.tools.map((tool) => tool.name),
      ['swarm_status', 'swarm_post', 'swarm_read_board', 'swarm_spawn', 'swarm_update_goal', 'swarm_retire', 'swarm_restart'],
    );
  } finally {
    await harness.dispose();
  }
});

test('goal edits share one revision across MCP, HTTP and SSE without waking the swarm', async () => {
  const h = await createHarness();
  const sse = openSse(h.sseUrl);
  try {
    await sse.ready;
    const entry = await h.coordinatorEntry();
    const path = `/agent-mesh/api/swarms/${h.swarmId}/goal`;
    const before = h.swarm.detail(h.swarmId);
    const prompts = async () => (await h.logs()).filter((row) => row.type === 'prompt').length;
    const count = await prompts();
    const edit = (args) => mcpTool(entry, 'swarm_update_goal', args);
    const updated = await edit({ expectedRevision: 0, goal: 'reduce latency', focus: 'trace', reason: 'clarify' });
    assert.equal(updated.isError, false, updated.text);
    assert.equal(updated.json.revision, 1);
    await waitFor(() => sse.text().includes('"type":"swarm_goal"'), { label: 'goal SSE' });
    assert.equal((await edit({ expectedRevision: 1, locked: false })).isError, true);
    assert.equal((await h.api('POST', path, { expectedRevision: 1, locked: 'false' })).status, 400);
    const pin = await h.api('POST', path, { expectedRevision: 1, locked: true });
    assert.equal(pin.status, 200);
    assert.equal(pin.body.swarm.objective.locked, true);
    assert.equal((await h.api('POST', path, { expectedRevision: 1, locked: false })).status, 409);
    assert.equal((await edit({ expectedRevision: 2, goal: 'drift', reason: 'no' })).isError, true);
    assert.equal((await edit({ expectedRevision: 2, focus: 'verify' })).isError, false);
    const status = (await mcpTool(entry, 'swarm_status', {})).json;
    assert.equal(status.goalRevision, 3);
    assert.equal(status.goalLocked, true);
    assert.equal(status.goal, 'reduce latency');
    assert.equal(status.focus, 'verify');
    const restored = await h.api('POST', path, { expectedRevision: 3, restoreRevision: 0 });
    assert.equal(restored.status, 200);
    assert.equal(restored.body.swarm.goal, before.swarm.goal);
    assert.equal(restored.body.swarm.objective.revision, 4);
    await h.swarm.idle(h.swarmId);
    assert.deepEqual(h.swarm.detail(h.swarmId).board, before.board);
    assert.deepEqual(h.swarm.detail(h.swarmId).budget, before.budget);
    assert.equal(await prompts(), count);
  } finally {
    await h.dispose(sse);
  }
});

test('enforces the active worker quota across swarm_status, swarm_spawn, replay and retire', async () => {
  const harness = await createHarness({ maxActiveWorkers: 1 });
  try {
    const entry = await harness.coordinatorEntry();

    const initial = await mcpTool(entry, 'swarm_status', {});
    assert.equal(initial.isError, false, initial.text);
    assert.equal(initial.json.maxActiveWorkers, 1);
    assert.equal(initial.json.activeWorkerCount, 0);
    assert.match(initial.json.workerQuotaHint, /0\/1 active workers/);

    const spawnArgs = {
      idempotency_key: 'quota-w1',
      name: 'w1',
      brief: 'quota work',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
    };
    const first = await mcpTool(entry, 'swarm_spawn', spawnArgs);
    assert.equal(first.isError, false, first.text);
    await harness.swarm.idle(harness.swarmId);

    const full = await mcpTool(entry, 'swarm_status', {});
    assert.equal(full.json.activeWorkerCount, 1);
    const w1 = harness.swarm.detail(harness.swarmId).members.find((member) => member.name === 'w1');
    assert.ok(w1?.sessionId, 'the first worker owns a real ACP session');
    const sessionsBeforeReplay = (await harness.logs()).filter(
      (record) => record.type === 'session_new',
    ).length;

    const rejected = await mcpTool(entry, 'swarm_spawn', {
      ...spawnArgs,
      idempotency_key: 'quota-w2',
      name: 'w2',
      brief: 'second worker',
    });
    assert.equal(rejected.isError, true, 'an over-quota spawn must be rejected');
    assert.match(rejected.text, /1\/1 active workers/);
    assert.match(rejected.text, /Retire a worker/);
    assert.equal(
      harness.swarm.detail(harness.swarmId).members.some((member) => member.name === 'w2'),
      false,
      'the rejected spawn created no member',
    );
    assert.equal(
      (await harness.logs()).filter((record) => record.type === 'session_new').length,
      sessionsBeforeReplay,
      'the rejected spawn created no ACP session',
    );

    const replay = await mcpTool(entry, 'swarm_spawn', spawnArgs);
    assert.equal(replay.isError, false, replay.text);
    assert.equal(replay.json.replayed, true);
    assert.equal(replay.json.name, 'w1');
    assert.equal((await mcpTool(entry, 'swarm_status', {})).json.activeWorkerCount, 1);
    assert.equal(
      (await harness.logs()).filter((record) => record.type === 'session_new').length,
      sessionsBeforeReplay,
      'an idempotent replay must not create a second ACP session',
    );
    assert.equal(
      harness.swarm.detail(harness.swarmId).members.filter((member) => member.name === 'w1').length,
      1,
    );

    const retired = await harness.api(
      'POST',
      `/agent-mesh/api/swarms/${harness.swarmId}/members/w1/retire`,
    );
    assert.equal(retired.status, 200, JSON.stringify(retired.body));
    assert.deepEqual(retired.body.retired, ['w1']);
    const released = await mcpTool(entry, 'swarm_status', {});
    assert.equal(released.json.activeWorkerCount, 0, 'retire releases the worker slot');

    const w2 = await mcpTool(entry, 'swarm_spawn', {
      ...spawnArgs,
      idempotency_key: 'quota-w2',
      name: 'w2',
      brief: 'second worker',
    });
    assert.equal(w2.isError, false, w2.text);
    assert.equal(w2.json.name, 'w2');
  } finally {
    await harness.dispose();
  }
});

test('two concurrent swarm_spawn calls with the same key create exactly one session', async () => {
  const harness = await createHarness();
  try {
    const entry = await harness.coordinatorEntry();
    const sessionsBefore = (await harness.logs()).filter(
      (record) => record.type === 'session_new',
    ).length;
    const args = {
      idempotency_key: 'same-key-race',
      name: 'race',
      brief: 'race work',
      adapter_id: 'worker',
      permission: 'workspace_full',
      // No warm inherit slot exists, so a correct first call must cold-start exactly one session.
      workspace_mode: 'inherit',
    };

    const [first, second] = await Promise.all([
      mcpTool(entry, 'swarm_spawn', args),
      mcpTool(entry, 'swarm_spawn', args),
    ]);
    assert.equal(first.isError, false, first.text);
    assert.equal(second.isError, false, second.text);
    assert.equal(
      [first, second].filter((result) => result.json.replayed === true).length,
      1,
      'exactly one concurrent call is the idempotent replay',
    );
    await harness.swarm.idle(harness.swarmId);

    const sessionsAfter = (await harness.logs()).filter(
      (record) => record.type === 'session_new',
    ).length;
    assert.equal(sessionsAfter, sessionsBefore + 1, 'only one ACP session was created');
    const members = harness.swarm
      .detail(harness.swarmId)
      .members.filter((member) => member.name === 'race');
    assert.equal(members.length, 1, 'only one member exists');
    assert.ok(members[0].sessionId, 'the single member owns the single session');
    const acpSessionId = harness.service.getSession(members[0].sessionId).session.acpSessionId;
    assert.equal(
      (await harness.logs()).filter(
        (record) => record.type === 'session_new' && record.sessionId === acpSessionId,
      ).length,
      1,
      'the member session was created once',
    );
  } finally {
    await harness.dispose();
  }
});

test('an idempotent replay of a failed spawn never retries the ACP session', async () => {
  const harness = await createHarness({ allowedAdapters: ['coord', 'worker', 'broken'] });
  try {
    const entry = await harness.coordinatorEntry();
    const args = {
      idempotency_key: 'broken-replay',
      name: 'b1',
      brief: 'this adapter always fails to start',
      adapter_id: 'broken',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
    };

    const failed = await mcpTool(entry, 'swarm_spawn', args);
    assert.equal(failed.isError, true, 'the broken adapter must fail the first spawn');
    const failedMember = harness.swarm
      .detail(harness.swarmId)
      .members.find((member) => member.name === 'b1');
    assert.ok(failedMember);
    assert.equal(failedMember.state, 'failed');
    assert.equal(failedMember.sessionId, null);

    const sessionsBefore = (await harness.logs()).filter(
      (record) => record.type === 'session_new',
    ).length;
    const replay = await mcpTool(entry, 'swarm_spawn', args);
    assert.equal(replay.isError, false, replay.text);
    assert.equal(replay.json.replayed, true);
    assert.equal(replay.json.state, 'failed');
    assert.equal(
      (await harness.logs()).filter((record) => record.type === 'session_new').length,
      sessionsBefore,
      'the replay must not pull a new ACP session',
    );
    assert.equal(
      harness.swarm.detail(harness.swarmId).members.filter((member) => member.name === 'b1')
        .length,
      1,
    );
  } finally {
    await harness.dispose();
  }
});
