import { randomBytes, randomUUID } from 'node:crypto';
import type { AcpPermissionPolicy, McpServer } from '@agent-mesh/acp-core';
import {
  SWARM_BUDGET_REFILL_DEFAULT,
  SWARM_COORDINATOR_NAME,
  SwarmError,
  permissionRank,
  type SwarmBoardMessage,
  type SwarmGoalUpdate,
  type SwarmMemberRecord,
  type SwarmPermission,
  type SwarmProposalUpdateInput,
  type SwarmPostResult,
  type SwarmRecord,
  type SwarmSnapshot,
} from '@agent-mesh/swarm';
import type { SwarmMcpBackend, SwarmMcpMemberContext } from '@agent-mesh/swarm-mcp';

import { toSwarmPermission } from './permissions.js';
import type { AgentMeshService, SessionMcpAttachment, SessionMcpProvider } from './service.js';
import { start, retireMember, shutdown } from './swarm-lifecycle.js';
import { reviewStats } from './swarm-metrics.js';
import { recordRestore } from './swarm-members.js';
import {
  SwarmMcpGateway,
  createSwarmMcpDispatcher,
  createSwarmMcpServerEntry,
  visibleTools,
  type SwarmMcpDispatcher,
  type SwarmMcpGatewayRoute,
  type SwarmMcpJsonRpcMessage,
} from './swarm-mcp-gateway.js';
import type { SwarmHost } from './swarm-host.js';
import { permitsQoderRequest, permitsSwarmCall, qoderToolView } from './swarm-permissions.js';
import { memberUpdateGoal, updateSwarmGoal } from './swarm-objective.js';
import { memberPost, memberReadBoard, memberSpawn, memberStatus, resolveMemberToken } from './swarm-member-tools.js';
import { pauseMember, resumeMember } from './swarm-pause.js';
import {
  approveProposals,
  discardProposal,
  discardProposals,
  setAutonomyMode,
  updateProposal,
} from './swarm-proposals.js';
import { SwarmRecoveryIndex } from './swarm-recovery.js';
import {
  buildMemberVersionsView,
  readMemberVersionTranscript,
} from './swarm-history.js';
import { rolloverMember } from './swarm-rollover.js';
import { mountRecoveredSwarm, resumeRecoveredTargets } from './swarm-cold-resume.js';
import {
  appendSlotBlock,
  normalizeMemberName,
  resolveMemberDefaults,
  resolveSlotDefaults,
  toTrackedSlotPreference,
} from './swarm-slots.js';
import { unbindToken } from './swarm-tokens.js';
import {
  buildSwarmInbox,
  findInboxMemberIn,
  SWARM_INBOX_DEBOUNCE_MS,
  toInboxSwarmSource,
  type SwarmInboxView,
} from './swarm-inbox.js';
import {
  resolveBlockersForSession,
  type SwarmBlockerResolution,
  type SwarmBlockersForSessionOptions,
} from './swarm-inbox-resolve.js';
import { afterPost, emitBudgetIfChanged, emitMember, saveSwarmMessage } from './swarm-turns.js';
import { errorMessage, resolveSwarmDir } from './swarm-util.js';
import {
  BOARD_VIEW_LIMIT,
  IDLE_TIMEOUT_MS,
  SWARM_MCP_SERVER_NAME,
  type RecoveredSwarmBoardOptions,
  type RecoveredSwarmView,
  type SwarmApproveProposalsInput,
  type SwarmApproveProposalsResult,
  type SwarmColdMemberResumeResult,
  type SwarmDetailView,
  type SwarmDiscardProposalsInput,
  type SwarmDiscardProposalsResult,
  type SwarmEvent,
  type SwarmHostPostInput,
  type SwarmHostSpawnInput,
  type SwarmMcpLogRecord,
  type SwarmMemberVersionsView,
  type SwarmMemberVersionTranscript,
  type SwarmPauseResult,
  type SwarmPendingRestore,
  type SwarmRetireResult,
  type SwarmRolloverOptions,
  type SwarmRolloverResult,
  type SwarmRuntime,
  type SwarmServiceOptions,
  type SwarmShutdownResult,
  type SwarmStartInput,
  type TokenRecord,
} from './swarm-types.js';

export { SWARM_MCP_SERVER_NAME } from './swarm-types.js';
export { resolveSwarmDir } from './swarm-util.js';
export type {
  RecoveredSwarmBoardOptions,
  RecoveredSwarmView,
  SwarmApproveProposalsInput,
  SwarmApproveProposalsResult,
  SwarmColdMemberResumeResult,
  SwarmColdResumeView,
  SwarmDiscardProposalsInput,
  SwarmDiscardProposalsResult,
  SwarmDetailView,
  SwarmEvent,
  SwarmHostPostInput,
  SwarmHostSpawnInput,
  SwarmMcpLogRecord,
  SwarmMemberGate,
  SwarmMemberVersionsView,
  SwarmMemberVersionTranscript,
  SwarmPauseResult,
  SwarmPendingRestore,
  SwarmRestoreFailure,
  SwarmRetireResult,
  SwarmRolloverOptions,
  SwarmRolloverResult,
  SwarmServiceOptions,
  SwarmShutdownResult,
  SwarmSlotPreference,
  SwarmStartInput,
  SwarmWorktreeHealth,
  SwarmWorktreeHealthState,
} from './swarm-types.js';
export {
  buildTurnPrompt,
  formatSwarmCharterBlock,
  hadExternalEvidence,
  type BuildTurnPromptOptions,
} from './swarm-prompt.js';
export type {
  SwarmBlockerResolution,
  SwarmBlockersForSessionOptions,
} from './swarm-inbox-resolve.js';
export type {
  SwarmInboxAction,
  SwarmInboxCounts,
  SwarmInboxItem,
  SwarmInboxKind,
  SwarmInboxView,
} from './swarm-inbox.js';

