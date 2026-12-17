export type SwarmErrorCode =
  | 'INVALID_REQUEST'
  | 'SCOPE_DENIED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'DEPTH_LIMIT'
  | 'STATE_CONFLICT'
  | 'BUDGET_EXHAUSTED';

export class SwarmError extends Error {
  readonly code: SwarmErrorCode;

  constructor(code: SwarmErrorCode, message: string) {
    super(message);
    this.name = 'SwarmError';
    this.code = code;
  }
}

export const SWARM_COORDINATOR_NAME = 'coordinator';
export const SWARM_MAX_BODY_CHARS = 16_000;
export const SWARM_MAX_CHARTER_CHARS = 4_000;
export const SWARM_SCOPE_SUMMARY_MAX_CHARS = 120;
export const SWARM_MAX_MENTIONS = 32;
export const SWARM_DEFAULT_MAX_ACTIVE_WORKERS = 6;
export const SWARM_DELTA_MAX_POSTS = 20;
export const SWARM_DELTA_MAX_CHARS = 16_000;
export const SWARM_DELTA_KEEP_RECENT_POSTS = 5;
export const SWARM_PEER_WAKE_DEBOUNCE_MS = 50;
export const SWARM_TEXT_ONLY_SOFT_WARN_HOPS = 4;
export const SWARM_TEXT_ONLY_HARD_PAUSE_HOPS = 6;
export const SWARM_DEFAULT_PAIR_HARD_CAP = 20;
/** `loopPolicy.pairHardCap` value that turns the per-pair hop cap off (operator opt-in only). */
export const SWARM_PAIR_HARD_CAP_UNLIMITED = 0;
/**
 * The per-pair hop cap counts hops inside one rolling window, not over the swarm's lifetime: a
 * runaway ping-pong burns 20 hops in well under two hours, while a long-running swarm's steady
 * coordination must never accumulate into a false breaker.
 */
export const SWARM_PAIR_HOP_WINDOW_MS = 2 * 60 * 60 * 1000;
/** Leading text of the host blocker a pair breaker posts; the edge itself is the live state. */
export const SWARM_BREAKER_BODY_PREFIX = 'Circuit breaker on pair ';
export const SWARM_DEFAULT_MAX_REVIEW_ROUNDS_PER_PAIR = 2;
export const SWARM_DEFAULT_ROLLOVER_SUGGEST_TURNS = 8;
export const SWARM_RATE_LIMIT_WINDOW_MS = 60_000;
export const SWARM_RATE_LIMIT_MAX_WAKES = 12;
export const SWARM_EPOCH_WAKE_LIMIT_MIN = 30;
export const SWARM_EPOCH_WAKE_LIMIT_MAX = 100;
export const SWARM_BUDGET_REFILL_DEFAULT = 20;
/** Longest per-turn progress summary persisted on a member (control chars stripped, whitespace collapsed). */
export const SWARM_LAST_SUMMARY_MAX_CHARS = 200;
/** Longest optional free-form detail kept on one structure-change event. */
export const SWARM_STRUCTURE_DETAIL_MAX_CHARS = 120;
/** Upper bound of retained structure-change events; the oldest are dropped first. */
export const SWARM_STRUCTURE_EVENT_MAX = 100;
/** Upper bound of undelivered Fork-Join completion notices retained for one owner. */
export const SWARM_PENDING_JOIN_COMPLETIONS_MAX = 64;
/** Upper bound of structure-change lines appended to one `<swarm_board_delta>` tail. */
export const SWARM_BOARD_DELTA_MAX_STRUCTURE_EVENTS = 8;
/** On-disk state file format written by `SwarmStore` (board messages live in a separate JSONL log). */
export const SWARM_STATE_FILE_VERSION = 3;
/** Record version of a single line in the append-only board log. */
export const SWARM_BOARD_LOG_VERSION = 2;
/** Upper bound of board messages kept in memory and in the live board log. */
export const SWARM_BOARD_MAX_LIVE_MESSAGES = 1000;
/** Oldest messages moved to the archive file in one pass once the live board is over the cap. */
export const SWARM_BOARD_ARCHIVE_CHUNK = 256;
/** Upper bound of an operator-supplied rollover reason recorded on a session version. */
export const SWARM_SESSION_REASON_MAX_CHARS = 240;

