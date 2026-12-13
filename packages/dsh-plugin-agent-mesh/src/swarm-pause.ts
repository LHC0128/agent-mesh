/**
 * Single-member pause/resume control plane (#5). One operator click must be able to stop one
 * working node without touching the rest of the swarm: the running ACP turn is cancelled first,
 * the kernel state is set to `stopped` afterwards, and every wake path is frozen for the member
 * while that happens, so a cancelled turn's own requeue can never resurrect it.
 */
import { SWARM_COORDINATOR_NAME, SwarmError, type SwarmMemberRecord } from '@agent-mesh/swarm';

import { scheduleBoardRefresh } from './swarm-board-file.js';
import { resumeRecoveredMember } from './swarm-cold-resume.js';
import type { SwarmHost } from './swarm-host.js';
import { emitMember, scheduleWake } from './swarm-turns.js';
import type { SwarmPauseResult, SwarmRuntime } from './swarm-types.js';
import { requireRuntime } from './swarm-util.js';

function requirePausableRuntime(host: SwarmHost, swarmId: string): SwarmRuntime {
  const rt = requireRuntime(host.runtimes, swarmId);
  if (rt.closing || host.isDisposed()) {
    throw new SwarmError('STATE_CONFLICT', `Swarm ${swarmId} is closing.`);
  }
  return rt;
}

/** Clears one member's pending wake timer; returns true when a timer was actually removed. */
function clearMemberWake(host: SwarmHost, rt: SwarmRuntime, memberName: string): boolean {
  const entry = rt.timers.get(memberName);
  if (!entry) return false;
  clearTimeout(entry.timer);
  rt.timers.delete(memberName);
  host.notifyIdleChanged();
  return true;
}

/**
 * Pauses one worker/helper. Ordering is the whole point: cancel the running turn and wait for it
 * to settle *before* the state flips, because `endTurn` of a cancelled turn recomputes
 * queued/waiting and would otherwise overwrite the stop (and re-arm a wake).
 */
export async function pauseMember(
  host: SwarmHost,
  swarmId: string,
  memberName: string,
): Promise<SwarmPauseResult> {
  const rt = requirePausableRuntime(host, swarmId);
  const member = rt.store.getMember(memberName);
  assertNotParkedProposal(rt, memberName);
  assertControllable(member, 'paused');
  if (member.state === 'stopped') {
    return { swarmId: rt.id, member, cancelledTurn: false, wakeScheduled: false };
  }
  if (member.state === 'spawning') {
    throw new SwarmError(
      'STATE_CONFLICT',
      `Member "${memberName}" is still starting its ACP session; pause it once it is ready.`,
    );
  }

  // Freeze this member synchronously: a wake timer that fires from here on must not start a turn
  // between the cancel and the state write.
  rt.pausingMembers.add(memberName);
  const cancelledTurn = rt.inFlight.has(memberName);
  try {
    clearMemberWake(host, rt, memberName);
    // Cancels the in-flight ACP turn (if any) and waits for its turn promise to settle.
    await host.waitForMemberIdle(rt, memberName);
    // A requeue from the cancelled turn may have re-armed a timer while we were waiting.
    clearMemberWake(host, rt, memberName);
    const paused = await rt.store.pauseMember(memberName);
    emitMember(host, rt, paused);
    return { swarmId: rt.id, member: paused, cancelledTurn, wakeScheduled: false };
  } finally {
    rt.pausingMembers.delete(memberName);
    scheduleBoardRefresh(host, rt);
    host.notifyIdleChanged();
  }
}

/**
 * Resumes one member. For a normally started swarm this is the #5 pause/resume transition: back
 * to `waiting`, then one wake is re-armed only when a message is still undelivered
 * (`pendingWakeSeq > deliveredSeq`), so the paused backlog is pushed forward exactly once.
 *
 * A cold-resumed node (#8) owns no ACP session at all, so an explicit operator resume is also the
 * action that connects it: the session is started through the cold-resume path (existing
 * worktree, member token, retained board cursor) and the pause transition runs first when the
 * node was stopped. A failed start restores the stopped state instead of leaving a sessionless
 * `waiting` node behind.
 */
