import * as fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { writeFileAtomically } from '@agent-mesh/swarm';
import { isRecord, onSettled, parseJson } from '@agent-mesh/wire';
import { removeUnusedWorktree, type ManagedWorktree } from '@agent-mesh/worktree-manager';

import type { SwarmHost } from './swarm-host.js';
import { WARM_WORKTREE_LABEL } from './swarm-types.js';

/**
 * Removal of the worktrees of unclaimed warm slots. Such a worktree never got a prompt, so it holds
 * no work. Its agent can still hold it after `terminate()` returns: on Windows a process tree that
 * taskkill only partly took (it fails under load) keeps running in it, and while it does Git cannot
 * remove the directory. A release retries for a few seconds; what is still held then is recorded in
 * `swarmDir` and removed on a later swarm start, so `.agent-mesh-worktrees` does not fill up.
 */

type WarmWorktree = Pick<ManagedWorktree, 'repoRoot' | 'worktreePath' | 'branch' | 'baseCommit'>;

/** Pauses between attempts, about five seconds in all: a tree taskkill took exits within them. */
const RELEASE_RETRY_MS = [100, 200, 400, 800, 1500, 2000];
const LEFTOVERS_FILE = 'warm-worktree-leftovers.json';
const WARM_BRANCH_PREFIX = `agent-mesh/${WARM_WORKTREE_LABEL}-`;

/** One read-modify-write of the leftovers file at a time in this process. */
let queue: Promise<void> = Promise.resolve();

function updateLeftovers(
  swarmDir: string,
  change: (list: WarmWorktree[]) => Promise<WarmWorktree[]>,
): Promise<void> {
  const file = path.join(swarmDir, LEFTOVERS_FILE);
  const run = new Promise<void>((resolve, reject) => {
    onSettled(queue, () => {
      rewriteLeftovers(file, change).then(resolve, reject);
    });
  });
  queue = new Promise<void>((resolve) => onSettled(run, resolve));
  return run;
}

async function rewriteLeftovers(
  file: string,
  change: (list: WarmWorktree[]) => Promise<WarmWorktree[]>,
): Promise<void> {
  const list = await readLeftovers(file);
  const next = await change(list);
  if (next.length === list.length && next.every((item, i) => item === list[i])) return;
  if (next.length === 0) await fs.rm(file, { force: true });
  else await writeFileAtomically(file, JSON.stringify(next, null, 2) + '\n');
}

function isWarmWorktree(value: unknown): value is WarmWorktree {
  if (!isRecord(value)) return false;
  const { repoRoot, worktreePath, branch, baseCommit } = value;
  return typeof repoRoot === 'string' && typeof worktreePath === 'string' && typeof baseCommit === 'string' &&
    typeof branch === 'string' && branch.startsWith(WARM_BRANCH_PREFIX);
}

async function readLeftovers(file: string): Promise<WarmWorktree[]> {
  let text: string;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const parsed = parseJson(text);
  if (!Array.isArray(parsed)) throw new Error(`${file} does not hold a list.`);
  // Only what this module wrote is acted on: a warm slot's branch, with every field present.
  return parsed.filter(isWarmWorktree);
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.stat(target);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

function describe(worktree: WarmWorktree, reason: string): string {
  return `Prewarm worktree ${worktree.worktreePath} was not removed: ${reason}`;
}

/**
 * Removes an unclaimed warm slot's worktree and branch. While its agent's last process still holds
 * the directory it tries again, and when that outlasts the retries it records the worktree for
 * `sweepWarmLeftovers`. Never rejects; failures go to `reportCleanupFailure` under `scope`.
 */
export async function removeWarmWorktree(
  host: SwarmHost,
  worktree: WarmWorktree,
  scope: string,
  retryMs: readonly number[] = RELEASE_RETRY_MS,
): Promise<void> {
  let lastError: unknown;
  for (const pause of [0, ...retryMs]) {
    if (pause) await delay(pause);
    try {
      const refused = await removeUnusedWorktree(worktree);
      if (refused) host.service.reportCleanupFailure(scope, describe(worktree, refused));
      return;
    } catch (error) {
      lastError = error;
    }
  }
  host.service.reportCleanupFailure(scope, lastError);
  const { repoRoot, worktreePath, branch, baseCommit } = worktree;
  await updateLeftovers(host.swarmDir, async (list) =>
    list.some((item) => item.worktreePath === worktreePath)
      ? list
      : [...list, { repoRoot, worktreePath, branch, baseCommit }],
  ).catch((error) => host.service.reportCleanupFailure('record-warm-worktree-leftover', error));
}

/** Removes the warm worktrees an earlier release could not; keeps the ones still in use. Never rejects. */
export async function sweepWarmLeftovers(host: SwarmHost): Promise<void> {
  await updateLeftovers(host.swarmDir, async (list) => {
    const kept: WarmWorktree[] = [];
    for (const worktree of list) {
      // A project that is gone took its worktree records with it; nothing is left to remove.
      try {
        if (!(await exists(worktree.repoRoot))) continue;
        const refused = await removeUnusedWorktree(worktree);
        if (refused) host.service.reportCleanupFailure('sweep-warm-worktree-leftover', describe(worktree, refused));
      } catch (error) {
        kept.push(worktree);
        host.service.reportCleanupFailure('sweep-warm-worktree-leftover', error);
      }
    }
    return kept;
  }).catch((error) => host.service.reportCleanupFailure('sweep-warm-worktree-leftovers', error));
}
