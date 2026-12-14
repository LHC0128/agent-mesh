import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

const DEFAULT_MAX_DIFF_BYTES = 512 * 1024;
const DEFAULT_MAX_BUFFER = 16 * 1024 * 1024;

export interface RepoInspection {
  repoRoot: string;
  currentBranch: string;
  headCommit: string | null;
  dirtyCount: number;
}

export interface CreateWorktreeOptions {
  label: string;
  baseRef?: string;
  baseDir?: string;
}

export interface ManagedWorktree {
  id: string;
  repoRoot: string;
  worktreePath: string;
  branch: string;
  baseCommit: string;
  createdAt: string;
}

export interface WorktreeRecord {
  path: string;
  head: string;
  branch: string | null;
  bare: boolean;
  detached: boolean;
}

export interface DiffWorktreeOptions {
  baseRef?: string;
  maxDiffBytes?: number;
}

export interface WorktreeDiff {
  changedFiles: string[];
  untrackedFiles: string[];
  statusPorcelain: string;
  diffText: string;
  truncated: boolean;
}

export type MergeStrategy = 'merge' | 'ff-only' | 'squash';

export interface MergeWorktreeOptions {
  targetBranch?: string;
  strategy?: MergeStrategy;
  commitMessage?: string;
  /** Only honored for a real merge; defaults to false (never auto-commit on the user's behalf). */
  autoCommitDirty?: boolean;
  /** Defaults to true: a real merge must be opted into explicitly with `dryRun: false`. */
  dryRun?: boolean;
}

export interface MergeDryRunSuccess {
  ok: true;
  merged: false;
  dryRun: true;
  conflictedFiles: string[];
}

export interface MergeDryRunConflict {
  ok: false;
  merged: false;
  dryRun: true;
  conflictedFiles: string[];
  message: string;
}

export interface MergeSuccess {
  ok: true;
  merged: true;
  dryRun?: false;
  strategy: MergeStrategy;
  targetBranch: string;
  commitSha: string;
}

export interface MergeFailure {
  ok: false;
  merged: false;
  dryRun?: false;
  conflictedFiles: string[];
  message: string;
}

export type MergeWorktreeResult =
  | MergeDryRunSuccess
  | MergeDryRunConflict
  | MergeSuccess
  | MergeFailure;

export interface RemoveWorktreeOptions {
  deleteBranch?: boolean;
  force?: boolean;
}

export interface RemoveWorktreeResult {
  removed: boolean;
  branchDeleted: boolean;
}

interface GitExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

function execGit(
  args: string[],
  cwd: string,
  options?: { allowFailure?: boolean; maxBuffer?: number },
): Promise<GitExecResult> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      {
        cwd,
        shell: false,
        windowsHide: true,
        encoding: 'utf8',
        maxBuffer: options?.maxBuffer ?? DEFAULT_MAX_BUFFER,
      },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ exitCode: 0, stdout, stderr });
          return;
        }
        const errWithCode = error as NodeJS.ErrnoException & { code?: number | string };
        if (options?.allowFailure && typeof errWithCode.code === 'number') {
          resolve({ exitCode: errWithCode.code, stdout: stdout ?? '', stderr: stderr ?? '' });
          return;
        }
        const detail = (stderr || stdout || error.message).trim();
        reject(new Error(`git ${args.join(' ')} failed in "${cwd}": ${detail}`));
      },
    );
  });
}

function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.length > 0);
}

function splitNul(text: string): string[] {
  return text.split('\0').filter((entry) => entry.length > 0);
}

function sanitizeLabel(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.-]+|[.-]+$/g, '')
    .replace(/\.lock$/i, '');
  return cleaned.length > 0 ? cleaned.slice(0, 48) : 'worktree';
}

function truncateUtf8(text: string, maxBytes: number): { text: string; truncated: boolean } {
  const buf = Buffer.from(text, 'utf8');
  if (buf.byteLength <= maxBytes) {
    return { text, truncated: false };
  }
  let end = Math.max(0, maxBytes);
  // Step back over UTF-8 continuation bytes (10xxxxxx) to avoid splitting a multi-byte char.
  while (end > 0 && (buf[end] & 0xc0) === 0x80) {
    end -= 1;
  }
  return { text: buf.subarray(0, end).toString('utf8'), truncated: true };
}

