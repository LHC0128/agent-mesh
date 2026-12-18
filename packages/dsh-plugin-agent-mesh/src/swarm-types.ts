import type {
  AcpPermissionPolicy,
  AcpPrewarmedSession,
  AcpTurnEvent,
  McpServer,
} from '@agent-mesh/acp-core';
import type {
  SwarmApproveResult,
  SwarmAutonomyMode,
  SwarmBoardMessage,
  SwarmDiscardResult,
  SwarmJoinGroup,
  SwarmLoopEdge,
  SwarmLoopPolicy,
  SwarmMemberRecord,
  SwarmPermission,
  SwarmPlannedWake,
  SwarmPostKind,
  SwarmPostResult,
  SwarmPriority,
  SwarmRecord,
  SwarmSessionVersion,
  SwarmSnapshot,
  SwarmStatus,
  SwarmStore,
  SwarmWorkspaceMode,
} from '@agent-mesh/swarm';
import type { ManagedWorktree } from '@agent-mesh/worktree-manager';

import type { MeshSessionView } from './service-contracts.js';
import type { SwarmInboxView } from './swarm-inbox.js';
import type { MemberTable } from './swarm-member-phase.js';
import type { SwarmMetrics } from './swarm-metrics.js';
import type { WorktreeGateReport } from './worktree-gate.js';

/** Shared state/event/request contracts and tuning constants of the swarm layer. */

export const SWARM_MCP_SERVER_NAME = 'agent-mesh-swarm';
export const SWARM_TOOL_TITLE_RE = /\bswarm_(status|post|read_board|spawn|update_goal|retire|restart)\b/i;
/** Host-native wait tools (e.g. DSH `wait_agent`) that cannot see Agent Mesh board wakes. */
export const HOST_WAIT_TOOL_RE = /\bwait(?:[_ ]+for)?[_ ]+agents?\b/i;
/**
 * Host-native subagent spawn/launch tools (e.g. DSH `spawn_agent`, `invoke_subagent`,
 * `Subagent`). Used to distinguish legitimate local subagent waits from mistakenly
 * calling `wait_agent` on Agent Mesh swarm members.
 */
export const HOST_SUBAGENT_SPAWN_RE =
  /\b(?:(?:spawn|launch|start|create|invoke|run|fork|delegate)[_ ]+(?:sub[_ -]?agents?|agents?)|sub[_ -]?agents?)\b/i;
export const BOARD_VIEW_LIMIT = 50;
export const WARM_WORKTREE_LABEL = 'swarm-prewarm';
/** Safety net for `idle()`; it throws when it expires instead of silently returning. */
export const IDLE_TIMEOUT_MS = 60_000;

/** Objective fields delivered on a member's last successful turn; later revisions send only changes. */
export interface SwarmObjectiveDelivery {
  goal: string | null;
  focus: string | null;
  result: string | null;
  locked: boolean;
}

export interface SwarmSlotPreference {
  adapterId: string;
  name?: string;
  model?: string | null;
  reasoningEffort?: string | null;
  permission?: SwarmPermission;
  workspaceMode?: SwarmWorkspaceMode;
}

export interface SwarmStartInput {
  /** DSH chat that saved the opening prompt before starting this swarm. */
  conversationId?: string;
  /** Mesh session id of the existing entry conversation that becomes the coordinator. */
  coordinatorSessionId?: string;
  /** Optional adapter id used to auto-spawn a fresh coordinator session when coordinatorSessionId is omitted. */
  coordinatorAdapterId?: string;
  /** Project root used when auto-spawning the coordinator session. */
  cwd?: string;
  coordinatorModelId?: string;
  coordinatorReasoningEffort?: string;
  coordinatorModeId?: string;
  coordinatorPermissionPolicy?: AcpPermissionPolicy;
  goal: string;
  /** Optional prior conversation handoff delivered on the coordinator's first swarm turn. */
  coordinatorHandoff?: string;
  /** Operator autonomy gate; omitted keeps the historical autonomous behaviour. */
  autonomyMode?: SwarmAutonomyMode;
  /** Optional shared contract pointers, boundaries, or conventions injected into every member's first turn. */
  charter?: string;
  title?: string;
  allowedAdapters?: string[];
  /** Optional user-configured @Agent preferences (model, reasoning effort, permission, workspace). */
  slots?: SwarmSlotPreference[];
  permissionCeiling?: SwarmPermission;
  maxActiveWorkers?: number;
  /** Optional host-side deterministic commands run in a worker's worktree before waking downstream on review_request/result. */
  verifyCommands?: string[];
  /** Per-command timeout for `verifyCommands` (default 120000ms). */
  verifyTimeoutMs?: number;
  /** Optional per-swarm overrides for anti-loop and review round caps. */
  loopPolicy?: SwarmLoopPolicy;
}

