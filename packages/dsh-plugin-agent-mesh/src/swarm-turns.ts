import { randomUUID } from 'node:crypto';
import type { AcpPromptTurnResult, AcpTurnEvent } from '@agent-mesh/acp-core';
import {
  SwarmError,
  sanitizeMemberSummary,
  type SwarmMemberRecord,
  type SwarmPlannedWake,
  type SwarmPostResult,
  type SwarmStructureEvent,
  type SwarmTurnEnvelope,
} from '@agent-mesh/swarm';

import type { SwarmHost } from './swarm-host.js';
import { rotateForReview } from './swarm-rollover.js';
import { qoderToolView, type SwarmToolView } from './swarm-permissions.js';
import {
  PromptOverlayResolver,
  builtinPromptOverlay,
  resolveUserPromptDir,
  type PromptOverlayResolution,
} from './prompt-overlay.js';
import {
  buildTurnPrompt,
  formatSwarmCharterBlock,
  hadExternalEvidence,
} from './swarm-prompt.js';
import { scheduleBoardRefresh } from './swarm-board-file.js';
import {
  HOST_SUBAGENT_SPAWN_RE,
  HOST_WAIT_TOOL_RE,
  SWARM_TOOL_TITLE_RE,
  type SwarmRuntime,
} from './swarm-types.js';
import { errorMessage } from './swarm-util.js';
import { getWorktreeStatusFingerprint } from './worktree-gate.js';

/**
 * Turn and wake state machine: claims members, runs ACP turns, schedules/debounces wakes,
 * tracks host-native wait/subagent tool calls, and emits the turn/budget/member events.
 * All state lives on `SwarmRuntime`; the service instance is only reached through `SwarmHost`.
 */

