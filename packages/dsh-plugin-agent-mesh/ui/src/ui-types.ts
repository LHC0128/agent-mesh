/**
 * UI-owned types: the minimal React surface, the DSH host service surface, request options and
 * the MeshStore contract the panel is built on.
 * Backend DTOs are re-exported from ./contracts.js, never copied.
 */
import type { AcpPermissionPolicy, AdapterCapabilitySnapshot, AdapterDetailView, AdapterQuotaSnapshot, AgentMeshSettings, HandoffBundle, ManagedAcpSession, ManagedAcpSessionStatus, MeshSessionView, PendingPermissionView, SessionBindingSummary, SwarmBudget, SwarmLoopEdge, SwarmInboxView, SwarmPermission, SwarmProposalUpdateInput, SwarmWorkspaceMode, SwarmDetailView, SwarmMemberRecord, SwarmRecord } from './contracts.js';
import type { AmChatMessage, AmDisplayAttachment, AmFeedItem, AmMessageSegment, AmNotice, AmQueueItem, AmRightPanePatch, AmSessionActivity, AmSwarmDraft, AmSwarmDraftSlot } from './ui-composer-types.js';
import type { AgentMeshAdapterOverride, AmAvailableCommand, AmMemberHistoryView, AmMemberVersionTranscript, AmPairStats, AmPlanEntry, AmProbeReport, AmPromptContent, AmSkillSyncInspectionReport, AmStateSnapshot, AmSwarmEvent, AmSwarmStartInput, AmTokenTotals, AmTurnEvent, AmUsageSnapshot } from './ui-models.js';

/* ------------------------------------------------------------------ */
/* Small shared utility types                                          */
/* ------------------------------------------------------------------ */

export type AmNode = unknown;


export interface AmDict {
  [key: string]: unknown;
}


/** Workspace mode of one ACP session; identical to the swarm/backend union. */
export type AmWorkspaceMode = SwarmWorkspaceMode;


/** Swarm member permission ceiling; the backend union is the single source. */
export type AmSwarmPermission = SwarmPermission;


export interface AmCost {
  amount: number;
  currency: string;
}


/* ------------------------------------------------------------------ */
/* Minimal React surface used by the panel                             */
/* ------------------------------------------------------------------ */

