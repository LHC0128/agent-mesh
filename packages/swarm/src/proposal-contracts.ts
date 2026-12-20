import type {
  SwarmBoardMessage,
  SwarmMemberRecord,
  SwarmPermission,
  SwarmPlannedWake,
  SwarmSkippedWake,
  SwarmWorkspaceMode,
} from './contracts.js';

/** Contracts of the operator approval plane: propose, edit, approve and discard. */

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