export interface SwarmHostPostInput {
  body: string;
  /** Only the main conversation composer mirrors its prompt into the bound transcript. */
  fromConversation?: boolean;
  kind?: SwarmPostKind;
  mentions?: string[];
  priority?: SwarmPriority;
  replyToSeq?: number | null;
  idempotencyKey?: string;
  slots?: SwarmSlotPreference[];
}

export interface SwarmHostSpawnInput {
  adapterId: string;
  brief: string;
  name?: string;
  model?: string | null;
  reasoningEffort?: string | null;
  permission?: SwarmPermission;
  workspaceMode?: SwarmWorkspaceMode;
  /**
   * Parent the new member is spawned by (defaults to the coordinator). The node card's
   * "+ 子节点" action prefills it so the graph keeps its auto-layered parent → child edges.
   */
  spawnedBy?: string;
  idempotencyKey?: string;
}

/** Operator approval request for pending proposals. */
export interface SwarmApproveProposalsInput {
  names?: string[];
  mode: 'start' | 'waiting';
}

/** Approval outcome: the kernel result plus the post-approval member states. */
export interface SwarmApproveProposalsResult extends SwarmApproveResult {
  mode: 'start' | 'waiting';
  members: SwarmMemberRecord[];
  failed: Array<{ name: string; error: string }>;
}

export interface SwarmDiscardProposalsInput {
  names?: string[];
  feedback?: string | null;
}

export interface SwarmDiscardProposalsResult extends SwarmDiscardResult {
  discardedNames: string[];
}

export interface SwarmPendingRestore {
  swarmId: string;
  memberName: string;
  sessionId: string;
  adapterId: string;
  kind: 'model' | 'reasoning_effort' | 'config_option';
  configId?: string;
  previousValue: string | null;
  appliedValue: string;
  createdAt: string;
}

export interface SwarmRestoreFailure {
  restore: SwarmPendingRestore;
  error: string;
}

export interface SwarmShutdownResult {
  swarmId: string;
  closedSessions: string[];
  keptWorktrees: string[];
  restored: SwarmPendingRestore[];
  restoreFailures: SwarmRestoreFailure[];
  storeClosed: boolean;
  /** The runtime has been released but its store is explicitly resumable. */
  hibernated?: true;
}

export interface SwarmRolloverOptions {
  /** Optional structured handoff summary carried into the fresh session's first turn. */
  handoff?: string;
  /** Optional directive posted to wake the member immediately after rollover. */
  resumePrompt?: string;
  /** Why the rollover happened; recorded on the new session version (default "rollover"). */
  reason?: string;
}

export interface SwarmRolloverResult {
  swarmId: string;
  member: SwarmMemberRecord;
  previousSessionId: string | null;
  sessionId: string;
  worktreePath: string | null;
  branch: string | null;
}

/** Metadata list returned by `GET /swarms/:id/members/:name/versions`. */
export interface SwarmMemberVersionsView {
  swarmId: string;
  memberName: string;
  activeVersion: number;
  currentSessionId: string | null;
  versions: SwarmSessionVersion[];
}

/**
 * Read-only transcript of one session version. `source` distinguishes the durable rollover
 * archive (sidecar JSON) from a still-queryable live/archived ACP session.
 */
