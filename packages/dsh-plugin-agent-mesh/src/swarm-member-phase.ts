import { randomUUID } from 'node:crypto';
import { SwarmError } from '@agent-mesh/swarm';

import type { RunningDelivery } from './swarm-deliveries.js';
import type { SwarmToolView } from './swarm-permissions.js';
import type {
  SwarmColdMemberResumeResult,
  SwarmObjectiveDelivery,
  SwarmPauseResult,
  SwarmWorktreeHealth,
} from './swarm-types.js';

/**
 * Host-side runtime state of one swarm member (never persisted). The persisted `member.state`
 * belongs to the board kernel; this phase only says what the host is doing with the member right
 * now, and it changes exclusively through `MEMBER_PHASE_TRANSITIONS`:
 *
 * - `idle`: nothing in flight (the member may or may not have a bound ACP session).
 * - `scheduled`: one wake timer is armed; it fires into `idle` and the turn claims right after.
 * - `working`: a turn is claimed, from `beginTurn` until the kernel settled it.
 * - `starting`: an ACP session is being created/bound (spawn, approve-start, cold start).
 * - `pausing`: an operator pause is in flight and no turn is running.
 * - `draining`: an operator pause is in flight and the cancelled turn has not settled yet.
 *
 * Wakes and claims are frozen in `starting`, `pausing` and `draining`.
 */
export type MemberPhase = 'idle' | 'scheduled' | 'working' | 'starting' | 'pausing' | 'draining';

export type MemberPhaseEvent =
  | 'arm'
  | 'fire'
  | 'disarm'
  | 'claim'
  | 'release'
  | 'beginStart'
  | 'endStart'
  | 'beginPause'
  | 'endPause';

export const MEMBER_PHASE_TRANSITIONS: Readonly<
  Record<MemberPhase, Readonly<Partial<Record<MemberPhaseEvent, MemberPhase>>>>
> = {
  idle: { arm: 'scheduled', claim: 'working', beginStart: 'starting', beginPause: 'pausing' },
  // Re-arming keeps the earlier deadline; starting/pausing cancel the pending timer.
  scheduled: {
    arm: 'scheduled',
    fire: 'idle',
    disarm: 'idle',
    beginStart: 'starting',
    beginPause: 'pausing',
  },
  working: { release: 'idle', beginPause: 'draining' },
  starting: { endStart: 'idle' },
  pausing: { endPause: 'idle' },
  // A pause that gave up waiting hands the still-running turn back.
  draining: { release: 'pausing', endPause: 'working' },
};

export function nextMemberPhase(from: MemberPhase, event: MemberPhaseEvent): MemberPhase {
  const to = MEMBER_PHASE_TRANSITIONS[from][event];
  if (!to) {
    throw new SwarmError('STATE_CONFLICT', `Illegal member phase transition "${event}" from "${from}".`);
  }
  return to;
}

export interface MemberWake {
  timer: NodeJS.Timeout;
  due: number;
  scheduledAt: number;
}

/** Last successful prompt delivery; a new session (cold resume) always gets a snapshot. */
export interface MemberPromptCursor {
  sessionId: string;
  toolView: SwarmToolView;
  revision: number;
  /** Objective fields the member has seen; unchanged fields are not re-sent on later revisions. */
  objective: SwarmObjectiveDelivery;
}

export class MemberRuntime {
  private current: MemberPhase = 'idle';
  private pendingWake: MemberWake | null = null;
  /** The pause in flight; a second operator click joins it instead of racing it. */
  pauseOp: Promise<SwarmPauseResult> | null = null;
  /** Shared by operator resumes and board wakes of a cold-resumed member, including pause rollback. */
  coldStart: Promise<SwarmColdMemberResumeResult> | null = null;
  /** Mounted by cold resume: its ACP session starts with the next message it receives. */
  recovered = false;
  /** The host prepares the new worktree; the phase stays `starting` until this settles. */
  preparing: { done: Promise<void>; abort: () => void } | null = null;
  /** What that preparation did, delivered with the next successful turn. */
  setupNote: string | null = null;
  worktreeHealth: SwarmWorktreeHealth | null = null;
  /** Deliveries the host is still verifying, by idempotency key, oldest first. */
  readonly deliveries = new Map<string, RunningDelivery>();
  private releaseHold: (() => void) | null = null;
  /** The agent's prompt returned; the claimed turn only settles, so there is nothing left to cancel or steer. */
  promptReturned = false;
  /** Conversation handoff block delivered with the next successful turn. */
  handoff: string | null = null;
  promptCursor: MemberPromptCursor | null = null;
  /** The cancel of a host wait tool is in flight for the current turn. */
  unblockingWait = false;
  /** A mid-turn steer/cancel for the working turn is in flight (coalesces a burst of wakes). */
  penetrating = false;
  /** Highest pending board seq already pushed into a working turn by steer or cancel. */
  penetratedThroughSeq = 0;
  /** Set when the host cancelled a working turn to deliver urgent board messages. */
  interruptedForUrgent = false;
  /** Open coordinator blocker seq that currently holds this member's queued wakes. */
  heldBlockerSeq: number | null = null;
  /** Host-generated batch shared by wake="all" dispatches from this member's current turn. */
  private dispatchWakeBatch: string | null = null;
  private readonly hostWaits = new Set<string>();
  private readonly subagentSpawns = new Set<string>();
  private subagentBalance = 0;
  private readonly turnSubagentSpawns = new Set<string>();

