import { SWARM_COORDINATOR_NAME, SwarmError, type SwarmGoalUpdate, type SwarmRecord } from '@agent-mesh/swarm';
import type { SwarmMcpMemberContext, SwarmMcpUpdateGoalInput } from '@agent-mesh/swarm-mcp';
import { scheduleBoardRefresh } from './swarm-board-file.js';
import type { SwarmHost } from './swarm-host.js';

/** Change the shared context without posting, spending wake budget or disturbing a join. */
export async function updateSwarmGoal(
  host: SwarmHost,
  swarmId: string,
  actor: 'user' | 'coordinator',
  input: SwarmGoalUpdate,
): Promise<SwarmRecord> {
  const rt = host.runtimes.get(swarmId);
  if (!rt) throw new SwarmError('NOT_FOUND', `Unknown swarm: ${swarmId}`);
  if (rt.closing || host.isDisposed()) throw new SwarmError('STATE_CONFLICT', 'Swarm is closing.');
  const swarm = await rt.store.updateGoal(swarmId, actor, input);
  if (swarm.objective.revision !== input.expectedRevision) {
    host.emit({ type: 'swarm_goal', swarmId, swarm, timestamp: host.timestamp() });
    scheduleBoardRefresh(host, rt);
  }
  return swarm;
}

export async function memberUpdateGoal(
  host: SwarmHost,
  ctx: SwarmMcpMemberContext,
  input: SwarmMcpUpdateGoalInput,
) {
  const member = host.runtimes.get(ctx.swarmId)?.store.getMember(ctx.memberName);
  if (ctx.role !== 'coordinator' || ctx.memberName !== SWARM_COORDINATOR_NAME ||
      member?.role !== 'coordinator' || member.depth !== 0 || member.state === 'killed') {
    throw new SwarmError('SCOPE_DENIED', 'Only the current coordinator can update the goal.');
  }
  const { goal, objective } = await updateSwarmGoal(host, ctx.swarmId, 'coordinator', input);
  return {
    updated: objective.revision !== input.expectedRevision,
    revision: objective.revision,
    locked: objective.locked,
    goal,
    focus: objective.focus,
    result: objective.result,
  };
}