export const SWARM_POST_KINDS = [
  'brief',
  'directive',
  'handoff',
  'question',
  'blocker',
  'review_request',
  'result',
  'ack',
  'status_update',
] as const;
export type SwarmPostKind = (typeof SWARM_POST_KINDS)[number];

export const SWARM_NON_WAKING_KINDS: readonly SwarmPostKind[] = ['ack', 'status_update'];

export type SwarmRole = 'coordinator' | 'worker';
export type SwarmDepth = 0 | 1 | 2;
export type SwarmPermission = 'read_only' | 'workspace_full';
export type SwarmWorkspaceMode = 'inherit' | 'worktree';
export type SwarmPriority = 'normal' | 'urgent';

/**
 * How much the operator gate-keeps new workers:
 * - autonomous: swarm_spawn starts work immediately (the historical behaviour);
 * - supervised: swarm_spawn only records a proposed member; the operator approves start;
 * - manual_step: same proposal gate, and approval parks the member in waiting (no first turn).
 */
export const SWARM_AUTONOMY_MODES = ['autonomous', 'supervised', 'manual_step'] as const;
export type SwarmAutonomyMode = (typeof SWARM_AUTONOMY_MODES)[number];

export type SwarmMemberState =
  | 'spawning'
  | 'queued'
  | 'working'
  | 'waiting'
  | 'proposed'
  | 'stopped'
  | 'failed'
  | 'killed';

export type SwarmStatus = 'active' | 'paused' | 'needs_attention' | 'closed';

export type SwarmTurnOutcome = 'succeeded' | 'failed' | 'cancelled';

/**
 * How a worker left a Fork-Join barrier without posting a barrier-closing board message.
 * A posted result already wakes the owner through the board delta and needs no such notice.
 */
export type SwarmJoinCompletionOutcome = SwarmTurnOutcome | 'killed';

/** One silent/failed/cancelled/killed worker completion waiting to be shown to the group owner. */
export interface SwarmJoinCompletion {
  memberName: string;
  outcome: SwarmJoinCompletionOutcome;
  /** Sanitized and capped last progress summary or error available at settlement, if any. */
  detail: string | null;
  completedAt: string;
}

/**
 * Roster topology change recorded by the host with zero model calls. A member receives the
 * events that happened after its own cursor as a short tail on its next turn, so the fixed
 * protocol/charter prefix of the conversation is never rewritten (KV-cache friendly).
 */
export const SWARM_STRUCTURE_EVENT_KINDS = [
  'proposed',
  'approved',
  'spawned',
  'paused',
  'resumed',
  'retired',
  'rolled_over',
] as const;
export type SwarmStructureEventKind = (typeof SWARM_STRUCTURE_EVENT_KINDS)[number];

export interface SwarmStructureEvent {
  /** Monotonic across the swarm; a member's `structureSeenSeq` is its delivered cursor. */
  seq: number;
  kind: SwarmStructureEventKind;
  memberName: string;
  role: SwarmRole | null;
  adapterId: string | null;
  /** Optional short qualifier (already sanitized); line rendering keeps this bounded. */
  detail: string | null;
  createdAt: string;
}

/** Input accepted by `SwarmStore.recordStructureEvent()`; role/adapter default to the member's. */
export interface SwarmStructureEventInput {
  kind: SwarmStructureEventKind;
  memberName: string;
  role?: SwarmRole | null;
  adapterId?: string | null;
  detail?: string | null;
}

/**
 * One ACP session attempt of a persistent member slot. Versions are append-only: a rollover
 * appends the fresh session instead of overwriting the previous one, so the old transcript stays
 * addressable through the member's history.
 */
export interface SwarmSessionVersion {
  /** 1-based, strictly increasing within one member's history. */
  version: number;
  sessionId: string;
  /**
   * The agent-side ACP session id behind `sessionId` (a Mesh-managed id). Lets a cold resume
   * reattach the agent's own persisted context through `session/resume` / `session/load`.
   * Absent on rows written before it was recorded.
   */
  nativeSessionId?: string;
  /** HEAD commit of the member's worktree captured when this attempt ended, or null. */
  worktreeCommit: string | null;
  /** Why this attempt ended / why the next attempt started (operator supplied or "rollover"). */
  reason: string | null;
  createdAt: string;
}

