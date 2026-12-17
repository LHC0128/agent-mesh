/**
 * UI view models: adapter/settings payloads, session + turn shapes, swarm views/events and
 * the API payloads the panel renders.
 * Backend DTOs are re-exported from ./contracts.js, never copied.
 */
import type { AcpPermissionPolicy, AcpTurnEvent, AcpUsageSnapshot, AdapterDetailView, AgentMeshSettings, MeshSessionView, PendingPermissionView, PermissionResolution, RecoveredSwarmView, SessionBindingSummary, SwarmAutonomyMode, SwarmBoardMessage, SwarmBudget, SwarmDetailView, SwarmEvent, SwarmInboxView, SwarmMemberRecord, SwarmPendingRestore, SwarmPostKind, SwarmRecord, SwarmSessionVersion, SwarmStatus } from './contracts.js';
import type { AmCost, AmDict, AmSwarmPermission, AmWorkspaceMode } from './ui-types.js';


/* ------------------------------------------------------------------ */
/* Settings / adapter overrides                                       */
/* ------------------------------------------------------------------ */

export interface AgentMeshAdapterOverride {
  enabled?: boolean;
  title?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  defaultModelId?: string;
  defaultReasoningEffort?: string;
  defaultModeId?: string;
  permissionPolicy?: AcpPermissionPolicy;
  workspaceMode?: AmWorkspaceMode;
  visibleModelIds?: string[];
  defaultConfigOptions?: Record<string, string>;
  defaultContextLimit?: number;
}


export interface AmConfigUpdateResponse {
  settings: AgentMeshSettings;
  adapters: AdapterDetailView[];
}


/* ------------------------------------------------------------------ */
/* ACP capability shapes (modes / models / config options)            */
/* ------------------------------------------------------------------ */

export interface AmSessionMode {
  id: string;
  name?: string;
  description?: string;
  [key: string]: unknown;
}


export interface AmSessionModeState {
  currentModeId?: string;
  availableModes?: AmSessionMode[];
  [key: string]: unknown;
}


export interface AmModelInfo {
  modelId: string;
  name?: string;
  description?: string;
  [key: string]: unknown;
}


export interface AmModelState {
  currentModelId?: string;
  availableModels?: AmModelInfo[];
  [key: string]: unknown;
}


/** One ACP config option; grouped lists nest their leaves in `options`. */
export interface AmConfigOptionEntry {
  id?: string;
  value?: string;
  name?: string;
  description?: string;
  group?: string;
  category?: string;
  currentValue?: string;
  options?: AmConfigOptionEntry[];
  [key: string]: unknown;
}


/** Flattened option row the panel renders in selects and popovers. */
export interface AmCapOption {
  id: string;
  label: string;
  description?: string;
  group?: string;
}


export interface AmModelCaps {
  source: 'config' | 'models';
  configId?: string;
  currentId: string;
  options: AmCapOption[];
}


export interface AmEffortCaps {
  configId?: string;
  label: string;
  currentId: string;
  options: AmCapOption[];
}


export interface AmModeCaps {
  currentId: string;
  options: AmCapOption[];
}


/** A select-type ACP config option with no dedicated control (context window, speed, ...). */
export interface AmExtraConfigOption {
  id: string;
  category?: string;
  label: string;
  description?: string;
  currentId: string;
  options: AmCapOption[];
}


export interface AmCaps {
  models: AmModelCaps | null;
  efforts: AmEffortCaps | null;
  modes: AmModeCaps | null;
  /** The agent's own approval setting, when it is a config option rather than a mode (category `_permission`). */
  approval?: AmEffortCaps | null;
  extras?: AmExtraConfigOption[];
}


export interface AmAgentInfo {
  name?: string;
  title?: string;
  version?: string;
  [key: string]: unknown;
}


/** Context-window usage reported by ACP; the backend snapshot is the single source. */
export type AmUsageSnapshot = AcpUsageSnapshot;


export interface AmPlanEntry {
  content: string;
  status?: string;
  priority?: string;
  [key: string]: unknown;
}


export interface AmAvailableCommand {
  name: string;
  description?: string;
  input?: { hint?: string; [key: string]: unknown } | null;
  [key: string]: unknown;
}


/** One normalized ACP turn event; the backend union is the single source. */
export type AmTurnEvent = AcpTurnEvent;


