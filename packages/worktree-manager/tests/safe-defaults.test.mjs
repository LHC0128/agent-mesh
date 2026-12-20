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
  removeFinishedWorktree,
  removeWorktree,
  resolveCommit,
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

const gone = (target) => assert.rejects(() => fs.lstat(target), /ENOENT/);

async function commitIn(wt, name) {
  await fs.writeFile(path.join(wt.worktreePath, name), `${name}\n`, 'utf8');
  await git(['add', '-A'], wt.worktreePath);
  await git(['commit', '-m', name], wt.worktreePath);
  return git(['rev-parse', 'HEAD'], wt.worktreePath);
}

test('a finished worktree is removed only when no work is lost with it', async () => {
  const { sandbox, repoDir } = await createRepo();
  try {
    const wt = await createWorktree(repoDir, { label: 'author' });
    await fs.writeFile(path.join(wt.worktreePath, 'draft.txt'), 'draft\n', 'utf8');
    assert.match(await removeFinishedWorktree(wt), /1 uncommitted change/);
    const work = await commitIn(wt, 'draft.txt');
    assert.match(await removeFinishedWorktree(wt), new RegExp(`commit ${work.slice(0, 12)} is on no other branch`));

    // A reviewer that started on the author's commit owns nothing: it can go while the author stays.
    const review = await createWorktree(repoDir, { label: 'review', baseRef: work });
    assert.equal(await removeFinishedWorktree(review), null);
    await gone(review.worktreePath);
    assert.equal(await resolveCommit(repoDir, review.branch), null, 'its branch is gone too');

    // Commits made on a detached HEAD are on no branch at all.
    await git(['merge', '--no-ff', '-m', 'merge', wt.branch], repoDir);
    await git(['checkout', '--detach'], wt.worktreePath);
    await commitIn(wt, 'detached.txt');
    assert.match(await removeFinishedWorktree(wt), /is on no other branch/);
    await git(['checkout', wt.branch], wt.worktreePath);
    await git(['worktree', 'lock', wt.worktreePath], repoDir);
    assert.match(await removeFinishedWorktree(wt), /Git refused to remove it/);
    assert.equal(await fs.readFile(path.join(wt.worktreePath, 'draft.txt'), 'utf8'), 'draft.txt\n');
    assert.ok(await resolveCommit(repoDir, wt.branch), 'a kept worktree keeps its branch');
    await git(['worktree', 'unlock', wt.worktreePath], repoDir);
    assert.equal(await removeFinishedWorktree(wt), null);
    await gone(wt.worktreePath);
    assert.equal(await git(['branch', '--list', 'agent-mesh/*'], repoDir), '');
    assert.match(await removeFinishedWorktree({ ...wt, worktreePath: repoDir }), /not a worktree of its own/);
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

test('a worktree whose directory is already gone still keeps an unmerged branch', async () => {
  const { sandbox, repoDir } = await createRepo();
  try {
    const wt = await createWorktree(repoDir, { label: 'deleted' });
    const work = await commitIn(wt, 'work.txt');
    await fs.rm(wt.worktreePath, { recursive: true, force: true });
    assert.match(await removeFinishedWorktree(wt), /is on no other branch/);
    await git(['branch', 'saved', work], repoDir);
    assert.equal(await removeFinishedWorktree(wt), null);
    assert.equal(await resolveCommit(repoDir, wt.branch), null);
    assert.equal(await resolveCommit(repoDir, 'saved'), work);
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

test('removing a worktree never follows a link out of it', async () => {
  const { sandbox, repoDir } = await createRepo();
  try {
    await fs.writeFile(path.join(repoDir, '.git', 'info', 'exclude'), 'node_modules\n', 'utf8');
    const modules = path.join(repoDir, 'node_modules');
    await fs.mkdir(modules);
    await fs.writeFile(path.join(modules, 'keep.txt'), 'keep\n', 'utf8');
    const wt = await createWorktree(repoDir, { label: 'linked' });
    await fs.symlink(modules, path.join(wt.worktreePath, 'node_modules'), 'junction');
    assert.equal(await removeFinishedWorktree(wt), null);
    await gone(wt.worktreePath);
    assert.equal(await fs.readFile(path.join(modules, 'keep.txt'), 'utf8'), 'keep\n');
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

test('a start revision is resolved to a commit, and an unused worktree can move to it', async () => {
  const { sandbox, repoDir } = await createRepo();
  try {
    const first = await git(['rev-parse', 'HEAD'], repoDir);
    await git(['commit', '--allow-empty', '-m', 'second'], repoDir);
    await git(['tag', '-a', 'v1', '-m', 'v1', first], repoDir);
    assert.equal(await resolveCommit(repoDir, 'v1'), first, 'an annotated tag means its commit');
    for (const bad of ['', 'no-such-branch', '--all', 'HEAD:README.md']) {
      assert.equal(await resolveCommit(repoDir, bad), null, bad);
    }
    const wt = await createWorktree(repoDir, { label: 'warm' });
    const moved = await refreshUnusedWorktree(wt, first);
    assert.equal(moved.baseCommit, first);
    assert.equal(await git(['rev-parse', 'HEAD'], wt.worktreePath), first);
    assert.notEqual((await refreshUnusedWorktree(moved)).baseCommit, first, 'back on the project HEAD');
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});
