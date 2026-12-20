import { randomUUID } from 'node:crypto';
import type { AcpPromptTurnResult } from '@agent-mesh/acp-core';
import {
  SWARM_COORDINATOR_NAME,
  SwarmError,
  hasPendingSwarmWake,
  openCoordinatorBlockers,
  type SwarmMemberRecord,
  type SwarmPlannedWake,
  type SwarmPostResult,
  type SwarmTurnEnvelope,
} from '@agent-mesh/swarm';

import type { SwarmHost } from './swarm-host.js';
import { turnJournal } from './swarm-journal.js';
import { qoderToolView } from './swarm-permissions.js';
import { extractAdapterFeatures } from './session-controls.js';
import {
  buildTurnPrompt,
  formatSwarmCharterBlock,
  formatWorkingBoardNotice,
  hadExternalEvidence,
} from './swarm-prompt.js';
import { scheduleBoardRefresh } from './swarm-board-file.js';
import { TurnRefusals, deriveTurnSummary, relayUnpostedTurn } from './swarm-turn-report.js';
import {
  emitBoardPost,
  emitBudgetIfChanged,
  emitMember,
  markStructureDeltaSeen,
  saveSwarmMessage,
} from './swarm-emit.js';
import { postExternalFailure } from './swarm-reports.js';
import { deliverExternalTurn, externalChannelOf } from './swarm-external-channel.js';
import { trackTurnEvent, unblockWaitingMember } from './swarm-host-waits.js';
import type { MemberRuntime } from './swarm-member-phase.js';
import type { SwarmRuntime } from './swarm-types.js';
import { isExternalSwarm } from './swarm-util.js';
import { getWorktreeStatusFingerprint } from './worktree-gate.js';
import { errorMessage, onSettled } from '@agent-mesh/wire';

/**
 * Turn and wake state machine: claims members, runs ACP turns, schedules/debounces wakes,
 * tracks host-native wait/subagent tool calls, and emits the turn/budget/member events.
 * Per-member state lives in `rt.members` (see swarm-member-phase.ts); the service instance is only
 * reached through `SwarmHost`.
 */

export function scheduleWakes(
  host: SwarmHost,
  rt: SwarmRuntime, wakes: SwarmPlannedWake[]): void {
  for (const wake of wakes) {
    scheduleWake(host, rt, wake.memberName, wake.delayMs, wake.penetrate === true);
  }
}

/**
 * A settled wake="all" batch is held while its owner's turn runs. An owner blocked in a host-side
 * wait_agent would hold it until that wait times out, so cancel the wait like any arriving wake.
 */
function unblockOwnersOfSettledBatches(host: SwarmHost, rt: SwarmRuntime): void {
  for (const group of rt.store.readJoinGroups()) {
    if (group.pendingMembers.length === 0) unblockWaitingMember(host, rt, group.owner);
  }
}

const BLOCKER_LOOKBACK_POSTS = 200;

/** Latest open coordinator-addressed blocker/question raised by this member, if any. */
function openBlockerSeq(rt: SwarmRuntime, memberName: string): number | null {
  if (memberName === SWARM_COORDINATOR_NAME) return null;
  const head = rt.store.readBoardStats().headSeq;
  if (head <= 0) return null;
  const board = rt.store.readBoard({
    fromSeq: Math.max(1, head - BLOCKER_LOOKBACK_POSTS + 1),
    limit: BLOCKER_LOOKBACK_POSTS,
  });
  const open = openCoordinatorBlockers(board, memberName);
  return open.at(-1)?.seq ?? null;
}

/**
 * Delivers pending board messages into a working turn without waiting for it to finish:
 * - adapters that advertise `_meta.steering.supported === true` get a minimal host notice
 *   (pointer to swarm_read_board) injected mid-turn; the turn keeps running and its formal
 *   delta still arrives on the next turn;
 * - other adapters get a native `session/cancel`; the existing endTurn → queued → requeue path
 *   then starts the next turn immediately with the backlog, including the urgent message.
 */
