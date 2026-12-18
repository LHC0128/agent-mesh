import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';

import {
  inspectRepo,
  createWorktree,
  listWorktrees,
  diffWorktree,
  mergeWorktree,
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
  return stdout;
}

async function createTempGitRepo() {
  // realpath: os.tmpdir() may be an 8.3 short path (C:\Users\RUNNER~1 on CI) while git reports the
  // long form, so expected paths must start from the canonical name the product compares against.
  const sandbox = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-wt-test-')));
  const repoDir = path.join(sandbox, 'repo');
  await fs.mkdir(repoDir, { recursive: true });

  await git(['init', '-b', 'main'], repoDir);
  await git(['config', 'user.name', 'Agent Mesh Test'], repoDir);
  await git(['config', 'user.email', 'test@agent-mesh.local'], repoDir);
  await git(['config', 'core.autocrlf', 'false'], repoDir);

  await fs.writeFile(path.join(repoDir, 'README.md'), '# Test Repo\nline 1\n', 'utf8');
  await fs.writeFile(path.join(repoDir, 'shared.txt'), 'base line\n', 'utf8');
  await git(['add', '-A'], repoDir);
  await git(['commit', '-m', 'initial commit'], repoDir);

  return { sandbox, repoDir };
}

test('inspectRepo reports repo metadata, dirty count, and rejects non-git dir', async () => {
  const { sandbox, repoDir } = await createTempGitRepo();
  try {
    const clean = await inspectRepo(repoDir);
    assert.equal(clean.repoRoot, path.resolve(repoDir));
    assert.equal(clean.currentBranch, 'main');
    assert.match(clean.headCommit ?? '', /^[0-9a-f]{40}$/);
    assert.equal(clean.dirtyCount, 0);

    await fs.writeFile(path.join(repoDir, 'untracked.txt'), 'hello\n', 'utf8');
    await fs.writeFile(path.join(repoDir, 'README.md'), '# Modified\n', 'utf8');
    const dirty = await inspectRepo(repoDir);
    assert.equal(dirty.dirtyCount, 2);

    const nonGitDir = path.join(sandbox, 'not-a-repo');
    await fs.mkdir(nonGitDir, { recursive: true });
    await assert.rejects(() => inspectRepo(nonGitDir));
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

test('parallel createWorktree, listWorktrees, diffWorktree, mergeWorktree (dryRun + real), and removeWorktree', async () => {
  const { sandbox, repoDir } = await createTempGitRepo();
  try {
    const baseInfo = await inspectRepo(repoDir);

    // Parallel creation of 2 independent worktrees (with default sibling .agent-mesh-worktrees)
    const [wtA, wtB] = await Promise.all([
      createWorktree(repoDir, { label: 'Agent Alpha!' }),
      createWorktree(repoDir, { label: 'Agent Beta / #2' }),
    ]);

    assert.match(wtA.branch, /^agent-mesh\/agent-alpha-[0-9a-f]{6}$/);
    assert.match(wtB.branch, /^agent-mesh\/agent-beta-2-[0-9a-f]{6}$/);
    assert.equal(wtA.baseCommit, baseInfo.headCommit);
    assert.equal(wtB.baseCommit, baseInfo.headCommit);
    assert.ok(wtA.worktreePath.includes('.agent-mesh-worktrees'));
    assert.notEqual(wtA.worktreePath, wtB.worktreePath);

    // Configure git user in worktrees (inherited from repo config, verified)
    const listed = await listWorktrees(repoDir);
    assert.equal(listed.length, 3);
    assert.ok(listed.some((w) => w.path === path.resolve(repoDir) && w.branch === 'main'));
    assert.ok(listed.some((w) => w.path === wtA.worktreePath && w.branch === wtA.branch));
    assert.ok(listed.some((w) => w.path === wtB.worktreePath && w.branch === wtB.branch));

    // Edit disjoint files in both worktrees
    await fs.writeFile(path.join(wtA.worktreePath, 'README.md'), '# Test Repo\nalpha edit\n', 'utf8');
    await fs.writeFile(path.join(wtA.worktreePath, 'alpha.txt'), 'alpha new file\n', 'utf8');

    await fs.writeFile(path.join(wtB.worktreePath, 'beta.txt'), 'beta new file\n', 'utf8');

    // diffWorktree checks
    const diffA = await diffWorktree(wtA.worktreePath);
    assert.deepEqual(diffA.changedFiles, ['README.md']);
    assert.deepEqual(diffA.untrackedFiles, ['alpha.txt']);
    assert.match(diffA.statusPorcelain, /M README\.md/);
    assert.match(diffA.statusPorcelain, /\?\? alpha\.txt/);
    assert.match(diffA.diffText, /\+alpha edit/);
    assert.equal(diffA.truncated, false);

    // Check maxDiffBytes truncation
    const truncatedDiff = await diffWorktree(wtA.worktreePath, { maxDiffBytes: 16 });
    assert.equal(truncatedDiff.truncated, true);
    assert.ok(Buffer.byteLength(truncatedDiff.diffText, 'utf8') <= 16);

    // Dry-run merge mutates NOTHING: no main commit, and the worktree stays dirty (no auto-commit).
    const dryA = await mergeWorktree(wtA, { dryRun: true });
    assert.deepEqual(dryA, {
      ok: true,
      merged: false,
      dryRun: true,
      conflictedFiles: [],
    });
    const afterDryInfo = await inspectRepo(repoDir);
    assert.equal(afterDryInfo.headCommit, baseInfo.headCommit);
    assert.equal(afterDryInfo.dirtyCount, 0);
    const wtAfterDry = await diffWorktree(wtA.worktreePath);
    assert.deepEqual(wtAfterDry.untrackedFiles, ['alpha.txt']);

    // Omitting options is a dry-run too: destructive work must be opted into explicitly.
    const implicitDry = await mergeWorktree(wtA);
    assert.deepEqual(implicitDry, { ok: true, merged: false, dryRun: true, conflictedFiles: [] });
    assert.equal((await inspectRepo(repoDir)).headCommit, baseInfo.headCommit);

    // Real merge of wtA into main (explicit opt-in; dirty worktree committed only on request)
    const mergeA = await mergeWorktree(wtA, {
      dryRun: false,
      autoCommitDirty: true,
      commitMessage: 'Merge alpha work',
    });
    assert.equal(mergeA.ok, true);
    if (mergeA.ok && mergeA.merged) {
      assert.equal(mergeA.strategy, 'merge');
      assert.equal(mergeA.targetBranch, 'main');
      assert.match(mergeA.commitSha, /^[0-9a-f]{40}$/);
    }

    // Dry-run and real merge (squash) of wtB into main
    const dryB = await mergeWorktree(wtB, { dryRun: true });
    assert.equal(dryB.ok, true);
    assert.equal(dryB.dryRun, true);

    const mergeB = await mergeWorktree(wtB, {
      dryRun: false,
      autoCommitDirty: true,
      strategy: 'squash',
      commitMessage: 'Squash beta work',
    });
    assert.equal(mergeB.ok, true);
    if (mergeB.ok && mergeB.merged) {
      assert.equal(mergeB.strategy, 'squash');
      assert.equal(mergeB.targetBranch, 'main');
    }

    // Both disjoint edits exist on main
    const readmeMain = await fs.readFile(path.join(repoDir, 'README.md'), 'utf8');
    const alphaMain = await fs.readFile(path.join(repoDir, 'alpha.txt'), 'utf8');
    const betaMain = await fs.readFile(path.join(repoDir, 'beta.txt'), 'utf8');
    assert.match(readmeMain, /alpha edit/);
    assert.equal(alphaMain, 'alpha new file\n');
    assert.equal(betaMain, 'beta new file\n');

    // Dirty repoRoot guard
    await fs.writeFile(path.join(repoDir, 'temp-dirty.txt'), 'dirty\n', 'utf8');
    await assert.rejects(() => mergeWorktree(wtA), /uncommitted changes/i);
    await fs.rm(path.join(repoDir, 'temp-dirty.txt'));

    // Remove both worktrees and delete branches (squash branch requires force: true)
    const remA = await removeWorktree(wtA, { deleteBranch: true });
    assert.deepEqual(remA, { removed: true, branchDeleted: true });

    const remB = await removeWorktree(wtB, { deleteBranch: true, force: true });
    assert.deepEqual(remB, { removed: true, branchDeleted: true });

    const listedAfter = await listWorktrees(repoDir);
    assert.equal(listedAfter.length, 1);
    assert.equal(listedAfter[0].path, path.resolve(repoDir));

    // Also verify ff-only strategy on a clean linear branch
    const wtC = await createWorktree(repoDir, { label: 'ff-worker' });
    await fs.writeFile(path.join(wtC.worktreePath, 'ff.txt'), 'fast-forward\n', 'utf8');
    const dryFf = await mergeWorktree(wtC, { strategy: 'ff-only', dryRun: true });
    assert.equal(dryFf.ok, true);
    const mergeFf = await mergeWorktree(wtC, {
      dryRun: false,
      autoCommitDirty: true,
      strategy: 'ff-only',
    });
    assert.equal(mergeFf.ok, true);
    if (mergeFf.ok && mergeFf.merged) {
      assert.equal(mergeFf.strategy, 'ff-only');
    }
    assert.equal(await fs.readFile(path.join(repoDir, 'ff.txt'), 'utf8'), 'fast-forward\n');
    await removeWorktree(wtC, { deleteBranch: true });
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

test('conflict detection in dryRun and real merge safely aborts and leaves main clean', async () => {
  const { sandbox, repoDir } = await createTempGitRepo();
  try {
    const customBaseDir = path.join(sandbox, 'custom-worktrees');
    const wt = await createWorktree(repoDir, {
      label: 'conflict-worker',
      baseDir: customBaseDir,
    });
    assert.ok(wt.worktreePath.startsWith(path.resolve(customBaseDir)));

    // Conflicting edit on main
    await fs.writeFile(path.join(repoDir, 'shared.txt'), 'main version\n', 'utf8');
    await git(['add', 'shared.txt'], repoDir);
    await git(['commit', '-m', 'main edits shared.txt'], repoDir);
    const mainHeadBefore = (await inspectRepo(repoDir)).headCommit;

    // Conflicting edit committed on the worktree branch (dry-run must never auto-commit).
    await fs.writeFile(path.join(wt.worktreePath, 'shared.txt'), 'worktree version\n', 'utf8');
    await git(['add', 'shared.txt'], wt.worktreePath);
    await git(['-c', 'user.name=Agent Mesh Test', '-c', 'user.email=test@agent-mesh.local', 'commit', '-m', 'worktree edits shared.txt'], wt.worktreePath);

    // Dry-run conflict detection
    const dryConflict = await mergeWorktree(wt, { dryRun: true });
    assert.equal(dryConflict.ok, false);
    assert.equal(dryConflict.merged, false);
    assert.equal(dryConflict.dryRun, true);
    assert.deepEqual(dryConflict.conflictedFiles, ['shared.txt']);
    assert.ok(dryConflict.message.length > 0);

    // Verify main is completely clean and unchanged
    const afterDry = await inspectRepo(repoDir);
    assert.equal(afterDry.headCommit, mainHeadBefore);
    assert.equal(afterDry.dirtyCount, 0);

    // Real merge conflict must abort cleanly
    const realConflict = await mergeWorktree(wt, { dryRun: false, strategy: 'merge' });
    assert.equal(realConflict.ok, false);
    assert.equal(realConflict.merged, false);
    assert.deepEqual(realConflict.conflictedFiles, ['shared.txt']);
    assert.ok(realConflict.message.length > 0);

    const afterReal = await inspectRepo(repoDir);
    assert.equal(afterReal.headCommit, mainHeadBefore);
    assert.equal(afterReal.dirtyCount, 0);
    assert.equal(await fs.readFile(path.join(repoDir, 'shared.txt'), 'utf8'), 'main version\n');

    // Squash conflict must also abort cleanly without leaving staged/unmerged files
    const squashConflict = await mergeWorktree(wt, { dryRun: false, strategy: 'squash' });
    assert.equal(squashConflict.ok, false);
    assert.equal(squashConflict.merged, false);
    assert.deepEqual(squashConflict.conflictedFiles, ['shared.txt']);

    const afterSquash = await inspectRepo(repoDir);
    assert.equal(afterSquash.headCommit, mainHeadBefore);
    assert.equal(afterSquash.dirtyCount, 0);

    await removeWorktree(wt, { deleteBranch: true, force: true });
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});