export function scheduleWakes(
  host: SwarmHost,
  rt: SwarmRuntime, wakes: SwarmPlannedWake[]): void {
  for (const wake of wakes) {
    scheduleWake(host, rt, wake.memberName, wake.delayMs);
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

export function clearNativeSubagentTracking(rt: SwarmRuntime, memberName: string): void {
  rt.nativeSubagentSpawns.delete(memberName);
  rt.nativeSubagentBalance.delete(memberName);
  rt.turnNativeSubagentSpawns.delete(memberName);
}

function hasActiveNativeSubagent(rt: SwarmRuntime, memberName: string): boolean {
  const turnSpawns = rt.turnNativeSubagentSpawns.get(memberName);
  if (turnSpawns && turnSpawns.size > 0) return true;
  return (rt.nativeSubagentBalance.get(memberName) ?? 0) > 0;
}

function recordNativeSubagentSpawn(
  rt: SwarmRuntime,
  memberName: string,
  toolCallId: string,
  status: string | undefined,
): void {
  if (status === 'failed') {
    revertNativeSubagentSpawn(rt, memberName, toolCallId);
    return;
  }
  let seen = rt.nativeSubagentSpawns.get(memberName);
  if (!seen) {
    seen = new Set();
    rt.nativeSubagentSpawns.set(memberName, seen);
  }
  if (!seen.has(toolCallId)) {
    seen.add(toolCallId);
    rt.nativeSubagentBalance.set(
      memberName,
      (rt.nativeSubagentBalance.get(memberName) ?? 0) + 1,
    );
  }
  let turnSpawns = rt.turnNativeSubagentSpawns.get(memberName);
  if (!turnSpawns) {
    turnSpawns = new Set();
    rt.turnNativeSubagentSpawns.set(memberName, turnSpawns);
  }
  turnSpawns.add(toolCallId);
}

function revertNativeSubagentSpawn(
  rt: SwarmRuntime,
  memberName: string,
  toolCallId: string,
): void {
  const seen = rt.nativeSubagentSpawns.get(memberName);
  if (seen?.delete(toolCallId)) {
    if (seen.size === 0) rt.nativeSubagentSpawns.delete(memberName);
    const next = Math.max(0, (rt.nativeSubagentBalance.get(memberName) ?? 0) - 1);
    if (next === 0) {
      rt.nativeSubagentBalance.delete(memberName);
    } else {
      rt.nativeSubagentBalance.set(memberName, next);
    }
  }
  const turnSpawns = rt.turnNativeSubagentSpawns.get(memberName);
  if (turnSpawns?.delete(toolCallId) && turnSpawns.size === 0) {
    rt.turnNativeSubagentSpawns.delete(memberName);
  }
}

function consumeNativeSubagentWait(rt: SwarmRuntime, memberName: string): void {
  const current = rt.nativeSubagentBalance.get(memberName) ?? 0;
  if (current <= 1) {
    rt.nativeSubagentBalance.delete(memberName);
  } else {
    rt.nativeSubagentBalance.set(memberName, current - 1);
  }
}

function isNativeSubagentSpawnTitle(title: string | undefined): boolean {
  if (!title) return false;
  return !SWARM_TOOL_TITLE_RE.test(title) && HOST_SUBAGENT_SPAWN_RE.test(title);
}

function isBlockedInHostWait(rt: SwarmRuntime, memberName: string): boolean {
  const active = rt.waitingToolCalls.get(memberName);
  if (!active || active.size === 0) return false;
  return !hasActiveNativeSubagent(rt, memberName);
}

function unblockWaitingMember(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string): void {
  if (rt.closing || host.isDisposed()) return;
  if (!isBlockedInHostWait(rt, memberName)) return;
  if (rt.unblockingWait.has(memberName)) return;
  const sessionId = rt.memberSessions.get(memberName);
  if (!sessionId) return;
  rt.unblockingWait.add(memberName);
  host.emitWarning(
    rt.id,
    `Member "${memberName}" was waiting in host wait_agent while a swarm wake arrived; cancelling the idle wait to deliver the board delta immediately.`,
);
  void host.service
    .cancel(sessionId)
    .catch((error) => host.service.reportCleanupFailure('cancel-host-wait-turn', error));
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

function trackTurnEvent(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string, event: AcpTurnEvent): void {
  if (event.type === 'tool_call') {
    if (isNativeSubagentSpawnTitle(event.title)) {
      recordNativeSubagentSpawn(rt, memberName, event.toolCallId, event.status);
      return;
    }
    if (HOST_WAIT_TOOL_RE.test(event.title ?? '')) {
      if (event.status === 'completed') {
        consumeNativeSubagentWait(rt, memberName);
        return;
      }
      if (event.status === 'failed') return;
      let active = rt.waitingToolCalls.get(memberName);
      if (!active) {
        active = new Set();
        rt.waitingToolCalls.set(memberName, active);
      }
      active.add(event.toolCallId);
      if (isBlockedInHostWait(rt, memberName)) {
        try {
          const state = rt.store.readMemberState(memberName);
          if (state.pendingWakeSeq > state.deliveredSeq) {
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
    }
    return;
  }

  if (event.type === 'tool_update') {
    if (event.status === 'failed') {
      revertNativeSubagentSpawn(rt, memberName, event.toolCallId);
    } else if (isNativeSubagentSpawnTitle(event.title)) {
      recordNativeSubagentSpawn(rt, memberName, event.toolCallId, event.status);
    }
    if (event.status === 'completed' || event.status === 'failed') {
      const active = rt.waitingToolCalls.get(memberName);
      const wasWaiting = Boolean(active?.delete(event.toolCallId));
      if (active && active.size === 0) rt.waitingToolCalls.delete(memberName);
      if (
        event.status === 'completed' &&
        (wasWaiting || (event.title !== undefined && HOST_WAIT_TOOL_RE.test(event.title)))
      ) {
        consumeNativeSubagentWait(rt, memberName);
      }
      return;
    }
    if (event.title && HOST_WAIT_TOOL_RE.test(event.title)) {
      let active = rt.waitingToolCalls.get(memberName);
      if (!active) {
        active = new Set();
        rt.waitingToolCalls.set(memberName, active);
      }
      active.add(event.toolCallId);
      if (isBlockedInHostWait(rt, memberName)) {
        try {
          const state = rt.store.readMemberState(memberName);
          if (state.pendingWakeSeq > state.deliveredSeq) {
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
    }
  }
}

export function scheduleWake(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string, delayMs: number): void {
  if (rt.closing || host.isDisposed()) return;
  let member: SwarmMemberRecord;
  try {
    member = rt.store.getMember(memberName);
  } catch {
    return;
  }
  if (member.state === 'killed' || member.state === 'stopped') return;
  // A pause is in flight (cancel + state write): arming a timer now would resurrect the member.
  if (rt.pausingMembers.has(memberName)) return;
  // Cold resume: a parked node has no session until the operator explicitly starts it. A
  // model-origin mention must not force a turn (that would fail with "no ACP session"); the
  // retained board cursor keeps the message for the explicit resume instead.
  if (
    rt.coldResumedMembers?.has(memberName) &&
    !member.sessionId &&
    !rt.memberSessions.has(memberName)
  ) {
    return;
  }
  // Defer wakes while a newly spawned worker is still creating its ACP session / applying
  // preferences; memberSpawn schedules the wake as soon as the session is bound and ready.
  if (
    rt.spawningMembers.has(memberName) ||
    (member.state === 'spawning' && !member.sessionId && !rt.memberSessions.has(memberName))
) {
    return;
  }
  // Never interrupt a working member: the kernel cursor delivers the backlog on its next turn.
  // Exception: if the member is deadlocked inside a host-side `wait_agent` tool (which cannot
  // observe Agent Mesh board posts), cancel the idle wait right away so the wake lands immediately.
  if (rt.inFlight.has(memberName) || member.state === 'working') {
    if (isBlockedInHostWait(rt, memberName)) {
      unblockWaitingMember(host, rt, memberName);
    }
    return;
  }

  const due = Date.now() + Math.max(0, delayMs);
  const existing = rt.timers.get(memberName);
  if (existing) {
    if (existing.due <= due) return;
    clearTimeout(existing.timer);
  }
  const scheduledAt = existing?.scheduledAt ?? performance.now();
  const timer = setTimeout(() => {
    rt.timers.delete(memberName);
    host.notifyIdleChanged();
    void runTurn(host, rt, memberName, scheduledAt);
  }, Math.max(0, delayMs));
  timer.unref();
  rt.timers.set(memberName, { timer, due, scheduledAt });
  host.notifyIdleChanged();
}

async function runTurn(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string, scheduledAt: number): Promise<void> {
  if (rt.closing || host.isDisposed()) return;
  if (rt.pausingMembers.has(memberName)) return;
  if (rt.inFlight.has(memberName) || rt.spawningMembers.has(memberName)) return;
  // Claim the member synchronously so a wake that lands while `beginTurn` is still
  // awaited can never start a second concurrent turn (and `idle()` never misses it).
  rt.inFlight.add(memberName);
  host.notifyIdleChanged();

  let envelope: SwarmTurnEnvelope | null;
  try {
    envelope = await rt.store.beginTurn(memberName, 'inbox', true);
  } catch (error) {
    rt.inFlight.delete(memberName);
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
    rt.inFlight.delete(memberName);
    host.notifyIdleChanged();
    return;
  }

  const turn = (async () => {
    let requeue = false;
    let releasedWakes: SwarmPlannedWake[] = [];
    try {
      const result = await executeTurn(host, rt, memberName, envelope, scheduledAt);
      requeue = result.requeue;
      releasedWakes = result.releasedWakes;
    } catch (error) {
      // executeTurn already settles the kernel state; the unrecorded failure must stay visible.
      host.emitWarning(
        rt.id,
        `Member "${memberName}" turn failed after the kernel settled it: ${errorMessage(error)}`,
      );
    } finally {
      rt.inFlight.delete(memberName);
      // A finished turn always changes the roster view (state + latest progress): refresh the
      // read-only board once, coalesced with the other triggers. 0 model calls.
      scheduleBoardRefresh(host, rt);
    }
    // The requeue is scheduled only after the member left the working state, so the
    // wake is never dropped by the "never interrupt a working member" guard.
    if (requeue) scheduleWake(host, rt, memberName, 0);
    if (releasedWakes.length > 0) scheduleWakes(host, rt, releasedWakes);
  })();
  rt.turns.add(turn);
  void turn.finally(() => {
    rt.turns.delete(turn);
    host.notifyIdleChanged();
  });
}

// Runtime-scoped cursors; a new session (including rollover/cold resume) always gets a snapshot.
// Keep only the most recent successful delivery per member, never one entry per retired session.
interface PromptCursor {
  sessionId: string;
  toolView: SwarmToolView;
  revision: number;
  reviewTask: number | undefined;
}
const promptCursors = new WeakMap<SwarmRuntime, Map<string, PromptCursor>>();
// Distinct from the successful prompt cursor: an interrupted review may already have
// reached the model. The native context stays scoped even across unrelated follow-ups.
const reviewContexts = new WeakMap<SwarmRuntime, Map<string, { sessionId: string; task: number }>>();

async function executeTurn(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  envelope: SwarmTurnEnvelope,
  scheduledAt: number,
): Promise<{ requeue: boolean; releasedWakes: SwarmPlannedWake[] }> {
  let member = rt.store.getMember(memberName);
  let sessionId = member.sessionId ?? rt.memberSessions.get(memberName) ?? null;
  const submission = envelope.messages.find(m => m.review?.action === 'submit' && m.review.reviewer === memberName);
  const task = submission?.review?.taskSeq;
  if (sessionId && task !== undefined && member.role === 'worker' && member.permission === 'read_only') {
    const contexts = reviewContexts.get(rt) ?? new Map<string, { sessionId: string; task: number }>();
    reviewContexts.set(rt, contexts);
    const prior = contexts.get(memberName);
    // A manual rollover may already have opened a fresh session. Never forward the
    // previous assignment’s generic handoff to the next independent review.
    if (prior && prior.sessionId !== sessionId && prior.task !== task) {
      rt.pendingHandoffs.delete(memberName);
    }
    if (prior?.sessionId === sessionId && prior.task !== task) {
      try {
        const rotated = await rotateForReview(host, rt, memberName, task);
        sessionId = rotated.sessionId;
        member = rotated.member;
        if (rt.closing || host.isDisposed() || rt.pausingMembers.has(memberName)) throw new Error('Review interrupted.');
      } catch (error) {
        const reason = `Review #${task} not dispatched: ${errorMessage(error)}`;
        const releasedWakes = await settleFailed(host, rt, memberName, reason, envelope);
        return { requeue: false, releasedWakes };
      }
    }
    contexts.set(memberName, { sessionId, task });
  }
  emitMember(host, rt, member);
  host.emit({
    type: 'swarm_turn',
    swarmId: rt.id,
    memberName,
    phase: 'started',
    fromSeq: envelope.fromSeq,
    toSeq: envelope.toSeq,
    sessionId,
    timestamp: host.timestamp(),
  });

  if (!sessionId) {
    const releasedWakes = await settleFailed(host, rt, memberName, 'Member has no ACP session.', envelope);
    return { requeue: false, releasedWakes };
  }

  // Rewind only if preparation failed. Once send starts, the agent may have acted.
  let dispatched = false;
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
    const handoffBlock = rt.pendingHandoffs.get(memberName) ?? null;
    const promptOverlay = await promptOverlayFor(host, rt);
    const snapshot = rt.store.readSwarmRecord();
    let cursors = promptCursors.get(rt);
    if (!cursors) {
      cursors = new Map();
      promptCursors.set(rt, cursors);
    }
    const last = cursors.get(memberName);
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
    const prompt = buildTurnPrompt(member, envelope, {
      includeProtocol,
      toolView,
      charterBlock: includeProtocol ? formatSwarmCharterBlock(snapshot, memberName) : null,
      objective: snapshot,
      readAssignment: seq => rt.store.readMessage(seq),
      ...(cursor ? { seenRevision: cursor.revision } : {}),
      ...(reviewTask !== undefined && priorTask !== undefined ? { previousReviewTask: priorTask } : {}),
      handoffBlock,
      boardPath: includeProtocol ? rt.boardRelativePath : null,
      promptOverlay: promptOverlay.blocks,
    });
    const turn = await rt.metrics.measure(member, envelope, prompt.length,
      observe => {
        dispatched = true;
        return host.service.send(sessionId, prompt, {
          onEvent: (event) => {
            observe(event);
            trackTurnEvent(host, rt, memberName, event);
          },
        });
      },
      () => rt.unblockingWait.has(memberName) && !rt.closing && !host.isDisposed(),
      scheduledAt,
    );
    rt.protocolSentSessions.add(sessionId);
    if (handoffBlock !== null) {
      rt.pendingHandoffs.delete(memberName);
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
      cursors.set(memberName, { sessionId, revision: snapshot.objective.revision, reviewTask, toolView });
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
    if (rt.unblockingWait.has(memberName) && !rt.closing && !host.isDisposed()) {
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
    rt.waitingToolCalls.delete(memberName);
    rt.turnNativeSubagentSpawns.delete(memberName);
    rt.unblockingWait.delete(memberName);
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
  try {
    const settled = await rt.store.endTurn(memberName, {
      outcome: 'failed',
      error,
      ...(unsent ? { undelivered: { fromSeq: unsent.fromSeq, toSeq: unsent.toSeq } } : {}),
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
