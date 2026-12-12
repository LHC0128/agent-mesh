/**
 * Ambient contracts for the Agent Mesh panel client.
 *
 * This file is a global script on purpose: the panel is emitted as a single file with
 * `module: none`, so every type here is visible inside `client.ts` without imports.
 * Shapes mirror the host contract in `packages/dsh-plugin-agent-mesh/src` and
 * `packages/swarm/src/contracts.ts`; they may be a little wider (optional fields) but
 * never `any` — uncertain payloads stay `unknown` and are narrowed at the call site.
 */

/* ------------------------------------------------------------------ */
/* Small shared utility types                                          */
/* ------------------------------------------------------------------ */

type AmNode = unknown;

interface AmDict {
  [key: string]: unknown;
}

type AmWorkspaceMode = 'inherit' | 'worktree';

type AcpPermissionPolicy = 'auto_allow' | 'read_only' | 'deny_all' | 'ask_user';

type AmSwarmPermission = 'read_only' | 'workspace_full';

interface AmCost {
  amount: number;
  currency: string;
}

/* ------------------------------------------------------------------ */
/* Minimal React surface used by the panel                             */
/* ------------------------------------------------------------------ */

interface AmEventTargetLike extends EventTarget {
  value: string;
  checked: boolean;
  files: FileList | null;
  style: CSSStyleDeclaration;
  dataset: DOMStringMap;
  textContent: string | null;
  nodeType: number;
  closest(selectors: string): Element | null;
  focus(): void;
  blur(): void;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
}

interface AmDomEvent {
  target: AmEventTargetLike;
  currentTarget: AmEventTargetLike;
  key: string;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  nativeEvent?: { isComposing?: boolean };
  dataTransfer?: DataTransfer | null;
  clipboardData?: DataTransfer | null;
  preventDefault(): void;
  stopPropagation(): void;
}

type AmEventHandler = (event: AmDomEvent) => void;

/** Props accepted by every built-in element in the panel's hand-rolled renderer. */
interface AmElementProps {
  key?: string | number;
  ref?: unknown;
  className?: string;
  style?: Record<string, string | number | null | undefined>;
  title?: string;
  id?: string;
  role?: string;
  type?: string;
  value?: string | number;
  checked?: boolean;
  multiple?: boolean;
  disabled?: boolean;
  placeholder?: string;
  href?: string;
  target?: string;
  rel?: string;
  src?: string;
  alt?: string;
  width?: number | string;
  height?: number | string;
  viewBox?: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeLinecap?: string;
  strokeLinejoin?: string;
  cx?: number | string;
  cy?: number | string;
  r?: number | string;
  d?: string;
  colSpan?: number;
  rows?: number;
  contentEditable?: boolean | string;
  suppressContentEditableWarning?: boolean;
  focusable?: string | boolean;
  children?: AmNode;
  onClick?: AmEventHandler;
  onChange?: AmEventHandler;
  onInput?: AmEventHandler;
  onKeyDown?: AmEventHandler;
  onKeyUp?: AmEventHandler;
  onKeyPress?: AmEventHandler;
  onBlur?: AmEventHandler;
  onFocus?: AmEventHandler;
  onSubmit?: AmEventHandler;
  onScroll?: AmEventHandler;
  onMouseDown?: AmEventHandler;
  onMouseUp?: AmEventHandler;
  onMouseEnter?: AmEventHandler;
  onMouseLeave?: AmEventHandler;
  onDragOver?: AmEventHandler;
  onDragLeave?: AmEventHandler;
  onDrop?: AmEventHandler;
  onPaste?: AmEventHandler;
  onWheel?: AmEventHandler;
  onCompositionStart?: AmEventHandler;
  onCompositionEnd?: AmEventHandler;
  [key: string]: unknown;
}

interface AmCreateElement {
  (type: string, props?: AmElementProps | null, ...children: AmNode[]): AmNode;
  <P>(type: (props: P) => AmNode, props?: P & AmElementProps, ...children: AmNode[]): AmNode;
  (type: unknown, props?: AmElementProps | null, ...children: AmNode[]): AmNode;
}

interface AmRef<T> {
  current: T;
}

interface ReactModule {
  createElement: AmCreateElement;
  Fragment: unknown;
  memo: <P>(fn: (props: P) => AmNode) => (props: P) => AmNode;
  useState<T>(initial: T): [T, (next: T | ((prev: T) => T)) => void];
  useState<T>(initial: () => T): [T, (next: T | ((prev: T) => T)) => void];
  useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  useRef<T>(initial: T): AmRef<T>;
  useRef<T>(initial: T | null): AmRef<T | null>;
  useMemo<T>(factory: () => T, deps: readonly unknown[]): T;
  useCallback<T extends (...args: never[]) => unknown>(callback: T, deps: readonly unknown[]): T;
  useContext<T>(context: T): unknown;
}

type AmMemoComponent = <P>(fn: (props: P) => AmNode) => (props: P) => AmNode;

/* ------------------------------------------------------------------ */
/* Host services (DSH web host, injected via the plugin context)       */
/* ------------------------------------------------------------------ */

interface AmSessionListRow {
  cwd?: string;
  title?: string;
  archived?: boolean;
  archivedAt?: string;
  [key: string]: unknown;
}

interface AmSessionsSnapshot {
  phase?: string;
  current?: string;
  byId?: Record<string, AmSessionListRow>;
  [key: string]: unknown;
}