export interface SwarmMemberVersionTranscript extends SwarmSessionVersion {
  swarmId: string;
  memberName: string;
  activeVersion: number;
  active: boolean;
  source: 'archive' | 'live';
  events: AcpTurnEvent[];
}

export interface SwarmRetireResult {
  swarmId: string;
  retired: string[];
  closedSessions: string[];
  keptWorktrees: string[];
}

/**
 * Last deterministic WorktreeGate run of one member, kept in the *runtime* only (never on the
 * persisted member record): a state file must not be able to fake a passed gate. The node card
 * shows its green badge only when `passed` and the member's worktree still holds unmerged work.
 */
export interface SwarmMemberGate {
  /** Board post kind the gate verified (review_request / result). */
  kind: SwarmPostKind;
  passed: boolean;
  durationMs: number;
  failedCommand: string | null;
  /** Files the gate saw as modified/untracked in the member's worktree. */
  changedFiles: number;
  /** Uncommitted files or commits after the worktree base: the work still needs a diff/merge. */
  unmerged: boolean;
  at: string;
}

/** Outcome of the single-member pause/resume control plane. */
export interface SwarmPauseResult {
  swarmId: string;
  member: SwarmMemberRecord;
  /** True when a running ACP turn was cancelled before the member was stopped. */
  cancelledTurn: boolean;
  /** resume only: a wake was scheduled because an undelivered message is still pending. */
  wakeScheduled: boolean;
  /**
   * Cold resume only: the ACP session the explicit operator resume started (a resumed node that
   * came back from an interrupted state file owns no session until this action connects it).
   */
  sessionId?: string;
  worktreePath?: string | null;
  branch?: string | null;
}

export interface SwarmDetailView {
  /** Live observation only; never replay or persist these transient phases. */
  memberPhases?: Record<string, MeshSessionView['phase'] | 'parked' | 'unbound' | 'missing' | 'starting'>;
  swarm: SwarmRecord;
  members: SwarmMemberRecord[];
  edges: SwarmLoopEdge[];
  joinGroups: SwarmJoinGroup[];
  budget: SwarmSnapshot['budget'];
  board: SwarmBoardMessage[];
  pendingRestores: SwarmPendingRestore[];
  coordinatorSessionId: string;
  conversationId?: string;
  filePath: string;
  /** Worktree health captured by explicit cold resume, keyed by member name. */
  worktreeHealth?: Record<string, SwarmWorktreeHealth>;
  /** Present only on a runtime mounted by explicit cold resume from an interrupted state file. */
  coldResume?: SwarmColdResumeView;
  /**
   * Members whose last WorktreeGate passed while their worktree still has unmerged work, keyed by
   * member name. Runtime state only; absent for swarms without `verifyCommands`.
   */
  gates?: Record<string, SwarmMemberGate>;
}

/** Health of one member's on-disk worktree at cold-resume time. */
export type SwarmWorktreeHealthState = 'ok' | 'missing' | 'invalid';

export interface SwarmWorktreeHealth {
  state: SwarmWorktreeHealthState;
  /** Operator-facing diagnostic; null only for `ok`. */
  message: string | null;
}

/** Zero-ACP mount of an interrupted swarm: what was normalized, never which model ran. */
export interface SwarmColdResumeView {
  /** ISO timestamp of the explicit operator resume. */
  resumedAt: string;
  /** Old ACP session attempts moved into `sessionHistory` (none reopened). */
  archivedSessions: number;
}

/** Result of lazily starting one recovered member's ACP session (explicit operator action). */
export interface SwarmColdMemberResumeResult {
  swarmId: string;
  member: SwarmMemberRecord;
  sessionId: string;
  worktreePath: string | null;
  branch: string | null;
  /** Retired-worker restart only: true when the previous agent-side session was reattached. */
  reattached?: boolean;
}

/**
 * Read-only projection of a swarm state file that no live runtime owns and that was never closed
 * (a crashed/restarted host). Display-only: Agent Mesh never resumes it automatically, it only
 * lets a human inspect what the previous process left behind.
 */
