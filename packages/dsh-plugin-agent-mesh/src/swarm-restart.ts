import {
  SWARM_COORDINATOR_NAME,
  SwarmError,
  hasPendingSwarmWake,
} from '@agent-mesh/swarm';

import { scheduleBoardRefresh } from './swarm-board-file.js';
import { startExistingMemberSession } from './swarm-cold-resume.js';
import { assertMemberWorktreeUsable } from './swarm-worktree-health.js';
import { captureWorktreeCommit } from './swarm-history.js';
import type { SwarmHost } from './swarm-host.js';
import { bindMemberSession } from './swarm-members.js';
import { emitBudgetIfChanged, emitMember } from './swarm-emit.js';
import { scheduleWake } from './swarm-turns.js';
import type { SwarmColdMemberResumeResult, SwarmRuntime } from './swarm-types.js';
import type { MeshSessionView } from './service.js';
import { requireRuntime } from './swarm-util.js';
import { errorMessage } from '@agent-mesh/wire';

/**
 * Restart of a retired (`killed`) worker, reusing the cold-resume session path: the slot is
 * reopened in the kernel (capacity gate), the previous ACP attempt is sealed and a new session
 * either reattaches the agent's own session or starts a fresh context on the retained worktree.
 */

function assertStillRetired(host: SwarmHost, rt: SwarmRuntime, memberName: string): void {
  if (rt.closing || host.isDisposed()) {
    throw new SwarmError('STATE_CONFLICT', `Restart of ${memberName} was cancelled.`);
  }
  if (rt.store.getMember(memberName).state !== 'killed') {
    throw new SwarmError('STATE_CONFLICT', `Restart of ${memberName} was cancelled.`);
  }
}

/**
 * Reopens a retired worker slot and binds a new ACP session. The kernel refuses non-killed
 * targets, the coordinator and an over-quota restart before anything is mutated; every later
 * failure rolls the member back to `killed` with its error recorded.
 */
export async function restartMember(
  host: SwarmHost,
  swarmId: string,
  memberName: string,
): Promise<SwarmColdMemberResumeResult> {
  const rt = requireRuntime(host.runtimes, swarmId);
  if (rt.closing || host.isDisposed()) {
    throw new SwarmError('STATE_CONFLICT', `Swarm ${swarmId} is closing.`);
  }
  if (memberName === SWARM_COORDINATOR_NAME) {
    throw new SwarmError(
      'INVALID_REQUEST',
      'Cannot restart the coordinator; it belongs to the host entry conversation.',
    );
  }
  const member = rt.store.getMember(memberName);
  const known = rt.members.peek(memberName);
  // A concurrent restart shares the attempt already in flight (state `spawning` + coldStart).
  if (known?.coldStart && (member.state === 'killed' || member.state === 'spawning')) {
    return known.coldStart;
  }
  if (member.state !== 'killed') {
    throw new SwarmError(
      'STATE_CONFLICT',
      `Member "${memberName}" is ${member.state}; only a retired (killed) worker can be restarted.`,
    );
  }
  const runtime = rt.members.ensure(memberName);
  if (runtime.phase !== 'idle' || runtime.isPausing) {
    throw new SwarmError(
      'STATE_CONFLICT',
      `Member "${memberName}" is busy (${runtime.phase}) and cannot be restarted now.`,
    );
  }
  runtime.beginStart();
  const attempt = Promise.resolve()
    .then(() => startRestartedMember(host, rt, memberName))
    .finally(() => {
      runtime.coldStart = null;
      runtime.endStart();
      scheduleBoardRefresh(host, rt);
      host.notifyIdleChanged();
    });
  runtime.coldStart = attempt;
  return attempt;
}