/**
 * Owns every active swarm: the append-only board kernel (`@agent-mesh/swarm`), the
 * swarm MCP endpoint (`@agent-mesh/swarm-mcp`) and the turn/wake scheduling that
 * drives real ACP sessions created by `AgentMeshService`.
 */
export class SwarmService implements SessionMcpProvider {
  private readonly service: AgentMeshService;
  private readonly swarmDir: string;
  private readonly now: () => Date;
  private readonly onMcpLog?: (entry: SwarmMcpLogRecord) => void;
  private readonly runtimes = new Map<string, SwarmRuntime>();
  private readonly mounting = new Map<string, Promise<SwarmDetailView>>();
  private readonly tokens = new Map<string, TokenRecord>();
  private readonly sessionTokens = new Map<string, string>();
  private readonly listeners = new Set<(event: SwarmEvent) => void>();
  private readonly serviceEventsUnsub: () => void;
  private inboxTimer: NodeJS.Timeout | null = null;
  private inboxSignature = '';
  private readonly blockerResolutions = new Map<string, Promise<SwarmBlockerResolution[]>>();
  private readonly backend: SwarmMcpBackend;
  private readonly dispatch: SwarmMcpDispatcher;
  private readonly idleWaiters = new Set<() => void>();
  private gateway: SwarmMcpGateway | null = null;
  private gatewayBaseUrl = '';
  private gatewayPromise: Promise<string> | null = null;
  private disposed = false;
  private readonly recovery: SwarmRecoveryIndex;
  private readonly host: SwarmHost;

  constructor(service: AgentMeshService, options: SwarmServiceOptions = {}) {
    this.service = service;
    this.swarmDir = options.swarmDir ?? resolveSwarmDir(service.config.configFile);
    this.now = options.now ?? (() => new Date());
    this.onMcpLog = options.onMcpLog;
    this.recovery = new SwarmRecoveryIndex({
      swarmDir: this.swarmDir,
      runtimes: this.runtimes,
      reportCleanupFailure: (scope, error) => this.service.reportCleanupFailure(scope, error),
    });
    this.host = {
      service: this.service,
      runtimes: this.runtimes,
      tokens: this.tokens,
      sessionTokens: this.sessionTokens,
      swarmDir: this.swarmDir,
      now: this.now,
      isDisposed: () => this.disposed,
      emit: (event) => this.emit(event),
      timestamp: () => this.timestamp(),
      emitWarning: (swarmId, message) => this.emitWarning(swarmId, message),
      notifyIdleChanged: () => this.notifyIdleChanged(),
      notifyInboxChanged: () => this.scheduleInboxBroadcast(),
      ensureGateway: () => this.ensureGateway(),
      detail: (swarmId) => this.detail(swarmId),
      send: (swarmId, input) => this.send(swarmId, input),
      waitForMemberIdle: (rt, memberName) => this.waitForMemberIdle(rt, memberName),
    };
    this.backend = this.createBackend();
    this.dispatch = createSwarmMcpDispatcher(this.backend);
    // Approvals live on AgentMeshService, not on the board: their events must still refresh the
    // inbox, otherwise a decision made from the classic approval bar would leave a stale item.
    this.serviceEventsUnsub = service.subscribe((event) => {
      if (event.type === 'approval_requested' || event.type === 'approval_resolved') {
        this.scheduleInboxBroadcast();
      }
    });
  }

