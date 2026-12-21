// An unclaimed prewarm worktree must not stay behind when its agent's process tree outlives
// terminate(). On Windows a running process holds its cwd: `git worktree remove` then drops Git's
// record, fails on the directory, and the directory and branch used to stay forever. Fake agents only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createWorktree, removeUnusedWorktree } from '@agent-mesh/worktree-manager';
import { removeWarmWorktree, sweepWarmLeftovers } from '../dist/swarm-warm-cleanup.js';
import { waitFor } from '../../../tools/test-support/wait.mjs';
import { createHarness } from './support/external-harness.mjs';

const exec = promisify(execFile);
const git = (cwd, ...args) => exec('git', args, { cwd, windowsHide: true });
const here = path.dirname(fileURLToPath(import.meta.url));
const lateExitAgent = path.join(here, 'fixtures', 'fake-late-exit-agent.mjs');
const onlyWindows = process.platform !== 'win32' && 'only on Windows does a running process hold its cwd';

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const present = (target) => fs.access(target).then(() => true, () => false);

async function initRepo(dir) {
  await fs.mkdir(dir, { recursive: true });
  await git(dir, 'init', '-b', 'main');
  await git(dir, 'config', 'user.name', 'Warm Release Test');
  await git(dir, 'config', 'user.email', 'warm-release@agent-mesh.local');
  await fs.writeFile(path.join(dir, 'README.md'), '# Repo\n');
  await git(dir, 'add', '-A');
  await git(dir, 'commit', '-m', 'init');
}

const warmBranches = async (repo) =>
  (await git(repo, 'branch', '--list', 'agent-mesh/swarm-prewarm-*')).stdout.trim();

test('a swarm close removes the prewarm worktree its agent lets go of only after terminate()', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-warm-release-'));
  const pidFile = path.join(root, 'holder.pid');
  const harness = await createHarness({
    root,
    specs: {
      late: {
        id: 'late', title: 'Fake Late Exit', tier: 'native-acp', command: process.execPath,
        args: [lateExitAgent, pidFile, '1500'],
      },
    },
  });
  let holderPid = 0;
  try {
    await initRepo(harness.project);
    const started = await harness.swarm.start({
      goal: 'nothing yet', coordinatorAdapterId: 'worker', cwd: harness.project, allowedAdapters: ['late'],
      slots: [{ adapterId: 'late', permission: 'workspace_full', workspaceMode: 'worktree' }],
    });
    holderPid = Number(await waitFor(() => fs.readFile(pidFile, 'utf8').catch(() => ''), { label: 'the late process' }));
    const parent = path.join(harness.root, '.agent-mesh-worktrees', path.basename(harness.project));
    const [warmDir] = (await fs.readdir(parent)).filter((name) => name.startsWith('swarm-prewarm-'));
    assert.ok(warmDir, 'the late slot was warmed in a worktree');
    assert.notEqual(await warmBranches(harness.project), '');

    await harness.swarm.shutdown(started.swarm.id);

    assert.equal(await present(path.join(parent, warmDir)), false, 'the prewarm worktree directory is gone');
    assert.equal(await warmBranches(harness.project), '', 'the prewarm branch is gone');
    assert.equal(await present(path.join(harness.swarmDir, 'warm-worktree-leftovers.json')), false);
  } finally {
    if (holderPid) await waitFor(() => !alive(holderPid), { label: 'the late process to exit' });
    await harness.dispose();
  }
});

test('a warm worktree still held after the retries is recorded and removed by the next sweep', { skip: onlyWindows }, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-warm-release-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  await initRepo(repo);
  const failures = [];
  const host = {
    swarmDir: path.join(root, 'swarms'),
    service: { reportCleanupFailure: (scope, error) => failures.push({ scope, error }) },
  };
  await fs.mkdir(host.swarmDir);
  const worktree = await createWorktree(repo, { label: 'swarm-prewarm' });
  const holder = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd: worktree.worktreePath, stdio: 'ignore' });
  const exited = new Promise((resolve) => holder.once('exit', resolve));
  try {
    await waitFor(() => holder.pid, { label: 'the holder to start' });
    await removeWarmWorktree(host, worktree, 'remove-warm-slot-worktree', [20, 20]);
    assert.deepEqual(failures.map((f) => f.scope), ['remove-warm-slot-worktree']);
    const leftovers = path.join(host.swarmDir, 'warm-worktree-leftovers.json');
    const [recorded] = JSON.parse(await fs.readFile(leftovers, 'utf8'));
    assert.equal(recorded.worktreePath, worktree.worktreePath);
    assert.equal(recorded.branch, worktree.branch);

    await sweepWarmLeftovers(host);
    assert.equal(await present(leftovers), true, 'a worktree still in use stays recorded');
  } finally {
    holder.kill();
    await exited;
  }
  failures.length = 0;
  await sweepWarmLeftovers(host);
  assert.deepEqual(failures, []);
  assert.equal(await present(worktree.worktreePath), false);
  assert.equal(await warmBranches(repo), '');
  assert.equal(await present(path.join(host.swarmDir, 'warm-worktree-leftovers.json')), false);
});

test('a warm worktree whose branch has commits of its own is never removed', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-warm-keep-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  await initRepo(repo);
  const worktree = await createWorktree(repo, { label: 'swarm-prewarm' });
  await fs.writeFile(path.join(worktree.worktreePath, 'work.txt'), 'work\n');
  await git(worktree.worktreePath, 'add', '-A');
  await git(worktree.worktreePath, 'commit', '-m', 'work');

  assert.match(await removeUnusedWorktree(worktree), /has commit [0-9a-f]{12} of its own/);
  assert.equal(await fs.readFile(path.join(worktree.worktreePath, 'work.txt'), 'utf8'), 'work\n');
  assert.notEqual(await warmBranches(repo), '');
});