function penetrateWorkingMember(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string): void {
  if (rt.closing || host.isDisposed()) return;
  const runtime = rt.members.peek(memberName);
  // Once the prompt returned the turn only settles, and the board cursor then starts the next one.
  if (!runtime || runtime.phase !== 'working' || runtime.promptReturned || runtime.penetrating) return;
  const member = rt.store.tryReadMember(memberName);
  if (!member) return;
  const targetSeq = member.pendingWakeSeq;
  if (targetSeq <= runtime.penetratedThroughSeq) return;
  const sessionId = rt.members.sessionOf(memberName) ?? member.sessionId;
  if (!sessionId) return;
  runtime.penetrating = true;
  // Mark the attempt before awaiting so a failed cancel/steer cannot spin in the recheck below.
  runtime.penetratedThroughSeq = targetSeq;
  void deliverToWorkingMember(host, rt, runtime, member, sessionId, targetSeq)
    .catch((error) => {
      host.emitWarning(
        rt.id,
        `Could not deliver pending board messages to working member "${memberName}": ${errorMessage(error)}`,
      );
    })
    .finally(() => {
      runtime.penetrating = false;
      host.notifyIdleChanged();
      if (rt.closing || host.isDisposed() || runtime.phase !== 'working') return;
      const latest = rt.store.findMember(memberName)?.pendingWakeSeq;
      if (latest !== undefined && latest > runtime.penetratedThroughSeq) penetrateWorkingMember(host, rt, memberName);
    });
}

async function deliverToWorkingMember(
  host: SwarmHost,
  rt: SwarmRuntime,
  runtime: MemberRuntime,
  member: SwarmMemberRecord,
  sessionId: string,
  targetSeq: number,
): Promise<void> {
  const fromSeq = Math.min(member.deliveredSeq + 1, targetSeq);
  const view = host.service.getSession(sessionId, { includeEvents: false });
  const features = extractAdapterFeatures(view?.session.initMeta, view?.session.agentCapabilities);
  if (features?.steering === true) {
    try {
      const result = await host.service.steerSession(
        sessionId,
        formatWorkingBoardNotice(fromSeq, targetSeq),
        { idleBehavior: 'promptRequired' },
      );
      if (result.outcome === 'injected' || result.outcome === 'promptRequired') {
        return;
      }
      host.emitWarning(
        rt.id,
        `Native steering for working member "${member.name}" returned "${result.outcome}"; its pending board delta stays queued for the next turn.`,
      );
      return;
    } catch (error) {
      host.emitWarning(
        rt.id,
        `Native steering failed for working member "${member.name}"; interrupting the turn to deliver the pending board messages: ${errorMessage(error)}`,
      );
    }
  }
  runtime.interruptedForUrgent = true;
  try {
    await host.service.cancel(sessionId);
  } catch (error) {
    runtime.interruptedForUrgent = false;
    host.service.reportCleanupFailure('swarm-penetrate-cancel', error);
  }
}

/** Why a member cannot get a wake timer (`schedule`) or claim a turn (`claim`) right now. */
export type WakeBlocker =
  | 'closing'
  | 'missing'
  | 'terminal'
  | 'pausing'
  | 'parked'
  | 'starting'
  | 'scheduled'
  | 'working';

/**
 * The one admission check shared by `scheduleWake` and `runTurn`. `claim` only consults the
 * host-side phase (the kernel's `beginTurn` validates the persisted state); `schedule` also reads
 * the persisted member, because a wake must never be armed for a member that cannot run:
 * - terminal (`killed`/`stopped`) members never wake;
 * - a pause in flight freezes wakes, or a cancelled turn's requeue would resurrect the member;
 * - a parked member has no session yet: `wakeMembers` starts one, which then schedules the wake;
 * - a member still creating its ACP session gets its wake from the spawn path once bound;
 * - a working member is never interrupted: the kernel cursor delivers the backlog next turn.
 */
