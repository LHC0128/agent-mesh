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
/** Upper bound of structure-change lines appended to one `<swarm_board_delta>` tail. */
export const SWARM_BOARD_DELTA_MAX_STRUCTURE_EVENTS = 8;
/** On-disk state file format written by `SwarmStore` (board messages live in a separate JSONL log). */
export const SWARM_STATE_FILE_VERSION = 2;
/** Record version of a single line in the append-only board log. */
export const SWARM_BOARD_LOG_VERSION = 2;
/** Upper bound of board messages kept in memory and in the live board log. */
export const SWARM_BOARD_MAX_LIVE_MESSAGES = 1000;
/** Oldest messages moved to the archive file in one pass once the live board is over the cap. */
export const SWARM_BOARD_ARCHIVE_CHUNK = 256;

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

export type SwarmMemberState =
  | 'spawning'
  | 'queued'
  | 'working'
  | 'waiting'
  | 'stopped'
  | 'failed'
  | 'killed';

export type SwarmStatus = 'active' | 'paused' | 'needs_attention' | 'closed';

export type SwarmTurnOutcome = 'succeeded' | 'failed' | 'cancelled';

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
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SwarmBoardMessage {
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
  pairHardCap?: number;
  maxReviewRoundsPerPair?: number;
}

export interface SwarmLoopEdge {
  pairKey: string;
  textOnlyStreak: number;
  totalHops: number;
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
  createdAt: string;
  updatedAt: string;
}

export interface SwarmRecord {
  id: string;
  projectId: string;
  hostSessionId: string;
  title: string | null;
  goal: string | null;
  /** Optional shared contract pointers, boundaries, or team conventions injected on first turn. */
  charter?: string | null;
  status: SwarmStatus;
  attentionReason: string | null;
  permissionCeiling: SwarmPermission;
  allowedAdapters: string[];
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
  coordinatorAdapterId: string;
  coordinatorModel?: string | null;
  coordinatorReasoningEffort?: string | null;
  title?: string | null;
  goal?: string | null;
  charter?: string | null;
  permissionCeiling?: SwarmPermission;
  allowedAdapters?: string[];
  maxActiveWorkers?: number;
  loopPolicy?: SwarmLoopPolicy;
}

export interface SwarmSpawnInput {
  caller: string;
  name: string;
  brief: string;
  adapterId: string;
  model?: string | null;
  reasoningEffort?: string | null;
  permission: SwarmPermission;
  workspaceMode?: SwarmWorkspaceMode;
  joinGroup?: string;
  idempotencyKey?: string;
}

export interface SwarmPostInput {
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
    | 'join_barrier';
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
  foldedSeqRange: [number, number] | null;
  /** Topology changes after this member's cursor; rendered as a short tail inside the delta. */
  structureEvents?: SwarmStructureEvent[];
  /** Structure sequence the envelope was built from (the cursor to record after delivery). */
  structureThroughSeq?: number;
}

export interface SwarmTurnSettleInput {
  outcome: SwarmTurnOutcome;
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

const MEMBER_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const JOIN_GROUP_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/;

export function assertMemberName(name: string): void {
  if (!MEMBER_NAME_RE.test(name)) {
    throw new SwarmError(
      'INVALID_REQUEST',
      `Member name must match ${MEMBER_NAME_RE.source} (got "${name}").`,
    );
  }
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