async function resolveGitToplevel(dir: string): Promise<string> {
  const res = await execGit(['rev-parse', '--show-toplevel'], path.resolve(dir));
  const top = res.stdout.trim();
  if (!top) {
    throw new Error(`Path "${dir}" is not inside a Git working tree.`);
  }
  return path.resolve(top);
}

/**
 * Cheap capability probe for callers that create worktrees optionally: is `dir` inside a Git
 * working tree? Never throws — a missing git binary or a non-repo directory simply means "no".
 */
export async function isGitWorktree(dir: string): Promise<boolean> {
  try {
    const res = await execGit(['rev-parse', '--is-inside-work-tree'], path.resolve(dir), {
      allowFailure: true,
    });
    return res.exitCode === 0 && res.stdout.trim() === 'true';
  } catch {
    // No usable git executable: the caller falls back to non-worktree behavior.
    return false;
  }
}

async function resolveCurrentBranch(cwd: string): Promise<string> {
  const sym = await execGit(['symbolic-ref', '--short', '-q', 'HEAD'], cwd, { allowFailure: true });
  if (sym.exitCode === 0 && sym.stdout.trim()) {
    return sym.stdout.trim();
  }
  const abbrev = await execGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd, { allowFailure: true });
  if (abbrev.exitCode === 0 && abbrev.stdout.trim()) {
    return abbrev.stdout.trim();
  }
  return 'HEAD';
}

async function hasHeadCommit(cwd: string): Promise<boolean> {
  const res = await execGit(['rev-parse', '--verify', '-q', 'HEAD'], cwd, { allowFailure: true });
  return res.exitCode === 0;
}

async function getPorcelainStatus(cwd: string): Promise<string> {
  const res = await execGit(['-c', 'core.quotePath=false', 'status', '--porcelain'], cwd);
  return res.stdout.replace(/[\r\n]+$/, '');
}

/**
 * Inspects a Git working tree, verifying it is a real repository and returning
 * normalized root path, current branch, HEAD commit SHA, and dirty file count.
 */
export async function inspectRepo(repoRoot: string): Promise<RepoInspection> {
  const resolvedRoot = await resolveGitToplevel(repoRoot);
  const [currentBranch, headRes, status] = await Promise.all([
    resolveCurrentBranch(resolvedRoot),
    execGit(['rev-parse', '--verify', '-q', 'HEAD'], resolvedRoot, {
      allowFailure: true,
    }),
    getPorcelainStatus(resolvedRoot),
  ]);
  const headCommit = headRes.exitCode === 0 ? headRes.stdout.trim() : null;
  const dirtyCount = status ? splitLines(status).length : 0;

  return {
    repoRoot: resolvedRoot,
    currentBranch,
    headCommit,
    dirtyCount,
  };
}

/**
 * Creates an isolated Git worktree and branch `agent-mesh/<sanitized-label>-<6hex>`.
 */
