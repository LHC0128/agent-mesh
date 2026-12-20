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

/**
 * Moves a worktree that nobody has worked in yet to the repository's current HEAD, so one created
 * ahead of time does not hand out an old revision. Refuses a worktree that holds any work.
 */
export async function refreshUnusedWorktree(worktree: ManagedWorktree): Promise<ManagedWorktree> {
  const [repo, unused] = await Promise.all([
    inspectRepo(worktree.repoRoot),
    inspectRepo(worktree.worktreePath),
  ]);
  if (!repo.headCommit || repo.headCommit === worktree.baseCommit) return worktree;
  if (unused.headCommit !== worktree.baseCommit || unused.dirtyCount > 0) {
    throw new Error(`Worktree "${worktree.worktreePath}" already holds work; it cannot move to another base.`);
  }
  await execGit(['reset', '--hard', repo.headCommit], worktree.worktreePath);
  return { ...worktree, baseCommit: repo.headCommit };
}
