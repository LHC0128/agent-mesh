import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { execGit, inspectRepo, type ManagedWorktree } from './worktree.js';

/**
 * Cheap capability probe for callers that create worktrees optionally: is `dir` inside a Git
 * working tree that has a commit to start from? Never throws — a missing git binary, a non-repo
 * directory or a repository without commits simply means "no".
 */
export async function canCreateWorktree(dir: string): Promise<boolean> {
  try {
    const res = await execGit(['rev-parse', '--is-inside-work-tree', 'HEAD^{commit}'], path.resolve(dir), {
      allowFailure: true,
    });
    return res.exitCode === 0 && res.stdout.trimStart().startsWith('true');
  } catch {
    // No usable git executable: the caller falls back to non-worktree behavior.
    return false;
  }
}

/** The commit `ref` names in the repository of `dir`, or null when it names none. */
export async function resolveCommit(dir: string, ref: string): Promise<string | null> {
  // A name Git would read as an option is no revision; `^{commit}` peels an annotated tag.
  if (!ref || ref.startsWith('-')) return null;
  const res = await execGit(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], path.resolve(dir), {
    allowFailure: true,
  });
  const commit = res.stdout.trim();
  return res.exitCode === 0 && /^[0-9a-f]{40,64}$/.test(commit) ? commit : null;
}

/**
 * Moves a worktree that nobody has worked in yet to `commit`, by default the repository's current
 * HEAD, so one created ahead of time does not hand out an old revision. Refuses a worktree that
 * holds any work.
 */
export async function refreshUnusedWorktree(worktree: ManagedWorktree, commit?: string): Promise<ManagedWorktree> {
  const [repo, unused] = await Promise.all([
    inspectRepo(worktree.repoRoot),
    inspectRepo(worktree.worktreePath),
  ]);
  const target = commit ?? repo.headCommit;
  if (!target || target === worktree.baseCommit) return worktree;
  if (unused.headCommit !== worktree.baseCommit || unused.dirtyCount > 0) {
    throw new Error(`Worktree "${worktree.worktreePath}" already holds work; it cannot move to another base.`);
  }
  await execGit(['reset', '--hard', target], worktree.worktreePath);
  return { ...worktree, baseCommit: target };
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.lstat(target);
    return true;
  } catch (error) {
    // Anything but "not there" is unknown, and unknown must not count as already removed.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

/** Is `commit` reachable from a branch or tag other than `ownRef`, so that deleting `ownRef` loses nothing? */
async function isKeptElsewhere(repoRoot: string, commit: string, ownRef: string): Promise<boolean> {
  const res = await execGit(
    ['for-each-ref', `--contains=${commit}`, '--format=%(refname)', 'refs/heads', 'refs/remotes', 'refs/tags'],
    repoRoot,
  );
  return res.stdout.split(/\r?\n/).some((ref) => ref && ref !== ownRef);
}

/**
 * Removes a worktree and its branch only when that loses no work: nothing uncommitted, and every
 * commit also on another branch or tag. Returns null then; otherwise touches nothing and returns the
 * reason. Ignored files (dependencies, build output) go with the worktree. There is deliberately no
 * force option.
 */
export async function removeFinishedWorktree(
  worktree: Pick<ManagedWorktree, 'repoRoot' | 'worktreePath' | 'branch'>,
): Promise<string | null> {
  const { repoRoot, branch } = worktree;
  const directory = path.resolve(worktree.worktreePath);
  const ownRef = `refs/heads/${branch}`;
  const present = await exists(directory);
  const heads = new Set<string>();
  if (present) {
    const state = await inspectRepo(directory);
    // A directory that is no longer a checkout resolves to whatever repository contains it.
    const [top, own, project] = await Promise.all([state.repoRoot, directory, repoRoot].map((dir) => fs.realpath(dir)));
    if (top !== own || own === project) {
      return `${directory} is not a worktree of its own`;
    }
    if (state.dirtyCount > 0) return `it has ${state.dirtyCount} uncommitted change(s)`;
    if (state.headCommit) heads.add(state.headCommit);
  }
  const tip = await resolveCommit(repoRoot, ownRef);
  if (tip) heads.add(tip);
  for (const commit of heads) {
    if (!(await isKeptElsewhere(repoRoot, commit, ownRef))) {
      return `commit ${commit.slice(0, 12)} is on no other branch; merge it first`;
    }
  }
  if (present) {
    const gitDir = (await execGit(['rev-parse', '--absolute-git-dir'], directory)).stdout.trim();
    const removed = await execGit(['worktree', 'remove', directory], repoRoot, { allowFailure: true });
    // Git checks again itself and then refuses as a whole. Once it has dropped its own record, a
    // failure only means that some file was still in use, and the rest can go as well.
    if (removed.exitCode !== 0 && (await exists(gitDir))) return `Git refused to remove it: ${removed.stderr.trim()}`;
    // Git on Windows leaves directory junctions (pnpm links) behind. `rm` unlinks them and never
    // follows one into the project's own files.
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } else {
    await execGit(['worktree', 'prune'], repoRoot);
  }
  if (tip) await execGit(['branch', '-D', branch], repoRoot);
  return null;
}

/**
 * Removes a worktree the host made ahead of time and never handed to anyone (an unclaimed prewarm
 * slot), with its branch. Returns null then, or the reason it touched nothing: a branch with commits
 * past `baseCommit` holds work. Unlike removeWorktree it finishes what Git gave up halfway. On
 * Windows a process still running in the directory makes `git worktree remove` drop Git's own record
 * and then fail on the directory, so a second `git worktree remove` no longer knows the path and the
 * directory and branch would stay forever. Throws while the directory is still in use; calling again
 * once that process is gone completes the removal.
 */
export async function removeUnusedWorktree(
  worktree: Pick<ManagedWorktree, 'repoRoot' | 'worktreePath' | 'branch' | 'baseCommit'>,
): Promise<string | null> {
  const { repoRoot, branch } = worktree;
  const directory = path.resolve(worktree.worktreePath);
  const tip = await resolveCommit(repoRoot, `refs/heads/${branch}`);
  if (tip && tip !== worktree.baseCommit) return `branch ${branch} has commit ${tip.slice(0, 12)} of its own`;
  // Only a directory with its own `.git` is asked about, so Git never answers for an enclosing repository.
  const gitDir = (await exists(path.join(directory, '.git')))
    ? await execGit(['rev-parse', '--absolute-git-dir'], directory, { allowFailure: true })
    : null;
  if (gitDir?.exitCode === 0) {
    const removed = await execGit(['worktree', 'remove', '--force', directory], repoRoot, { allowFailure: true });
    if (removed.exitCode !== 0 && (await exists(gitDir.stdout.trim()))) {
      throw new Error(`Git refused to remove ${directory}: ${removed.stderr.trim()}`);
    }
  }
  // Fails with EBUSY/EPERM while a process still holds the directory; nothing in it is Git's any more.
  await fs.rm(directory, { recursive: true, force: true });
  await execGit(['worktree', 'prune'], repoRoot);
  if (tip) await execGit(['branch', '-D', branch], repoRoot);
  return null;
}
