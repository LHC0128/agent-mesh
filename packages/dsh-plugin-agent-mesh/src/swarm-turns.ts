import { randomUUID } from 'node:crypto';
import type { AcpPromptTurnResult, AcpTurnEvent } from '@agent-mesh/acp-core';
import {
  SWARM_COORDINATOR_NAME,
  SwarmError,
  hasPendingSwarmWake,
  openCoordinatorBlockers,
  sanitizeMemberSummary,
  type SwarmMemberRecord,
  type SwarmPlannedWake,
  type SwarmPostResult,
  type SwarmStructureEvent,
  type SwarmTurnEnvelope,
} from '@agent-mesh/swarm';

import type { SwarmHost } from './swarm-host.js';
import { turnJournal } from './swarm-journal.js';
import { rotateForReview } from './swarm-rollover.js';
import { qoderToolView } from './swarm-permissions.js';
import { extractAdapterFeatures } from './session-controls.js';
import {
  PromptOverlayResolver,
  builtinPromptOverlay,
  resolveUserPromptDir,
  type PromptOverlayResolution,
} from './prompt-overlay.js';
import {
  buildTurnPrompt,
  formatSwarmCharterBlock,
  formatWorkingBoardNotice,
  hadExternalEvidence,
} from './swarm-prompt.js';
import { scheduleBoardRefresh } from './swarm-board-file.js';
import {
  externalChannelOf,
  toExternalDelivery,
  type ExternalCoordinatorChannel,
} from './swarm-external-channel.js';
import type { MemberRuntime } from './swarm-member-phase.js';
import {
  HOST_SUBAGENT_SPAWN_RE,
  HOST_WAIT_TOOL_RE,
  SWARM_TOOL_TITLE_RE,
  type SwarmRuntime,
} from './swarm-types.js';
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

// The panel may be closed when a background turn finishes. Only the coordinator's
// public text belongs in the bound chat, never injected prompts or worker streams.
export async function saveSwarmMessage(
  host: SwarmHost, rt: SwarmRuntime, role: 'user' | 'assistant', text: string, id: string,
): Promise<void> {
  if (!text.trim() || !rt.coordinatorSessionId) return;
  const dshSessionId = rt.conversationId ?? Object.values(host.service.listBindingSummaries())
    .find((entry) => entry.acpSessionId === rt.coordinatorSessionId)?.dshSessionId;
  if (!dshSessionId) return;
  const current = host.service.getBinding(dshSessionId);
  if (current?.acpSessionId !== rt.coordinatorSessionId || current.messages.some((message) => message.id === id)) return;
  try {
    await host.service.upsertBinding(dshSessionId, {
      adapterId: current.adapterId, messages: [...current.messages, { id, role, text }],
    });
  } catch (error) {
    // A storage error must never fail or reschedule an already completed ACP turn.
    host.emitWarning(rt.id, `保存协同对话失败：${errorMessage(error)}`);
  }
}

/**
 * Deterministically extracts the member's latest progress summary from the ACP turn result: the
 * last paragraph the agent wrote. Zero model calls; the store sanitizes and caps it again before
 * it reaches the live board. `fallback` is used when the turn produced no assistant text (a
 * cancelled/failed turn), so the board still shows why the member stopped.
 */