export interface RecoveredSwarmView {
  swarmId: string;
  projectId: string;
  title: string | null;
  goal: string | null;
  /** On-disk status when the process stopped (active / paused / needs_attention). */
  status: SwarmStatus;
  displayStatus: 'interrupted';
  boardHeadSeq: number;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
  filePath: string;
}

export interface RecoveredSwarmBoardOptions {
  fromSeq?: number;
  limit?: number;
}

/** Human-readable board post that woke a swarm turn (no system wrappers). */
export interface SwarmTurnTriggerPost {
  seq: number;
  sender: string;
  kind: SwarmPostKind;
  body: string;
}

export type SwarmEvent =
  | {
      type: 'swarm_started';
      swarmId: string;
      conversationId?: string;
      memberPhases?: SwarmDetailView['memberPhases'];
      swarm: SwarmRecord;
      /** Appended so a client can render the roster without refetching the swarm. */
      members: SwarmMemberRecord[];
      budget: SwarmSnapshot['budget'];
      coordinatorSessionId: string;
      /** Cold resume only: worktree diagnostics and the zero-ACP mount marker. */
      worktreeHealth?: Record<string, SwarmWorktreeHealth>;
      coldResume?: SwarmColdResumeView;
      timestamp: string;
    }
  | {
      type: 'swarm_board_posted';
      swarmId: string;
      message: SwarmBoardMessage;
      plannedWakes: SwarmPlannedWake[];
      skipped: SwarmPostResult['skipped'];
      breakers: SwarmPostResult['breakers'];
      warnings: string[];
      /** Appended: breaker posts this message produced, and the board head after them. */
      breakerMessages: SwarmBoardMessage[];
      boardHeadSeq: number;
      timestamp: string;
    }
  | { type: 'swarm_member_state'; swarmId: string; member: SwarmMemberRecord; timestamp: string }
  | {
      type: 'swarm_turn';
      swarmId: string;
      memberName: string;
      phase: 'started' | 'settled' | 'failed';
      fromSeq?: number;
      toSeq?: number;
      outcome?: string;
      hadExternalEvidence?: boolean;
      error?: string;
      /** Appended: the managed session the turn ran on, when the member has one. */
      sessionId?: string | null;
      /** Board posts in [fromSeq, toSeq] that woke this turn, for timeline context dividers. */
      triggerPosts?: SwarmTurnTriggerPost[];
      timestamp: string;
    }
  | {
      type: 'swarm_budget';
      swarmId: string;
      status: SwarmStatus;
      attentionReason: string | null;
      budget: SwarmSnapshot['budget'];
      timestamp: string;
    }
  | { type: 'swarm_restores'; swarmId: string; pendingRestores: SwarmPendingRestore[]; timestamp: string }
  | {
      type: 'swarm_gate';
      swarmId: string;
      memberName: string;
      kind: SwarmPostKind;
      passed: boolean;
      durationMs: number;
      failedCommand: string | null;
      /** Present when the command list itself was rejected (shell syntax / empty / bad quotes). */
      error?: string;
      timestamp: string;
    }
  | { type: 'swarm_autonomy'; swarmId: string; swarm: SwarmRecord; timestamp: string }
  /** Loop edges changed by an operator release or a runtime loop-policy change. */
  | {
      type: 'swarm_edges';
      swarmId: string;
      swarm: SwarmRecord;
      edges: SwarmLoopEdge[];
      timestamp: string;
    }
  | { type: 'swarm_goal'; swarmId: string; swarm: SwarmRecord; timestamp: string }
  | {
      type: 'swarm_member_rollover';
      swarmId: string;
      member: SwarmMemberRecord;
      previousSessionId: string | null;
      sessionId: string;
      timestamp: string;
    }
  | { type: 'swarm_warning'; swarmId: string; message: string; timestamp: string }
  | { type: 'swarm_shutdown'; swarmId: string; result: SwarmShutdownResult; timestamp: string }
  | {
      /** Coalesced attention-inbox projection; carries the same shape as `GET /api/inbox`. */
      type: 'swarm_inbox';
      inbox: SwarmInboxView;
      timestamp: string;
    };

