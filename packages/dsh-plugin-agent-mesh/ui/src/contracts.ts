/**
 * Auto-derived contract layer.
 *
 * Every backend DTO the panel consumes is re-exported from the backend source that owns it, so
 * the panel build fails when a backend shape changes instead of silently drifting. This file is
 * type-only: it has no runtime import, and esbuild erases it from the bundle.
 */
export type {
  AcpBackgroundProcess,
  AcpCursorCapabilities,
  AcpPermissionPolicy,
  AcpSessionCursor,
  AcpTurnEvent,
  AcpUsageSnapshot,
  ManagedAcpSession,
  ManagedAcpSessionStatus,
} from '@agent-mesh/acp-core';
export type {
  AdapterQuotaBucket,
  AdapterQuotaCredits,
  AdapterQuotaGroup,
  AdapterQuotaSnapshot,
  AdapterQuotaStatus,
  AdapterQuotaSupport,
} from '@agent-mesh/adapters';
export type { ManagedWorktree } from '@agent-mesh/worktree-manager';
export type { HandoffBundle, HandoffMessage } from '../../src/handoff.js';
export type { AdapterDetailView } from '../../src/adapter-catalog.js';
export type { PendingPermissionView, PermissionResolution } from '../../src/approval-queue.js';
export type {
  AdapterCapabilitySnapshot,
  AdapterFeatureFlags,
  AgentMeshSettings,
  SessionBindingMessage,
  SessionBindingRecord,
  SessionBindingSummary,
} from '../../src/config-store.js';
export type { MeshSessionView, StartupSnapshot } from '../../src/service-contracts.js';
export type SwarmMetricsView = ReturnType<import('../../src/swarm-service.js').SwarmService['metrics']>;
export type {
  SwarmInboxAction,
  SwarmInboxCounts,
  SwarmInboxItem,
  SwarmInboxKind,
  SwarmInboxView,
} from '../../src/swarm-inbox.js';
export type {
  RecoveredSwarmView,
  SwarmColdResumeView,
  SwarmDetailView,
  SwarmEvent,
  SwarmMemberGate,
  SwarmPauseResult,
  SwarmPendingRestore,
  SwarmSlotPreference,
  SwarmStartInput,
  SwarmWorktreeHealth,
  SwarmWorktreeHealthState,
} from '../../src/swarm-types.js';
export type {
  SwarmAutonomyMode,
  SwarmBoardMessage,
  SwarmBudget,
  SwarmGoalUpdate,
  SwarmJoinGroup,
  SwarmLoopEdge,
  SwarmMemberRecord,
  SwarmMemberState,
  SwarmPermission,
  SwarmPostKind,
  SwarmPriority,
  SwarmProposalUpdateInput,
  SwarmRecord,
  SwarmSessionVersion,
  SwarmSkippedWake,
  SwarmStatus,
  SwarmWorkspaceMode,
} from '@agent-mesh/swarm';
