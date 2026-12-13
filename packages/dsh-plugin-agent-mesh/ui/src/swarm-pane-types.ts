/**
 * Prop shapes of the right-pane swarm subviews. The pane owns state and actions; each tab
 * component is a pure render function of the props below, so a future slice can land in one
 * small module without re-reading the whole pane.
 */
import type { AmCaps, AmMemberHistoryView, AmPlanEntry } from './ui-models.js';
import type { AmChatMessage } from './ui-composer-types.js';
import type { AdapterDetailView, SwarmDetailView, SwarmMemberRecord, SwarmRecord } from './contracts.js';
import type { MeshStore } from './ui-types.js';

/** Working-tree diff preview state shared by the graph, members and activity tabs. */
export interface SwarmDiffState {
  member: string;
  text: string;
}

/**
 * Batch proposal controls shared by the graph and members tabs. The pane owns the feedback
 * state and the HTTP actions; tabs stay pure render functions (no new hooks).
 */
export interface SwarmProposalActions {
  autonomyMode: string;
  setAutonomyMode: (mode: string) => void;
  pending: string;
  feedback: string;
  setFeedback: (next: string) => void;
  proposedMembers: SwarmMemberRecord[];
  parkedMembers: SwarmMemberRecord[];
  approve: (names: string[] | undefined, mode: 'start' | 'waiting') => void;
  discard: (names: string[] | undefined) => void;
  startParked: (name: string) => void;
}

export interface SwarmGraphTabProps {
  swarm: SwarmRecord;
  detail: SwarmDetailView;
  proposals: SwarmProposalActions;
  orderedMembers: SwarmMemberRecord[];
  inspectedMember: SwarmMemberRecord | null;
  /** True when this runtime was mounted by explicit cold resume. */
  coldResumeEnabled: boolean;
  /** Explicit operator continue on one parked recovered node (starts that member only). */
  onResumeCold: (memberName: string) => void;
  goalExpanded: boolean;
  setGoalExpanded: (next: boolean | ((prev: boolean) => boolean)) => void;
  diffState: SwarmDiffState;
  setDiffState: (next: SwarmDiffState) => void;
  inspectMember: (memberName: string, nextTab?: string) => void;
}

export interface SwarmBoardTabProps {
  detail: SwarmDetailView;
  orderedMembers: SwarmMemberRecord[];
  memberByName: Map<string, SwarmMemberRecord>;
  boardFilter: string;
  setBoardFilter: (next: string) => void;
  boardMember: string | null;
  setBoardMember: (next: string | null) => void;
  boardQuery: string;
  setBoardQuery: (next: string) => void;
  postText: string;
  setPostText: (next: string) => void;
  postTarget: string;
  setPostTarget: (next: string) => void;
  pending: string;
  sendPost: (targetOverride?: string) => void;
}

export interface SwarmMemberCardProps {
  s: MeshStore;
  swarmId: string;
  member: SwarmMemberRecord;
  detail: SwarmDetailView;
  compact: boolean;
  selected: boolean;
  pending: string;
  /** True when this runtime was mounted by explicit cold resume. */
  coldResumeEnabled: boolean;
  /** Explicit operator continue on this parked recovered node. */
  onResumeCold: (memberName: string) => void;
  /** Session version the operator is currently viewing (active or a pinned historical one). */
  selectedVersion: number;
  run: (label: string, action: () => Promise<void>) => Promise<void>;
  onInspect: (memberName: string, nextTab?: string) => void;
  onOpenBoard: (memberName: string) => void;
  onOpenDiff: (member: SwarmMemberRecord) => void;
  onSelectVersion: (memberName: string, version: number) => void;
}

export interface SwarmMembersTabProps {
  s: MeshStore;
  swarm: SwarmRecord;
  detail: SwarmDetailView;
  proposals: SwarmProposalActions;
  orderedMembers: SwarmMemberRecord[];
  inspectedMember: SwarmMemberRecord | null;
  coldResumeEnabled: boolean;
  onResumeCold: (memberName: string) => void;
  tab: string;
  pending: string;
  selectVersion: (memberName: string, version: number) => void;
  run: (label: string, action: () => Promise<void>) => Promise<void>;
  inspectMember: (memberName: string, nextTab?: string) => void;
  openMemberBoard: (memberName: string) => void;
  openMemberDiff: (member: SwarmMemberRecord) => void;
  addOpen: boolean;
  setAddOpen: (next: boolean | ((prev: boolean) => boolean)) => void;
  setNewAdapterId: (next: string) => void;
  newName: string;
  setNewName: (next: string) => void;
  newModel: string;
  setNewModel: (next: string) => void;
  newEffort: string;
  setNewEffort: (next: string) => void;
  newPerm: string;
  setNewPerm: (next: string) => void;
  newWs: string;
  setNewWs: (next: string) => void;
  newBrief: string;
  setNewBrief: (next: string) => void;
  readyAdapters: AdapterDetailView[];
  effectiveAddAdapterId: string;
  addCaps: AmCaps;
  spawnNewMember: () => void;
  diffState: SwarmDiffState;
  setDiffState: (next: SwarmDiffState) => void;
}

export interface SwarmActivityTabProps {
  orderedMembers: SwarmMemberRecord[];
  inspectedMember: SwarmMemberRecord | null;
  inspectedFeed: AmChatMessage[];
  inspectedPlan: AmPlanEntry[];
  postText: string;
  setPostText: (next: string) => void;
  pending: string;
  selectedVersion: number;
  /** Non-null while a historical version is pinned: the tab renders it read-only. */
  versionView: AmMemberHistoryView | null;
  versionFeed: AmChatMessage[];
  onSelectVersion: (memberName: string, version: number) => void;
  sendPost: (targetOverride?: string) => void;
  inspectMember: (memberName: string, nextTab?: string) => void;
  openMemberDiff: (member: SwarmMemberRecord) => void;
  diffState: SwarmDiffState;
}
