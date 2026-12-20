import { SwarmError, type SwarmMemberRecord } from '@agent-mesh/swarm';
import { removeFinishedWorktree } from '@agent-mesh/worktree-manager';
import type { SwarmMcpMemberContext, SwarmMcpRestartInput, SwarmMcpRetireInput } from '@agent-mesh/swarm-mcp';

import { newContextHandover } from './swarm-cold-resume.js';
import type { SwarmHost } from './swarm-host.js';
import { retireMember } from './swarm-lifecycle.js';
import { requireMemberContext } from './swarm-member-tools.js';
import { restartMember } from './swarm-restart.js';
import type { SwarmRuntime } from './swarm-types.js';
import { existingWorktree } from './swarm-worktree-health.js';
import { errorMessage } from '@agent-mesh/wire';

/** Coordinator-only lifecycle control plane: retire a spawned worker or bring a retired one back. */
function requireCoordinatorControl(host: SwarmHost, ctx: SwarmMcpMemberContext): SwarmRuntime {
  const rt = requireMemberContext(host, ctx);
  if (ctx.role !== 'coordinator' || ctx.depth !== 0) {
    throw new SwarmError('SCOPE_DENIED', 'Only the coordinator can retire or restart workers.');
  }
  const caller = rt.store.getMember(ctx.memberName);
  if (caller.role !== 'coordinator' || caller.depth !== 0 || caller.state === 'killed') {
    throw new SwarmError('SCOPE_DENIED', 'Only the coordinator can retire or restart workers.');
  }
  return rt;
}

function requireWorker(
  rt: SwarmRuntime,
  targetName: string,
  action: 'retire' | 'restart',
): SwarmMemberRecord {
  const target = rt.store.getMember(targetName);
  if (target.role === 'coordinator') {
    throw new SwarmError('INVALID_REQUEST', `Cannot ${action} the coordinator.`);
  }
  return target;
}

/**
 * Deletes the worktree and branch of a retired worker if no work is lost with them. Returns why it
 * kept them, or null. The worker is retired either way, so a problem is an answer and not an error.
 */
async function cleanUpWorktree(rt: SwarmRuntime, member: SwarmMemberRecord): Promise<string | null> {
  const worktree = existingWorktree(rt, member);
  if (!worktree) return 'its branch is not on record, so nothing tells whether its work is merged';
  try {
    const kept = await removeFinishedWorktree(worktree);
    if (kept) return kept;
  } catch (error) {
    return errorMessage(error);
  }
  await rt.store.setMemberSession(member.name, { worktreePath: null, branch: null });
  return null;
}

/** The part of a retire result that says what became of the worktree. */
async function worktreeOutcome(rt: SwarmRuntime, name: string, remove: boolean): Promise<Record<string, unknown>> {
  const before = rt.store.getMember(name);
  const path = before.worktreePath;
  if (!path) {
    return {
      keptWorktrees: [],
      nextStep: before.workspaceMode === 'worktree'
        ? `"${name}" has no worktree left, so it cannot be restarted.`
        : `"${name}" worked in the project directory, so there is nothing to clean up; swarm_restart brings it back.`,
    };
  }
  const kept = remove ? await cleanUpWorktree(rt, before) : null;
  if (remove && !kept) {
    return {
      keptWorktrees: [],
      removedWorktree: path,
      nextStep: `The worktree and branch of "${name}" were removed, so it cannot be restarted; spawn a new worker for more work.`,
    };
  }
  return {
    keptWorktrees: [path],
    ...(kept ? { keptReason: kept } : {}),
    nextStep: kept
      ? `The worktree of "${name}" was kept: ${kept}. Deal with that, then call swarm_retire with remove_worktree=true again.`
      : 'Its worktree was kept: swarm_restart brings the worker back; swarm_retire with remove_worktree=true deletes the worktree once its commits are merged.',
  };
}

export async function memberRetire(
  host: SwarmHost,
  ctx: SwarmMcpMemberContext,
  input: SwarmMcpRetireInput,
): Promise<unknown> {
  const rt = requireCoordinatorControl(host, ctx);
  const target = requireWorker(rt, input.name, 'retire');
  if (target.state === 'proposed') {
    throw new SwarmError(
      'STATE_CONFLICT',
      `Member "${target.name}" is still a proposal; only the operator can approve or discard it.`,
    );
  }
  if (rt.closing || host.isDisposed()) {
    throw new SwarmError('STATE_CONFLICT', `Swarm ${rt.id} is closing.`);
  }
  if (target.state === 'killed') {
    return {
      swarmId: rt.id,
      name: target.name,
      alreadyRetired: true,
      retired: [],
      closedSessions: [],
      ...(await worktreeOutcome(rt, target.name, input.remove_worktree === true)),
    };
  }
  const result = await retireMember(host, rt.id, target.name);
  return {
    ...result,
    ...(await worktreeOutcome(rt, target.name, input.remove_worktree === true)),
  };
}

export async function memberRestart(
  host: SwarmHost,
  ctx: SwarmMcpMemberContext,
  input: SwarmMcpRestartInput,
): Promise<unknown> {
  const rt = requireCoordinatorControl(host, ctx);
  const target = requireWorker(rt, input.name, 'restart');
  if (rt.closing || host.isDisposed()) {
    throw new SwarmError('STATE_CONFLICT', `Swarm ${rt.id} is closing.`);
  }
  const result = await restartMember(host, rt.id, target.name);
  if (ctx.host === 'external' && !result.reattached) {
    rt.members.ensure(target.name).handoff = newContextHandover(rt, result.member, result.freshReason ?? 'the CLI cannot restore sessions');
  }
  return {
    swarmId: result.swarmId,
    name: result.member.name,
    state: result.member.state,
    sessionId: result.sessionId,
    worktreePath: result.worktreePath,
    branch: result.branch,
    reattached: result.reattached === true,
    ...(result.freshReason ? { freshReason: result.freshReason } : {}),
    nextStep: `"${result.member.name}" is back ${result.reattached ? 'in its previous conversation' : 'with a NEW, empty context'}; its worktree and board cursor were preserved. Dispatch work with swarm_post (mentions=["${result.member.name}"]).`,
  };
}