  get phase(): MemberPhase {
    return this.current;
  }

  get wake(): MemberWake | null {
    return this.pendingWake;
  }

  /** A turn is claimed (also while a pause waits for it). */
  get inTurn(): boolean {
    return this.current === 'working' || this.current === 'draining';
  }

  get isPausing(): boolean {
    return this.current === 'pausing' || this.current === 'draining';
  }

  /** Any host-side work that must keep the swarm awake. */
  get hasPendingWork(): boolean {
    return this.current !== 'idle' || this.coldStart !== null || this.hostWaits.size > 0 ||
      this.unblockingWait || this.subagentBalance > 0 || this.handoff !== null || this.deliveries.size > 0;
  }

  private transition(event: MemberPhaseEvent): void {
    this.current = nextMemberPhase(this.current, event);
  }

  /** Arms (or moves earlier) the wake timer; the replaced timer is cleared. */
  arm(wake: MemberWake): void {
    this.transition('arm');
    if (this.pendingWake && this.pendingWake.timer !== wake.timer) clearTimeout(this.pendingWake.timer);
    this.pendingWake = wake;
  }

  /** The armed timer fired: the caller claims the turn next. */
  fire(): void {
    this.transition('fire');
    this.pendingWake = null;
  }

  /** Cancels the armed wake; returns true when a timer was actually removed. */
  disarm(): boolean {
    if (this.current !== 'scheduled') return false;
    this.transition('disarm');
    this.cancelTimer();
    return true;
  }

  claim(): void {
    this.transition('claim');
    this.promptReturned = false;
  }

  release(): void {
    this.transition('release');
  }

  beginStart(): void {
    this.transition('beginStart');
    this.cancelTimer();
  }

  endStart(): void {
    this.transition('endStart');
  }

  /** Freezes wakes and claims; returns true when a pending wake timer was cancelled. */
  beginPause(): boolean {
    const hadWake = this.pendingWake !== null;
    this.transition('beginPause');
    this.cancelTimer();
    this.releaseHold?.();
    return hadWake;
  }

  endPause(): void {
    this.transition('endPause');
  }

  endDelivery(key: string): void {
    this.deliveries.delete(key);
    this.releaseHold?.();
  }

  /**
   * Keeps the claimed turn open while the host verifies what the member delivered in it: nobody is
   * told that it finished, and it starts no new turn in the worktree under test. A pause ends the
   * wait; the delivery then finishes on its own. Returns whether there was anything to wait for.
   */
  async untilDelivered(): Promise<boolean> {
    const held = this.deliveries.size > 0;
    while (this.deliveries.size > 0 && !this.isPausing) {
      await new Promise<void>((resolve) => {
        this.releaseHold = resolve;
      });
    }
    this.releaseHold = null;
    return held;
  }

  private cancelTimer(): void {
    if (!this.pendingWake) return;
    clearTimeout(this.pendingWake.timer);
    this.pendingWake = null;
  }

  addHostWait(toolCallId: string): void {
    this.hostWaits.add(toolCallId);
  }

  deleteHostWait(toolCallId: string): boolean {
    return this.hostWaits.delete(toolCallId);
  }

  /** Blocked inside a host-side `wait_agent` that cannot observe board posts (no subagent to wait on). */
  isBlockedInHostWait(): boolean {
    return this.hostWaits.size > 0 && !this.hasActiveSubagent();
  }

  private hasActiveSubagent(): boolean {
    return this.turnSubagentSpawns.size > 0 || this.subagentBalance > 0;
  }

  recordSubagentSpawn(toolCallId: string, status: string | undefined): void {
    if (status === 'failed') {
      this.revertSubagentSpawn(toolCallId);
      return;
    }
    if (!this.subagentSpawns.has(toolCallId)) {
      this.subagentSpawns.add(toolCallId);
      this.subagentBalance += 1;
    }
    this.turnSubagentSpawns.add(toolCallId);
  }

