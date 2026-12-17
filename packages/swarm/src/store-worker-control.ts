/**
 * Active-worker capacity gate and retired-worker restart transitions, kept out of store-members
 * so the member transition module stays within the reviewable size ceiling.
 */
import {
  SWARM_COORDINATOR_NAME,
  SwarmError,
  normalizeMaxActiveWorkers,
  type SwarmMemberRecord,
} from './contracts.js';
import type { SwarmMemberDeps } from './store-members.js';
import { cloneMember } from './store-records.js';

/** Active workers own an ACP session and consume a concurrency slot; killed/proposed do not. */
export function countActiveWorkers(deps: Pick<SwarmMemberDeps, 'members'>): number {
  return deps.members.filter(
    (member) =>
      member.role === 'worker' &&
      member.state !== 'killed' &&
      member.state !== 'proposed',
  ).length;
}

/** Hard guardrail for synchronous and batch worker creation (#12). Runs before any mutation. */
export function assertActiveWorkerCapacity(
  deps: Pick<SwarmMemberDeps, 'members' | 'swarm'>,
  additional: number,
): void {
  const limit = normalizeMaxActiveWorkers(deps.swarm.maxActiveWorkers);
  const active = countActiveWorkers(deps);
  const projected = active + additional;
  if (projected <= limit) return;
  throw new SwarmError(
    'BUDGET_EXHAUSTED',
    `Active worker capacity exhausted: ${active}/${limit} active workers; this operation would add ${additional} more (reaching ${projected}). Retire a worker before spawning, approving or restarting another.`,
  );
}

/**
 * Reopens a retired (`killed`) worker slot for a new ACP session attempt. The host owns the
 * session and must put the member back into `killed` when that fails; the kernel only decides
 * the lifecycle: the active-worker capacity is claimed again, the member enters `spawning` and
 * a `resumed` topology event records the comeback.
 */
export async function restartMember(
  deps: SwarmMemberDeps,
  name: string,
): Promise<SwarmMemberRecord> {
  deps.requireActive();
  const member = deps.getMember(name);
  if (member.role === 'coordinator' || member.name === SWARM_COORDINATOR_NAME) {
    throw new SwarmError(
      'INVALID_REQUEST',
      `Member "${member.name}" is the coordinator and cannot be restarted; it belongs to the host entry conversation.`,
    );
  }
  if (member.state !== 'killed') {
    throw new SwarmError(
      'STATE_CONFLICT',
      `Member "${name}" is ${member.state}; only a retired (killed) worker can be restarted.`,
    );
  }
  assertActiveWorkerCapacity(deps, 1);
  member.state = 'spawning';
  member.lastError = null;
  member.updatedAt = deps.now().toISOString();
  deps.appendStructureEvent({
    kind: 'resumed',
    memberName: member.name,
    role: member.role,
    adapterId: member.adapterId,
    detail: 'restarted',
  });
  deps.markDirty();
  await deps.persist();
  return cloneMember(member);
}