export function wakeBlocker(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  intent: 'schedule' | 'claim',
): WakeBlocker | null {
  if (rt.closing || host.isDisposed()) return 'closing';
  const phase = rt.members.phaseOf(memberName);
  if (intent === 'claim') {
    if (phase === 'pausing' || phase === 'draining') return 'pausing';
    return phase === 'idle' ? null : phase;
  }
  const member = rt.store.findMember(memberName);
  if (!member) return 'missing';
  if (member.state === 'killed' || member.state === 'stopped') return 'terminal';
  if (phase === 'pausing' || phase === 'draining') return 'pausing';
  const unbound = !member.sessionId && !rt.members.sessionOf(memberName);
  if (rt.members.isRecovered(memberName) && unbound) return 'parked';
  if (phase === 'starting' || (member.state === 'spawning' && unbound)) return 'starting';
  if (phase === 'working' || member.state === 'working') return 'working';
  return null;
}

export function scheduleWake(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string, delayMs: number, penetrate = false): void {
  const blocker = wakeBlocker(host, rt, memberName, 'schedule');
  if (blocker === 'working') {
    // A member deadlocked inside a host-side `wait_agent` (which cannot observe Agent Mesh board
    // posts) gets its idle wait cancelled right away, so the wake lands immediately.
    if (rt.members.peek(memberName)?.isBlockedInHostWait()) unblockWaitingMember(host, rt, memberName);
    else if (penetrate) penetrateWorkingMember(host, rt, memberName);
    return;
  }
  if (blocker) return;

  const member = rt.members.ensure(memberName);
  const heldBlocker = openBlockerSeq(rt, memberName);
  if (heldBlocker !== null) {
    if (member.heldBlockerSeq !== heldBlocker) {
      member.heldBlockerSeq = heldBlocker;
      host.emitWarning(
        rt.id,
        `Member "${memberName}" stays idle until the coordinator answers its #${heldBlocker} blocker/question; its queued wake(s) stay pending.`,
      );
    }
    return;
  }
  member.heldBlockerSeq = null;
  const due = Date.now() + Math.max(0, delayMs);
  const existing = member.wake;
  if (existing && existing.due <= due) return;
  const scheduledAt = existing?.scheduledAt ?? performance.now();
  const timer = setTimeout(() => {
    if (member.wake?.timer !== timer) return;
    member.fire();
    host.notifyIdleChanged();
    void runTurn(host, rt, memberName, scheduledAt).catch((e) => host.emitWarning(rt.id, `Turn failed: ${errorMessage(e)}`));
  }, Math.max(0, delayMs));
  timer.unref();
  member.arm({ timer, due, scheduledAt });
  host.notifyIdleChanged();
}

