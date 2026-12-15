import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { AgentMeshService } from '../dist/index.js';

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
  // A unique parent per harness: prewarmed worktrees land next to the repo.
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-pool-root-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Agent Mesh Pool Test']);
  await git(repo, ['config', 'user.email', 'pool@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Pool Repo\n', 'utf8');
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

function createService(logDir, options = {}) {
  process.env.FAKE_SWARM_LOG_DIR = logDir;
  return new AgentMeshService({
    configFile: null,
    ...(options.warmPoolLimits ? { warmPoolLimits: options.warmPoolLimits } : {}),
    customSpecs: {
      worker: {
        id: 'worker',
        title: 'Fake Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAgent],
      },
      ...options.extraSpecs,
    },
  });
}

async function createHarness(options = {}) {
  const { repo, root } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-pool-log-'));
  const service = createService(logDir, options);
  return {
    repo,
    service,
    logs: () => readLog(logDir),
    async dispose() {
      await service.dispose().catch(() => {});
      delete process.env.FAKE_SWARM_LOG_DIR;
      await fs.rm(root, { recursive: true, force: true }).catch(() => {});
      await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

const endpoint = { type: 'http', name: 'test', url: 'http://127.0.0.1:1/mcp', headers: [] };

function observeAttachments(service) {
  const events = [];
  service.addSessionMcpProvider({
    createAttachment: () => ({
      entries: [endpoint],
      bind: (id) => events.push(['bind', id]),
      discard: () => events.push(['discard']),
    }),
    onSessionClosed: (id) => events.push(['close', id]),
  });
  return events;
}

test('a later provider failure rolls back cold and interactive MCP attachments exactly once', async (t) => {
  const { service, repo, dispose } = await createHarness();
  t.after(dispose);
  const events = observeAttachments(service);
  service.addSessionMcpProvider({
    createAttachment({ existing }) {
      assert.deepEqual(existing, [endpoint]);
      throw new Error('provider unavailable');
    },
  });
  service.prewarmInteractiveSession('worker', repo);
  // Claim the in-flight slot. Failed warming falls back to a fresh cold attempt.
  await assert.rejects(service.spawnSession({ adapterId: 'worker', cwd: repo }), /provider unavailable/);
  assert.deepEqual(events, [['discard'], ['discard']]);
  assert.deepEqual(service.listSessions(), []);
});

test('a preference failure closes the adopted session before rolling back its new worktree', async (t) => {
  const { service, repo, dispose } = await createHarness();
  t.after(dispose);
  const events = observeAttachments(service);
  service.setMode = async () => { throw new Error('mode refused'); };
  await assert.rejects(service.spawnSession({
    adapterId: 'worker', cwd: repo, workspaceMode: 'worktree', modeId: 'plan',
  }), /mode refused/);
  const id = events[0][1];
  assert.deepEqual(events, [['bind', id], ['close', id]]);
  assert.deepEqual(service.listSessions(), []);
  assert.equal(service.getSession(id).session.status, 'closed');
  const trees = await git(repo, ['worktree', 'list', '--porcelain']);
  assert.equal(trees.split('\n').filter((line) => line.startsWith('worktree ')).length, 1);
});

test('resource saving retires only idle interactive entries, preserving reserved and live sessions', async (t) => {
  const { service, repo, dispose } = await createHarness();
  t.after(dispose);
  const request = { adapterId: 'worker', cwd: repo };
  const stats = () => service.startupStats().interactiveWarm;
  assert.equal(stats().mode, 'balanced');
  assert.equal(stats().limit, 2);
  const reserved = await service.prewarmSession(request);
  assert.equal(service.prewarmInteractiveSession('worker', repo).status, 'warming');
  const deadline = Date.now() + 8000;
  while (!stats().idle.length && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(stats().idle.length, 1);
  assert.ok(stats().idle[0].retentionMs >= 45000);
  assert.ok(!JSON.stringify(stats()).includes('cwd'));
  await service.updateSettings({ interactiveWarmMode: 'economy' });
  assert.equal(stats().idle.length, 0);
  assert.equal(service.warmPoolStats().idle, 1);
  assert.equal(reserved.state, 'idle');
  assert.equal(service.prewarmInteractiveSession('worker', repo).status, 'skipped');
  const live = await service.spawnSession(request);
  assert.equal(stats().misses, 1);
  await service.updateSettings({ interactiveWarmMode: 'responsive' });
  assert.equal(stats().limit, 4);
  await service.updateSettings({ interactiveWarmMode: 'economy' });
  assert.equal(service.getSession(live.session.id).phase, 'ready');
  assert.equal(reserved.state, 'idle');
});

test('interactive warm history rewards expensive starts, decays and never exceeds pool TTL', async () => {
  const { WarmDemand } = await import('../dist/warm-policy.js');
  const demand = new WarmDemand();
  const ttl = () => demand.retentionMs('worker', 'balanced');
  const initial = ttl();
  demand.request('worker');
  assert.ok(ttl() > initial);
  for (let i = 0; i < 16; i++) demand.request('other');
  assert.equal(ttl(), initial);
  demand.observe('worker', 3500);
  assert.ok(ttl() > initial);
  for (let i = 0; i < 16; i++) demand.request('worker');
  assert.equal(ttl(), 180000);
  assert.equal(demand.retentionMs('worker', 'economy'), 0);
});

test('interactive adoption uses its own process even with an older identical warm entry', async (t) => {
  const { service, repo, dispose } = await createHarness();
  t.after(dispose);
  const request = { adapterId: 'worker', cwd: repo };
  const older = await service.prewarmSession({ ...request, mcpServers: [endpoint] });
  const events = observeAttachments(service);
  service.prewarmInteractiveSession('worker', repo);
  const { session } = await service.spawnSession(request);
  assert.equal(older.state, 'idle');
  assert.equal(service.startupStats().interactiveWarm.hits, 1);
  assert.equal(service.startupStats().interactiveWarm.misses, 0);
  assert.deepEqual(events, [['bind', session.id]]);
  const closing = service.dispose();
  assert.equal(service.dispose(), closing);
  await closing;
  assert.deepEqual(events, [['bind', session.id], ['close', session.id]]);
});

test('a destroyed interactive process releases its attachment without another claim', async (t) => {
  const { service, repo, dispose } = await createHarness();
  t.after(dispose);
  const events = observeAttachments(service);
  service.prewarmInteractiveSession('worker', repo);
  const deadline = Date.now() + 8000;
  while (!service.warmPoolStats().idle && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  const entry = service.acquireWarmSession({ adapterId: 'worker', cwd: repo, mcpServers: [endpoint] });
  assert.ok(entry);
  await service.destroyWarmSession(entry);
  assert.deepEqual(events, [['discard']]);
  await service.dispose();
  assert.deepEqual(events, [['discard']]);
});

test('a provider returning after dispose cannot launch a new session', async (t) => {
  const { service, repo, dispose } = await createHarness();
  t.after(dispose);
  const events = observeAttachments(service);
  const entered = Promise.withResolvers();
  const gate = Promise.withResolvers();
  service.addSessionMcpProvider({
    createAttachment() {
      entered.resolve();
      return gate.promise;
    },
  });
  const pending = service.spawnSession({ adapterId: 'worker', cwd: repo });
  await entered.promise;
  await service.dispose();
  gate.resolve(null);
  await assert.rejects(pending, /disposed/);
  assert.deepEqual(events, [['discard']]);
  assert.deepEqual(service.listSessions(), []);
});

test('a warm entry is adopted by spawnSession: one process, no prompt while warming', async () => {
  const harness = await createHarness();
  try {
    const entry = await harness.service.prewarmSession({
      adapterId: 'worker',
      cwd: harness.repo,
      mcpServers: [],
    });
    assert.equal(harness.service.warmPoolStats().idle, 1);

    const warmLogs = await harness.logs();
    assert.equal(warmLogs.filter((r) => r.type === 'session_new').length, 1);
    assert.equal(
      warmLogs.filter((r) => r.type === 'prompt').length,
      0,
      'warming must never send session/prompt',
    );
    assert.equal(
      warmLogs.filter((r) => r.type === 'set_model' || r.type === 'set_config_option').length,
      0,
      'warming must never touch model or config options',
    );

    const acquired = harness.service.acquireWarmSession({
      adapterId: 'worker',
      cwd: harness.repo,
      mcpServers: [],
    });
    assert.equal(acquired?.entryId, entry.entryId, 'acquire must return the warm entry');

    const view = await harness.service.spawnSession({
      adapterId: 'worker',
      cwd: harness.repo,
      workspaceMode: 'inherit',
      permissionPolicy: 'auto_allow',
      prewarmed: acquired,
    });
    assert.ok(view.session.id);

    const stats = harness.service.warmPoolStats();
    assert.equal(stats.counters.hits, 1);
    assert.equal(stats.acquired, 0, 'the entry was handed over to the session manager');
    assert.equal(stats.idle, 0);

    const logs = await harness.logs();
    assert.equal(
      logs.filter((r) => r.type === 'session_new').length,
      1,
      'adopting a warm entry must not start a second process',
    );
  } finally {
    await harness.dispose();
  }
});

test('a miss returns undefined so the caller cold-starts explicitly', async () => {
  const harness = await createHarness();
  try {
    const acquired = harness.service.acquireWarmSession({
      adapterId: 'worker',
      cwd: harness.repo,
      mcpServers: [],
    });
    assert.equal(acquired, undefined);
    assert.equal(harness.service.warmPoolStats().counters.misses, 1);

    const view = await harness.service.spawnSession({
      adapterId: 'worker',
      cwd: harness.repo,
      workspaceMode: 'inherit',
      permissionPolicy: 'auto_allow',
    });
    assert.ok(view.session.id, 'the miss path cold-starts a real session');
    assert.equal(harness.service.warmPoolStats().idle, 0);
  } finally {
    await harness.dispose();
  }
});

test('a failed spawn hands the warm entry back to the pool and it stays usable', async () => {
  const harness = await createHarness();
  try {
    await harness.service.prewarmSession({
      adapterId: 'worker',
      cwd: harness.repo,
      mcpServers: [],
    });
    const acquired = harness.service.acquireWarmSession({
      adapterId: 'worker',
      cwd: harness.repo,
      mcpServers: [],
    });
    assert.ok(acquired);

    await assert.rejects(
      () =>
        harness.service.spawnSession({
          adapterId: 'worker',
          cwd: harness.repo,
          workspaceMode: 'inherit',
          prewarmed: acquired,
          mcpServers: [
            { type: 'http', name: 'other', url: 'http://127.0.0.1:1/mcp', headers: [] },
          ],
        }),
      /different MCP server list/,
    );

    const afterFailure = harness.service.warmPoolStats();
    assert.equal(afterFailure.idle, 1, 'the entry went back to the pool');
    assert.equal(afterFailure.acquired, 0, 'no entry is left acquired');
    assert.equal(afterFailure.counters.released, 1);

    const again = harness.service.acquireWarmSession({
      adapterId: 'worker',
      cwd: harness.repo,
      mcpServers: [],
    });
    assert.ok(again, 'the released entry is still acquirable');
    const view = await harness.service.spawnSession({
      adapterId: 'worker',
      cwd: harness.repo,
      workspaceMode: 'inherit',
      permissionPolicy: 'auto_allow',
      prewarmed: again,
    });
    assert.ok(view.session.id);
  } finally {
    await harness.dispose();
  }
});

test('dispose drains the pool and terminates every warm process', async () => {
  const harness = await createHarness();
  try {
    const first = await harness.service.prewarmSession({
      adapterId: 'worker',
      cwd: harness.repo,
      mcpServers: [],
    });
    const second = await harness.service.prewarmSession({
      adapterId: 'worker',
      cwd: harness.repo,
      mcpServers: [],
    });
    assert.equal(harness.service.warmPoolStats().idle, 2);

    await harness.service.dispose();

    const stats = harness.service.warmPoolStats();
    assert.equal(stats.drained, true);
    assert.equal(stats.idle + stats.warming + stats.acquired, 0);
    assert.equal(first.state, 'destroyed');
    assert.equal(second.state, 'destroyed');
  } finally {
    delete process.env.FAKE_SWARM_LOG_DIR;
  }
});

test('mesh warm pool defaults to maxTotal = 12', async (t) => {
  const harness = await createHarness();
  t.after(() => harness.dispose());
  assert.equal(harness.service.warmPoolStats().limits.maxTotal, 12);
});

test('prewarmSession evicts idle interactive entries on maxPerAdapter and maxTotal pressure, never non-interactive ones', async (t) => {
  const makeSpec = (id) => ({
    id,
    title: `Fake ${id}`,
    tier: 'native-acp',
    command: process.execPath,
    args: [fakeAgent],
  });
  const harness = await createHarness({
    warmPoolLimits: { maxTotal: 2, maxPerAdapter: 1 },
    extraSpecs: {
      worker2: makeSpec('worker2'),
      worker3: makeSpec('worker3'),
    },
  });
  t.after(() => harness.dispose());
  const { service, repo } = harness;
  const events = observeAttachments(service);

  const waitInteractiveIdle = async (expectedCount) => {
    const deadline = Date.now() + 8000;
    while (service.startupStats().interactiveWarm.idle.length < expectedCount && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.equal(service.startupStats().interactiveWarm.idle.length, expectedCount);
  };

  // 1. maxPerAdapter = 1: an interactive idle entry for 'worker' yields to prewarmSession('worker').
  assert.equal(service.prewarmInteractiveSession('worker', repo).status, 'warming');
  await waitInteractiveIdle(1);
  const reserved = await service.prewarmSession({ adapterId: 'worker', cwd: repo, mcpServers: [] });
  assert.equal(reserved.state, 'idle');
  assert.equal(service.startupStats().interactiveWarm.idle.length, 0);
  assert.deepEqual(events, [['discard']]);

  // A second non-interactive prewarmSession('worker') must still hit POOL_FULL rather than evicting `reserved`.
  await assert.rejects(
    () => service.prewarmSession({ adapterId: 'worker', cwd: repo, mcpServers: [] }),
    /maxPerAdapter/,
  );

  // 2. maxTotal = 2: one non-interactive slot + one interactive slot -> prewarmSession('worker3') evicts the interactive slot.
  assert.equal(service.prewarmInteractiveSession('worker2', repo).status, 'warming');
  await waitInteractiveIdle(1);
  assert.equal(service.warmPoolStats().idle, 2);

  const third = await service.prewarmSession({ adapterId: 'worker3', cwd: repo, mcpServers: [] });
  assert.equal(third.state, 'idle');
  assert.equal(service.startupStats().interactiveWarm.idle.length, 0);
  assert.equal(service.warmPoolStats().idle, 2);
  assert.equal(reserved.state, 'idle');
  assert.deepEqual(events, [['discard'], ['discard']]);

  // With both slots held by non-interactive entries, prewarmSession must fail with maxTotal POOL_FULL.
  await assert.rejects(
    () => service.prewarmSession({ adapterId: 'worker2', cwd: repo, mcpServers: [] }),
    /maxTotal/,
  );
});