  revertSubagentSpawn(toolCallId: string): void {
    if (this.subagentSpawns.delete(toolCallId)) {
      this.subagentBalance = Math.max(0, this.subagentBalance - 1);
    }
    this.turnSubagentSpawns.delete(toolCallId);
  }

  consumeSubagentWait(): void {
    this.subagentBalance = Math.max(0, this.subagentBalance - 1);
  }

  clearSubagentTracking(): void {
    this.subagentSpawns.clear();
    this.subagentBalance = 0;
    this.turnSubagentSpawns.clear();
  }

  /** Tool tracking that only lives for one turn. */
  endTurnTracking(): void {
    this.hostWaits.clear();
    this.turnSubagentSpawns.clear();
    this.unblockingWait = false;
  }

  /** Each owner turn starts a fresh batch: wake="all" never leaks across coordinator turns. */
  beginWakeRound(): void {
    this.dispatchWakeBatch = null;
  }

  /** Direct tool calls outside a tracked turn keep sharing one open batch until the next turn. */
  wakeBatchForDispatch(): string {
    this.dispatchWakeBatch ??= `wake-${randomUUID()}`;
    return this.dispatchWakeBatch;
  }

  endWakeRound(): void {
    this.dispatchWakeBatch = null;
  }

  resetToolTracking(): void {
    this.endTurnTracking();
    this.clearSubagentTracking();
  }
}

/**
 * Owner of every member's runtime record and bound ACP session in one swarm runtime. Records are
 * created on first use and live as long as the runtime, so a claimed turn always releases the same
 * record it claimed. Bound sessions keep their own insertion-ordered map: teardown and session
 * lookups iterate in binding order.
 */
export class MemberTable {
  private readonly records = new Map<string, MemberRuntime>();
  private readonly sessionIds = new Map<string, string>();

  peek(name: string): MemberRuntime | undefined {
    return this.records.get(name);
  }

  ensure(name: string): MemberRuntime {
    let record = this.records.get(name);
    if (!record) {
      record = new MemberRuntime();
      this.records.set(name, record);
    }
    return record;
  }

  phaseOf(name: string): MemberPhase {
    return this.records.get(name)?.phase ?? 'idle';
  }

  entries(): IterableIterator<[string, MemberRuntime]> {
    return this.records.entries();
  }

  count(...phases: MemberPhase[]): number {
    let total = 0;
    for (const record of this.records.values()) if (phases.includes(record.phase)) total += 1;
    return total;
  }

  hasPendingWork(): boolean {
    for (const record of this.records.values()) if (record.hasPendingWork) return true;
    return false;
  }

  isRecovered(name: string): boolean {
    return this.records.get(name)?.recovered ?? false;
  }

  anyDelivering(): boolean {
    for (const record of this.records.values()) if (record.deliveries.size > 0) return true;
    return false;
  }

  anyRecovered(): boolean {
    for (const record of this.records.values()) if (record.recovered) return true;
    return false;
  }

  recoveredNames(): string[] {
    return Array.from(this.records.entries(), ([name, record]) => (record.recovered ? name : null))
      .filter((name): name is string => name !== null);
  }

  worktreeHealthView(): Record<string, SwarmWorktreeHealth> {
    const view: Record<string, SwarmWorktreeHealth> = {};
    for (const [name, record] of this.records) if (record.worktreeHealth) view[name] = record.worktreeHealth;
    return view;
  }

  /** Cancels every armed wake timer; returns how many were removed. */
  disarmAll(): number {
    let removed = 0;
    for (const record of this.records.values()) if (record.disarm()) removed += 1;
    return removed;
  }

  resetToolTracking(): void {
    for (const record of this.records.values()) record.resetToolTracking();
  }

  get sessions(): ReadonlyMap<string, string> {
    return this.sessionIds;
  }

  sessionOf(name: string): string | undefined {
    return this.sessionIds.get(name);
  }

  hasSession(sessionId: string): boolean {
    for (const id of this.sessionIds.values()) if (id === sessionId) return true;
    return false;
  }

  bindSession(name: string, sessionId: string): void {
    this.sessionIds.set(name, sessionId);
  }

  /** Forgets the member's live session binding and returns the session id it had. */
  unbindSession(name: string): string | undefined {
    const sessionId = this.sessionIds.get(name);
    this.sessionIds.delete(name);
    return sessionId;
  }

  clearSessions(): void {
    this.sessionIds.clear();
  }
}
