import * as fs from 'node:fs/promises';
import path from 'node:path';
import { SwarmError, type SwarmMemberRecord } from '@agent-mesh/swarm';
import { inspectRepo, type ManagedWorktree } from '@agent-mesh/worktree-manager';

import type { SwarmHost } from './swarm-host.js';
import type { SwarmRuntime, SwarmWorktreeHealth } from './swarm-types.js';
import { errorMessage } from '@agent-mesh/wire';

/** Checks on the recorded worktree of an existing member before any session may start in it. */

export function isDirectoryStat(stat: Awaited<ReturnType<typeof fs.stat>>): boolean {
  return stat.isDirectory();
}

/**
 * Validates one member's recorded worktree without touching it: a missing directory or a path that
 * is no longer a usable Git worktree on the expected branch is reported instead of silently
 * falling back to the project root. `null` means the member does not use a worktree at all.
 */
export async function inspectWorktreeHealth(
  member: SwarmMemberRecord,
  projectRoot: string,
): Promise<SwarmWorktreeHealth | null> {
  if (member.workspaceMode !== 'worktree') return null;
  const worktreePath = member.worktreePath?.trim() ?? '';
  if (!worktreePath) {
    return {
      state: 'missing',
      message: 'the state file records no worktree path for a worktree-mode member',
    };
  }
  // A worktree member must never silently run in the project root: that is exactly the
  // fallback this guard exists to refuse.
  if (path.resolve(worktreePath) === path.resolve(projectRoot)) {
    return {
      state: 'invalid',
      message: `worktree path ${worktreePath} is the project root, not an isolated worktree`,
    };
  }
  if (!member.branch) {
    return {
      state: 'invalid',
      message: 'the state file records no branch for a worktree-mode member; refusing to create a replacement worktree',
    };
  }
  let stat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stat = await fs.stat(worktreePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { state: 'missing', message: `worktree directory ${worktreePath} no longer exists` };
    }
    return {
      state: 'invalid',
      message: `cannot inspect worktree ${worktreePath}: ${errorMessage(error)}`,
    };
  }
  if (!isDirectoryStat(stat)) {
    return { state: 'invalid', message: `worktree path ${worktreePath} is not a directory` };
  }
  try {
    const inspection = await inspectRepo(worktreePath);
    if (member.branch && inspection.currentBranch !== member.branch) {
      return {
        state: 'invalid',
        message:
          `worktree ${worktreePath} is on branch "${inspection.currentBranch}", ` +
          `expected "${member.branch}"`,
      };
    }
    return { state: 'ok', message: null };
  } catch (error) {
    return {
      state: 'invalid',
      message: `worktree ${worktreePath} is not a usable Git worktree: ${errorMessage(error)}`,
    };
  }
}

export function worktreeWarning(memberName: string, health: SwarmWorktreeHealth): string {
  const detail = health.message ?? 'no diagnostic';
  return `Worktree of member "${memberName}" is ${health.state}: ${detail}`;
}

/** The existing worktree of a member, shaped for `spawnSession` so no new worktree is created. */
export function existingWorktree(rt: SwarmRuntime, member: SwarmMemberRecord): ManagedWorktree | undefined {
  if (member.workspaceMode !== 'worktree') return undefined;
  if (!member.worktreePath || !member.branch) return undefined;
  return {
    id: path.basename(member.worktreePath),
    repoRoot: rt.projectRoot,
    worktreePath: member.worktreePath,
    branch: member.branch,
    baseCommit: 'HEAD',
    createdAt: member.createdAt,
  };
}

/**
 * Refuses to start a session when the member's recorded worktree is missing or unusable. Shared
 * by cold resume and retired-worker restart so neither can silently fall back to the project root.
 */
export async function assertMemberWorktreeUsable(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  member: SwarmMemberRecord,
  action: 'start' | 'restart',
  checkOwnership?: () => void,
): Promise<void> {
  const health = await inspectWorktreeHealth(member, rt.projectRoot);
  checkOwnership?.();
  if (health) {
    rt.members.ensure(memberName).worktreeHealth = health;
    if (health.state !== 'ok') {
      host.emitWarning(rt.id, worktreeWarning(memberName, health));
      throw new SwarmError(
        'STATE_CONFLICT',
        `Refusing to ${action} "${memberName}": ${health.message ?? 'its worktree is not usable'}. ` +
          'Repair the worktree; a missing one is never silently replaced by the project root.',
      );
    }
  }
  if (member.workspaceMode === 'worktree' && !existingWorktree(rt, member)) {
    throw new SwarmError(
      'STATE_CONFLICT',
      `Refusing to ${action} "${memberName}": its worktree is not usable, and a replacement is never created automatically.`,
    );
  }
}