export interface TokenRecord {
  initialTools?: 'readonly-coordinator' | 'readonly-worker' | 'none';
  swarmId: string | null;
  memberName: string | null;
  sessionId: string | null;
}

/**
 * One prewarmed worker slot: a worktree plus an agent process that already finished
 * `spawn` → `initialize` → `session/new` against this slot's unbound swarm token.
 */
export interface SwarmWarmSlot {
  adapterId: string;
  workspaceMode: SwarmWorkspaceMode;
  /** Resolves once the slot is warm, failed or abandoned. Never rejects. */
  ready: Promise<void>;
  token: string | null;
  worktree: ManagedWorktree | null;
  /** The exact MCP entry the process was warmed with; acquire must match it byte for byte. */
  mcpServers: McpServer[] | null;
  entry: AcpPrewarmedSession | null;
  /** True while a spawning member has reserved this slot (prevents concurrent warm-slot contention). */
  reserved: boolean;
  /** True once a member took the slot; the entry and worktree belong to that member then. */
  claimed: boolean;
  failed: boolean;
}

export interface SwarmGateIntentCache {
  reviewKey: string;
  rawKind: string;
  rawBody: string;
  rawMentions: string[];
  effectiveBody: string;
  effectiveMentions: string[];
  report: WorktreeGateReport;
  blockerSeq: number | null;
}

export interface TrackedSlotPreference extends SwarmSlotPreference {
  normalizedName?: string;
  claimed?: boolean;
}

export interface SwarmRuntime {
  id: string;
  metrics: SwarmMetrics;
  conversationId?: string;
  filePath: string;
  store: SwarmStore;
  projectRoot: string;
  coordinatorSessionId: string;
  verifyCommands: string[];
  verifyTimeoutMs: number;
  gateIntents: Map<string, SwarmGateIntentCache>;
  /** Rendered overlay diagnostics already surfaced, so unchanged warnings are not repeated. */
  promptOverlayDiagnostics?: Set<string>;
  /**
   * Project-relative path of the read-only live board, injected as a pointer on a member's first
   * turn only. `null` when the swarm id cannot be mapped inside the project root.
   */
  boardRelativePath: string | null;
  /** Coalescing timer of the live-board writer; `undefined`/`null` means nothing is pending. */
  boardTimer?: NodeJS.Timeout | null;
  /** Serialized live-board write chain: every refresh runs after the previous one finished. */
  boardWriteChain?: Promise<void>;
  /** Last live-board diagnostic already emitted, so a permanently broken path warns once. */
  boardLastWarning?: string | null;
  protocolSentSessions: Set<string>;
  slotPreferences: TrackedSlotPreference[];
  /**
   * Every member's host-side runtime state (phase, wake timer, bound session, cold-resume flags,
   * prompt cursors, host tool tracking). The only place that answers "what is this member doing".
   */
  members: MemberTable;
  warmSlots: Map<string, SwarmWarmSlot>;
  turns: Set<Promise<void>>;
  /** Last deterministic gate per member (runtime only, never persisted). */
  gates: Map<string, SwarmMemberGate>;
  restores: SwarmPendingRestore[];
  lastBudgetKey: string;
  closing: boolean;
  shutdownPromise?: Promise<SwarmShutdownResult>;
  /** Retained across failed teardown attempts so retries close only remaining sessions. */
  releasedSessions?: string[];
  /** Set only by explicit cold resume: this runtime was mounted from an interrupted state file. */
  coldResumedAt?: string;
  /** Old session attempts archived by that cold resume (displayed on the detail view). */
  coldResumeArchivedSessions?: number;
  coldAbort: AbortController;
}

export interface SwarmServiceOptions {
  swarmDir?: string;
  now?: () => Date;
  /** Diagnostics: every MCP request the gateway or the swarm MCP server handled. */
  onMcpLog?: (entry: SwarmMcpLogRecord) => void;
}

export interface SwarmMcpLogRecord {
  source: 'gateway';
  httpMethod: string;
  path: string;
  member: string | null;
  rpcMethods: string[];
  status: number;
  [key: string]: unknown;
}
