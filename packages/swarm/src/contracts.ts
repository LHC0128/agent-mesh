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
export const SWARM_MAX_MENTIONS = 32;
export const SWARM_DEFAULT_MAX_ACTIVE_WORKERS = 6;
export const SWARM_DELTA_MAX_POSTS = 20;
export const SWARM_DELTA_MAX_CHARS = 16_000;
export const SWARM_DELTA_KEEP_RECENT_POSTS = 5;
export const SWARM_PEER_WAKE_DEBOUNCE_MS = 350;
export const SWARM_TEXT_ONLY_SOFT_WARN_HOPS = 7;
export const SWARM_TEXT_ONLY_HARD_PAUSE_HOPS = 9;
export const SWARM_DEFAULT_PAIR_HARD_CAP = 28;
export const SWARM_RATE_LIMIT_WINDOW_MS = 60_000;
export const SWARM_RATE_LIMIT_MAX_WAKES = 12;
export const SWARM_EPOCH_WAKE_LIMIT_MIN = 30;
export const SWARM_EPOCH_WAKE_LIMIT_MAX = 100;
export const SWARM_BUDGET_REFILL_DEFAULT = 20;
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

export interface SwarmLoopEdge {
  pairKey: string;
  textOnlyStreak: number;
  totalHops: number;
  paused: boolean;
  pauseReason: string | null;
  updatedAt: string;
}

export interface SwarmRecord {
  id: string;
  projectId: string;
  hostSessionId: string;
  title: string | null;
  goal: string | null;
  status: SwarmStatus;
  attentionReason: string | null;
  permissionCeiling: SwarmPermission;
  allowedAdapters: string[];
  epoch: number;
  epochWakeCount: number;
  epochWakeLimit: number;
  maxActiveWorkers: number;
  boardHeadSeq: number;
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
  permissionCeiling?: SwarmPermission;
  allowedAdapters?: string[];
  maxActiveWorkers?: number;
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
  idempotencyKey?: string;
}

export interface SwarmPostInput {
  caller: string | null;
  kind: SwarmPostKind;
  body: string;
  mentions?: string[];
  priority?: SwarmPriority;
  replyToSeq?: number | null;
  idempotencyKey?: string;
}

export interface SwarmPlannedWake {
  memberName: string;
  delayMs: number;
  reason: 'brief' | 'user' | 'urgent' | 'mention' | 'breaker';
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
    | 'text_only_hard_pause';
}

export interface SwarmBreaker {
  pairKey: string;
  reason: 'PAIR_HARD_CAP' | 'PING_PONG_TEXT_ONLY';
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
}

export interface SwarmTurnSettleInput {
  outcome: SwarmTurnOutcome;
  hadExternalEvidence?: boolean;
  error?: string | null;
}

export interface SwarmTurnSettleResult {
  member: SwarmMemberRecord;
  requeue: boolean;
}

const MEMBER_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function assertMemberName(name: string): void {
  if (!MEMBER_NAME_RE.test(name)) {
    throw new SwarmError(
      'INVALID_REQUEST',
      `Member name must match ${MEMBER_NAME_RE.source} (got "${name}").`,
    );
  }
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