export async function createWorktree(
  repoRoot: string,
  options: CreateWorktreeOptions,
): Promise<ManagedWorktree> {
  const sanitized = sanitizeLabel(options.label);
  const hex = randomBytes(3).toString('hex');
  const id = `${sanitized}-${hex}`;
  const branch = `agent-mesh/${id}`;
  const baseRef = options.baseRef ?? 'HEAD';

  // Resolve toplevel and base commit in a single git invocation (saves a full process spawn on Windows).
  const revRes = await execGit(
    ['rev-parse', '--show-toplevel', '--verify', `${baseRef}^{commit}`],
    path.resolve(repoRoot),
  );
  const revLines = splitLines(revRes.stdout);
  if (revLines.length < 2) {
    throw new Error(`Path "${repoRoot}" is not inside a Git working tree or "${baseRef}" is not a commit.`);
  }
  const resolvedRoot = path.resolve(revLines[0]);
  const baseCommit = revLines[1].trim();

  const worktreePath = options.baseDir
    ? path.join(path.resolve(options.baseDir), id)
    : path.join(
        path.dirname(resolvedRoot),
        '.agent-mesh-worktrees',
        path.basename(resolvedRoot),
        id,
      );

  await fs.mkdir(path.dirname(worktreePath), { recursive: true });
  await execGit(['worktree', 'add', '-b', branch, worktreePath, baseCommit], resolvedRoot);

  return {
    id,
    repoRoot: resolvedRoot,
    worktreePath: path.resolve(worktreePath),
    branch,
    baseCommit,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Lists all registered Git worktrees for a repository via `git worktree list --porcelain`.
 */
export async function listWorktrees(repoRoot: string): Promise<WorktreeRecord[]> {
  const resolvedRoot = await resolveGitToplevel(repoRoot);
  const res = await execGit(['worktree', 'list', '--porcelain'], resolvedRoot);
  const records: WorktreeRecord[] = [];
  let current: Partial<WorktreeRecord> | null = null;

  const flush = () => {
    if (current?.path) {
      records.push({
        path: current.path,
        head: current.head ?? '',
        branch: current.branch ?? null,
        bare: current.bare ?? false,
        detached: current.detached ?? false,
      });
    }
    current = null;
  };

  for (const rawLine of res.stdout.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line) {
      flush();
      continue;
    }
    if (line.startsWith('worktree ')) {
      flush();
      current = {
        path: path.resolve(line.slice('worktree '.length)),
        head: '',
        branch: null,
        bare: false,
        detached: false,
      };
    } else if (current) {
      if (line.startsWith('HEAD ')) {
        current.head = line.slice('HEAD '.length).trim();
      } else if (line.startsWith('branch ')) {
        const ref = line.slice('branch '.length).trim();
        current.branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref;
      } else if (line === 'bare') {
        current.bare = true;
      } else if (line === 'detached') {
        current.detached = true;
      }
    }
  }
  flush();

  return records;
}

/**
 * Computes tracked diffs (against `baseRef` or `HEAD`), untracked file list, and porcelain status.
 */
export async function diffWorktree(
  worktreePath: string,
  options?: DiffWorktreeOptions,
): Promise<WorktreeDiff> {
  const resolvedWorktree = await resolveGitToplevel(worktreePath);
  const maxDiffBytes = options?.maxDiffBytes ?? DEFAULT_MAX_DIFF_BYTES;

  if (options?.baseRef) {
    const ref = options.baseRef;
    const [statusPorcelain, untrackedRes, namesRes, diffRes] = await Promise.all([
      getPorcelainStatus(resolvedWorktree),
      execGit(
        ['-c', 'core.quotePath=false', 'ls-files', '--others', '--exclude-standard', '-z'],
        resolvedWorktree,
      ),
      execGit(['-c', 'core.quotePath=false', 'diff', '--name-only', '-z', ref], resolvedWorktree),
      execGit(['diff', ref], resolvedWorktree, {
        maxBuffer: Math.max(DEFAULT_MAX_BUFFER, maxDiffBytes * 2),
      }),
    ]);
    const untrackedFiles = splitNul(untrackedRes.stdout);
    const changedFiles = splitNul(namesRes.stdout);
    const { text: diffText, truncated } = truncateUtf8(diffRes.stdout, maxDiffBytes);
    return {
      changedFiles,
      untrackedFiles,
      statusPorcelain,
      diffText,
      truncated,
    };
  }

  const [statusPorcelain, untrackedRes, headExists] = await Promise.all([
    getPorcelainStatus(resolvedWorktree),
    execGit(
      ['-c', 'core.quotePath=false', 'ls-files', '--others', '--exclude-standard', '-z'],
      resolvedWorktree,
    ),
    hasHeadCommit(resolvedWorktree),
  ]);
  const untrackedFiles = splitNul(untrackedRes.stdout);

  let changedFiles: string[];
  let rawDiff: string;

  if (headExists) {
    const [namesRes, diffRes] = await Promise.all([
      execGit(['-c', 'core.quotePath=false', 'diff', '--name-only', '-z', 'HEAD'], resolvedWorktree),
      execGit(['diff', 'HEAD'], resolvedWorktree, {
        maxBuffer: Math.max(DEFAULT_MAX_BUFFER, maxDiffBytes * 2),
      }),
    ]);
    changedFiles = splitNul(namesRes.stdout);
    rawDiff = diffRes.stdout;
  } else {
    const [unstagedNames, stagedNames, unstagedDiff, stagedDiff] = await Promise.all([
      execGit(['-c', 'core.quotePath=false', 'diff', '--name-only', '-z'], resolvedWorktree),
      execGit(['-c', 'core.quotePath=false', 'diff', '--cached', '--name-only', '-z'], resolvedWorktree),
      execGit(['diff'], resolvedWorktree),
      execGit(['diff', '--cached'], resolvedWorktree),
    ]);
    changedFiles = Array.from(
      new Set([...splitNul(stagedNames.stdout), ...splitNul(unstagedNames.stdout)]),
    );
    rawDiff = [stagedDiff.stdout, unstagedDiff.stdout].filter(Boolean).join('');
  }

  const { text: diffText, truncated } = truncateUtf8(rawDiff, maxDiffBytes);

  return {
    changedFiles,
    untrackedFiles,
    statusPorcelain,
    diffText,
    truncated,
  };
}

function parseMergeTreeConflict(stdout: string, stderr: string): {
  conflictedFiles: string[];
  message: string;
} {
  const lines = stdout.split(/\r?\n/);
  // Line 0 is the resulting tree OID; lines until the first empty line are conflicted filenames.
  const conflictedFiles: string[] = [];
  let messageStartIdx = lines.length;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i] === '') {
      messageStartIdx = i + 1;
      break;
    }
    conflictedFiles.push(lines[i]);
  }
  const messageLines = lines.slice(messageStartIdx).filter((l) => l.length > 0);
  const message =
    messageLines.join('\n') || stderr.trim() || 'Merge conflict detected during dry-run.';

  return {
    conflictedFiles: Array.from(new Set(conflictedFiles)),
    message,
  };
}