async function runTurn(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string, scheduledAt: number): Promise<void> {
  if (wakeBlocker(host, rt, memberName, 'claim')) return;
  // Claim the member synchronously so a wake that lands while `beginTurn` is still
  // awaited can never start a second concurrent turn (and `idle()` never misses it).
  const member = rt.members.ensure(memberName);
  member.claim();
  // An external coordinator's dispatches are not made inside these delivery turns: its wake="all"
  // batch is closed by swarm_wait instead (see ExternalCallerHub.wait).
  const ownsWakeRound = !(externalChannelOf(rt) && memberName === SWARM_COORDINATOR_NAME);
  if (ownsWakeRound) member.beginWakeRound();
  host.notifyIdleChanged();

  let envelope: SwarmTurnEnvelope | null;
  try {
    envelope = await rt.store.beginTurn(memberName, 'inbox');
  } catch (error) {
    member.release();
    if (!(error instanceof SwarmError)) {
      host.emit({
        type: 'swarm_turn',
        swarmId: rt.id,
        memberName,
        phase: 'failed',
        error: errorMessage(error),
        timestamp: host.timestamp(),
      });
    }
    host.notifyIdleChanged();
    return;
  }
  if (!envelope) {
    member.release();
    host.notifyIdleChanged();
    return;
  }

  const turn = (async () => {
    let requeue = false;
    let releasedWakes: SwarmPlannedWake[] = [];
    try {
      const result = await executeTurn(host, rt, memberName, member, envelope, scheduledAt);
      requeue = result.requeue;
      releasedWakes = result.releasedWakes;
    } catch (error) {
      // executeTurn already settles the kernel state; the unrecorded failure must stay visible.
      host.emitWarning(
        rt.id,
        `Member "${memberName}" turn failed after the kernel settled it: ${errorMessage(error)}`,
      );
    } finally {
      member.release();
      if (ownsWakeRound) member.endWakeRound();
      // A finished turn always changes the roster view (state + latest progress): refresh the
      // read-only board once, coalesced with the other triggers. 0 model calls.
      scheduleBoardRefresh(host, rt);
    }
    // The requeue is scheduled only after the member left the working state, so the
    // wake is never dropped by the "never interrupt a working member" guard.
    // A message may also have landed while the finished turn was still being recorded: its wake was
    // dropped by that same guard, so read the board cursor again.
    const latest = rt.store.findMember(memberName);
    if (requeue || (latest && latest.state !== 'failed' && hasPendingSwarmWake(latest))) {
      scheduleWake(host, rt, memberName, 0);
    }
    wakeMembers(host, rt, releasedWakes);
    unblockOwnersOfSettledBatches(host, rt);
  })();
  rt.turns.add(turn);
  onSettled(turn, () => {
    rt.turns.delete(turn);
    host.notifyIdleChanged();
  });
}

