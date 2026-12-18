/**
 * Prop shapes of the right-pane swarm subviews. The pane owns state and actions; each tab
 * component is a pure render function of the props below, so a future slice can land in one
 * small module without re-reading the whole pane.
 */
import type { AmCaps, AmMemberHistoryView, AmPlanEntry } from './ui-models.js';
import type { AmChatMessage } from './ui-composer-types.js';
import type {
  AdapterDetailView,
  SwarmBoardMessage,
  SwarmDetailView,
  SwarmMemberGate,
  SwarmMemberRecord,
  SwarmProposalUpdateInput,
  SwarmRecord,
} from './contracts.js';
import type { MeshStore } from './ui-types.js';

/** Working-tree diff preview & conservative precheck/merge state shared across workbench views. */
export interface SwarmDiffState {
  member: string;
  sessionId?: string;
  text: string;
  precheckOk?: boolean;
  precheckVerdict?: string;
  merged?: boolean;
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
  /** Adapters the operator may pick inside a ghost card's inline editor. */
  proposalAdapters: AdapterDetailView[];
  approve: (names: string[] | undefined, mode: 'start' | 'waiting') => void;
  discard: (names: string[] | undefined) => void;
  startParked: (name: string) => void;
  /** PATCH one ghost card; the workbench owns refresh + error surfacing. */
  updateProposal: (name: string, patch: SwarmProposalUpdateInput) => void;
  /** DELETE exactly one ghost card (proposed-only). */
  deleteProposal: (name: string) => void;
}

/**
 * In-place direct manipulation of one active node (#5). Every handler is optional so a tab can
 * still render for a read-only context (and so tests can render one view in isolation); the pane
 * always passes the real actions.
 */
export interface SwarmMemberNodeActions {
  /** Pause: cancel the running ACP turn, then park the member as stopped. */
  onPause?: (memberName: string) => void;
  /** Resume: back to waiting and push the suspended backlog once. */
  onResume?: (memberName: string) => void;
  /** "+ 子节点": prefill the inline child composer with this member as the parent. */
  onAddChild?: (memberName: string) => void;
  /** Green-gate shortcut: worktree diff + a conservative (dry-run) merge precheck. */
  onDiffMerge?: (member: SwarmMemberRecord) => void;
  /** Roll over the member to a fresh ACP session while keeping its slot and worktree. */
  onRollover?: (memberName: string) => void;
  /** Retire the member (and its helpers), preserving its worktree on disk. */
  onRetire?: (memberName: string) => void;
}

/** Inline quick-add child drawer state kept on the work graph so + 子节点 never leaves the tree. */
export interface SwarmQuickAddProps {
  open: boolean;
  parent: string;
  adapterId: string;
  name: string;
  model: string;
  effort: string;
  permission: string;
  workspaceMode: string;
  brief: string;
  readyAdapters: AdapterDetailView[];
  caps: AmCaps;
  pending: string;
  setAdapterId: (next: string) => void;
  setName: (next: string) => void;
  setModel: (next: string) => void;
  setEffort: (next: string) => void;
  setPermission: (next: string) => void;
  setWorkspaceMode: (next: string) => void;
  setBrief: (next: string) => void;
  onSubmit: () => void;
  onClose: () => void;
}

export interface SwarmGraphTabProps extends SwarmMemberNodeActions {
  swarm: SwarmRecord;
  detail: SwarmDetailView;
  proposals: SwarmProposalActions;
  orderedMembers: SwarmMemberRecord[];
  inspectedMember: SwarmMemberRecord | null;
  /** True when this runtime was mounted by explicit cold resume (enables the parked-node 继续). */
  coldResumeEnabled?: boolean;
  /** Proposal card currently expanded for inline editing right below/beside the graph. */
  editingProposalName?: string | null;
  onEditProposal?: (memberName: string | null) => void;
  /** Inline quick-add child drawer bound to "+ 子节点" right on the graph. */
  quickAdd?: SwarmQuickAddProps;
  /** Execute a real merge only after the operator confirms a passed dry-run precheck. */
  onConfirmMerge?: (memberName: string, sessionId: string) => void;
  goalExpanded: boolean;
  setGoalExpanded: (next: boolean | ((prev: boolean) => boolean)) => void;
  diffState: SwarmDiffState;
  setDiffState: (next: SwarmDiffState) => void;
  inspectMember: (memberName: string, nextTab?: string) => void;
  /** Live store for member signals; absent renders the cards without live activity. */
  s?: MeshStore;
  pending?: string;
  run?: (label: string, action: () => Promise<void>) => Promise<void>;
  selectedVersionOf?: (memberName: string) => number;
  onOpenBoard?: (memberName: string) => void;
  onOpenDiff?: (member: SwarmMemberRecord) => void;
  onSelectVersion?: (memberName: string, version: number) => void;
  replaySeq?: number | null;
  onExitReplay?: () => void;
  idleFoldExpanded?: boolean;
  onToggleIdleFold?: () => void;
  killedFoldExpanded?: boolean;
  onToggleKilledFold?: () => void;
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
  boardKind?: string;
  setBoardKind?: (next: string) => void;
  postText: string;
  setPostText: (next: string) => void;
  postTarget: string;
  setPostTarget: (next: string) => void;
  pending: string;
  sendPost: (targetOverride?: string) => void;
  replaySeq?: number | null;
  setReplaySeq?: (next: number | null) => void;
  allBoardPosts?: SwarmBoardMessage[];
}

export interface SwarmMemberCardProps extends SwarmMemberNodeActions {
  s: MeshStore | null;
  swarmId: string;
  member: SwarmMemberRecord;
  detail: SwarmDetailView;
  compact: boolean;
  selected: boolean;
  pending: string;
  /** True when this runtime was mounted by explicit cold resume (enables the parked-node 继续). */
  coldResumeEnabled?: boolean;
  /** Session version the operator is currently viewing (active or a pinned historical one). */
  selectedVersion: number;
  /** Optional explicit gate evidence; defaults to `detail.gates[member.name]` from the backend. */
  gate?: SwarmMemberGate | null;
  run: (label: string, action: () => Promise<void>) => Promise<void>;
  onInspect: (memberName: string, nextTab?: string) => void;
  onOpenBoard: (memberName: string) => void;
  onOpenDiff: (member: SwarmMemberRecord) => void;
  onSelectVersion: (memberName: string, version: number) => void;
}

export interface SwarmMembersTabProps extends SwarmMemberNodeActions {
  s: MeshStore;
  swarm: SwarmRecord;
  detail: SwarmDetailView;
  proposals: SwarmProposalActions;
  orderedMembers: SwarmMemberRecord[];
  inspectedMember: SwarmMemberRecord | null;
  coldResumeEnabled?: boolean;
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
  /** Parent node of the member being dispatched ("+ 子节点" prefills it). */
  newParent?: string;
  setNewParent?: (next: string) => void;
  readyAdapters: AdapterDetailView[];
  effectiveAddAdapterId: string;
  addCaps: AmCaps;
  spawnNewMember: () => void;
  diffState: SwarmDiffState;
  setDiffState: (next: SwarmDiffState) => void;
}

export interface SwarmActivityTabProps {
  replaySeq?: number | null;
  /** Live swarm id and board: the tab pages the member's journal and merges posts addressed to it. */
  swarmId: string | null;
  board: SwarmBoardMessage[];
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