export async function resumeMember(
  host: SwarmHost,
  swarmId: string,
  memberName: string,
): Promise<SwarmPauseResult> {
  const rt = requirePausableRuntime(host, swarmId);
  const member = rt.store.getMember(memberName);
  if (
    rt.coldResumedAt &&
    rt.coldResumedMembers?.has(memberName) &&
    !member.sessionId &&
    !rt.memberSessions.has(memberName)
  ) {
    return resumeColdResumedMember(host, rt, memberName);
  }
  assertNotParkedProposal(rt, memberName);
  assertControllable(member, 'resumed');
  const resumed = await rt.store.resumeMember(memberName);
  emitMember(host, rt, resumed);
  const wakeScheduled = resumed.pendingWakeSeq > resumed.deliveredSeq;
  if (wakeScheduled) scheduleWake(host, rt, memberName, 0);
  scheduleBoardRefresh(host, rt);
  host.notifyIdleChanged();
  return { swarmId: rt.id, member: resumed, cancelledTurn: false, wakeScheduled };
}

/**
 * Explicit operator resume of a cold-resumed node: pause transition (when stopped) followed by the
 * lazy ACP session start. Any failure restores the paused state and propagates the structured
 * error, because a node that cannot run must not silently become a sessionless `waiting` slot.
 */
async function resumeColdResumedMember(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
): Promise<SwarmPauseResult> {
  const member = rt.store.getMember(memberName);
  const wasStopped = member.state === 'stopped';
  if (wasStopped) {
    const resumed = await rt.store.resumeMember(memberName);
    emitMember(host, rt, resumed);
  }
  try {
    const started = await resumeRecoveredMember(host, rt.id, memberName);
    scheduleBoardRefresh(host, rt);
    host.notifyIdleChanged();
    return {
      swarmId: rt.id,
      member: started.member,
      cancelledTurn: false,
      wakeScheduled: started.member.pendingWakeSeq > started.member.deliveredSeq,
      sessionId: started.sessionId,
      worktreePath: started.worktreePath,
      branch: started.branch,
    };
  } catch (error) {
    if (wasStopped) {
      try {
        const restored = await rt.store.pauseMember(memberName);
        emitMember(host, rt, restored);
      } catch (restoreError) {
        host.emitWarning(
          rt.id,
          `Could not restore the paused state of "${memberName}" after a failed resume: ${restoreError instanceof Error ? restoreError.message : String(restoreError)}`,
        );
      }
    }
    scheduleBoardRefresh(host, rt);
    host.notifyIdleChanged();
    throw error;
  }
}

/**
 * A member normalized from a pending proposal (cold resume) still owns the proposal path: its
 * brief has never been posted, so pause/resume would strand a task-less node. The operator must
 * approve or discard the proposal instead.
 */
function assertNotParkedProposal(rt: SwarmRuntime, memberName: string): void {
  if (!rt.coldResumeParkedProposals?.has(memberName)) return;
  throw new SwarmError(
    'STATE_CONFLICT',
    `Member "${memberName}" is a parked proposal; approve its proposal instead.`,
  );
}

/**
 * Fail-closed operator gate shared by both actions. The kernel refuses these too; checking here
 * keeps the HTTP error precise before any host-side cancellation work happens.
 */
function assertControllable(member: SwarmMemberRecord, action: 'paused' | 'resumed'): void {
  if (member.role === 'coordinator' || member.name === SWARM_COORDINATOR_NAME) {
    throw new SwarmError(
      'INVALID_REQUEST',
      `Member "${member.name}" is the coordinator; pause/resume only applies to workers and sub-agents.`,
    );
  }
  if (member.state === 'killed') {
    throw new SwarmError('STATE_CONFLICT', `Member "${member.name}" is killed and cannot be ${action}.`);
  }
}