async function executeTurn(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  runtime: MemberRuntime,
  envelope: SwarmTurnEnvelope,
  scheduledAt: number,
): Promise<{ requeue: boolean; releasedWakes: SwarmPlannedWake[] }> {
  const member = rt.store.getMember(memberName);
  const sessionId = member.sessionId ?? rt.members.sessionOf(memberName) ?? null;
  const triggerPosts = envelope.messages
    .filter((m) => m.sender !== memberName && m.body.trim().length > 0)
    .map((m) => ({ seq: m.seq, sender: m.sender ?? 'system', kind: m.kind, body: m.body }));
  emitMember(host, rt, member);
  host.emit({
    type: 'swarm_turn',
    swarmId: rt.id,
    memberName,
    phase: 'started',
    fromSeq: envelope.fromSeq,
    toSeq: envelope.toSeq,
    sessionId,
    ...(triggerPosts.length > 0 ? { triggerPosts } : {}),
    timestamp: host.timestamp(),
  });

  const external = externalChannelOf(rt);
  if (!sessionId && external && member.role === 'coordinator') {
    return deliverExternalTurn(host, rt, memberName, envelope, external);
  }

  if (!sessionId) {
    const releasedWakes = await settleFailed(host, rt, memberName, 'Member has no ACP session.', envelope);
    return { requeue: false, releasedWakes };
  }

  // Rewind only if preparation failed. Once send starts, the agent may have acted.
  let dispatched = false;
  const journal = turnJournal(host, rt, member);
  let journalResult: AcpPromptTurnResult | undefined;
  try {
    const checkWorktreeDelta =
      member.role === 'worker' &&
      member.permission === 'workspace_full' &&
      Boolean(member.worktreePath);
    const beforeFp =
      checkWorktreeDelta && member.worktreePath
        ? await getWorktreeStatusFingerprint(member.worktreePath)
        : null;
    const policy = member.adapterId === 'qoder'
      ? host.service.getSession(sessionId, { includeEvents: false })?.session.metadata?.permissionPolicy
      : undefined;
    const handoffBlock = [runtime.handoff, runtime.setupNote].filter(Boolean).join('\n\n') || null;
    const snapshot = rt.store.readSwarmRecord();
    // Keep only the most recent successful delivery per member, never one per retired session.
    const last = runtime.promptCursor;
    const toolView = qoderToolView(member.adapterId, policy ?? member.permission,
      member.role === 'coordinator' && snapshot.permissionCeiling === 'read_only');
    const includeProtocol = !rt.protocolSentSessions.has(sessionId) || last?.toolView !== toolView;
    const cursor = !includeProtocol && last?.sessionId === sessionId ? last : undefined;
    const interrupted = runtime.interruptedForUrgent;
    runtime.interruptedForUrgent = false;
    const interruptNote = interrupted
      ? 'Host note: your previous turn was cancelled because urgent board messages arrived while it was running. Review the board delta below and reconcile any in-flight edits before continuing.'
      : null;
    const prompt = buildTurnPrompt(member, envelope, {
      includeProtocol,
      toolView,
      charterBlock: includeProtocol ? formatSwarmCharterBlock(snapshot, memberName) : null,
      objective: snapshot,
      ...(cursor ? { seenRevision: cursor.revision, previousObjective: cursor.objective } : {}),
      handoffBlock,
      ...(interruptNote ? { interruptNote } : {}),
      boardPath: includeProtocol ? rt.boardRelativePath : null,
      reports: isExternalSwarm(rt),
    });
    const refusals = new TurnRefusals();
    const headAtStart = rt.store.readBoardStats().headSeq;
    const turn = await rt.metrics.measure(member, envelope, prompt.length,
      observe => {
        dispatched = true;
        return host.service.send(sessionId, prompt, {
          onEvent: (event) => {
            observe(event);
            trackTurnEvent(host, rt, memberName, runtime, event);
            journal.observe(event);
            refusals.observe(event);
          },
        });
      },
      () => runtime.unblockingWait && !rt.closing && !host.isDisposed(),
      scheduledAt,
    );
    journalResult = turn;
    runtime.promptReturned = true;
    rt.protocolSentSessions.add(sessionId);
    if (handoffBlock !== null) {
      runtime.handoff = null;
      runtime.setupNote = null;
    }
    await markStructureDeltaSeen(host, rt, memberName, envelope.structureEvents ?? []);
    const afterFp =
      checkWorktreeDelta && member.worktreePath
        ? await getWorktreeStatusFingerprint(member.worktreePath)
        : null;
    const worktreeChanged = beforeFp !== null && afterFp !== null && beforeFp !== afterFp;
    const outcome = turn.stopReason === 'cancelled' ? 'cancelled' : 'succeeded';
    const evidence = hadExternalEvidence(turn, member, { worktreeChanged });
    const held = await runtime.untilDelivered();
    // Before endTurn, so a Fork-Join owner released by this settle reads the relay in its delta.
    // A turn the host cut short itself (urgent interrupt, pause, close) is requeued or intended.
    const hostCut = runtime.interruptedForUrgent || runtime.isPausing || rt.closing || host.isDisposed();
    // A delivery that came back goes on in the next turn, so nothing about it is missing yet.
    const cameBack = held && hasPendingSwarmWake(rt.store.getMember(memberName));
    const relayed = hostCut || cameBack ? null : await relayUnpostedTurn(host, rt, {
      memberName, envelope, headAtStart, text: turn.text, cancelled: outcome === 'cancelled', refused: refusals.last,
    });
    if (relayed) afterPost(host, rt, relayed);
    const settled = await rt.store.endTurn(memberName, {
      outcome,
      hadExternalEvidence: evidence,
      summary: deriveTurnSummary(
        turn,
        outcome === 'cancelled' ? 'turn cancelled before producing a progress summary' : null,
      ),
    });
    if (member.role === 'coordinator' && sessionId === rt.coordinatorSessionId && turn.text) {
      await saveSwarmMessage(host, rt, 'assistant', turn.text, randomUUID());
    }
    if (turn.stopReason === 'end_turn') {
      // A write during send belongs to the next turn. Cancellation or failure never acknowledges it.
      runtime.promptCursor = {
        sessionId,
        revision: snapshot.objective.revision,
        toolView,
        objective: {
          goal: snapshot.goal,
          focus: snapshot.objective.focus,
          result: snapshot.objective.result,
          locked: snapshot.objective.locked,
        },
      };
    }
    emitMember(host, rt, settled.member);
    host.emit({
      type: 'swarm_turn',
      swarmId: rt.id,
      memberName,
      phase: 'settled',
      outcome,
      hadExternalEvidence: evidence,
      sessionId,
      timestamp: host.timestamp(),
    });
    emitBudgetIfChanged(host, rt);
    return { requeue: settled.requeue, releasedWakes: settled.releasedWakes };
  } catch (error) {
    if (runtime.unblockingWait && !rt.closing && !host.isDisposed()) {
      rt.protocolSentSessions.add(sessionId);
      const settled = await rt.store.endTurn(memberName, {
        outcome: 'cancelled',
        hadExternalEvidence: false,
        summary: 'cancelled while waiting inside a host wait tool; no progress summary was produced',
      });
      emitMember(host, rt, settled.member);
      host.emit({
        type: 'swarm_turn',
        swarmId: rt.id,
        memberName,
        phase: 'settled',
        outcome: 'cancelled',
        hadExternalEvidence: false,
        sessionId,
        timestamp: host.timestamp(),
      });
      emitBudgetIfChanged(host, rt);
      return { requeue: settled.requeue, releasedWakes: settled.releasedWakes };
    }
    const releasedWakes = await settleFailed(host, rt, memberName, errorMessage(error), dispatched ? undefined : envelope);
    return { requeue: false, releasedWakes };
  } finally {
    runtime.endTurnTracking();
    if (dispatched) await journal.finish(journalResult);
  }
}