async function abortConflictedMerge(repoRoot: string): Promise<void> {
  const mergeHead = await execGit(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], repoRoot, {
    allowFailure: true,
  });
  if (mergeHead.exitCode === 0) {
    await execGit(['merge', '--abort'], repoRoot);
    return;
  }
  // `--squash` conflicts do not create MERGE_HEAD; `reset --merge` cleanly restores working tree.
  await execGit(['reset', '--merge'], repoRoot, { allowFailure: true });
}

/**
 * Merges a worktree branch into `targetBranch` in `repoRoot`, supporting dry-run checks,
 * dirty worktree auto-commit, and guaranteed clean abort on merge conflicts.
 */
export async function mergeWorktree(
  worktree: Pick<ManagedWorktree, 'repoRoot' | 'worktreePath' | 'branch'>,
  options?: MergeWorktreeOptions,
): Promise<MergeWorktreeResult> {
  const resolvedRepoRoot = await resolveGitToplevel(worktree.repoRoot);
  const resolvedWorktreePath = await resolveGitToplevel(worktree.worktreePath);
  const strategy: MergeStrategy = options?.strategy ?? 'merge';
  // Safe defaults: merging is destructive, so it must be opted into explicitly.
  const dryRun = options?.dryRun !== false;

  if (!dryRun && options?.autoCommitDirty === true) {
    const wtStatus = await getPorcelainStatus(resolvedWorktreePath);
    if (wtStatus.length > 0) {
      await execGit(['add', '-A'], resolvedWorktreePath);
      const afterAddStatus = await getPorcelainStatus(resolvedWorktreePath);
      if (afterAddStatus.length > 0) {
        const autoMsg =
          options?.commitMessage ??
          `chore(agent-mesh): auto-commit changes on ${worktree.branch}`;
        await execGit(['commit', '-m', autoMsg], resolvedWorktreePath);
      }
    }
  }

  const repoStatus = await getPorcelainStatus(resolvedRepoRoot);
  if (repoStatus.length > 0) {
    throw new Error(
      `Main repository "${resolvedRepoRoot}" has uncommitted changes; clean or commit before merging.`,
    );
  }

  const currentBranch = await resolveCurrentBranch(resolvedRepoRoot);
  const targetBranch = options?.targetBranch ?? currentBranch;
  if (!targetBranch || targetBranch === 'HEAD') {
    throw new Error(
      `Cannot resolve target branch in "${resolvedRepoRoot}" (HEAD is detached); pass options.targetBranch explicitly.`,
    );
  }

  if (dryRun) {
    if (strategy === 'ff-only') {
      const ancestor = await execGit(
        ['merge-base', '--is-ancestor', targetBranch, worktree.branch],
        resolvedRepoRoot,
        { allowFailure: true },
      );
      if (ancestor.exitCode !== 0) {
        const mt = await execGit(
          [
            '-c',
            'core.quotePath=false',
            'merge-tree',
            '--write-tree',
            '--name-only',
            targetBranch,
            worktree.branch,
          ],
          resolvedRepoRoot,
          { allowFailure: true },
        );
        const conflictedFiles =
          mt.exitCode === 1 ? parseMergeTreeConflict(mt.stdout, mt.stderr).conflictedFiles : [];
        return {
          ok: false,
          merged: false,
          dryRun: true,
          conflictedFiles,
          message: `Fast-forward merge is not possible: "${targetBranch}" has diverged from "${worktree.branch}".`,
        };
      }
    }

    const mt = await execGit(
      [
        '-c',
        'core.quotePath=false',
        'merge-tree',
        '--write-tree',
        '--name-only',
        targetBranch,
        worktree.branch,
      ],
      resolvedRepoRoot,
      { allowFailure: true },
    );

    if (mt.exitCode === 0) {
      return {
        ok: true,
        merged: false,
        dryRun: true,
        conflictedFiles: [],
      };
    }

    if (mt.exitCode === 1) {
      const parsed = parseMergeTreeConflict(mt.stdout, mt.stderr);
      return {
        ok: false,
        merged: false,
        dryRun: true,
        conflictedFiles: parsed.conflictedFiles,
        message: parsed.message,
      };
    }

    throw new Error(
      `git merge-tree failed in "${resolvedRepoRoot}": ${(mt.stderr || mt.stdout).trim()}`,
    );
  }

  const switchedBranch = currentBranch !== targetBranch;
  if (switchedBranch) {
    await execGit(['checkout', targetBranch], resolvedRepoRoot);
  }

  try {
    const commitMessage =
      options?.commitMessage ?? `Merge branch '${worktree.branch}' into ${targetBranch}`;

    let mergeArgs: string[];
    if (strategy === 'ff-only') {
      mergeArgs = ['merge', '--ff-only', worktree.branch];
    } else if (strategy === 'squash') {
      mergeArgs = ['merge', '--squash', worktree.branch];
    } else {
      mergeArgs = ['merge', '--no-ff', '-m', commitMessage, worktree.branch];
    }

    const mergeRes = await execGit(mergeArgs, resolvedRepoRoot, { allowFailure: true });
    if (mergeRes.exitCode !== 0) {
      const conflictsRes = await execGit(
        ['-c', 'core.quotePath=false', 'diff', '--name-only', '--diff-filter=U', '-z'],
        resolvedRepoRoot,
        { allowFailure: true },
      );
      const conflictedFiles = splitNul(conflictsRes.stdout);
      await abortConflictedMerge(resolvedRepoRoot);

      const detail = [mergeRes.stdout, mergeRes.stderr]
        .map((s) => s.trim())
        .filter(Boolean)
        .join('\n');

      return {
        ok: false,
        merged: false,
        conflictedFiles,
        message: detail || `Merge failed with exit code ${mergeRes.exitCode}.`,
      };
    }

    if (strategy === 'squash') {
      const postSquashStatus = await getPorcelainStatus(resolvedRepoRoot);
      if (postSquashStatus.length > 0) {
        await execGit(['commit', '-m', commitMessage], resolvedRepoRoot);
      }
    }

    const shaRes = await execGit(['rev-parse', 'HEAD'], resolvedRepoRoot);
    return {
      ok: true,
      merged: true,
      strategy,
      targetBranch,
      commitSha: shaRes.stdout.trim(),
    };
  } finally {
    // Merging must not steal the checkout the user had before the call.
    if (switchedBranch) {
      await execGit(['checkout', currentBranch], resolvedRepoRoot, { allowFailure: true });
    }
  }
}

