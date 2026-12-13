/**
 * Auto-derived contract layer.
 *
 * Every backend DTO the panel consumes is re-exported from the backend source that owns it, so
 * the panel build fails when a backend shape changes instead of silently drifting. This file is
 * type-only: it has no runtime import, and esbuild erases it from the bundle.
 */
export type {
  AcpPermissionPolicy,
  AcpTurnEvent,
  AcpUsageSnapshot,
  ManagedAcpSession,
  ManagedAcpSessionStatus,
} from '@agent-mesh/acp-core';
export type { ManagedWorktree } from '@agent-mesh/worktree-manager';
export type { AdapterDetailView } from '../../src/adapter-catalog.js';
export type { PendingPermissionView, PermissionResolution } from '../../src/approval-queue.js';
export type {
  AdapterCapabilitySnapshot,
  AgentMeshSettings,
  SessionBindingMessage,
  SessionBindingRecord,
  SessionBindingSummary,
} from '../../src/config-store.js';
export type { MeshSessionView } from '../../src/service-contracts.js';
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
  SwarmStatus,
  SwarmWorkspaceMode,
} from '@agent-mesh/swarm';