async function settleFailed(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  error: string,
  unsent?: SwarmTurnEnvelope,
): Promise<SwarmPlannedWake[]> {
  let releasedWakes: SwarmPlannedWake[] = [];
  const notice = await postExternalFailure(host, rt, memberName, error);
  if (notice) afterPost(host, rt, notice);
  try {
    const settled = await rt.store.endTurn(memberName, {
      outcome: 'failed',
      error,
      ...(unsent ? {
        undelivered: {
          fromSeq: unsent.fromSeq,
          toSeq: unsent.toSeq,
          ...(unsent.joinCompletions?.length
            ? { joinCompletions: unsent.joinCompletions }
            : {}),
        },
      } : {}),
      summary: `failed: ${error}`,
    });
    releasedWakes = settled.releasedWakes;
    emitMember(host, rt, settled.member);
  } catch (error) {
    // The member may be gone (killed / swarm closed); the missing settle must be observable.
    host.emitWarning(
      rt.id,
      `Could not record the failed turn for member "${memberName}" (member already removed or swarm closing): ${errorMessage(error)}`,
    );
  }
  host.emit({
    type: 'swarm_turn',
    swarmId: rt.id,
    memberName,
    phase: 'failed',
    error,
    timestamp: host.timestamp(),
  });
  return releasedWakes;
}

/** Wakes what a message or a finished turn addresses; a member that still sleeps is started first. */
function wakeMembers(host: SwarmHost, rt: SwarmRuntime, wakes: SwarmPlannedWake[]): void {
  scheduleWakes(host, rt, host.startParked(rt, wakes));
}

export function afterPost(
  host: SwarmHost,
  rt: SwarmRuntime, result: SwarmPostResult): void {
  emitBoardPost(host, rt, result);
  wakeMembers(host, rt, result.plannedWakes);
  emitBudgetIfChanged(host, rt);
}