  subscribe(listener: (event: SwarmEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: SwarmEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        // A throwing observer must not break swarm orchestration; reporting through emit would
        // recurse into this loop, so stderr is the last-resort sink.
        console.warn('[agent-mesh/swarm] swarm event listener threw', error);
      }
    }
    // The inbox is a pure projection of the swarm state, so every swarm event is a potential
    // change. One coalesced recompute per burst keeps SSE incremental (never per token).
    if (event.type !== 'swarm_inbox') this.scheduleInboxBroadcast();
    // Every swarm state change is observable as an event, so this is the one place that
    // reliably tells `idle()` waiters to re-check.
    this.notifyIdleChanged();
  }

  private timestamp(): string {
    return this.now().toISOString();
  }

  /**
   * Unified attention inbox projected from the live runtimes plus the pending ACP approvals.
   * Pure read: it creates no runtime, starts no ACP process and writes nothing.
   */
  inbox(swarmId?: string): SwarmInboxView {
    const runtimes = swarmId
      ? [this.requireInboxRuntime(swarmId)]
      : Array.from(this.runtimes.values());
    return buildSwarmInbox({
      approvals: this.service.listPendingApprovals(),
      swarms: runtimes.map((rt) => toInboxSwarmSource(rt)),
      generatedAt: this.timestamp(),
    });
  }

  private requireInboxRuntime(swarmId: string): SwarmRuntime {
    const rt = this.runtimes.get(swarmId);
    if (!rt) throw new SwarmError('NOT_FOUND', `Unknown swarm: ${swarmId}`);
    return rt;
  }

  private findMembersBySession(
    sessionId: string,
  ): Array<{ rt: SwarmRuntime; member: SwarmMemberRecord }> {
    const key = sessionId.trim();
    if (!key) return [];
    const matches: Array<{ rt: SwarmRuntime; member: SwarmMemberRecord }> = [];
    for (const rt of this.runtimes.values()) {
      for (const member of rt.store.listMembers()) {
        if (
          rt.memberSessions.get(member.name) === key ||
          member.sessionId === key ||
          (member.role === 'coordinator' && rt.coordinatorSessionId === key)
        ) {
          matches.push({ rt, member });
        }
      }
    }
    return matches;
  }

  assertSessionPermissionAllowed(sessionId: string, policy: AcpPermissionPolicy): void {
    const requested = toSwarmPermission(policy);
    for (const { rt } of this.findMembersBySession(sessionId)) {
      const ceiling = rt.store.readSwarmRecord().permissionCeiling;
      if (permissionRank(requested) > permissionRank(ceiling)) {
        throw new SwarmError(
          'SCOPE_DENIED',
          `Permission policy "${policy}" exceeds swarm ceiling "${ceiling}".`,
        );
      }
    }
  }

  async syncMemberSessionModel(
    sessionId: string,
    modelId: string,
    previousModelId: string | null,
  ): Promise<void> {
    for (const { rt, member } of this.findMembersBySession(sessionId)) {
      const updated = await rt.store.updateMemberRuntimeConfig(member.name, { model: modelId });
      emitMember(this.host, rt, updated);
      if (member.role !== 'coordinator' && previousModelId !== modelId) {
        recordRestore(this.host, rt, {
          swarmId: rt.id,
          memberName: member.name,
          sessionId,
          adapterId: member.adapterId,
          kind: 'model',
          previousValue: previousModelId,
          appliedValue: modelId,
          createdAt: this.host.timestamp(),
        });
      }
    }
  }

  async syncMemberSessionEffort(
    sessionId: string,
    configId: string,
    value: string,
    previousValue: string | null,
  ): Promise<void> {
    for (const { rt, member } of this.findMembersBySession(sessionId)) {
      const updated = await rt.store.updateMemberRuntimeConfig(member.name, {
        reasoningEffort: value,
      });
      emitMember(this.host, rt, updated);
      if (member.role !== 'coordinator' && previousValue !== value) {
        recordRestore(this.host, rt, {
          swarmId: rt.id,
          memberName: member.name,
          sessionId,
          adapterId: member.adapterId,
          kind: 'reasoning_effort',
          configId,
          previousValue,
          appliedValue: value,
          createdAt: this.host.timestamp(),
        });
      }
    }
  }

  async syncMemberSessionPermission(
    sessionId: string,
    policy: AcpPermissionPolicy,
  ): Promise<void> {
    const permission = toSwarmPermission(policy);
    for (const { rt, member } of this.findMembersBySession(sessionId)) {
      const updated = await rt.store.updateMemberRuntimeConfig(member.name, { permission });
      emitMember(this.host, rt, updated);
    }
  }

  /**
   * Highest board sequence eligible for that session's auto-resolution. Captured *before* the
   * operator's turn so a question the member posts during the turn is not pre-answered.
   */
  attentionCutoffForSession(sessionId: string): number {
    const key = sessionId.trim();
    if (!key) return 0;
    let cutoff = 0;
    for (const rt of this.runtimes.values()) {
      const member = findInboxMemberIn(
        {
          coordinatorSessionId: rt.coordinatorSessionId,
          members: rt.store.listMembers(),
          memberSessions: rt.memberSessions,
        },
        key,
      );
      if (!member) continue;
      cutoff = Math.max(cutoff, rt.store.readBoardStats().headSeq);
    }
    return cutoff;
  }

  /**
   * Resolves the open blockers of the member that owns `sessionId` after the operator typed
   * into that member's session. Calls for the same session run one after another, so two
   * messages can never post two acks for one question (and a later message still sees the items
   * the earlier run left open).
   */
  async resolveBlockersForSession(
    sessionId: string,
    options: SwarmBlockersForSessionOptions = {},
  ): Promise<SwarmBlockerResolution[]> {
    const key = sessionId.trim();
    if (!key || this.disposed) return [];
    const previous = this.blockerResolutions.get(key);
    const run = (async () => {
      if (!previous) return resolveBlockersForSession(this.host, key, options);
      await previous.catch((error) => {
        // The prior run reports its own failure to the caller; this one only queues behind it.
        console.warn('[agent-mesh/swarm] prior attention resolution failed', error);
      });
      return resolveBlockersForSession(this.host, key, options);
    })();
    this.blockerResolutions.set(key, run);
    const cleanup = (): void => {
      if (this.blockerResolutions.get(key) === run) this.blockerResolutions.delete(key);
    };
    run.then(cleanup, cleanup);
    return run;
  }

  /** Coalesces the inbox recomputes triggered by one burst of swarm/approval events. */
  private scheduleInboxBroadcast(): void {
    if (this.disposed || this.listeners.size === 0) return;
    if (this.inboxTimer) return;
    const timer = setTimeout(() => {
      this.inboxTimer = null;
      this.emitInboxIfChanged();
    }, SWARM_INBOX_DEBOUNCE_MS);
    timer.unref();
    this.inboxTimer = timer;
  }

  /** Pushes exactly one `swarm_inbox` frame per distinct projection. */
  private emitInboxIfChanged(): void {
    if (this.disposed || this.listeners.size === 0) return;
    let view: SwarmInboxView;
    try {
      view = this.inbox();
    } catch (error) {
      // A broken projection must not kill the SSE stream or schedule itself in a loop.
      console.warn('[agent-mesh/swarm] attention inbox projection failed', error);
      return;
    }
    const signature = JSON.stringify({ items: view.items, counts: view.counts });
    if (signature === this.inboxSignature) return;
    this.inboxSignature = signature;
    this.emit({ type: 'swarm_inbox', inbox: view, timestamp: this.timestamp() });
  }

  async createAttachment(context: {
    adapterId: string;
    permissionPolicy?: AcpPermissionPolicy;
    cwd: string;
    existing: McpServer[];
  }): Promise<SessionMcpAttachment | null> {
    if (context.existing.some(entry => entry.name === SWARM_MCP_SERVER_NAME ||
        (context.adapterId === 'qoder' && entry.name.startsWith(`${SWARM_MCP_SERVER_NAME}-`)))) return null;
    let baseUrl: string;
    try {
      baseUrl = await this.ensureGateway();
    } catch (error) {
      this.emit({
        type: 'swarm_warning',
        swarmId: '',
        message: `Swarm MCP gateway is unavailable; sessions start without swarm tools: ${errorMessage(error)}`,
        timestamp: this.timestamp(),
      });
      return null;
    }

    const token = randomBytes(24).toString('hex');
    this.tokens.set(token, {
      swarmId: null, memberName: null, sessionId: null,
      initialTools: qoderToolView(context.adapterId, context.permissionPolicy, true),
    });
    return {
      entries: [createSwarmMcpServerEntry({ baseUrl, token, adapterId: context.adapterId })],
      bind: (sessionId: string) => {
        const record = this.tokens.get(token);
        if (record) record.sessionId = sessionId;
        this.sessionTokens.set(sessionId, token);
      },
      discard: () => {
        this.tokens.delete(token);
      },
    };
  }

  permitsReadOnlyCall(sessionId: string, request: Parameters<typeof permitsQoderRequest>[2]): boolean {
    return permitsQoderRequest(this.host, sessionId, request);
  }

  isSessionReserved(sessionId: string): boolean {
    for (const rt of this.runtimes.values()) {
      if (rt.coordinatorSessionId === sessionId) return true;
      for (const id of rt.memberSessions.values()) {
        if (id === sessionId) return true;
      }
    }
    return false;
  }

  onSessionClosed(sessionId: string): void {
    const token = this.sessionTokens.get(sessionId);
    if (!token) return;
    this.sessionTokens.delete(sessionId);
    const record = this.tokens.get(token);
    if (!record) return;
    if (record.swarmId) {
      unbindToken(this.host, token);
    } else {
      this.tokens.delete(token);
    }
  }

  private async ensureGateway(): Promise<string> {
    if (this.gatewayBaseUrl) return this.gatewayBaseUrl;
    if (!this.gatewayPromise) {
      this.gatewayPromise = (async () => {
        const gateway = new SwarmMcpGateway({
          route: (token) => this.routeToken(token),
          ...(this.onMcpLog
            ? { onLog: (entry) => this.onMcpLog?.({ source: 'gateway', ...entry }) }
            : {}),
        });
        const baseUrl = await gateway.listen('127.0.0.1', 0);
        this.gateway = gateway;
        this.gatewayBaseUrl = baseUrl;
        return baseUrl;
      })();
    }
    try {
      return await this.gatewayPromise;
    } catch (error) {
      this.gatewayPromise = null;
      throw error;
    }
  }

  private routeToken(token: string): SwarmMcpGatewayRoute {
    const record = this.tokens.get(token);
    if (!record) return { kind: 'unauthorized' };
    const rt = record.swarmId ? this.runtimes.get(record.swarmId) : undefined;
    if (!rt || rt.closing || !record.memberName) {
      return { kind: 'idle', view: record.initialTools };
    }
    let member: SwarmMemberRecord;
    try {
      member = rt.store.getMember(record.memberName);
    } catch {
      return { kind: 'idle' };
    }
    if (member.state === 'killed') return { kind: 'idle' };
    const ctx: SwarmMcpMemberContext = {
      swarmId: rt.id,
      memberName: member.name,
      role: member.role,
      depth: member.depth,
    };
    return {
      kind: 'bound',
      memberName: member.name,
      dispatch: async (message: SwarmMcpJsonRpcMessage) => {
        if (member.adapterId === 'qoder' && (message.method === 'tools/call' || message.method === 'tools/list')) {
          const session = record.sessionId
            ? this.service.getSession(record.sessionId, { includeEvents: false })?.session : undefined;
          const policy = session?.metadata?.permissionPolicy;
          if (message.method === 'tools/list') {
            const canDelegate = member.role === 'coordinator' && rt.store.readSwarmRecord().permissionCeiling === 'read_only';
            const view = qoderToolView(member.adapterId, policy ?? member.permission, canDelegate);
            return { jsonrpc: '2.0', id: message.id, result: { tools: visibleTools(view, ctx) } };
          }
          if (!session || policy === 'deny_all' || (policy === 'read_only' &&
              !permitsSwarmCall(this.host, token, message.params?.name, message.params?.arguments ?? {}))) {
            return { jsonrpc: '2.0', id: message.id, error: { code: -32602, message: 'Swarm operation not permitted.' } };
          }
        }
        return this.dispatch(ctx, message);
      },
    };
  }

  private createBackend(): SwarmMcpBackend {
    return {
      resolve: (token) => resolveMemberToken(this.host, token),
      status: async (ctx) => memberStatus(this.host, ctx),
      updateGoal: (ctx, input) => memberUpdateGoal(this.host, ctx, input),
      post: async (ctx, input) => memberPost(this.host, ctx, input),
      readBoard: async (ctx, input) => memberReadBoard(this.host, ctx, input),
      spawn: async (ctx, input) => memberSpawn(this.host, ctx, input),
    };
  }

  private requireRuntime(swarmId: string): SwarmRuntime {
    const rt = this.runtimes.get(swarmId);
    if (!rt) throw new Error(`Unknown swarm: ${swarmId}`);
    return rt;
  }

  /** Structured 404 for read-only history routes (unknown swarm is a client-visible NOT_FOUND). */
  private requireHistoryRuntime(swarmId: string): SwarmRuntime {
    const rt = this.runtimes.get(swarmId);
    if (!rt) throw new SwarmError('NOT_FOUND', `Unknown swarm: ${swarmId}`);
    return rt;
  }

  async start(input: SwarmStartInput): Promise<SwarmDetailView> {
    return start(this.host, input);
  }

  private emitWarning(swarmId: string, message: string): void {
    this.emit({ type: 'swarm_warning', swarmId, message, timestamp: this.timestamp() });
  }

  /** Wakes every `idle()` waiter so it can re-check whether the swarm settled. */
  private notifyIdleChanged(): void {
    for (const notify of [...this.idleWaiters]) notify();
  }

  list(): Array<{ swarm: SwarmRecord; members: SwarmMemberRecord[]; budget: SwarmSnapshot['budget'] }> {
    return Array.from(this.runtimes.values(), (rt) => ({
      swarm: rt.store.readSwarmRecord(),
      members: rt.store.listMembers(),
      budget: rt.store.readBudget(),
    }));
  }

  metrics(swarmId: string) {
    const rt = this.requireHistoryRuntime(swarmId);
    return { swarmId, runtime: rt.metrics.snapshot(), reviews: reviewStats(rt.store) };
  }

  detail(swarmId: string): SwarmDetailView {
    const rt = this.requireRuntime(swarmId);
    // One snapshot, not one per field: loop edges have no narrow read in @agent-mesh/swarm.
    const snapshot = rt.store.snapshot();
    const head = snapshot.swarm.boardHeadSeq;
    const worktreeHealth = rt.worktreeHealth
      ? Object.fromEntries(rt.worktreeHealth.entries())
      : {};
    return {
      swarm: snapshot.swarm,
      members: snapshot.members,
      memberPhases: Object.fromEntries(snapshot.members.map(({ name, sessionId }) => {
        if (rt.spawningMembers.has(name)) return [name, 'starting'];
        const id = rt.memberSessions.get(name) ?? sessionId;
        if (id) return [name, this.service.getSession(id, { includeEvents: false })?.phase ?? 'missing'];
        return [name, rt.coldResumedMembers?.has(name) ? 'parked' : 'unbound'];
      })),
      edges: snapshot.edges,
      joinGroups: snapshot.joinGroups,
      budget: snapshot.budget,
      board: rt.store.readBoard({
        fromSeq: Math.max(1, head - BOARD_VIEW_LIMIT + 1),
        limit: BOARD_VIEW_LIMIT,
      }),
      pendingRestores: [...rt.restores],
      coordinatorSessionId: rt.coordinatorSessionId,
      filePath: rt.filePath,
      ...(Object.keys(worktreeHealth).length > 0 ? { worktreeHealth } : {}),
      ...(rt.coldResumedAt
        ? {
            coldResume: {
              resumedAt: rt.coldResumedAt,
              archivedSessions: rt.coldResumeArchivedSessions ?? 0,
            },
          }
        : {}),
      // Runtime-only gate evidence: never persisted on the member, so a state file cannot fake it.
      ...(rt.gates.size > 0 ? { gates: Object.fromEntries(rt.gates) } : {}),
    };
  }

  /** Full detail per swarm, so a client can list swarms without an N+1 detail round trip. */
  listDetails(): SwarmDetailView[] {
    return Array.from(this.runtimes.keys(), (swarmId) => this.detail(swarmId));
  }

  /**
   * Read-only crash forensics: swarm state files in `swarmDir` that no live runtime owns and that
   * were never closed. Never spawns ACP, never creates a runtime and never mutates swarm state; a
   * state file that cannot be opened is reported as a diagnostic and skipped so one corrupt file
   * cannot take down the panel. Result is cached briefly because this touches disk.
   */
  async listRecoveredSwarms(): Promise<RecoveredSwarmView[]> {
    return this.recovery.listRecoveredSwarms();
  }

  /**
   * Read-only board projection for one recovered swarm. The id must match the `swarm_<16 hex>`
   * file-name shape, so `../` or absolute paths can never select another file.
   */
  async readRecoveredBoard(
    swarmId: string,
    options: RecoveredSwarmBoardOptions = {},
  ): Promise<SwarmBoardMessage[]> {
    return this.recovery.readRecoveredBoard(swarmId, options);
  }

  /**
   * Explicit cold resume: re-mounts an interrupted state file as a live runtime with zero ACP
   * processes and zero model prompts. Every non-terminal member is parked in `waiting`; worktree
   * health and archived session attempts are reported on the returned detail view.
   */
  async resumeRecoveredSwarm(swarmId: string): Promise<SwarmDetailView> {
    const pending = this.mounting.get(swarmId);
    if (pending) return pending;
    const mount = mountRecoveredSwarm(this.host, swarmId);
    this.mounting.set(swarmId, mount);
    try {
      return await mount;
    } finally {
      this.mounting.delete(swarmId);
    }
  }

  /**
   * Explicit per-member continue for a cold-resumed swarm: creates ONE new ACP session, reusing the
   * recorded worktree and the member's retained board cursor. Failure stays structured instead of
   * silently falling back to the project root.
   *
   * Delegates to the unified pause/resume implementation so the dock, the full work bench and the
   * recovered alias all share one operator action and one failure path.
   */
  async resumeColdMember(
    swarmId: string,
    memberName: string,
  ): Promise<SwarmColdMemberResumeResult> {
    const rt = this.requireRuntime(swarmId);
    if (!rt.coldResumedAt) {
      throw new SwarmError(
        'STATE_CONFLICT',
        `Swarm ${swarmId} was not mounted by cold resume; nothing was parked to resume.`,
      );
    }
    const result = await resumeMember(this.host, swarmId, memberName);
    if (!result.sessionId) {
      throw new SwarmError(
        'STATE_CONFLICT',
        `Member "${memberName}" is not a sessionless cold-resumed node; use pause/resume instead.`,
      );
    }
    return {
      swarmId: result.swarmId,
      member: result.member,
      sessionId: result.sessionId,
      worktreePath: result.worktreePath ?? null,
      branch: result.branch ?? null,
    };
  }

  listPendingRestores(swarmId?: string): SwarmPendingRestore[] {
    const runtimes = swarmId ? [this.requireRuntime(swarmId)] : Array.from(this.runtimes.values());
    return runtimes.flatMap((rt) => [...rt.restores]);
  }

  /** Base URL of the session-scoped swarm MCP gateway (empty until the first session is created). */
  get gatewayUrl(): string {
    return this.gatewayBaseUrl;
  }

  async updateGoal(swarmId: string, input: SwarmGoalUpdate): Promise<SwarmDetailView> {
    await updateSwarmGoal(this.host, swarmId, 'user', input);
    return this.detail(swarmId);
  }

  async send(swarmId: string, input: SwarmHostPostInput): Promise<SwarmPostResult> {
    const rt = this.requireRuntime(swarmId);
    const settings = this.service.getSettings();
    const slots = (input.slots ?? [])
      .filter((slot) => slot && slot.adapterId?.trim())
      .map((slot) => resolveSlotDefaults(settings, slot));
    for (const slot of slots) {
      rt.slotPreferences.push(toTrackedSlotPreference(slot));
    }
    const result = await rt.store.post({
      caller: null,
      kind: input.kind ?? 'directive',
      body: appendSlotBlock(input.body, slots),
      mentions: input.mentions ?? [SWARM_COORDINATOR_NAME],
      ...(input.priority ? { priority: input.priority } : {}),
      ...(input.replyToSeq !== undefined ? { replyToSeq: input.replyToSeq } : {}),
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    });
    // Operator-origin only: a message to a cold-resumed member is an explicit request to bring it
    // back, so its session is started here. Member-origin posts never reach this path.
    const wakes = await resumeRecoveredTargets(this.host, rt, result.plannedWakes);
    const posted =
      wakes.length === result.plannedWakes.length ? result : { ...result, plannedWakes: wakes };
    if (input.fromConversation === true) {
      await saveSwarmMessage(this.host, rt, 'user', input.body, result.message.id);
    }
    afterPost(this.host, rt, posted);
    return posted;
  }

  /**
   * Host-side worker spawn: lets the user directly dispatch a task to a specific `@Agent`
   * (with explicit model, reasoning effort, permission and workspace mode) inside a running swarm.
   */
  async spawnMember(swarmId: string, input: SwarmHostSpawnInput): Promise<unknown> {
    const rt = this.requireRuntime(swarmId);
    if (rt.closing || this.disposed) {
      throw new SwarmError('STATE_CONFLICT', `Swarm ${swarmId} is closing.`);
    }
    const adapterId = input.adapterId.trim();
    if (!adapterId) {
      throw new SwarmError('INVALID_REQUEST', 'adapterId is required.');
    }
    const brief = (input.brief ?? '').trim();
    if (!brief) {
      throw new SwarmError('INVALID_REQUEST', 'brief is required.');
    }

    const swarm = rt.store.readSwarmRecord();
    const existingNames = new Set(rt.store.readRoster().map((member) => member.name));
    const baseName = normalizeMemberName(input.name?.trim() || adapterId);
    let name = baseName;
    if (!input.name?.trim()) {
      let suffix = 2;
      while (existingNames.has(name)) {
        const suffixText = `-${suffix++}`;
        name = `${baseName.slice(0, 24 - suffixText.length)}${suffixText}`;
      }
    }

    // Permission stays a cap: never exceed the swarm ceiling. Everything the caller left out is
    // resolved by memberSpawn against the adapter/global defaults, so a host-dispatched member
    // honours "跟随全局" exactly like one the coordinator spawns.
    const defaults = resolveMemberDefaults(this.service.getSettings(), adapterId);
    const permission: SwarmPermission =
      input.permission ??
      (swarm.permissionCeiling === 'read_only' ? 'read_only' : defaults.permission);

    // "+ 子节点": the operator picks the parent node on the work graph. The parent is validated
    // exactly like a coordinator spawn (it must exist, be alive and be below the depth ceiling),
    // and the existing memberSpawn flow performs the spawn: no second spawn channel is created.
    const spawnedBy = (input.spawnedBy ?? '').trim() || SWARM_COORDINATOR_NAME;
    const parent = rt.store.getMember(spawnedBy);
    if (parent.depth >= 2) {
      throw new SwarmError(
        'DEPTH_LIMIT',
        `Member "${parent.name}" is at depth 2 and cannot spawn further members.`,
      );
    }

    return memberSpawn(
      this.host,
      {
        swarmId: rt.id,
        memberName: parent.name,
        role: parent.role,
        depth: parent.depth,
      },
      {
        name,
        brief,
        adapter_id: adapterId,
        ...(input.model ? { model: input.model } : {}),
        ...(input.reasoningEffort ? { reasoning_effort: input.reasoningEffort } : {}),
        permission,
        ...(input.workspaceMode ? { workspace_mode: input.workspaceMode } : {}),
        idempotency_key: input.idempotencyKey?.trim() || `host-spawn-${randomUUID()}`,
      },
    );
  }

  /**
   * Stops one member: cancels its running ACP turn, waits for the turn to settle, then records
   * `stopped` so every later wake is skipped. The coordinator is refused (INVALID_REQUEST).
   */
  async pauseMember(swarmId: string, memberName: string): Promise<SwarmPauseResult> {
    return pauseMember(this.host, swarmId, memberName);
  }

  /** Returns a paused member to `waiting` and re-arms one wake when a message is still pending. */
  async resumeMember(swarmId: string, memberName: string): Promise<SwarmPauseResult> {
    return resumeMember(this.host, swarmId, memberName);
  }

  /** Switches the operator autonomy gate; later swarm_spawn calls honour the new mode. */
  async setAutonomyMode(swarmId: string, mode: unknown): Promise<SwarmRecord> {
    return setAutonomyMode(this.host, swarmId, mode);
  }

  async updateProposal(
    swarmId: string,
    memberName: string,
    patch: SwarmProposalUpdateInput,
  ): Promise<SwarmMemberRecord> {
    return updateProposal(this.host, swarmId, memberName, patch);
  }

  /** Approves pending proposals: start creates sessions/worktrees, waiting parks them. */
  async approveProposals(
    swarmId: string,
    input: SwarmApproveProposalsInput,
  ): Promise<SwarmApproveProposalsResult> {
    return approveProposals(this.host, swarmId, input);
  }

  /** Atomically discards proposals; attached feedback wakes the proposer with a directive. */
  async discardProposals(
    swarmId: string,
    input: SwarmDiscardProposalsInput,
  ): Promise<SwarmDiscardProposalsResult> {
    return discardProposals(this.host, swarmId, input);
  }

  /** Deletes exactly one proposed member; every other state is a structured conflict. */
  async discardProposal(
    swarmId: string,
    memberName: string,
  ): Promise<SwarmDiscardProposalsResult> {
    return discardProposal(this.host, swarmId, memberName);
  }

  async refill(swarmId: string, extra: number = SWARM_BUDGET_REFILL_DEFAULT): Promise<SwarmSnapshot> {
    const rt = this.requireRuntime(swarmId);
    const snapshot = await rt.store.refillBudget(extra);
    emitBudgetIfChanged(this.host, rt);
    return snapshot;
  }

  private async waitForMemberIdle(rt: SwarmRuntime, memberName: string): Promise<void> {
    const timerEntry = rt.timers.get(memberName);
    if (timerEntry) {
      clearTimeout(timerEntry.timer);
      rt.timers.delete(memberName);
      this.notifyIdleChanged();
    }
    if (!rt.inFlight.has(memberName)) return;
    const activeSessionId = rt.memberSessions.get(memberName);
    if (activeSessionId) {
      await this.service
        .cancel(activeSessionId)
        .catch((error) => this.service.reportCleanupFailure('cancel-member-turn', error));
    }
    while (rt.inFlight.has(memberName)) {
      const waiter = this.createIdleWaiter(Date.now() + 15_000, 15_000);
      if (!rt.inFlight.has(memberName)) {
        waiter.cancel();
        break;
      }
      await waiter.promise;
    }
  }

  /**
   * Rotates a worker to a brand-new ACP session while preserving its worktree, branch, member
   * identity and board cursors (Ralph-Loop fresh context). Never rolls over the coordinator.
   */
  async rolloverMember(
    swarmId: string,
    memberName: string,
    options: SwarmRolloverOptions = {},
  ): Promise<SwarmRolloverResult> {
    return rolloverMember(this.host, swarmId, memberName, options);
  }

  /** Metadata list of a member slot's ACP session versions (oldest first). */
  listMemberVersions(swarmId: string, memberName: string): SwarmMemberVersionsView {
    const rt = this.requireHistoryRuntime(swarmId);
    const member = rt.store.getMember(memberName);
    return buildMemberVersionsView(rt, member);
  }

  /**
   * Read-only transcript of one session version. Prefers the durable rollover archive and falls
   * back to a live/archived ACP session; never mutates the member or starts an ACP call.
   */
  async readMemberVersion(
    swarmId: string,
    memberName: string,
    version: number,
  ): Promise<SwarmMemberVersionTranscript> {
    const rt = this.requireHistoryRuntime(swarmId);
    if (!Number.isSafeInteger(version) || version < 1) {
      throw new SwarmError(
        'INVALID_REQUEST',
        `Session version must be a positive integer (got ${String(version)}).`,
      );
    }
    const member = rt.store.getMember(memberName);
    const transcript = await readMemberVersionTranscript(this.host, rt, member, version);
    if (!transcript) {
      throw new SwarmError(
        'NOT_FOUND',
        `Session version ${version} of "${memberName}" has no readable transcript.`,
      );
    }
    return transcript;
  }

  /**
   * Retires a worker mid-swarm (cascading to any descendants): closes ACP session processes in
   * parallel while preserving worktrees for diff/review/merge.
   */
  async retireMember(swarmId: string, memberName: string): Promise<SwarmRetireResult> {
    return retireMember(this.host, swarmId, memberName);
  }

  /**
   * Waits until no turn is running and no wake timer is pending. Event-driven: it resolves as
   * soon as the swarm settles, and it throws instead of silently giving up on a timeout.
   */
  async idle(swarmId?: string, options: { timeoutMs?: number } = {}): Promise<void> {
    const timeoutMs = options.timeoutMs ?? IDLE_TIMEOUT_MS;
    const deadline = timeoutMs > 0 ? Date.now() + timeoutMs : null;
    for (;;) {
      // Register before checking, so a change between the check and the wait can never be missed.
      const waiter = this.createIdleWaiter(deadline, timeoutMs);
      if (this.isSettled(swarmId)) {
        waiter.cancel();
        return;
      }
      await waiter.promise;
    }
  }

  private isSettled(swarmId?: string): boolean {
    const runtimes = swarmId
      ? [this.runtimes.get(swarmId)].filter((rt): rt is SwarmRuntime => Boolean(rt))
      : Array.from(this.runtimes.values());
    return runtimes.every(
      (rt) =>
        rt.turns.size === 0 &&
        rt.inFlight.size === 0 &&
        rt.timers.size === 0 &&
        rt.spawningMembers.size === 0,
    );
  }

  private createIdleWaiter(
    deadline: number | null,
    timeoutMs: number,
  ): { promise: Promise<void>; cancel: () => void } {
    let finish: (action: 'resolve' | 'reject') => void = () => {};
    const promise = new Promise<void>((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const notify = (): void => finish('resolve');
      finish = (action) => {
        this.idleWaiters.delete(notify);
        if (timer) clearTimeout(timer);
        if (action === 'resolve') {
          resolve();
          return;
        }
        reject(
          new Error(
            `Swarm did not settle within ${timeoutMs}ms: a turn is still running or a wake is still pending.`,
          ),
        );
      };
      if (deadline !== null) {
        timer = setTimeout(() => finish('reject'), Math.max(0, deadline - Date.now()));
        timer.unref();
      }
      this.idleWaiters.add(notify);
    });
    return { promise, cancel: () => finish('resolve') };
  }

  async shutdown(swarmId: string): Promise<SwarmShutdownResult> {
    return shutdown(this.host, swarmId);
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    await Promise.allSettled(this.mounting.values());
    for (const swarmId of Array.from(this.runtimes.keys())) {
      try {
        await this.shutdown(swarmId);
      } catch (error) {
        // Keep tearing down the remaining swarms; each failure stays observable.
        this.service.reportCleanupFailure('dispose-swarm-runtime', error);
      }
    }
    const gateway = this.gateway;
    this.gateway = null;
    this.gatewayBaseUrl = '';
    this.gatewayPromise = null;
    if (gateway) {
      await gateway.close().catch((error) => this.service.reportCleanupFailure('close-swarm-gateway', error));
    }
    this.tokens.clear();
    this.sessionTokens.clear();
    if (this.inboxTimer) {
      clearTimeout(this.inboxTimer);
      this.inboxTimer = null;
    }
    this.serviceEventsUnsub();
    this.blockerResolutions.clear();
    this.inboxSignature = '';
    this.listeners.clear();
    // Release anything still waiting on `idle()` instead of leaving it hanging forever.
    this.notifyIdleChanged();
  }
}