/**
 * Removes a managed worktree cleanly and optionally deletes its branch.
 */
export async function removeWorktree(
  worktree: Pick<ManagedWorktree, 'repoRoot' | 'worktreePath' | 'branch'>,
  options?: RemoveWorktreeOptions,
): Promise<RemoveWorktreeResult> {
  const resolvedRepoRoot = await resolveGitToplevel(worktree.repoRoot);
  const resolvedWorktreePath = path.resolve(worktree.worktreePath);

  let removed = false;
  try {
    await fs.access(resolvedWorktreePath);
    const removeArgs = ['worktree', 'remove'];
    if (options?.force) {
      removeArgs.push('--force');
    }
    removeArgs.push(resolvedWorktreePath);
    await execGit(removeArgs, resolvedRepoRoot);
    removed = true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      await execGit(['worktree', 'prune'], resolvedRepoRoot);
      removed = true;
    } else {
      throw err;
    }
  }

  let branchDeleted = false;
  if (options?.deleteBranch) {
    const exists = await execGit(
      ['show-ref', '--verify', '--quiet', `refs/heads/${worktree.branch}`],
      resolvedRepoRoot,
      { allowFailure: true },
    );
    if (exists.exitCode === 0) {
      await execGit(['branch', options.force ? '-D' : '-d', worktree.branch], resolvedRepoRoot);
      branchDeleted = true;
    }
  }

  return { removed, branchDeleted };
}