export interface SwarmMemberRecord {
  name: string;
  memberId: string;
  role: SwarmRole;
  depth: SwarmDepth;
  spawnedBy: string | null;
  adapterId: string;
  model: string | null;
  reasoningEffort: string | null;
  permission: SwarmPermission;
  workspaceMode: SwarmWorkspaceMode;
  sessionId: string | null;
  worktreePath: string | null;
  branch: string | null;
  state: SwarmMemberState;
  deliveredSeq: number;
  ackedSeq: number;
  pendingWakeSeq: number;
  wakeCountedSeq: number;
  recentWakeAt: number[];
  lastTurnHadExternalEvidence: boolean;
  /** Completed turns executed on the member's current ACP session (resets on session rollover). */
  sessionTurnCount?: number;
  /** Compact one-line summary of the member's brief, used in shared `<swarm_charter>` division maps. */
  scopeSummary?: string | null;
  /**
   * Latest clean one-line progress summary derived from the member's last completed turn
   * (host-side extraction, zero model calls). Rendered into the read-only live board.
   */
  lastSummary?: string | null;
  /** Highest structure-event sequence this member already received in a turn delta. */
  structureSeenSeq?: number;
  /** Full assignment brief kept on a proposal until the operator approves (and it is posted). */
  brief?: string | null;
  /**
   * Join-barrier completion notices not yet consumed by `beginTurn`. They wake the owner even
   * when no board sequence advanced (a silent/failed/killed worker), independently of wake seq.
   */
  pendingJoinCompletions?: SwarmJoinCompletion[];
  /** The initial brief describes a role only. It does not schedule a turn. */
  standby?: boolean;
  /** Fork-Join barrier id carried by a proposal, registered on approval. */
  joinGroup?: string | null;
  /** Version of `sessionHistory` the member's top-level `sessionId` currently points at. */
  activeVersion?: number;
  /** Append-only ACP session attempts of this member slot, oldest first. */
  sessionHistory?: SwarmSessionVersion[];
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Board backlog or a join-barrier completion notice still needs this member's next turn. */
export function hasPendingSwarmWake(
  member: Pick<SwarmMemberRecord, 'pendingWakeSeq' | 'deliveredSeq' | 'pendingJoinCompletions'>,
): boolean {
  return member.pendingWakeSeq > member.deliveredSeq ||
    (member.pendingJoinCompletions?.length ?? 0) > 0;
}

export interface SwarmReview {
  taskSeq: number;
  owner: string;
  reviewer: string;
  action: 'assign' | 'submit' | 'changes' | 'pass';
  artifactRef?: string;
}

export interface SwarmBoardMessage {
  review?: SwarmReview;
  /** Audit only; a gate or routing limit refused this transition. */
  reviewUndelivered?: true;
  /** Notable wake skips/holds produced when routing this message (excludes `non_waking_kind`). */
  skippedWakes?: SwarmSkippedWake[];
  seq: number;
  id: string;
  epoch: number;
  sender: string | null;
  senderDepth: number | null;
  kind: SwarmPostKind;
  priority: SwarmPriority;
  mentions: string[];
  replyToSeq: number | null;
  body: string;
  createdAt: string;
}

export interface SwarmLoopPolicy {
  textOnlySoftWarnHops?: number;
  textOnlyHardPauseHops?: number;
  /** Hops one pair may take inside one hop window; `SWARM_PAIR_HARD_CAP_UNLIMITED` (0) = no cap. */
  pairHardCap?: number;
  maxReviewRoundsPerPair?: number;
}

export interface SwarmLoopEdge {
  pairKey: string;
  textOnlyStreak: number;
  /** Hops inside the current window (see `SWARM_PAIR_HOP_WINDOW_MS`), not a lifetime total. */
  totalHops: number;
  /** Start of the current hop window; absent on edges written before windows existed. */
  hopWindowStartedAt?: string;
  reviewRounds?: number;
  paused: boolean;
  pauseReason: string | null;
  updatedAt: string;
}

/**
 * Host-side Fork-Join barrier: holds routine completion wakes for `owner` while
 * other members in `pendingMembers` are still running, then wakes `owner` once
 * with all results in a single board delta (0 intermediate LLM tokens).
 */
export interface SwarmJoinGroup {
  id: string;
  owner: string;
  pendingMembers: string[];
  completedMembers: string[];
  heldWakeSeq: number;
  /**
   * Silent/failed/cancelled/killed completions recorded for this barrier, oldest first. Absent
   * only on records written before completion notices existed; fresh groups initialize to [].
   */
  unpostedCompletions?: SwarmJoinCompletion[];
  createdAt: string;
  updatedAt: string;
}

export type SwarmGoalActor = 'user' | 'coordinator';

export interface SwarmGoalRevision {
  revision: number;
  goal: string;
  reason: string;
  updatedAt: string;
  updatedBy: SwarmGoalActor;
}

export interface SwarmObjective {
  originalGoal: string | null;
  focus: string | null;
  /** Delivery summary, not a lifecycle transition. */
  result: string | null;
  revision: number;
  locked: boolean;
  updatedAt: string;
  updatedBy: SwarmGoalActor;
  /** Only changes to the effective goal, oldest first. Revision zero is originalGoal. */
  history: SwarmGoalRevision[];
}

export interface SwarmGoalUpdate {
  expectedRevision: number;
  goal?: string;
  focus?: string | null;
  result?: string | null;
  reason?: string;
  locked?: boolean;
  restoreRevision?: number;
}

export interface SwarmRecord {
  id: string;
  projectId: string;
  hostSessionId: string;
  /** Stable chat identity, independent of coordinator ACP attempts. */
  conversationId?: string;
  title: string | null;
  goal: string | null;
  objective: SwarmObjective;
  /** Optional shared contract pointers, boundaries, or team conventions injected on first turn. */
  charter?: string | null;
  status: SwarmStatus;
  attentionReason: string | null;
  permissionCeiling: SwarmPermission;
  allowedAdapters: string[];
  /** Operator autonomy gate; absent in state files written before autonomy modes existed. */
  autonomyMode?: SwarmAutonomyMode;
  loopPolicy?: SwarmLoopPolicy;
  epoch: number;
  epochWakeCount: number;
  epochWakeLimit: number;
  maxActiveWorkers: number;
  boardHeadSeq: number;
  /** Last structure-event sequence handed out (bounded ring in `structureEvents`). */
  structureSeq?: number;
  /** Bounded log of roster topology changes; older events are dropped past the cap. */
  structureEvents?: SwarmStructureEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface SwarmBudget {
  used: number;
  limit: number;
  remaining: number;
}

export interface SwarmSnapshot {
  swarm: SwarmRecord;
  members: SwarmMemberRecord[];
  edges: SwarmLoopEdge[];
  budget: SwarmBudget;
  joinGroups: SwarmJoinGroup[];
}

/** Roster projection returned by `SwarmStore.readRoster()`; no deep copy of the board involved. */
export interface SwarmRosterEntry {
  name: string;
  memberId: string;
  role: SwarmRole;
  depth: SwarmDepth;
  spawnedBy: string | null;
  adapterId: string;
  model: string | null;
  reasoningEffort: string | null;
  permission: SwarmPermission;
  workspaceMode: SwarmWorkspaceMode;
  sessionId: string | null;
  worktreePath: string | null;
  branch: string | null;
  state: SwarmMemberState;
  deliveredSeq: number;
  ackedSeq: number;
  pendingWakeSeq: number;
  sessionTurnCount?: number;
  scopeSummary?: string | null;
  brief?: string | null;
  joinGroup?: string | null;
  lastError: string | null;
  updatedAt: string;
}

/** Turn-relevant projection of a single member returned by `SwarmStore.readMemberState()`. */
export interface SwarmMemberStatus {
  name: string;
  state: SwarmMemberState;
  deliveredSeq: number;
  ackedSeq: number;
  pendingWakeSeq: number;
  sessionTurnCount?: number;
  scopeSummary?: string | null;
  lastError: string | null;
  updatedAt: string;
}

export interface SwarmBoardStats {
  headSeq: number;
  liveCount: number;
  archivedThroughSeq: number;
}

export interface SwarmCreateInput {
  id?: string;
  projectId: string;
  hostSessionId: string;
  conversationId?: string;
  coordinatorAdapterId: string;
  coordinatorModel?: string | null;
  coordinatorReasoningEffort?: string | null;
  title?: string | null;
  goal?: string | null;
  charter?: string | null;
  permissionCeiling?: SwarmPermission;
  allowedAdapters?: string[];
  maxActiveWorkers?: number;
  autonomyMode?: SwarmAutonomyMode;
  loopPolicy?: SwarmLoopPolicy;
}

export interface SwarmSpawnInput {
  caller: string;
  name: string;
  brief: string;
  standby?: boolean;
  adapterId: string;
  model?: string | null;
  reasoningEffort?: string | null;
  permission: SwarmPermission;
  workspaceMode?: SwarmWorkspaceMode;
  joinGroup?: string;
  idempotencyKey?: string;
}

export interface SwarmPostInput {
  reviewer?: string;
  reviewAction?: Exclude<SwarmReview['action'], 'assign'>;
  artifactRef?: string;
  /** Host gate suppression, never accepted from MCP. */
  reviewGateFailed?: boolean;
  caller: string | null;
  kind: SwarmPostKind;
  body: string;
  mentions?: string[];
  priority?: SwarmPriority;
  replyToSeq?: number | null;
  joinGroup?: string;
  idempotencyKey?: string;
}

export interface SwarmPlannedWake {
  memberName: string;
  delayMs: number;
  reason: 'brief' | 'user' | 'urgent' | 'mention' | 'breaker' | 'join';
  fromSeq: number;
  /**
   * The message must reach a working member before its turn ends: the host steers it into the
   * running turn (native steering) or interrupts and requeues with the backlog when unsupported.
   * Ordinary mentions/handoffs stay queued on the cursor until the turn settles.
   */
  penetrate?: true;
}

export interface SwarmSkippedWake {
  memberName: string;
  reason:
    | 'non_waking_kind'
    | 'killed'
    | 'edge_paused'
    | 'rate_limited'
    | 'epoch_budget'
    | 'pair_hard_cap'
    | 'text_only_hard_pause'
    | 'review_round_cap'
    | 'join_barrier'
    | 'proposed';
}

export interface SwarmBreaker {
  pairKey: string;
  reason: 'PAIR_HARD_CAP' | 'PING_PONG_TEXT_ONLY' | 'REVIEW_ROUND_CAP';
  escalatedTo: string;
}

export interface SwarmPostResult {
  message: SwarmBoardMessage;
  plannedWakes: SwarmPlannedWake[];
  skipped: SwarmSkippedWake[];
  breakers: SwarmBreaker[];
  warnings: string[];
  breakerMessages: SwarmBoardMessage[];
}

export interface SwarmSpawnResult {
  member: SwarmMemberRecord;
  briefMessage: SwarmBoardMessage;
  plannedWakes: SwarmPlannedWake[];
  skipped: SwarmSkippedWake[];
}

/**
 * Result of recording a proposal in supervised / manual_step mode. Nothing is posted, no session
 * is created and no wake is planned; the brief stays on the member until approval.
 */
export interface SwarmProposalResult {
  member: SwarmMemberRecord;
  /** Fork-Join barrier id carried by the proposal, registered only on approval. */
  joinGroup: string | null;
}

/** Operator edit of a still-unapproved proposal (the approve round extends this). */
export interface SwarmProposalUpdateInput {
  brief?: string;
  adapterId?: string;
  model?: string | null;
  reasoningEffort?: string | null;
  permission?: SwarmPermission;
  workspaceMode?: SwarmWorkspaceMode;
}

export interface SwarmApproveInput {
  /** Proposed member names; omitted approves every pending proposal. */
  names?: string[];
  /** start creates sessions and posts the briefs immediately; waiting parks the members. */
  mode: 'start' | 'waiting';
}

export interface SwarmApproveResult {
  approved: SwarmMemberRecord[];
  /** Briefs posted by this approval (only start posts; parked members keep their brief). */
  briefMessages: SwarmBoardMessage[];
  plannedWakes: SwarmPlannedWake[];
  skipped: SwarmSkippedWake[];
  joinGroupIds: string[];
}

export interface SwarmDiscardInput {
  /** Proposed (or parked) member names; omitted discards every pending proposal. */
  names?: string[];
  /** Optional operator feedback delivered to the proposer as a directive so it can re-plan. */
  feedback?: string | null;
}

export interface SwarmDiscardResult {
  discarded: SwarmMemberRecord[];
  /** Directive posted back to the proposer; null when no feedback was attached. */
  directiveMessage: SwarmBoardMessage | null;
  plannedWakes: SwarmPlannedWake[];
  skipped: SwarmSkippedWake[];
}

export interface SwarmBoardQuery {
  fromSeq?: number;
  toSeq?: number;
  limit?: number;
  sender?: string;
  mentionsMe?: string;
}

export interface SwarmTurnEnvelope {
  memberName: string;
  fromSeq: number;
  toSeq: number;
  messages: SwarmBoardMessage[];
  foldedCount: number;
  /** UTF-16 units omitted from this delivery, not an estimate of model tokens. */
  foldedBodyChars?: number;
  foldedSeqRange: [number, number] | null;
  /** Topology changes after this member's cursor; rendered as a short tail inside the delta. */
  structureEvents?: SwarmStructureEvent[];
  /** Structure sequence the envelope was built from (the cursor to record after delivery). */
  structureThroughSeq?: number;
  /**
   * Host-reported join-barrier completions consumed by this turn. Present even when the board
   * delta is empty, so an owner woken by a silent worker knows who finished and what was reported.
   */
  joinCompletions?: SwarmJoinCompletion[];
}

export interface SwarmTurnSettleInput {
  outcome: SwarmTurnOutcome;
  /**
   * Restore the claimed cursor only when host setup failed before ACP dispatch. Completion
   * notices consumed by that same `beginTurn` are restored alongside the board cursor.
   */
  undelivered?: {
    fromSeq: number;
    toSeq: number;
    joinCompletions?: SwarmJoinCompletion[];
  };
  hadExternalEvidence?: boolean;
  error?: string | null;
  /** Raw per-turn progress summary; the store sanitizes and caps it before persisting. */
  summary?: string | null;
}

export interface SwarmTurnSettleResult {
  member: SwarmMemberRecord;
  requeue: boolean;
  releasedWakes: SwarmPlannedWake[];
}

/** Input of `SwarmStore.appendSessionVersion()`; the version number is assigned by the store. */
export interface SwarmSessionVersionInput {
  sessionId: string;
  /** Agent-side ACP session id, recorded once and never overwritten. */
  nativeSessionId?: string | null;
  worktreeCommit?: string | null;
  reason?: string | null;
  /** Point the member's `activeVersion`/`sessionId` at this record after writing it. */
  activate?: boolean;
}

/**
 * Seal of the ACP attempt a host can no longer reach (crash/restart cold resume). The version row
 * stays in `sessionHistory`, the top-level `sessionId` is cleared and `activeVersion` keeps
 * pointing at the sealed row, so the next attempt appends a fresh version instead of reviving a
 * dead process.
 */
export interface SwarmSessionSealInput {
  /** HEAD commit of the member's worktree captured when the attempt was sealed, or null. */
  worktreeCommit?: string | null;
  /** Why the attempt ended (cold resume records `cold_resume`). */
  reason?: string | null;
}

const MEMBER_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const JOIN_GROUP_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/;
const COMMIT_ANCHOR_RE = /^[0-9a-f]{7,64}$/;

export function assertMemberName(name: string): void {
  if (!MEMBER_NAME_RE.test(name)) {
    throw new SwarmError(
      'INVALID_REQUEST',
      `Member name must match ${MEMBER_NAME_RE.source} (got "${name}").`,
    );
  }
}

/** Input gate: an unknown autonomy mode is rejected instead of silently becoming autonomous. */
export function assertAutonomyMode(value: unknown): SwarmAutonomyMode {
  if (value === 'autonomous' || value === 'supervised' || value === 'manual_step') return value;
  throw new SwarmError(
    'INVALID_REQUEST',
    'autonomyMode must be one of ' +
      SWARM_AUTONOMY_MODES.join(', ') +
      ' (got ' +
      JSON.stringify(value) +
      ').',
  );
}

/** State-file gate: snapshots written before autonomy modes existed load as autonomous. */
export function normalizeAutonomyMode(value: unknown): SwarmAutonomyMode {
  return value === 'supervised' || value === 'manual_step' ? value : 'autonomous';
}

/**
 * Concurrency ceiling gate: an explicit value must be a positive integer, while an absent one
 * (state files written before the hard guardrail, or a caller that omits it) keeps the historical
 * default instead of turning the cap off.
 */
export function normalizeMaxActiveWorkers(value: unknown): number {
  if (value === undefined) return SWARM_DEFAULT_MAX_ACTIVE_WORKERS;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new SwarmError(
      'INVALID_REQUEST',
      `maxActiveWorkers must be a positive integer (got ${JSON.stringify(value)}).`,
    );
  }
  return value;
}

export function assertJoinGroupId(id: string): string {
  const trimmed = id.trim();
  if (!JOIN_GROUP_RE.test(trimmed)) {
    throw new SwarmError(
      'INVALID_REQUEST',
      `join_group must match ${JOIN_GROUP_RE.source} (got "${id}").`,
    );
  }
  return trimmed;
}

/** Git commit anchors are lower-case hex (40 for SHA-1, 64 for SHA-256); null means "unknown". */
export function assertCommitAnchor(commit: string | null | undefined): string | null {
  if (commit === undefined || commit === null) return null;
  const trimmed = commit.trim().toLowerCase();
  if (!COMMIT_ANCHOR_RE.test(trimmed)) {
    throw new SwarmError(
      'INVALID_REQUEST',
      `Worktree commit anchor must be 7-64 lower-case hex characters (got "${commit}").`,
    );
  }
  return trimmed;
}

/** Rollover reasons are optional, human-readable and bounded; an empty string means "no reason". */
export function assertSessionReason(reason: string | null | undefined): string | null {
  if (reason === undefined || reason === null) return null;
  const trimmed = reason.trim();
  if (!trimmed) return null;
  if (trimmed.length > SWARM_SESSION_REASON_MAX_CHARS) {
    throw new SwarmError(
      'INVALID_REQUEST',
      `Session version reason exceeds ${SWARM_SESSION_REASON_MAX_CHARS} characters (got ${trimmed.length}).`,
    );
  }
  return trimmed;
}

export function assertPostBody(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) {
    throw new SwarmError('INVALID_REQUEST', 'Post body must not be empty.');
  }
  if (trimmed.length > SWARM_MAX_BODY_CHARS) {
    throw new SwarmError(
      'INVALID_REQUEST',
      `Post body exceeds ${SWARM_MAX_BODY_CHARS} characters (got ${trimmed.length}).`,
    );
  }
  return trimmed;
}