export interface AmPermissionOption {
  optionId: string;
  name?: string;
  kind?: string;
  [key: string]: unknown;
}


/** Approval decision posted back to the backend; the backend union is the single source. */
export type AmPermissionResolution = PermissionResolution;


export interface RecoveredSwarmBoard {
  swarmId: string;
  messages: SwarmBoardMessage[];
}


/** Merged swarm event; the backend union is the single source. */
export type AmSwarmEvent = SwarmEvent;


export interface AmSwarmSlotPreference {
  adapterId: string;
  name?: string;
  model?: string | null;
  reasoningEffort?: string | null;
  permission?: AmSwarmPermission;
  workspaceMode?: string;
}


export interface AmSwarmStartInput {
  conversationId?: string;
  coordinatorSessionId?: string;
  coordinatorAdapterId?: string;
  cwd?: string;
  coordinatorModelId?: string;
  coordinatorReasoningEffort?: string;
  coordinatorModeId?: string;
  coordinatorPermissionPolicy?: AcpPermissionPolicy;
  goal: string;
  coordinatorHandoff?: string;
  autonomyMode?: SwarmAutonomyMode;
  charter?: string;
  title?: string;
  allowedAdapters?: string[];
  slots?: AmSwarmSlotPreference[];
  permissionCeiling?: AmSwarmPermission;
  maxActiveWorkers?: number;
  verifyCommands?: string[];
  verifyTimeoutMs?: number;
  loopPolicy?: AmDict;
  [key: string]: unknown;
}


/* ------------------------------------------------------------------ */
/* API payloads                                                       */
/* ------------------------------------------------------------------ */

export interface AmStateSnapshot {
  startup?: import('./contracts.js').StartupSnapshot;
  adapters?: AdapterDetailView[];
  settings?: AgentMeshSettings;
  sessions?: MeshSessionView[];
  pendingApprovals?: PendingPermissionView[];
  /** Metadata only: transcripts are fetched per page load, never carried by the snapshot. */
  bindings?: Record<string, SessionBindingSummary>;
  swarms?: SwarmDetailView[];
  recovered?: RecoveredSwarmView[];
  /** Derived attention-inbox projection; also carried by every `swarm_inbox` SSE event. */
  inbox?: SwarmInboxView;
  [key: string]: unknown;
}


export interface AmSwarmsResponse {
  swarms: SwarmDetailView[];
  recovered?: RecoveredSwarmView[];
  [key: string]: unknown;
}

/** `GET /swarms/:id/members/:name/versions`: metadata of a member slot's session attempts. */
export interface AmMemberVersionsResponse {
  swarmId: string;
  memberName: string;
  activeVersion: number;
  currentSessionId: string | null;
  versions: SwarmSessionVersion[];
}


/** `GET .../versions/:version`: read-only transcript plus the version's commit anchor. */
export interface AmMemberVersionTranscript extends SwarmSessionVersion {
  swarmId: string;
  memberName: string;
  activeVersion: number;
  active: boolean;
  source: 'archive' | 'live';
  events: AmTurnEvent[];
}


/** View model handed to the activity tab while a historical version is selected. */
export interface AmMemberHistoryView {
  version: number;
  sessionId: string;
  worktreeCommit: string | null;
  reason: string | null;
  createdAt: string;
  loading: boolean;
  error: string;
  events: AmTurnEvent[];
}


export interface AmAskTurn {
  text?: string;
  usage?: AmTokenTotals | null;
  [key: string]: unknown;
}


export interface AmAskResponse {
  /** Set when the turn fails after the streamed response has already started. */
  error?: string;
  sessionId?: string;
  adapterId?: string;
  reused?: boolean;
  cwd?: string;
  workspaceMode?: AmWorkspaceMode;
  turn?: AmAskTurn;
  [key: string]: unknown;
}


export interface AmProbeReport {
  id?: string;
  adapterId?: string;
  ok?: boolean;
  durationMs?: number;
  modes?: AmSessionModeState | null;
  models?: AmModelState | null;
  configOptions?: AmConfigOptionEntry[] | null;
  availableCommands?: AmAvailableCommand[];
  error?: { code?: number | string; message: string } | string;
  [key: string]: unknown;
}


export interface AmMergeResult {
  ok?: boolean;
  targetBranch?: string;
  conflictedFiles?: string[];
  message?: string;
  [key: string]: unknown;
}