interface AmSessionReference {
  binding: {
    session: {
      rename?: (title: string) => void | Promise<void>;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

interface AmSessionBindingRef {
  session?: {
    rename?: (title: string) => void | Promise<void>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

interface AmSessionsService {
  list?: { getSnapshot?: () => AmSessionsSnapshot | undefined };
  handleSessionStatus?: (sessionId: string, running: boolean) => void;
  openSession?: (sessionId: string) => void;
  select?: (sessionId: string) => void;
  create?: (options?: { cwd?: string; workspaceId?: string }) => Promise<unknown>;
  using?: (
    sessionId: string,
    options: { source?: string },
    callback: (reference: AmSessionReference) => unknown,
  ) => Promise<unknown>;
  binding?: (sessionId: string) => AmSessionBindingRef | undefined;
  [key: string]: unknown;
}

interface AmWorkspaceItem {
  workspaceId?: string;
  path?: string;
  sessionIds?: string[];
  [key: string]: unknown;
}

interface AmWorkspacesSnapshot {
  items?: AmWorkspaceItem[];
  archivedSessionIds?: string[];
  [key: string]: unknown;
}

interface AmWorkspacesService {
  list?: { getSnapshot?: () => AmWorkspacesSnapshot | undefined };
  [key: string]: unknown;
}

interface AmUiWorkspaceService {
  openSession?: (sessionId: string) => void;
  [key: string]: unknown;
}

interface AmLayoutService {
  selectPanel?: (panel: unknown) => void;
  [key: string]: unknown;
}

interface AmSidebarRightService {
  openTab?: (tabId: string, options?: { params?: Record<string, string> }) => void;
  openTabIn?: (
    sessionId: string,
    tabId: string,
    options?: { params?: Record<string, string> },
  ) => void;
  [key: string]: unknown;
}

interface AmSidebarRightTabRegistration {
  id: string;
  kind?: string;
  patterns?: string[];
  priority?: string;
  canOpen?: () => boolean;
  title?: () => string;
  [key: string]: unknown;
}

interface AmSidebarRightTabsService {
  register?: (tab: AmSidebarRightTabRegistration) => unknown;
  [key: string]: unknown;
}

interface AmSidebarTabProps {
  scope?: { sessionId?: string | null; [key: string]: unknown } | null;
  sessionId?: string | null;
  [key: string]: unknown;
}

interface AmBetterSidebarTabRegistration {
  id: string;
  title?: () => string;
  description?: () => string;
  icon?: (size?: number) => unknown;
  order?: number;
  single?: boolean;
  component?: (props?: AmSidebarTabProps) => unknown;
  [key: string]: unknown;
}

interface AmBetterSidebarService {
  openTab?: (
    tab: { type: string; id: string; title: string },
    target?: { sessionId: string },
  ) => void;
  registerTab?: (tab: AmBetterSidebarTabRegistration) => unknown;
  [key: string]: unknown;
}

interface AmSlotOwner {
  sessionId?: string;
  [key: string]: unknown;
}

interface AmSlotDescriptor {
  name?: string;
  id?: string;
  order?: number;
  key?: string;
  locale?: string;
  label?: () => string;
  select?: (owner: AmSlotOwner | null | undefined) => unknown;
  inject?: (owner?: unknown) => unknown;
  [key: string]: unknown;
}

interface AmSlotRegistry {
  register: (descriptor: AmSlotDescriptor, component: unknown) => (() => void) | null | undefined;
  inject: (slot: string, callback: () => unknown) => unknown;
  [key: string]: unknown;
}

/** Host plugin context handed to a panel bundle's `apply()`. */
interface AmHostContext {
  get?: {
    (id: 'sessions'): AmSessionsService | undefined;
    (id: 'workspaces'): AmWorkspacesService | undefined;
    (id: 'uiWorkspace'): AmUiWorkspaceService | undefined;
    (id: 'layout'): AmLayoutService | undefined;
    (id: 'sidebarRight'): AmSidebarRightService | undefined;
    (id: 'sidebarRightTabs'): AmSidebarRightTabsService | undefined;
    (id: 'betterSidebar'): AmBetterSidebarService | undefined;
    (id: string): unknown;
  };
  sessions?: AmSessionsService;
  workspaces?: AmWorkspacesService;
  uiWorkspace?: AmUiWorkspaceService;
  layout?: AmLayoutService;
  slots: AmSlotRegistry;
  locale: AmLocaleService;
  effect: (fn: () => unknown, label?: string) => unknown;
  inject?: (deps: string[], callback: (scope: AmDecorateContext) => void) => unknown;
  [key: string]: unknown;
}

/** One list store on the host (subscribe + snapshot); only the parts the panel touches. */
interface AmHostListStore {
  subscribe?: (listener: () => void) => (() => void) | void;
  [key: string]: unknown;
}

interface AmLocaleService {
  bind: (namespace: string) => (key: string) => string;
  register: (namespace: string, dictionaries: { zh: Record<string, string>; en: Record<string, string> }) => unknown;
  [key: string]: unknown;
}

/** The module object a panel bundle registers with the host loader. */
interface AmPluginExports {
  inject?: string[];
  apply?: (ctx: AmHostContext) => void;
  __testables?: Record<string, unknown>;
  [key: string]: unknown;
}

interface AmDecorateContext {
  get?: {
    (id: 'sessions'): AmSessionsService | undefined;
    (id: 'workspaces'): AmWorkspacesService | undefined;
    (id: 'uiWorkspace'): AmUiWorkspaceService | undefined;
    (id: 'layout'): AmLayoutService | undefined;
    (id: 'sidebarRightTabs'): AmSidebarRightTabsService | undefined;
    (id: 'betterSidebar'): AmBetterSidebarService | undefined;
    (id: string): unknown;
  };
  sessions?: AmSessionsService;
  workspaces?: AmWorkspacesService;
  uiWorkspace?: AmUiWorkspaceService;
  layout?: AmLayoutService;
  slots?: AmSlotRegistry;
  effect?: (fn: () => unknown, label?: string) => unknown;
  [key: string]: unknown;
}

declare var __DSH_HOST_PATHS__: DshHostPathsBridge | undefined;

interface DshHostPathsBridge {
  pathFor?: (file: File) => string | undefined;
  [key: string]: unknown;
}

/* ------------------------------------------------------------------ */
/* Settings / adapter overrides                                       */
/* ------------------------------------------------------------------ */

interface AgentMeshAdapterOverride {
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
}

interface AgentMeshSettings {
  defaultPermissionPolicy: AcpPermissionPolicy;
  defaultWorkspaceMode: AmWorkspaceMode;
  defaultCwd: string;
  defaultEnableCollabBoard: boolean;
  adapters: Record<string, AgentMeshAdapterOverride>;
}

interface AmConfigUpdateResponse {
  settings: AgentMeshSettings;
  adapters: AdapterDetailView[];
}

/* ------------------------------------------------------------------ */
/* ACP capability shapes (modes / models / config options)            */
/* ------------------------------------------------------------------ */

interface AmSessionMode {
  id: string;
  name?: string;
  description?: string;
  [key: string]: unknown;
}

interface AmSessionModeState {
  currentModeId?: string;
  availableModes?: AmSessionMode[];
  [key: string]: unknown;
}

interface AmModelInfo {
  modelId: string;
  name?: string;
  description?: string;
  [key: string]: unknown;
}

interface AmModelState {
  currentModelId?: string;
  availableModels?: AmModelInfo[];
  [key: string]: unknown;
}

/** One ACP config option; grouped lists nest their leaves in `options`. */
interface AmConfigOptionEntry {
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

interface AdapterCapabilitySnapshot {
  modes: AmSessionModeState | null;
  models: AmModelState | null;
  configOptions: AmConfigOptionEntry[] | null;
  updatedAt?: string;
  sourceStamp?: string;
}

interface AdapterDetailView {
  id: string;
  title: string;
  shortName?: string;
  tier?: string;
  protocol?: string;
  primary?: boolean;
  found: boolean;
  enabled: boolean;
  command?: string;
  args?: string[];
  overriddenCommand?: string;
  defaultModelId?: string;
  defaultReasoningEffort?: string;
  defaultModeId?: string;
  permissionPolicy?: AcpPermissionPolicy;
  workspaceMode?: AmWorkspaceMode;
  capabilities?: AdapterCapabilitySnapshot | null;
  quirks?: AmDict;
  notes?: string;
  [key: string]: unknown;
}

/** Flattened option row the panel renders in selects and popovers. */
interface AmCapOption {
  id: string;
  label: string;
  description?: string;
  group?: string;
}

interface AmModelCaps {
  source: 'config' | 'models';
  configId?: string;
  currentId: string;
  options: AmCapOption[];
}

interface AmEffortCaps {
  configId?: string;
  label: string;
  currentId: string;
  options: AmCapOption[];
}

interface AmModeCaps {
  currentId: string;
  options: AmCapOption[];
}

interface AmCaps {
  models: AmModelCaps | null;
  efforts: AmEffortCaps | null;
  modes: AmModeCaps | null;
}

/* ------------------------------------------------------------------ */
/* Sessions, turn events, approvals, bindings                         */
/* ------------------------------------------------------------------ */

type ManagedAcpSessionStatus = 'idle' | 'running' | 'closed' | 'error';

interface AmAgentInfo {
  name?: string;
  title?: string;
  version?: string;
  [key: string]: unknown;
}

interface AmUsageSnapshot {
  used: number;
  size: number;
  cost?: AmCost | null;
  updatedAt?: string;
  [key: string]: unknown;
}

interface AmPlanEntry {
  content: string;
  status?: string;
  priority?: string;
  [key: string]: unknown;
}

interface AmAvailableCommand {
  name: string;
  description?: string;
  input?: { hint?: string; [key: string]: unknown } | null;
  [key: string]: unknown;
}

interface AmToolCallEvent {
  type: 'tool_call';
  toolCallId: string;
  title?: string;
  status?: string;
  kind?: string;
  content?: unknown[];
}

interface AmToolUpdateEvent {
  type: 'tool_update';
  toolCallId: string;
  title?: string;
  status?: string;
  kind?: string;
  content?: unknown[];
}

type AmTurnEvent =
  | { type: 'thought_delta'; text: string }
  | { type: 'text_delta'; text: string }
  | AmToolCallEvent
  | AmToolUpdateEvent
  | { type: 'permission_requested'; title: string }
  | { type: 'commands_update'; commands?: AmAvailableCommand[] }
  | { type: 'usage'; used: number; size: number; cost?: AmCost | null }
  | { type: 'plan'; entries?: AmPlanEntry[] }
  | { type: 'plan_cleared' }
  | { type: 'notice'; severity?: string; title?: string; description?: string }
  | { type: 'config_update' };

interface ManagedWorktree {
  path?: string;
  branch?: string;
  baseRef?: string;
  [key: string]: unknown;
}

interface ManagedAcpSession {
  id: string;
  adapterId: string;
  title: string;
  cwd: string;
  acpSessionId?: string;
  status: ManagedAcpSessionStatus;
  agentInfo?: AmAgentInfo | null;
  agentCapabilities?: AmAgentCapabilities | null;
  modes: AmSessionModeState | null;
  models: AmModelState | null;
  configOptions: AmConfigOptionEntry[] | null;
  availableCommands?: AmAvailableCommand[];
  usage?: AmUsageSnapshot;
  plan?: AmPlanEntry[];
  recentEvents?: AmTurnEvent[];
  metadata?: AmDict;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

interface MeshSessionView {
  session: ManagedAcpSession;
  workspaceMode: AmWorkspaceMode;
  worktree?: ManagedWorktree | null;
  boardFile?: string;
  [key: string]: unknown;
}

interface AmPermissionOption {
  optionId: string;
  name?: string;
  kind?: string;
  [key: string]: unknown;
}

interface PendingPermissionView {
  id: string;
  sessionId: string;
  adapterId: string;
  title: string;
  kind?: string;
  toolCall?: AmDict;
  options?: AmPermissionOption[];
  createdAt?: string;
  [key: string]: unknown;
}

type AmPermissionResolution =
  | { outcome: 'selected'; optionId: string }
  | { outcome: 'cancelled' };

interface SessionBindingMessage {
  id: string;
  role: 'user' | 'assistant' | 'thought' | 'tool' | 'error';
  text: string;
  [key: string]: unknown;
}

interface SessionBindingRecord {
  dshSessionId?: string;
  adapterId: string;
  acpSessionId?: string;
  title?: string;
  cwd?: string;
  workspaceMode?: AmWorkspaceMode;
  modelId?: string;
  reasoningEffort?: string;
  modeId?: string;
  permissionPolicy?: AcpPermissionPolicy;
  updatedAt?: string;
  messages?: SessionBindingMessage[];
  [key: string]: unknown;
}

/* ------------------------------------------------------------------ */
/* Swarm views and events                                             */
/* ------------------------------------------------------------------ */

type SwarmPostKind =
  | 'brief'
  | 'directive'
  | 'handoff'
  | 'question'
  | 'blocker'
  | 'review_request'
  | 'result'
  | 'ack'
  | 'status_update';

type SwarmStatus = 'active' | 'paused' | 'needs_attention' | 'closed';

type SwarmPriority = 'normal' | 'urgent';

type SwarmMemberState =
  | 'spawning'
  | 'queued'
  | 'working'
  | 'waiting'
  | 'stopped'
  | 'failed'
  | 'killed';

interface SwarmMemberRecord {
  name: string;
  memberId: string;
  role: string;
  depth: number;
  spawnedBy: string | null;
  adapterId: string;
  model: string | null;
  reasoningEffort: string | null;
  permission: AmSwarmPermission;
  workspaceMode: AmWorkspaceMode;
  sessionId: string | null;
  worktreePath: string | null;
  branch: string | null;
  state: SwarmMemberState;
  deliveredSeq: number;
  ackedSeq: number;
  pendingWakeSeq: number;
  wakeCountedSeq?: number;
  recentWakeAt?: number[];
  lastTurnHadExternalEvidence?: boolean;
  sessionTurnCount?: number;
  scopeSummary?: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  [key: string]: unknown;
}

interface SwarmBoardMessage {
  seq: number;
  id: string;
  epoch?: number;
  sender: string | null;
  senderDepth?: number | null;
  kind: SwarmPostKind;
  priority?: SwarmPriority;
  mentions?: string[];
  replyToSeq?: number | null;
  body: string;
  createdAt?: string;
  [key: string]: unknown;
}

interface SwarmBudget {
  used: number;
  limit: number;
  remaining?: number;
  [key: string]: unknown;
}

interface SwarmLoopEdge {
  pairKey: string;
  textOnlyStreak?: number;
  totalHops?: number;
  reviewRounds?: number;
  paused?: boolean;
  pauseReason?: string | null;
  updatedAt?: string;
  [key: string]: unknown;
}

interface SwarmJoinGroup {
  id: string;
  owner: string;
  pendingMembers?: string[];
  completedMembers?: string[];
  heldWakeSeq?: number;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

interface SwarmPendingRestore {
  swarmId?: string;
  memberName?: string;
  sessionId?: string;
  adapterId?: string;
  kind?: string;
  configId?: string;
  previousValue?: string | null;
  appliedValue?: string;
  createdAt?: string;
  [key: string]: unknown;
}

interface SwarmRecord {
  id: string;
  projectId?: string;
  hostSessionId?: string;
  title?: string | null;
  goal?: string | null;
  charter?: string | null;
  status: SwarmStatus;
  attentionReason?: string | null;
  permissionCeiling?: AmSwarmPermission;
  allowedAdapters?: string[];
  loopPolicy?: AmDict;
  epoch?: number;
  epochWakeCount?: number;
  epochWakeLimit?: number;
  maxActiveWorkers?: number;
  boardHeadSeq?: number;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

interface SwarmDetailView {
  swarm: SwarmRecord;
  members: SwarmMemberRecord[];
  edges?: SwarmLoopEdge[];
  joinGroups?: SwarmJoinGroup[];
  budget?: SwarmBudget;
  board: SwarmBoardMessage[];
  pendingRestores?: SwarmPendingRestore[];
  coordinatorSessionId?: string;
  filePath?: string;
  [key: string]: unknown;
}

interface RecoveredSwarmView {
  swarmId: string;
  projectId?: string;
  title?: string | null;
  goal?: string | null;
  status?: SwarmStatus;
  displayStatus?: 'interrupted' | string;
  boardHeadSeq?: number;
  memberCount?: number;
  createdAt?: string;
  updatedAt?: string;
  filePath?: string;
  [key: string]: unknown;
}

interface RecoveredSwarmBoard {
  swarmId: string;
  messages: SwarmBoardMessage[];
}

interface AmSwarmEventBase {
  swarmId: string;
  timestamp?: string;
}

type AmSwarmEvent =
  | (AmSwarmEventBase & {
      type: 'swarm_started';
      swarm: SwarmRecord;
      members: SwarmMemberRecord[];
      budget?: SwarmBudget;
      coordinatorSessionId: string;
    })
  | (AmSwarmEventBase & {
      type: 'swarm_board_posted';
      message: SwarmBoardMessage;
      breakerMessages?: SwarmBoardMessage[];
      plannedWakes?: AmDict[];
      skipped?: AmDict[];
      breakers?: AmDict[];
      warnings?: string[];
      boardHeadSeq?: number;
    })
  | (AmSwarmEventBase & { type: 'swarm_member_state'; member: SwarmMemberRecord })
  | (AmSwarmEventBase & {
      type: 'swarm_turn';
      memberName: string;
      phase: 'started' | 'settled' | 'failed';
      sessionId?: string | null;
      outcome?: string;
      error?: string;
    })
  | (AmSwarmEventBase & {
      type: 'swarm_budget';
      status: SwarmStatus;
      attentionReason: string | null;
      budget: SwarmBudget;
    })
  | (AmSwarmEventBase & {
      type: 'swarm_restores';
      pendingRestores: SwarmPendingRestore[];
    })
  | (AmSwarmEventBase & {
      type: 'swarm_gate';
      memberName: string;
      kind: SwarmPostKind;
      passed: boolean;
      durationMs: number;
      failedCommand: string | null;
      error?: string;
    })
  | (AmSwarmEventBase & {
      type: 'swarm_member_rollover';
      member: SwarmMemberRecord;
      previousSessionId: string | null;
      sessionId: string;
    })
  | (AmSwarmEventBase & { type: 'swarm_warning'; message: string })
  | (AmSwarmEventBase & { type: 'swarm_shutdown'; result: AmDict });

interface AmSwarmSlotPreference {
  adapterId: string;
  name?: string;
  model?: string | null;
  reasoningEffort?: string | null;
  permission?: AmSwarmPermission;
  workspaceMode?: string;
}

interface AmSwarmStartInput {
  coordinatorSessionId?: string;
  coordinatorAdapterId?: string;
  cwd?: string;
  coordinatorModelId?: string;
  coordinatorReasoningEffort?: string;
  coordinatorModeId?: string;
  coordinatorPermissionPolicy?: AcpPermissionPolicy;
  goal: string;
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

interface AmStateSnapshot {
  adapters?: AdapterDetailView[];
  settings?: AgentMeshSettings;
  sessions?: MeshSessionView[];
  pendingApprovals?: PendingPermissionView[];
  bindings?: Record<string, SessionBindingRecord>;
  swarms?: SwarmDetailView[];
  recovered?: RecoveredSwarmView[];
  [key: string]: unknown;
}

interface AmSwarmsResponse {
  swarms: SwarmDetailView[];
  recovered?: RecoveredSwarmView[];
  [key: string]: unknown;
}

interface AmAskTurn {
  text?: string;
  usage?: AmTokenTotals | null;
  [key: string]: unknown;
}

interface AmAskResponse {
  sessionId?: string;
  adapterId?: string;
  reused?: boolean;
  cwd?: string;
  workspaceMode?: AmWorkspaceMode;
  turn?: AmAskTurn;
  [key: string]: unknown;
}

interface AmProbeReport {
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

interface AmMergeResult {
  ok?: boolean;
  targetBranch?: string;
  conflictedFiles?: string[];
  message?: string;
  [key: string]: unknown;
}

interface AmSessionDiff {
  branch?: string;
  diffText?: string;
  [key: string]: unknown;
}

interface AmProjectFile {
  path: string;
  name?: string;
  [key: string]: unknown;
}

interface AmProjectFileList {
  files?: AmProjectFile[];
  [key: string]: unknown;
}

interface AmSkillSyncOptions {
  scope?: 'global' | 'project';
  projectDir?: string;
  targets?: string[];
  dryRun?: boolean;
  prune?: boolean;
  includeOptional?: boolean;
  [key: string]: unknown;
}

interface AmSkillSyncEntry {
  name?: string;
  source?: string;
  target?: string;
  status?: string;
  optional?: boolean;
  [key: string]: unknown;
}

/** One discovered skill in a scan report. */
interface AmDiscoveredSkill {
  name: string;
  sourcePath?: string;
  realPath?: string;
  [key: string]: unknown;
}

/** One target CLI directory in a scan report. */
interface AmSkillSyncTargetReport {
  target: { id: string; label: string; targetDir: string; [key: string]: unknown };
  exists?: boolean;
  entries?: AmSkillSyncEntry[];
  counts: { linked: number; missing: number; conflict: number; dangling?: number; [key: string]: unknown };
  warnings?: string[];
  [key: string]: unknown;
}

/** `GET /skills/status` payload: the scan the settings section renders. */
interface AmSkillSyncInspectionReport {
  scope?: string;
  sourceDir?: string;
  sourceExists?: boolean;
  skills: AmDiscoveredSkill[];
  warnings?: string[];
  targets: AmSkillSyncTargetReport[];
  [key: string]: unknown;
}

/** One filesystem action a sync run performed (or would perform on a dry run). */
interface AmSkillSyncAction {
  action?: string;
  targetId?: string;
  skillName?: string;
  linkPath?: string;
  sourcePath?: string;
  reason?: string;
  [key: string]: unknown;
}

/** `POST /skills/sync` payload: dry-run plan plus the post-run inspection. */
interface AmSkillSyncResult {
  dryRun?: boolean;
  sourceDir?: string;
  skills?: AmDiscoveredSkill[];
  warnings?: string[];
  actions?: AmSkillSyncAction[];
  inspectionAfter?: AmSkillSyncInspectionReport | null;
  [key: string]: unknown;
}

interface AmPromptCapabilities {
  image?: boolean;
  audio?: boolean;
  embeddedContext?: boolean;
  [key: string]: unknown;
}

/** ACP agent capabilities as surfaced by initialize; only the fields the panel reads. */
interface AmAgentCapabilities {
  loadSession?: boolean;
  promptCapabilities?: AmPromptCapabilities;
  mcpCapabilities?: AmDict;
  sessionCapabilities?: AmDict;
  [key: string]: unknown;
}

type AmPromptContent =
  | { type: 'text'; text: string }
  | { type: 'image'; data?: string; mimeType?: string; uri?: string }
  | { type: 'resource_link'; uri?: string; name?: string; mimeType?: string; size?: number }
  | {
      type: 'resource';
      resource: { uri?: string; mimeType?: string; text?: string; blob?: string };
    };

interface AmTokenTotals {
  totalTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  [key: string]: unknown;
}

interface AmPairStats {
  turns: number;
  sentChars: number;
  recvChars: number;
  lastMs: number;
}

/* ------------------------------------------------------------------ */
/* UI-local view models                                               */
/* ------------------------------------------------------------------ */

interface AmMessageSegmentText {
  type: 'text';
  text: string;
}

interface AmMessageSegmentAgent {
  type: 'agent';
  slotId: string;
  adapterId: string;
  label: string;
  meta: string;
}

interface AmMessageSegmentMember {
  type: 'member';
  memberName: string;
  adapterId: string;
  label: string;
  meta?: string;
}

type AmMessageSegment = AmMessageSegmentText | AmMessageSegmentAgent | AmMessageSegmentMember;

interface AmAttachment {
  id: string;
  kind: 'image' | 'file';
  name: string;
  mimeType?: string;
  size?: number;
  data?: string;
  preview?: string;
  path?: string;
  cwd?: string;
  text?: string;
  uri?: string;
  [key: string]: unknown;
}

interface AmDisplayAttachment {
  kind: 'image' | 'file';
  name: string;
  preview?: string;
}

interface AmChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'thought' | 'tool' | 'error';
  text: string;
  streaming?: boolean;
  toolCallId?: string;
  status?: string;
  kind?: string;
  content?: unknown[];
  segments?: AmMessageSegment[];
  attachments?: AmDisplayAttachment[];
}

interface AmFeedInput {
  role: 'user' | 'assistant' | 'thought' | 'tool' | 'error';
  text: string;
  streaming?: boolean;
  toolCallId?: string;
  status?: string;
  kind?: string;
  content?: unknown[];
}

interface AmFeedItem extends AmFeedInput {
  id: string;
}

interface AmNotice {
  id: string;
  severity?: string;
  title?: string;
  description?: string;
}

interface AmQueueItem {
  id: string;
  text: string;
  content?: AmPromptContent[];
  attachments?: AmDisplayAttachment[];
}

interface AmSessionActivity {
  lastTool?: { id: string; title: string; status: string };
  plan?: AmPlanEntry[] | null;
}

interface AmSwarmDraftSlot {
  id: string;
  adapterId: string;
  name: string;
  model: string;
  reasoningEffort: string;
  permission: AmSwarmPermission;
  workspaceMode: string;
}

interface AmSwarmDraft {
  active: boolean;
  permissionCeiling: AmSwarmPermission;
  slots: AmSwarmDraftSlot[];
}

interface AmRightPanePatch {
  mode?: string;
  dshSessionId?: string | null;
  swarmId?: string | null;
  tab?: string;
  memberName?: string | null;
}

interface AmInlineToken {
  t: 'code' | 'bold' | 'link';
  v: string;
  href?: string;
}

interface AmMarkdownParaBlock {
  type: 'para';
  key: string;
  lines: Array<Array<string | AmInlineToken>>;
}

interface AmMarkdownCodeBlock {
  type: 'code';
  key: string;
  code: string;
}

type AmMarkdownBlock = AmMarkdownParaBlock | AmMarkdownCodeBlock;

interface AmMentionTrigger {
  query: string;
  atOffset: number;
}

interface AmCaretTriggerMention {
  kind: 'mention';
  query: string;
  node: Text;
  startOffset: number;
  endOffset: number;
}

interface AmCaretTriggerCommand {
  kind: 'command';
  query: string;
  node: Text;
  startOffset: number;
  endOffset: number;
}

type AmCaretTrigger = AmCaretTriggerMention | AmCaretTriggerCommand;

interface AmMentionPillOptions {
  kind?: 'adapter' | 'member';
  slotId?: string;
  memberName?: string;
  adapterId?: string;
  label?: string;
  meta?: string;
  open?: boolean;
  title?: string;
}

interface AmMentionPillUpdate {
  label?: string;
  meta?: string;
  open?: boolean;
  title?: string;
}

interface AmSerializedEditor {
  text: string;
  segments: AmMessageSegment[];
  activeSlotIds: Set<string>;
}

interface AmProviderMark {
  d?: string;
  fill?: string;
  paths?: Array<{ d: string; fill: string }>;
  image?: string;
}

interface AmPaintContext {
  shape(
    mask: (x: number, y: number) => boolean,
    fill: string | ((x: number, y: number) => string),
    line?: string,
  ): void;
  px(colour: string, points: Array<[number, number]>): void;
  block(colour: string, x: number, y: number, w: number, h: number): void;
}

type AmGrid = Array<Array<string | null>>;

type AmSpriteFactory = () => AmGrid;

interface AmComposerMenuItemAdapter {
  entryKind: 'adapter';
  key: string;
  adapter: AdapterDetailView;
  label: string;
  hint?: string;
}

interface AmComposerMenuItemMember {
  entryKind: 'member';
  key: string;
  name: string;
  adapterId: string;
  label: string;
  hint?: string;
}

interface AmComposerMenuItemFile {
  entryKind: 'file';
  key: string;
  path: string;
  label: string;
  hint?: string;
}

type AmComposerMenuItem =
  | AmComposerMenuItemAdapter
  | AmComposerMenuItemMember
  | AmComposerMenuItemFile;

interface AmComposerCommandItem {
  name: string;
  description?: string;
  input?: { hint?: string; [key: string]: unknown } | null;
  [key: string]: unknown;
}

interface AmComposerMenuMention {
  kind: 'mention';
  query: string;
  rangeInfo: AmCaretTrigger | null;
  items: AmComposerMenuItem[];
  index: number;
  loading: boolean;
}

interface AmComposerMenuCommand {
  kind: 'command';
  query: string;
  rangeInfo: AmCaretTrigger | null;
  items: AmComposerCommandItem[];
  index: number;
}

type AmComposerMenu = AmComposerMenuMention | AmComposerMenuCommand;

type AmPromptBuildResult =
  | { error: string; blocks?: undefined; mentions?: undefined }
  | { error?: undefined; blocks: AmPromptContent[]; mentions: string[] };

interface AmToolContentSummary {
  summary: string;
  body: string;
}

/** Response envelope for the per-session control endpoints (mode / model / config / policy). */
interface AmSessionCommandResponse {
  ok?: boolean;
  session?: MeshSessionView | null;
  result?: unknown;
  [key: string]: unknown;
}

/** `POST /swarms/:id/<action>` envelope; each action fills a subset. */
interface AmSwarmActionResponse {
  swarm?: SwarmRecord;
  budget?: SwarmBudget;
  [key: string]: unknown;
}

/** `POST /swarms/:id/members` envelope (host-side member spawn). */
interface AmSwarmSpawnResult {
  name?: string;
  member?: SwarmMemberRecord;
  [key: string]: unknown;
}

/** Editable adapter override, including the empty strings the UI sends to clear a field. */
interface AmAdapterOverridePatch {
  enabled?: boolean;
  title?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  defaultModelId?: string;
  defaultReasoningEffort?: string;
  defaultModeId?: string;
  permissionPolicy?: AcpPermissionPolicy | '';
  workspaceMode?: AmWorkspaceMode | '';
}

/** `POST /config` body: a full settings object or a partial override patch. */
interface AmSettingsPayload {
  defaultPermissionPolicy?: AcpPermissionPolicy;
  defaultWorkspaceMode?: AmWorkspaceMode;
  defaultCwd?: string;
  defaultEnableCollabBoard?: boolean;
  adapters?: Record<string, AgentMeshAdapterOverride | AmAdapterOverridePatch>;
}

/** One directed (or undirected) link in the swarm topology. */
interface AmTopoEdge {
  pairKey: string;
  from: string;
  to: string;
  directed?: boolean;
  hops?: number;
  paused?: boolean;
  pauseReason?: string;
}

/** One laid-out member node in the swarm topology. */
interface AmTopoBox {
  x: number;
  y: number;
  member: SwarmMemberRecord;
}

/** What a member is doing / waiting on, derived from the snapshot. */
interface AmMemberSignals {
  doing: string;
  plan: string;
  blocked: string;
  waitingFor: string;
}

/* ------------------------------------------------------------------ */
/* Server-sent event envelope                                         */
/* ------------------------------------------------------------------ */

interface AmServerEvent {
  type: string;
  adapters?: AdapterDetailView[];
  settings?: AgentMeshSettings;
  sessions?: MeshSessionView[];
  pendingApprovals?: PendingPermissionView[];
  bindings?: Record<string, SessionBindingRecord>;
  swarms?: SwarmDetailView[];
  recovered?: RecoveredSwarmView[];
  approval?: PendingPermissionView;
  approvalId?: string;
  adapterId?: string;
  capabilities?: AdapterCapabilitySnapshot;
  sessionId?: string;
  status?: ManagedAcpSessionStatus;
  event?: AmTurnEvent;
  view?: MeshSessionView;
  level?: string;
  scope?: string;
  message?: string;
  timestamp?: string;
  [key: string]: unknown;
}

/* ------------------------------------------------------------------ */
/* Store contract                                                     */
/* ------------------------------------------------------------------ */

interface MeshStore {
  adapters: AdapterDetailView[];
  settings: AgentMeshSettings | null;
  sessions: MeshSessionView[];
  pendingApprovals: PendingPermissionView[];
  bindings: Record<string, SessionBindingRecord>;
  targetBySession: Map<string, string>;
  workspaceModeByKey: Map<string, AmWorkspaceMode>;
  boundSessionByPair: Map<string, string>;
  messagesByPair: Map<string, AmChatMessage[]>;
  selectedModelByPair: Map<string, string>;
  selectedEffortByPair: Map<string, string>;
  selectedModeByPair: Map<string, string>;
  selectedPermissionByPair: Map<string, AcpPermissionPolicy>;
  busyPairs: Set<string>;
  diffByPair: Map<string, string>;
  probingIds: Set<string>;
  autoProbedOnce: Set<string>;
  prewarmedAt: Map<string, number>;
  nudgedIds: Set<string>;
  seenInList: Set<string>;
  recentlyCreatedDshIds: Map<string, number>;
  closingSessionIds: Set<string>;
  closingSwarmIds: Set<string>;
  deletingBindingIds: Set<string>;
  clearingBindingIds: Set<string>;
  sessionsLoaded: boolean;
  commandsByPair: Map<string, AmAvailableCommand[]>;
  usageByPair: Map<string, AmUsageSnapshot>;
  tokenTotalsByPair: Map<string, AmTokenTotals>;
  planByPair: Map<string, AmPlanEntry[]>;
  noticesByPair: Map<string, AmNotice[]>;
  queueByPair: Map<string, AmQueueItem[]>;
  statsByPair: Map<string, AmPairStats>;
  splitSessionId: string | null;
  rightPaneMode: string;
  rightSwarmId: string | null;
  rightSwarmTab: string;
  rightInspectMember: string | null;
  swarmDraftBySession: Map<string, AmSwarmDraft>;
  sessionFeedBySessionId: Map<string, AmFeedItem[]>;
  hydratedFeedSessions: Set<string>;
  swarms: SwarmDetailView[];
  swarmWarnings: Map<string, string[]>;
  activityBySession: Map<string, AmSessionActivity>;
  listeners: Set<() => void>;
  refCount: number;
  es: EventSource | null;
  lastError: string;
  sseState: 'connecting' | 'open' | 'error';
  notifyTimer: ReturnType<typeof setTimeout> | null;
  notifyRaf: number | null;
  skillsReport?: AmSkillSyncInspectionReport | null;

  notify(): void;
  scheduleNotify(): void;
  prewarmAgent(adapterId: string, cwd?: string): void;
  setError(text: string): void;
  reportError(error: unknown, fallback: string): void;
  patchSession(sessionId: string | undefined, patch: Partial<ManagedAcpSession>): boolean;
  mergeSessionView(view: MeshSessionView): boolean;
  coordinatorDefault(dshSessionId?: string): string;
  lastUserPrompt(dshSessionId?: string): string;
  reportServerError(error: unknown, fallback: string): void;
  subscribe(fn: () => void): () => void;
  retain(): void;
  release(): void;
  applySnapshot(data: AmStateSnapshot): void;
  syncSessionDerived(): void;
  enqueue(pair: string, item: AmQueueItem): void;
  dequeue(pair: string, id: string): void;
  dismissNotice(pair: string, id: string): void;
  bumpStats(pair: string, patch: Partial<AmPairStats>): void;
  refreshState(): Promise<void>;
  refreshSwarms(): Promise<void>;
  startSwarm(input: AmSwarmStartInput): Promise<SwarmDetailView>;
  swarmAction(swarmId: string, suffix: string, payload?: unknown): Promise<AmSwarmActionResponse>;
  spawnSwarmMember(swarmId: string, payload: AmDict): Promise<AmSwarmSpawnResult>;
  getSwarmDraft(sessionId: string): AmSwarmDraft;
  setSwarmDraft(sessionId: string, patch: Partial<AmSwarmDraft>): void;
  addSwarmSlot(
    sessionId: string,
    adapterId: string,
    options?: { reuseExisting?: boolean },
  ): AmSwarmDraftSlot | null;
  updateSwarmSlot(sessionId: string, slotId: string, patch: Partial<AmSwarmDraftSlot>): void;
  removeSwarmSlot(sessionId: string, slotId: string): void;
  findSwarmForSession(dshSessionId: string): SwarmDetailView | null;
  setRightPaneState(patch: AmRightPanePatch): void;
  appendSessionFeed(sessionId: string, te: AmTurnEvent): void;
  loadSessionHistory(sessionId: string): Promise<void>;
  upsertSwarm(detail: SwarmDetailView): void;
  patchSwarm(swarmId: string, patch: Partial<SwarmDetailView>): boolean;
  patchSwarmMember(swarmId: string, member: SwarmMemberRecord): boolean;
  applySwarmEvent(ev: AmSwarmEvent): boolean;
  refreshSkills(scope?: string, projectDir?: string): Promise<void>;
  probeAdapter(adapterId: string, cwd?: string): Promise<AmProbeReport | null>;
  ensureProbed(adapterId: string): void;
  connectSse(): void;
  findPairByBoundSession(acpSessionId: string): string | null;
  clearBoundSession(acpSessionId: string): void;
  findDshSessionByAcpSession(acpSessionId: string): string;
  appendMessage(pair: string, item: AmMessageInput): void;
  trackActivity(sessionId: string, te: AmTurnEvent): void;
  appendTurnEvent(acpSessionId: string, te: AmTurnEvent): void;
  targetFor(sessionId: string): string;
  isExternal(sessionId: string): boolean;
  externalIds(): string[];
  messageCount(sessionId: string): number;
  getWorkspaceMode(key: string): AmWorkspaceMode;
  setWorkspaceMode(key: string, mode: AmWorkspaceMode): void;
  setTarget(
    sessionId: string,
    adapterId: string,
    options?: { takeover?: boolean },
  ): Promise<void>;
}

interface AmMessageInput {
  role: 'user' | 'assistant' | 'thought' | 'tool' | 'error';
  text: string;
  streaming?: boolean;
  toolCallId?: string;
  status?: string;
  kind?: string;
  content?: unknown[];
  segments?: AmMessageSegment[];
  attachments?: AmDisplayAttachment[];
}

interface AmBindingExtra {
  title?: string;
  cwd?: string;
  workspaceMode?: AmWorkspaceMode;
  acpSessionId?: string;
  modelId?: string;
  reasoningEffort?: string;
  modeId?: string;
  permissionPolicy?: AcpPermissionPolicy;
}

interface AmSendOptions {
  sessionKey: string;
  adapterId: string;
  prompt: string;
  cwd: string;
  content?: AmPromptContent[];
  attachments?: AmDisplayAttachment[];
}

interface AmSteerOptions {
  sessionKey: string;
  adapterId: string;
  cwd: string;
  itemId: string;
}

interface AmStartConversationOptions {
  adapterId: string;
  baseSessionId?: string;
  workspaceMode?: AmWorkspaceMode;
  workspaceId?: string;
  cwd?: string;
}

interface AmHttpOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  [key: string]: unknown;
}

interface AmPermissionPolicyOption {
  id: AcpPermissionPolicy;
  label: string;
  shortLabel: string;
  desc: string;
}

interface AmTableOption {
  id: string;
  label: string;
}

interface AmMergeStrategyOption {
  id: string;
  label: string;
}