export function deriveTurnSummary(
  turn: Pick<AcpPromptTurnResult, 'text'>,
  fallback: string | null = null,
): string | null {
  const paragraphs = (turn.text ?? '')
    .split(/\r?\n\s*\r?\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
    .filter((paragraph) => paragraph.length > 0);
  const last = paragraphs.length > 0 ? paragraphs[paragraphs.length - 1] : fallback;
  return sanitizeMemberSummary(last);
}

async function markStructureDeltaSeen(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string, events: readonly SwarmStructureEvent[]): Promise<void> {
  const through = events.reduce((max, event) => Math.max(max, event.seq), 0);
  if (through <= 0) return;
  try {
    await rt.store.markStructureSeen(memberName, through);
  } catch (error) {
    // The member may be gone (killed / swarm closed); a repeated roster tail is harmless, but the
    // missed cursor update must stay observable instead of vanishing.
    host.emitWarning(
      rt.id,
      `Could not advance the structure cursor of "${memberName}"; its next delta may repeat the last roster change: ${errorMessage(error)}`,
    );
  }
}

function isNativeSubagentSpawnTitle(title: string | undefined): boolean {
  if (!title) return false;
  return !SWARM_TOOL_TITLE_RE.test(title) && HOST_SUBAGENT_SPAWN_RE.test(title);
}

function unblockWaitingMember(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string): void {
  if (rt.closing || host.isDisposed()) return;
  const member = rt.members.peek(memberName);
  if (!member?.isBlockedInHostWait()) return;
  if (member.unblockingWait) return;
  const sessionId = rt.members.sessionOf(memberName);
  if (!sessionId) return;
  member.unblockingWait = true;
  host.emitWarning(
    rt.id,
    `Member "${memberName}" was waiting in host wait_agent while a swarm wake arrived; cancelling the idle wait to deliver the board delta immediately.`,
);
  void host.service
    .cancel(sessionId)
    .catch((error) => host.service.reportCleanupFailure('cancel-host-wait-turn', error));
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
  if (!runtime || runtime.phase !== 'working' || runtime.penetrating) return;
  let member: SwarmMemberRecord;
  try {
    member = rt.store.readMember(memberName);
  } catch {
    return;
  }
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
      let latest: number;
      try {
        latest = rt.store.readMember(memberName).pendingWakeSeq;
      } catch {
        return;
      }
      if (latest > runtime.penetratedThroughSeq) penetrateWorkingMember(host, rt, memberName);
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

/**
 * Resolves the prompt overlay on every turn so edits to the user or project prompt directories
 * take effect on the next turn without restarting the swarm. Newly appeared diagnostics are
 * surfaced through the existing `swarm_warning` channel; unchanged diagnostics are not repeated.
 * A resolution failure must never fail a turn: it falls back to the built-in conservative blocks
 * and still emits a visible warning. The first-turn protocol/charter prefix is unaffected: only
 * `protocolSentSessions` decides whether it is included.
 */
async function promptOverlayFor(
  host: SwarmHost,
  rt: SwarmRuntime,
): Promise<PromptOverlayResolution> {
  const messages: string[] = [];
  let resolution: PromptOverlayResolution;
  try {
    resolution = await new PromptOverlayResolver({
      projectRoot: rt.projectRoot,
      userPromptDir: resolveUserPromptDir(host.service.config.configFile),
    }).resolve();
    for (const diagnostic of resolution.diagnostics) {
      messages.push(`Prompt overlay [${diagnostic.layer}] ${diagnostic.message}`);
    }
  } catch (error) {
    resolution = builtinPromptOverlay();
    messages.push(
      `Prompt overlay resolution failed; falling back to built-in prompt blocks: ${errorMessage(error)}`,
    );
  }
  const current = new Set(messages);
  const previous = rt.promptOverlayDiagnostics ?? new Set<string>();
  for (const message of current) {
    if (!previous.has(message)) host.emitWarning(rt.id, message);
  }
  rt.promptOverlayDiagnostics = current;
  return resolution;
}

function trackHostWait(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string, member: MemberRuntime, toolCallId: string): void {
  member.addHostWait(toolCallId);
  if (!member.isBlockedInHostWait()) return;
  try {
    const state = rt.store.readMember(memberName);
    if (hasPendingSwarmWake(state)) {
      unblockWaitingMember(host, rt, memberName);
    }
  } catch (error) {
    // The member may have disappeared (killed / swarm closed); the missed unblock has
    // to stay observable instead of vanishing.
    host.emitWarning(
      rt.id,
      `Could not read state for member "${memberName}" while unblocking a host wait; leaving the wake schedule to the next board event: ${errorMessage(error)}`,
    );
  }
}

function trackTurnEvent(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string, member: MemberRuntime, event: AcpTurnEvent): void {
  if (event.type === 'tool_call') {
    if (isNativeSubagentSpawnTitle(event.title)) {
      member.recordSubagentSpawn(event.toolCallId, event.status);
      return;
    }
    if (HOST_WAIT_TOOL_RE.test(event.title ?? '')) {
      if (event.status === 'completed') {
        member.consumeSubagentWait();
        return;
      }
      if (event.status === 'failed') return;
      trackHostWait(host, rt, memberName, member, event.toolCallId);
    }
    return;
  }

  if (event.type === 'tool_update') {
    if (event.status === 'failed') {
      member.revertSubagentSpawn(event.toolCallId);
    } else if (isNativeSubagentSpawnTitle(event.title)) {
      member.recordSubagentSpawn(event.toolCallId, event.status);
    }
    if (event.status === 'completed' || event.status === 'failed') {
      const wasWaiting = member.deleteHostWait(event.toolCallId);
      if (
        event.status === 'completed' &&
        (wasWaiting || (event.title !== undefined && HOST_WAIT_TOOL_RE.test(event.title)))
      ) {
        member.consumeSubagentWait();
      }
      return;
    }
    if (event.title && HOST_WAIT_TOOL_RE.test(event.title)) {
      trackHostWait(host, rt, memberName, member, event.toolCallId);
    }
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
 * - a cold-resumed (parked) member has no session until the operator explicitly starts it, so a
 *   model-origin mention keeps the message on the retained board cursor instead of forcing a turn;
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
  let member: SwarmMemberRecord;
  try {
    member = rt.store.getMember(memberName);
  } catch {
    return 'missing';
  }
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
    envelope = await rt.store.beginTurn(memberName, 'inbox', true);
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
    if (requeue) scheduleWake(host, rt, memberName, 0);
    if (releasedWakes.length > 0) scheduleWakes(host, rt, releasedWakes);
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
  let member = rt.store.getMember(memberName);
  let sessionId = member.sessionId ?? rt.members.sessionOf(memberName) ?? null;
  const submission = envelope.messages.find(m => m.review?.action === 'submit' && m.review.reviewer === memberName);
  const task = submission?.review?.taskSeq;
  if (sessionId && task !== undefined && member.role === 'worker' && member.permission === 'read_only') {
    // Distinct from the successful prompt cursor: an interrupted review may already have
    // reached the model. The native context stays scoped even across unrelated follow-ups.
    const prior = runtime.reviewContext;
    // A manual rollover may already have opened a fresh session. Never forward the
    // previous assignment’s generic handoff to the next independent review.
    if (prior && prior.sessionId !== sessionId && prior.task !== task) {
      runtime.handoff = null;
    }
    if (prior?.sessionId === sessionId && prior.task !== task) {
      try {
        const rotated = await rotateForReview(host, rt, memberName, task);
        sessionId = rotated.sessionId;
        member = rotated.member;
        if (rt.closing || host.isDisposed() || runtime.isPausing) throw new Error('Review interrupted.');
      } catch (error) {
        const reason = `Review #${task} not dispatched: ${errorMessage(error)}`;
        const releasedWakes = await settleFailed(host, rt, memberName, reason, envelope);
        return { requeue: false, releasedWakes };
      }
    }
    runtime.reviewContext = { sessionId, task };
  }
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
    const handoffBlock = runtime.handoff;
    const promptOverlay = await promptOverlayFor(host, rt);
    const snapshot = rt.store.readSwarmRecord();
    // Keep only the most recent successful delivery per member, never one per retired session.
    const last = runtime.promptCursor;
    const toolView = qoderToolView(member.adapterId, policy ?? member.permission,
      member.role === 'coordinator' && snapshot.permissionCeiling === 'read_only');
    const includeProtocol = !rt.protocolSentSessions.has(sessionId) || last?.toolView !== toolView;
    const cursor = !includeProtocol && last?.sessionId === sessionId ? last : undefined;
    // Consume on dispatch: interruption, errors and intervening turns invalidate the reminder.
    const priorTask = cursor?.reviewTask;
    if (cursor) cursor.reviewTask = undefined;
    const requests = envelope.messages.filter((m) => m.kind === 'review_request');
    const request = requests.length === 1 ? requests[0] : undefined;
    const reviewTask = member.permission === 'read_only' && promptOverlay.sources.review_contract === 'builtin' &&
      request?.review?.action === 'submit' && request.mentions.includes(memberName)
      ? request.review.taskSeq : undefined;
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
      readAssignment: seq => rt.store.readMessage(seq),
      ...(cursor ? { seenRevision: cursor.revision, previousObjective: cursor.objective } : {}),
      ...(reviewTask !== undefined && priorTask !== undefined ? { previousReviewTask: priorTask } : {}),
      handoffBlock,
      ...(interruptNote ? { interruptNote } : {}),
      boardPath: includeProtocol ? rt.boardRelativePath : null,
      promptOverlay: promptOverlay.blocks,
    });
    const turn = await rt.metrics.measure(member, envelope, prompt.length,
      observe => {
        dispatched = true;
        return host.service.send(sessionId, prompt, {
          onEvent: (event) => {
            observe(event);
            trackTurnEvent(host, rt, memberName, runtime, event);
            journal.observe(event);
          },
        });
      },
      () => runtime.unblockingWait && !rt.closing && !host.isDisposed(),
      scheduledAt,
    );
    journalResult = turn;
    rt.protocolSentSessions.add(sessionId);
    if (handoffBlock !== null) {
      runtime.handoff = null;
    }
    await markStructureDeltaSeen(host, rt, memberName, envelope.structureEvents ?? []);
    const afterFp =
      checkWorktreeDelta && member.worktreePath
        ? await getWorktreeStatusFingerprint(member.worktreePath)
        : null;
    const worktreeChanged = beforeFp !== null && afterFp !== null && beforeFp !== afterFp;
    const outcome = turn.stopReason === 'cancelled' ? 'cancelled' : 'succeeded';
    const evidence = hadExternalEvidence(turn, member, { worktreeChanged });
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
        reviewTask,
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

/**
 * The coordinator is a CLI outside the mesh: the wake cannot prompt it, so the delta goes to its
 * mailbox (collected by `swarm_wait`) and the turn settles at once. 0 model calls on the mesh side.
 */
async function deliverExternalTurn(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  envelope: SwarmTurnEnvelope,
  external: ExternalCoordinatorChannel,
): Promise<{ requeue: boolean; releasedWakes: SwarmPlannedWake[] }> {
  external.deliver(toExternalDelivery(envelope, memberName, host.timestamp()));
  await markStructureDeltaSeen(host, rt, memberName, envelope.structureEvents ?? []);
  const settled = await rt.store.endTurn(memberName, {
    outcome: 'succeeded',
    // The caller acts outside the mesh, so the anti-loop text-only heuristics must not trip on it.
    hadExternalEvidence: true,
    summary: `delivered board #${envelope.fromSeq}-#${envelope.toSeq} to the external caller`,
  });
  emitMember(host, rt, settled.member);
  host.emit({
    type: 'swarm_turn',
    swarmId: rt.id,
    memberName,
    phase: 'settled',
    outcome: 'succeeded',
    hadExternalEvidence: true,
    sessionId: null,
    timestamp: host.timestamp(),
  });
  emitBudgetIfChanged(host, rt);
  return { requeue: settled.requeue, releasedWakes: settled.releasedWakes };
}

async function settleFailed(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  error: string,
  unsent?: SwarmTurnEnvelope,
): Promise<SwarmPlannedWake[]> {
  let releasedWakes: SwarmPlannedWake[] = [];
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

export function emitMember(
  host: SwarmHost,
  rt: SwarmRuntime, member: SwarmMemberRecord): void {
  host.emit({
    type: 'swarm_member_state',
    swarmId: rt.id,
    member,
    timestamp: host.timestamp(),
  });
}

export function emitBoardPost(
  host: SwarmHost,
  rt: SwarmRuntime, result: SwarmPostResult): void {
  host.emit({
    type: 'swarm_board_posted',
    swarmId: rt.id,
    message: result.message,
    plannedWakes: result.plannedWakes,
    skipped: result.skipped,
    breakers: result.breakers,
    warnings: result.warnings,
    breakerMessages: result.breakerMessages,
    boardHeadSeq: rt.store.readBoardStats().headSeq,
    timestamp: host.timestamp(),
  });
}

export function afterPost(
  host: SwarmHost,
  rt: SwarmRuntime, result: SwarmPostResult): void {
  emitBoardPost(host, rt, result);
  scheduleWakes(host, rt, result.plannedWakes);
  emitBudgetIfChanged(host, rt);
}

export function emitBudgetIfChanged(
  host: SwarmHost,
  rt: SwarmRuntime): void {
  const swarm = rt.store.readSwarmRecord();
  const budget = rt.store.readBudget();
  const key = [swarm.status, swarm.attentionReason ?? '', budget.used, budget.limit].join('|');
  if (key === rt.lastBudgetKey) return;
  rt.lastBudgetKey = key;
  host.emit({
    type: 'swarm_budget',
    swarmId: rt.id,
    status: swarm.status,
    attentionReason: swarm.attentionReason,
    budget,
    timestamp: host.timestamp(),
  });
}