export interface AmSessionDiff {
  branch?: string;
  diffText?: string;
  [key: string]: unknown;
}


export interface AmProjectFile {
  path: string;
  name?: string;
  [key: string]: unknown;
}


export interface AmProjectFileList {
  files?: AmProjectFile[];
  [key: string]: unknown;
}


export interface AmSkillSyncOptions {
  scope?: 'global' | 'project';
  projectDir?: string;
  targets?: string[];
  dryRun?: boolean;
  prune?: boolean;
  includeOptional?: boolean;
  [key: string]: unknown;
}


export interface AmSkillSyncEntry {
  name?: string;
  source?: string;
  target?: string;
  status?: string;
  /** Per-CLI link state reported by the scan (linked / native / redundant / conflict / dangling / missing). */
  state?: string;
  reason?: string;
  linkPath?: string;
  optional?: boolean;
  [key: string]: unknown;
}


/** One discovered skill in a scan report. */
export interface AmDiscoveredSkill {
  name: string;
  sourcePath?: string;
  realPath?: string;
  /** Set when the frontmatter `name` field differs from the directory name (Qoder hides these). */
  declaredName?: string;
  /** False when SKILL.md has no frontmatter description (Codex hides these). */
  hasDescription?: boolean;
  [key: string]: unknown;
}


/** Source-side frontmatter problem that makes a skill invisible to at least one probed CLI. */
export interface AmSkillCompatIssue {
  name: string;
  code?: 'missing-description' | 'name-mismatch';
  detail?: string;
  [key: string]: unknown;
}


/** One target CLI directory in a scan report. */
export interface AmSkillSyncTargetReport {
  target: {
    id: string;
    label: string;
    targetDir: string;
    /** The CLI reads the shared source itself, so links would duplicate it. */
    native?: boolean;
    [key: string]: unknown;
  };
  exists?: boolean;
  entries?: AmSkillSyncEntry[];
  counts: {
    linked: number;
    missing: number;
    conflict: number;
    dangling?: number;
    native?: number;
    redundant?: number;
    [key: string]: unknown;
  };
  warnings?: string[];
  [key: string]: unknown;
}


/** `GET /skills/status` payload: the scan the settings section renders. */
export interface AmSkillSyncInspectionReport {
  scope?: string;
  sourceDir?: string;
  sourceExists?: boolean;
  skills: AmDiscoveredSkill[];
  warnings?: string[];
  issues?: AmSkillCompatIssue[];
  targets: AmSkillSyncTargetReport[];
  [key: string]: unknown;
}


/** One filesystem action a sync run performed (or would perform on a dry run). */
export interface AmSkillSyncAction {
  action?: string;
  targetId?: string;
  skillName?: string;
  linkPath?: string;
  sourcePath?: string;
  reason?: string;
  [key: string]: unknown;
}


/** `POST /skills/sync` payload: dry-run plan plus the post-run inspection. */
export interface AmSkillSyncResult {
  dryRun?: boolean;
  sourceDir?: string;
  skills?: AmDiscoveredSkill[];
  warnings?: string[];
  issues?: AmSkillCompatIssue[];
  actions?: AmSkillSyncAction[];
  inspectionAfter?: AmSkillSyncInspectionReport | null;
  [key: string]: unknown;
}


export interface AmPromptCapabilities {
  image?: boolean;
  audio?: boolean;
  embeddedContext?: boolean;
  [key: string]: unknown;
}


/** ACP agent capabilities as surfaced by initialize; only the fields the panel reads. */
export interface AmAgentCapabilities {
  loadSession?: boolean;
  promptCapabilities?: AmPromptCapabilities;
  mcpCapabilities?: AmDict;
  sessionCapabilities?: AmDict;
  [key: string]: unknown;
}


export type AmPromptContent =
  | { type: 'text'; text: string }
  | { type: 'image'; data?: string; mimeType?: string; uri?: string }
  | { type: 'resource_link'; uri?: string; name?: string; mimeType?: string; size?: number }
  | {
      type: 'resource';
      resource: { uri?: string; mimeType?: string; text?: string; blob?: string };
    };


export interface AmTokenTotals {
  totalTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  [key: string]: unknown;
}


export interface AmPairStats {
  turns: number;
  sentChars: number;
  recvChars: number;
  lastMs: number;
}