async function startRestartedMember(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
): Promise<SwarmColdMemberResumeResult> {
  assertStillRetired(host, rt, memberName);
  const member = rt.store.getMember(memberName);
  await assertMemberWorktreeUsable(host, rt, memberName, member, 'restart', () =>
    assertStillRetired(host, rt, memberName),
  );
  assertStillRetired(host, rt, memberName);
  // Kernel reopen: validates the active-worker quota, moves killed -> spawning, records `resumed`.
  await rt.store.restartMember(memberName);

  let view: MeshSessionView | null = null;
  let token: string | null = null;
  try {
    const reopened = rt.store.getMember(memberName);
    if (reopened.sessionId) {
      // Seal the retired attempt (stale closed session id) so the next bind continues or
      // appends a session version instead of colliding with the dead Mesh session.
      const worktreeCommit = await captureWorktreeCommit(
        host, rt, reopened, reopened.worktreePath,
      );
      await rt.store.archiveActiveSession(memberName, { worktreeCommit, reason: 'retired' });
    }
    if (rt.closing || host.isDisposed() || rt.store.getMember(memberName).state !== 'spawning') {
      throw new SwarmError('STATE_CONFLICT', `Restart of ${memberName} was cancelled.`);
    }
    const started = await startExistingMemberSession(host, rt, rt.store.getMember(memberName), {
      metadata: { restart: true },
      checkOwnership: () => {
        if (
          rt.closing ||
          host.isDisposed() ||
          rt.store.getMember(memberName).state === 'killed'
        ) {
          throw new SwarmError('STATE_CONFLICT', `Restart of ${memberName} was cancelled.`);
        }
      },
      missingSessionWarning:
        `No agent session of "${memberName}" was recorded to reattach; it restarted in a new, empty context.`,
      failedReattachWarning: (detail) =>
        `Could not reattach the previous session of "${memberName}"; it restarted in a new, empty context: ${detail}`,
    });
    view = started.view;
    token = started.token;
    const bound = await bindMemberSession(host, rt, memberName, {
      view,
      token,
      ...(started.reattached ? { continueVersion: true } : { reason: 'restart' }),
    });
    if (rt.closing || host.isDisposed() || rt.store.getMember(memberName).state === 'killed') {
      throw new SwarmError('STATE_CONFLICT', `Restart of ${memberName} was cancelled.`);
    }
    emitMember(host, rt, bound);
    scheduleBoardRefresh(host, rt);
    emitBudgetIfChanged(host, rt);
    if (hasPendingSwarmWake(bound)) scheduleWake(host, rt, memberName, 0);
    return {
      swarmId: rt.id,
      member: bound,
      sessionId: view.session.id,
      worktreePath: bound.worktreePath,
      branch: bound.branch,
      reattached: started.reattached,
      ...(started.freshReason ? { freshReason: started.freshReason } : {}),
    };
  } catch (error) {
    await releaseFailedRestart(host, rt, memberName, view, token, error);
    throw new SwarmError(
      'STATE_CONFLICT',
      `Failed to restart member "${memberName}": ${errorMessage(error)}`,
    );
  }
}

/** Releases the ACP side of a failed restart and puts the member back into `killed`. */
async function releaseFailedRestart(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  view: MeshSessionView | null,
  token: string | null,
  error: unknown,
): Promise<void> {
  const message = errorMessage(error);
  host.emitWarning(
    rt.id,
    `Restart of member "${memberName}" failed; it stays retired: ${message}`,
  );
  if (token) host.tokens.unbindMember(token);
  const bound = rt.members.unbindSession(memberName);
  const sessionId = view?.session.id ?? bound ?? null;
  if (sessionId) {
    host.tokens.unbindSession(sessionId);
    await host.service
      .closeSession(sessionId)
      .catch((cleanupError) =>
        host.service.reportCleanupFailure('close-failed-restart-session', cleanupError),
      );
  }
  try {
    const current = rt.store.getMember(memberName);
    if (current.sessionId) await rt.store.setMemberSession(memberName, { sessionId: null });
    if (current.state !== 'killed') {
      const killed = await rt.store.setMemberState(memberName, 'killed', message);
      emitMember(host, rt, killed);
    }
  } catch (cleanupError) {
    host.service.reportCleanupFailure('reset-failed-restart-member', cleanupError);
  }
}
