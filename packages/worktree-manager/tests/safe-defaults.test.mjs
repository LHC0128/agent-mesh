import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

import {
  createWorktree,
  inspectRepo,
  mergeWorktree,
  refreshUnusedWorktree,
  removeWorktree,
} from '../dist/index.js';

const execFileAsync = promisify(execFile);

async function git(args, cwd) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    shell: false,
    windowsHide: true,
    encoding: 'utf8',
  });
  return stdout.trim();
}

async function createRepo() {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-safe-default-'));
  const repoDir = path.join(sandbox, 'repo');
  await fs.mkdir(repoDir, { recursive: true });
  await git(['init', '-b', 'main'], repoDir);
  await git(['config', 'user.name', 'Agent Mesh Test'], repoDir);
  await git(['config', 'user.email', 'test@agent-mesh.local'], repoDir);
  await git(['config', 'core.autocrlf', 'false'], repoDir);
  await fs.writeFile(path.join(repoDir, 'README.md'), 'base\n', 'utf8');
  await git(['add', '-A'], repoDir);
  await git(['commit', '-m', 'initial commit'], repoDir);
  return { sandbox, repoDir };
}

test('merging is dry-run by default and never commits the caller\'s dirty work', async () => {
  const { sandbox, repoDir } = await createRepo();
  try {
    const wt = await createWorktree(repoDir, { label: 'safe-default' });
    await fs.writeFile(path.join(wt.worktreePath, 'pending.txt'), 'uncommitted\n', 'utf8');
    const headBefore = (await inspectRepo(repoDir)).headCommit;

    // 1. No options: preflight only, zero mutation.
    const implicit = await mergeWorktree(wt);
    assert.deepEqual(implicit, { ok: true, merged: false, dryRun: true, conflictedFiles: [] });
    assert.equal((await inspectRepo(repoDir)).headCommit, headBefore, 'implicit merge must not commit');
    await assert.rejects(() => fs.stat(path.join(repoDir, 'pending.txt')), /ENOENT/, 'dirty work must not leak to main');

    // 2. Explicit real merge, but autoCommitDirty defaults to false: still no silent commit.
    const appliedWithoutCommit = await mergeWorktree(wt, { dryRun: false });
    assert.equal((await inspectRepo(repoDir)).headCommit, headBefore, 'dirty worktree must stay uncommitted');
    await assert.rejects(() => fs.stat(path.join(repoDir, 'pending.txt')), /ENOENT/);

    // 3. Opt in to both the merge and the auto-commit to actually land the file.
    const applied = await mergeWorktree(wt, {
      dryRun: false,
      autoCommitDirty: true,
      commitMessage: 'merge safe-default work',
    });
    assert.equal(applied.ok, true);
    assert.equal(applied.merged, true);
    assert.equal(await fs.readFile(path.join(repoDir, 'pending.txt'), 'utf8'), 'uncommitted\n');
    assert.notEqual((await inspectRepo(repoDir)).headCommit, headBefore);
    await removeWorktree(wt, { deleteBranch: true, force: true });
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

test('a real merge into another branch restores the branch the user had checked out', async () => {
  const { sandbox, repoDir } = await createRepo();
  try {
    await git(['branch', 'release'], repoDir);
    const wt = await createWorktree(repoDir, { label: 'branch-restore' });
    await fs.writeFile(path.join(wt.worktreePath, 'feature.txt'), 'feature\n', 'utf8');
    const applied = await mergeWorktree(wt, {
      dryRun: false,
      autoCommitDirty: true,
      targetBranch: 'release',
      commitMessage: 'merge feature into release',
    });
    assert.equal(applied.merged, true);
    assert.equal(applied.targetBranch, 'release');
    assert.equal(await git(['branch', '--show-current'], repoDir), 'main', 'merge must not steal the checkout');
    assert.equal(await git(['show', 'release:feature.txt'], repoDir), 'feature', 'target branch got the work');
    await removeWorktree(wt, { deleteBranch: true, force: true });
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

test('refreshing an unused worktree follows the project HEAD and never touches one that holds work', async () => {
  const { sandbox, repoDir } = await createRepo();
  try {
    const make = (label) => createWorktree(repoDir, { label });
    const unused = await make('unused');
    const edited = await make('edited');
    const ahead = await make('ahead');
    await fs.writeFile(path.join(edited.worktreePath, 'draft.txt'), 'draft\n', 'utf8');
    await git(['commit', '--allow-empty', '-m', 'worker commit'], ahead.worktreePath);
    assert.equal(await refreshUnusedWorktree(edited), edited, 'same base: nothing to do');

    await git(['commit', '--allow-empty', '-m', 'project moved'], repoDir);
    const head = await git(['rev-parse', 'HEAD'], repoDir);
    assert.equal((await refreshUnusedWorktree(unused)).baseCommit, head);
    assert.equal(await git(['rev-parse', 'HEAD'], unused.worktreePath), head);
    for (const used of [edited, ahead]) {
      const before = await git(['rev-parse', 'HEAD'], used.worktreePath);
      await assert.rejects(() => refreshUnusedWorktree(used), /already holds work/);
      assert.equal(await git(['rev-parse', 'HEAD'], used.worktreePath), before);
    }
    assert.equal(await fs.readFile(path.join(edited.worktreePath, 'draft.txt'), 'utf8'), 'draft\n');
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true }).catch(() => {});
  }
});