export function assertCharter(charter: string | null | undefined): string | null {
  if (charter === undefined || charter === null) return null;
  const trimmed = charter.trim();
  if (!trimmed) return null;
  if (trimmed.length > SWARM_MAX_CHARTER_CHARS) {
    throw new SwarmError(
      'INVALID_REQUEST',
      `Swarm charter exceeds ${SWARM_MAX_CHARTER_CHARS} characters (got ${trimmed.length}).`,
    );
  }
  return trimmed;
}

export function summarizeBriefScope(brief: string): string {
  const firstLine = brief
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .find((line) => line.length > 0);
  if (!firstLine) return '';
  if (firstLine.length <= SWARM_SCOPE_SUMMARY_MAX_CHARS) return firstLine;
  return `${firstLine.slice(0, SWARM_SCOPE_SUMMARY_MAX_CHARS - 1)}…`;
}

/**
 * Normalizes host-extracted text (turn summary, structure detail) for prompt/board rendering:
 * control characters become spaces, whitespace collapses, and the result is capped. Sanitizing
 * here (not in the prompt builder) keeps every persisted summary already clean.
 */
export function sanitizeSwarmText(
  raw: string | null | undefined,
  maxChars: number = SWARM_LAST_SUMMARY_MAX_CHARS,
): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = raw
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  const limit = Math.max(1, Math.floor(maxChars));
  if (cleaned.length <= limit) return cleaned;
  return `${cleaned.slice(0, limit - 1)}…`;
}

/** Sanitizes one turn's progress summary to `SWARM_LAST_SUMMARY_MAX_CHARS` characters. */
export function sanitizeMemberSummary(raw: string | null | undefined): string | null {
  return sanitizeSwarmText(raw, SWARM_LAST_SUMMARY_MAX_CHARS);
}

export function canonicalPairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function computeEpochWakeLimit(activeWorkers: number): number {
  const raw = 24 + 6 * Math.max(0, activeWorkers);
  return Math.min(SWARM_EPOCH_WAKE_LIMIT_MAX, Math.max(SWARM_EPOCH_WAKE_LIMIT_MIN, raw));
}

export function permissionRank(permission: SwarmPermission): number {
  return permission === 'workspace_full' ? 1 : 0;
}
