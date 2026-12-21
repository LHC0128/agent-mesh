export {
  inspectRepo,
  createWorktree,
  listWorktrees,
  diffWorktree,
  mergeWorktree,
  removeWorktree,
} from './worktree.js';

export type {
  RepoInspection,
  CreateWorktreeOptions,
  ManagedWorktree,
  WorktreeRecord,
  DiffWorktreeOptions,
  WorktreeDiff,
  MergeStrategy,
  MergeWorktreeOptions,
  MergeDryRunSuccess,
  MergeDryRunConflict,
  MergeSuccess,
  MergeFailure,
  MergeWorktreeResult,
  RemoveWorktreeOptions,
  RemoveWorktreeResult,
} from './worktree.js';

export {
  canCreateWorktree,
  refreshUnusedWorktree,
  removeFinishedWorktree,
  removeUnusedWorktree,
  resolveCommit,
} from './worktree-base.js';