export interface AmEventTargetLike extends EventTarget {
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


export interface AmDomEvent {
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


export type AmEventHandler = (event: AmDomEvent) => void;


/** Props accepted by every built-in element in the panel's hand-rolled renderer. */
export interface AmElementProps {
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


export interface AmCreateElement {
  (type: string, props?: AmElementProps | null, ...children: AmNode[]): AmNode;
  <P>(type: (props: P) => AmNode, props?: P & AmElementProps, ...children: AmNode[]): AmNode;
  (type: unknown, props?: AmElementProps | null, ...children: AmNode[]): AmNode;
}


export interface AmRef<T> {
  current: T;
}


export interface ReactModule {
  /** The host's untyped createElement; components go through the typed `h` / `hostEl` in runtime.ts. */
  createElement: (type: unknown, props?: unknown, ...children: AmNode[]) => AmNode;
  Fragment: unknown;
  memo: <P>(fn: (props: P) => AmNode) => (props: P) => AmNode;
  useState<T>(initial: T): [T, (next: T | ((prev: T) => T)) => void];
  useState<T>(initial: () => T): [T, (next: T | ((prev: T) => T)) => void];
  useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  /** Present on the real React module; the composer placement relies on it to avoid a flash. */
  useLayoutEffect?(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  useRef<T>(initial: T): AmRef<T>;
  useRef<T>(initial: T | null): AmRef<T | null>;
  useMemo<T>(factory: () => T, deps: readonly unknown[]): T;
  useCallback<T extends (...args: never[]) => unknown>(callback: T, deps: readonly unknown[]): T;
  useContext<T>(context: T): unknown;
}


export type AmMemoComponent = <P>(fn: (props: P) => AmNode) => (props: P) => AmNode;


/* ------------------------------------------------------------------ */
/* Host services (DSH web host, injected via the plugin context)       */
/* ------------------------------------------------------------------ */

export interface AmSessionListRow {
  cwd?: string;
  title?: string;
  archived?: boolean;
  archivedAt?: string;
  [key: string]: unknown;
}


export interface AmSessionsSnapshot {
  phase?: string;
  current?: string;
  byId?: Record<string, AmSessionListRow>;
  [key: string]: unknown;
}


export interface AmSessionReference {
  binding: {
    session: {
      rename?: (title: string) => void | Promise<void>;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  [key: string]: unknown;
}


export interface AmSessionBindingRef {
  session?: {
    rename?: (title: string) => void | Promise<void>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}


export interface AmSessionsService {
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


export interface AmWorkspaceItem {
  workspaceId?: string;
  path?: string;
  sessionIds?: string[];
  [key: string]: unknown;
}


export interface AmWorkspacesSnapshot {
  items?: AmWorkspaceItem[];
  archivedSessionIds?: string[];
  [key: string]: unknown;
}


export interface AmWorkspacesService {
  list?: { getSnapshot?: () => AmWorkspacesSnapshot | undefined };
  [key: string]: unknown;
}


export interface AmUiWorkspaceService {
  openSession?: (sessionId: string) => void;
  [key: string]: unknown;
}


export interface AmLayoutService {
  selectPanel?: (panel: unknown) => void;
  [key: string]: unknown;
}


export interface AmSidebarRightService {
  openTab?: (tabId: string, options?: { params?: Record<string, string> }) => void;
  openTabIn?: (
    sessionId: string,
    tabId: string,
    options?: { params?: Record<string, string> },
  ) => void;
  [key: string]: unknown;
}


export interface AmSidebarRightTabRegistration {
  id: string;
  kind?: string;
  keepMounted?: boolean;
  patterns?: string[];
  priority?: string;
  canOpen?: () => boolean;
  title?: () => string;
  [key: string]: unknown;
}


export interface AmSidebarRightTabsService {
  register?: (tab: AmSidebarRightTabRegistration) => unknown;
  [key: string]: unknown;
}


export interface AmSidebarTabProps {
  scope?: { sessionId?: string | null; [key: string]: unknown } | null;
  sessionId?: string | null;
  [key: string]: unknown;
}


export interface AmBetterSidebarTabRegistration {
  id: string;
  title?: () => string;
  description?: () => string;
  icon?: (size?: number) => unknown;
  order?: number;
  single?: boolean;
  component?: (props?: AmSidebarTabProps) => unknown;
  [key: string]: unknown;
}


export interface AmBetterSidebarService {
  openTab?: (
    tab: { type: string; id: string; title: string },
    target?: { sessionId: string },
  ) => void;
  registerTab?: (tab: AmBetterSidebarTabRegistration) => unknown;
  isTabEnabled?: (id: string) => boolean;
  [key: string]: unknown;
}


export interface AmSlotOwner {
  sessionId?: string;
  [key: string]: unknown;
}


export interface AmSlotDescriptor {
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


export interface AmSlotRegistry {
  register: (descriptor: AmSlotDescriptor, component: unknown) => (() => void) | null | undefined;
  inject: (slot: string, callback: () => unknown) => unknown;
  [key: string]: unknown;
}


/** Host plugin context handed to a panel bundle's `apply()`. */
export interface AmHostContext {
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
export interface AmHostListStore {
  subscribe?: (listener: () => void) => (() => void) | void;
  [key: string]: unknown;
}


export interface AmLocaleService {
  bind: (namespace: string) => (key: string) => string;
  register: (namespace: string, dictionaries: { zh: Record<string, string>; en: Record<string, string> }) => unknown;
  /** DSH LocaleRuntime: current immutable snapshot; `active` is the selected language id. */
  getLocale?: () => { active?: unknown } | null | undefined;
  /** DSH LocaleRuntime: notified on a language switch or dictionary registration. */
  subscribe?: (listener: () => void) => (() => void) | void;
  [key: string]: unknown;
}


/** The module object a panel bundle registers with the host loader. */
/** The DSH loader global the bundle registers one factory with. */
export interface AgentMeshModuleLoader {
  load(mod: { id: string; factory: (require: (id: string) => unknown) => unknown }): void;
}

export interface AmPluginExports {
  inject?: string[];
  apply?: (ctx: AmHostContext) => void;
  __testables?: Record<string, unknown>;
  [key: string]: unknown;
}


export interface AmDecorateContext {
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
  sidebarRight?: AmSidebarRightService;
  betterSidebar?: AmBetterSidebarService;
  slots?: AmSlotRegistry;
  effect?: (fn: () => unknown, label?: string) => unknown;
  [key: string]: unknown;
}


export interface DshHostPathsBridge {
  pathFor?: (file: File) => string | undefined;
  [key: string]: unknown;
}


/** `POST /swarms/:id/<action>` envelope; each action fills a subset. */
export interface AmSwarmActionResponse {
  swarm?: SwarmRecord;
  budget?: SwarmBudget;
  /** Present on `/edges/release` and `/loop-policy`. */
  edges?: SwarmLoopEdge[];
  [key: string]: unknown;
}


/** `POST /swarms/:id/members` envelope (host-side member spawn). */
export interface AmSwarmSpawnResult {
  name?: string;
  member?: SwarmMemberRecord;
  [key: string]: unknown;
}


/** Editable adapter override, including the empty strings the UI sends to clear a field. */
export interface AmAdapterOverridePatch {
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
  visibleModelIds?: string[];
  defaultConfigOptions?: Record<string, string>;
  defaultContextLimit?: number | '';
}


/** `POST /config` body: a full settings object or a partial override patch. */
export interface AmSettingsPayload extends Partial<Pick<AgentMeshSettings, 'verifyCommands' | 'worktreeSetup'>> {
  interactiveWarmMode?: AgentMeshSettings['interactiveWarmMode'];
  defaultPermissionPolicy?: AcpPermissionPolicy;
  defaultWorkspaceMode?: AmWorkspaceMode;
  defaultCwd?: string;
  maxActiveWorkers?: number;
  externalCallerCeiling?: AmExternalCallerCeiling;
  adapters?: Record<string, AgentMeshAdapterOverride | AmAdapterOverridePatch>;
}

export type AmExternalCallerCeiling = AgentMeshSettings['externalCallerCeiling'];

/** `GET /agent-mesh/api/host`: served only by the standalone host (404 inside DSH). */
export interface AmHostInfo {
  kind: 'standalone';
  pid: number;
  startedAt: string;
  panelUrl: string;
  port: number;
  requestedPort: number;
  stateDir: string;
  configFile: string;
  lockFile: string;
  tokenFile: string;
  logFile: string | null;
  externalCallerCeiling: AmExternalCallerCeiling;
  externalEntryFile: string | null;
  bridgeCommand: string | null;
}


/** One directed (or undirected) link in the swarm topology. */
export interface AmTopoEdge {
  pairKey: string;
  from: string;
  to: string;
  directed?: boolean;
  hops?: number;
  paused?: boolean;
  pauseReason?: string;
  latest?: boolean;
}


/** One laid-out member node in the swarm topology. */
export interface AmTopoBox {
  x: number;
  y: number;
  member: SwarmMemberRecord;
}


/** What a member is doing / waiting on, derived from the snapshot. */
export interface AmMemberSignals {
  doing: string;
  plan: string;
  blocked: string;
  waitingFor: string;
}


/** The member the left main conversation shows for one DSH session; absent means the coordinator. */
export interface AmSwarmMemberFocus {
  swarmId: string;
  memberName: string;
}


/* ------------------------------------------------------------------ */
/* Server-sent event envelope                                         */
/* ------------------------------------------------------------------ */

export interface AmServerEvent {
  type: string;
  startup?: AmStateSnapshot['startup'];
  adapters?: AdapterDetailView[];
  settings?: AgentMeshSettings;
  sessions?: MeshSessionView[];
  pendingApprovals?: PendingPermissionView[];
  bindings?: Record<string, SessionBindingSummary>;
  swarms?: SwarmDetailView[];
  /** Set on the initial snapshot and on every coalesced `swarm_inbox` push. */
  inbox?: SwarmInboxView;
  approval?: PendingPermissionView;
  approvalId?: string;
  adapterId?: string;
  capabilities?: AdapterCapabilitySnapshot;
  quota?: AdapterQuotaSnapshot;
  requestKey?: string;
  reused?: boolean;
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

export type AmToastLevel = 'error' | 'warning' | 'info';

/** One entry of the notice queue: a labelled, dismissible report of one operation's outcome. */
export interface AmToast {
  id: string;
  /** Operation label, e.g. 「发送消息」; the dedupe key together with `message`, and the clear key. */
  source: string;
  message: string;
  level: AmToastLevel;
  /** Epoch ms of the latest occurrence. */
  at: number;
  /** Occurrences folded into this entry. */
  count: number;
  /** Runs the failed operation again; absent when a replay would be unsafe or meaningless. */
  retry?: () => unknown;
}

export interface AmToastOptions {
  level?: AmToastLevel;
  retry?: () => unknown;
  /** Lead text of a reported error; defaults to 「<source>失败」. */
  fallback?: string;
}

export interface MeshStore {
  startup?: AmStateSnapshot['startup'];
  startupReceivedAt?: number;
  adapters: AdapterDetailView[];
  settings: AgentMeshSettings | null;
  sessions: MeshSessionView[];
  pendingApprovals: PendingPermissionView[];
  /** Metadata only: a snapshot summary never carries `messages`; transcripts come from the fetcher. */
  bindings: Record<string, SessionBindingSummary>;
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
  closingSessionIds: Set<string>;
  closingSwarmIds: Set<string>;
  deletingBindingIds: Set<string>;
  clearingBindingIds: Set<string>;
  sessionsLoaded: boolean;
  /** ACP session id -> commands (skills included); survives the session/new binding race. */
  commandsBySession: Map<string, AmAvailableCommand[]>;
  usageByPair: Map<string, AmUsageSnapshot>;
  tokenTotalsByPair: Map<string, AmTokenTotals>;
  planByPair: Map<string, AmPlanEntry[]>;
  noticesByPair: Map<string, AmNotice[]>;
  queueByPair: Map<string, AmQueueItem[]>;
  statsByPair: Map<string, AmPairStats>;
  splitSessionId: string | null;
  rightPaneMode: string;
  rightSwarmId: string | null;
  /** Manual swarm pick per DSH session; an absent entry follows that conversation's linked swarm. */
  rightSwarmBySession: Map<string, string>;
  /** Session that produced the shared `rightSwarmId`, so its choice never leaks into another dock. */
  rightSwarmOwnerSessionId: string | null;
  rightSwarmTab: string;
  rightInspectMember: string | null;
  /** Left main conversation focus per DSH session; an entry only ever names a non-coordinator member. */
  memberFocusBySession: Map<string, AmSwarmMemberFocus>;
  swarmDraftBySession: Map<string, AmSwarmDraft>;
  /** Pending zero-inference handoff context staged for a target DSH session's next turn. */
  pendingHandoffBySession: Map<string, HandoffBundle>;
  /** Handoffs the server holds for a native DSH session's next turn (injected as DSH context). */
  nativeHandoffBySession: Map<string, HandoffBundle>;
  /** Draft text each DSH session's composer holds; a composer swap reads and writes it. */
  composerDrafts: Map<string, string>;
  /** Viewport band of the resident hero composer, measured right before an Agent switch. */
  heroAnchors: Map<string, { top: number; height: number }>;
  sessionFeedBySessionId: Map<string, AmFeedItem[]>;
  hydratedFeedSessions: Set<string>;
  /** Historical session version selected per `${swarmId}:${memberName}`; absent means active. */
  memberVersionSelection: Map<string, number>;
  /** Fetched read-only transcripts per `${swarmId}:${memberName}:${version}`. */
  memberVersionTranscripts: Map<string, AmMemberVersionTranscript>;
  memberVersionLoading: Set<string>;
  memberVersionErrors: Map<string, string>;
  /** True once GET /api/bindings answered: a pair still empty afterwards has no saved history. */
  transcriptsLoaded: boolean;
  transcriptsLoading: Promise<void> | null;
  swarms: SwarmDetailView[];
  /** Latest derived attention-inbox projection (permissions, proposals, blockers, deliverables). */
  inbox: SwarmInboxView | null;
  /** Conversations whose sleeping swarm is being opened, or could not be (swarm id, not retried by itself). */
  linkedSwarmChecks: Map<string, 'opening' | { failed: string }>;
  swarmWarnings: Map<string, string[]>;
  activityBySession: Map<string, AmSessionActivity>;
  listeners: Set<() => void>;
  refCount: number;
  es: EventSource | null;
  /** Notice queue, oldest first, at most MAX_TOASTS entries. */
  toasts: AmToast[];
  sseState: 'connecting' | 'open' | 'error';
  sseIssue: 'sseHost' | 'sseOrigin' | 'sseLogin' | 'sseDenied' | 'sseService' | 'sseStream' | null;
  notifyTimer: ReturnType<typeof setTimeout> | null;
  notifyRaf: number | null;
  skillsReport?: AmSkillSyncInspectionReport | null;

  notify(): void;
  scheduleNotify(): void;
  prewarmAgent(adapterId: string, cwd?: string): void;
  /** Queues a notice for `source`; an empty text clears that source instead. */
  showError(source: string, text: string, options?: AmToastOptions): void;
  reportError(source: string, error: unknown, options?: AmToastOptions): void;
  /** Like reportError, but keeps the raw server text (written for the user by the swarm API). */
  reportServerError(source: string, error: unknown, options?: AmToastOptions): void;
  /** Drops every notice of `source`: called when the same operation later succeeds. */
  clearErrors(source: string): void;
  dismissToast(id: string): void;
  retryToast(id: string): Promise<void>;
  patchSession(sessionId: string | undefined, patch: Partial<ManagedAcpSession>): boolean;
  mergeSessionView(view: MeshSessionView): boolean;
  coordinatorDefault(dshSessionId?: string): string;
  lastUserPrompt(dshSessionId?: string): string;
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
  rediscoverAdapters(): Promise<void>;
  refreshSwarms(): Promise<void>;
  refreshInbox(): Promise<void>;
  startSwarm(input: AmSwarmStartInput): Promise<SwarmDetailView>;
  resumeRecoveredSwarm(swarmId: string, forSessionId?: string): Promise<SwarmDetailView>;
  /** Loads the sleeping swarm of a conversation by itself; starts no agent and calls no model. */
  openLinkedSwarm(dshSessionId: string, retry?: boolean): Promise<void>;
  swarmAction(swarmId: string, suffix: string, payload?: unknown): Promise<AmSwarmActionResponse>;
  spawnSwarmMember(swarmId: string, payload: AmDict): Promise<AmSwarmSpawnResult>;
  /** Persists one operator edit of a proposed ghost card; resolves with the stored member. */
  updateSwarmProposal(
    swarmId: string,
    memberName: string,
    patch: SwarmProposalUpdateInput,
  ): Promise<SwarmMemberRecord>;
  /** Deletes exactly one proposed ghost card (never a parked/running member). */
  deleteSwarmProposal(swarmId: string, memberName: string): Promise<{ discardedNames: string[] }>;
  getSwarmDraft(sessionId: string): AmSwarmDraft;
  setSwarmDraft(sessionId: string, patch: Partial<AmSwarmDraft>): void;
  setPendingHandoff(sessionId: string, handoff: HandoffBundle | null): void;
  clearPendingHandoff(sessionId: string): void;
  setNativeHandoff(sessionId: string, handoff: HandoffBundle | null): void;
  addSwarmSlot(
    sessionId: string,
    adapterId: string,
    options?: { reuseExisting?: boolean },
  ): AmSwarmDraftSlot | null;
  updateSwarmSlot(sessionId: string, slotId: string, patch: Partial<AmSwarmDraftSlot>): void;
  removeSwarmSlot(sessionId: string, slotId: string): void;
  findSwarmForSession(dshSessionId: string): SwarmDetailView | null;
  /** The swarm a dock renders for one conversation: its own pick, else its linked swarm. */
  selectedSwarmForSession(dshSessionId: string): SwarmDetailView | null;
  /** Resolved left-pane focus: the pinned member, else the swarm coordinator, else null. */
  focusedSwarmMember(dshSessionId: string): SwarmMemberRecord | null;
  /** Name the right graph/roster highlights: the focused member or the coordinator. */
  focusedMemberName(dshSessionId: string): string;
  /** An explicitly selected foreign graph uses its own member feed, never the chat binding. */
  focusSwarmMember(dshSessionId: string, memberName: string, swarmId?: string): boolean;
  clearSwarmFocus(dshSessionId: string): void;
  /** Drops pins whose swarm or member disappeared (closed swarm, retired member). */
  pruneSwarmFocus(): boolean;
  setRightPaneState(patch: AmRightPanePatch): void;
  appendSessionFeed(sessionId: string, te: AmTurnEvent): void;
  hydrateTranscripts(): Promise<void>;
  ensureTranscript(pair: string): void;
  transcriptReady(id: string, adapterId: string): boolean;
  restoreBeforeSend(id: string, adapterId: string): Promise<boolean>;
  loadSessionHistory(sessionId: string): Promise<void>;
  selectedMemberVersion(swarmId: string, memberName: string): number;
  selectMemberVersion(swarmId: string, memberName: string, version: number): void;
  memberHistoryView(swarmId: string, memberName: string): AmMemberHistoryView | null;
  loadMemberVersion(swarmId: string, memberName: string, version: number): Promise<void>;
  upsertSwarm(detail: SwarmDetailView): void;
  patchSwarm(swarmId: string, patch: Partial<SwarmDetailView>): boolean;
  patchSwarmMember(swarmId: string, member: SwarmMemberRecord): boolean;
  applySwarmEvent(ev: AmSwarmEvent): boolean;
  refreshSkills(scope?: string, projectDir?: string): Promise<void>;
  probeAdapter(adapterId: string, cwd?: string): Promise<AmProbeReport | null>;
  ensureProbed(adapterId: string): void;
  connectSse(): void;
  reconnectSse(): void;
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


export interface AmMessageInput {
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


export interface AmBindingExtra {
  metadataOnly?: boolean;
  title?: string;
  cwd?: string;
  workspaceMode?: AmWorkspaceMode;
  acpSessionId?: string;
  modelId?: string;
  reasoningEffort?: string;
  modeId?: string;
  permissionPolicy?: AcpPermissionPolicy;
  /** Explicit flag to replace persisted transcript on disk (e.g. after rewind), even when empty. */
  replaceMessages?: boolean;
}


export interface AmSendOptions {
  sessionKey: string;
  adapterId: string;
  prompt: string;
  cwd: string;
  content?: AmPromptContent[];
  attachments?: AmDisplayAttachment[];
}


export interface AmSteerOptions {
  sessionKey: string;
  adapterId: string;
  cwd: string;
  itemId: string;
}


export interface AmStartConversationOptions {
  adapterId: string;
  baseSessionId?: string;
  workspaceMode?: AmWorkspaceMode;
  workspaceId?: string;
  cwd?: string;
  /** Draft carried over from the composer the user was typing in. */
  draft?: string;
  /** Optional prior conversation handoff attached to the new conversation. */
  handoff?: HandoffBundle | null;
}


export interface AmHttpOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  [key: string]: unknown;
}


export interface AmPermissionPolicyOption {
  id: AcpPermissionPolicy;
  label: string;
  shortLabel: string;
}


export interface AmTableOption {
  id: string;
  label: string;
}


export interface AmMergeStrategyOption {
  id: string;
  label: string;
}
