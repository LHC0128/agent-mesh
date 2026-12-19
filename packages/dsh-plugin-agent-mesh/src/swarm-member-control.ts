import { SwarmError, type SwarmMemberRecord } from '@agent-mesh/swarm';
import type { SwarmMcpMemberContext, SwarmMcpRestartInput, SwarmMcpRetireInput } from '@agent-mesh/swarm-mcp';

import { newContextHandover } from './swarm-external-resume.js';
import type { SwarmHost } from './swarm-host.js';
import { retireMember } from './swarm-lifecycle.js';
import { requireMemberContext } from './swarm-member-tools.js';
import { restartMember } from './swarm-restart.js';
import type { SwarmRuntime } from './swarm-types.js';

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
      keptWorktrees: target.worktreePath ? [target.worktreePath] : [],
      nextStep: `"${target.name}" is already retired; use swarm_restart to bring it back.`,
    };
  }
  const result = await retireMember(host, rt.id, target.name);
  return {
    ...result,
    nextStep: `Retired [${result.retired.join(', ')}]. Their worktrees were kept; use swarm_restart to bring a worker back.`,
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
    rt.members.ensure(target.name).handoff = newContextHandover(result.member, result.freshReason ?? 'the CLI cannot restore sessions');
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
