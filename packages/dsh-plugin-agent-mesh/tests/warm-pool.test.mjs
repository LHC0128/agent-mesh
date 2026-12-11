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

function createService(logDir) {
  process.env.FAKE_SWARM_LOG_DIR = logDir;
  return new AgentMeshService({
    configFile: null,
    customSpecs: {
      worker: {
        id: 'worker',
        title: 'Fake Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAgent],
      },
    },
  });
}

async function createHarness() {
  const { repo, root } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-pool-log-'));
  const service = createService(logDir);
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
