import path from 'node:path';
import { answerForm } from './question-form.js';
import {
  AcpSessionManager,
  AcpWarmPool,
  decidePermissionByPolicy,
  probeAcpAgent,
  type AcpDiagnosticEvent,
  type AcpLaunchSpec,
  type AcpPermissionDecisionHandler,
  type AcpPermissionPolicy,
  type AcpPrewarmedSession,
  type AcpProbeReport,
  type AcpPromptTurnOptions,
  type AcpPromptTurnResult,
  type AcpSetConfigOptionResult,
  type AcpSetModeResult,
  type AcpSetModelOptions,
  type AcpSteerOptions,
  type AcpSteerResult,
  type AcpWarmPoolStats,
  type ManagedAcpSession,
} from '@agent-mesh/acp-core';
import {
  fetchAdapterQuota,
  invalidateAdapterCache,
  type AdapterQuotaSnapshot,
  type DiscoveredAcpAdapter,
} from '@agent-mesh/adapters';
import {
  diffWorktree,
  mergeWorktree,
  type DiffWorktreeOptions,
  type MergeWorktreeOptions,
  type MergeWorktreeResult,
  type WorktreeDiff,
} from '@agent-mesh/worktree-manager';

import {
  buildProbeFailureReport,
  listAdapterDetails,
  listDiscoveredAdapters,
  resolveLaunchSpec,
  type AdapterDetailView,
} from './adapter-catalog.js';
import { CapabilityCache } from './capability-cache.js';
import { QuotaCache } from './quota-cache.js';
import { InteractiveWarmCoordinator } from './interactive-warm.js';
import { SessionLifecycle } from './session-lifecycle.js';
import { QuickAsks } from './quick-asks.js';
import { StartupScheduler } from './startup-scheduler.js';
import type {
  AgentMeshPluginConfig,
  MeshCloseOptions,
  MeshEvent,
  MeshSessionView,
  MeshSpawnOptions,
  MeshWarmRequest,
  QuickAskOptions,
  QuickAskResult,
  SessionMcpProvider,
} from './service-contracts.js';
import {
  createAskUserHandler,
  toPermissionResponse,
  type PendingApprovalRecord,
  type PendingPermissionView,
  type PermissionResolution,
} from './approval-queue.js';
import {
  loadBindingsSync,
  loadCapabilitiesSync,
  loadQuotasSync,
  loadSettingsSync,
  normalizeBindingRecord,
  normalizeSettings,
  saveBindings,
  saveSettings,
  type AdapterCapabilitySnapshot,
  type AgentMeshSettings,
  type SessionBindingRecord,
  type SessionBindingSummary,
} from './config-store.js';
import { assertProjectSettings } from './project-settings.js';
import { allowedProjectRoots, isWithinRoots } from './path-confinement.js';
import {
  listProjectFiles,
  type ProjectFileEntry,
} from './project-file-index.js';
import { SkillCatalogCapture } from './skill-catalog-capture.js';
import {
  extractAccountTier,
  extractAdapterFeatures,
  forkManagedSession,
  rewindManagedSession,
  steerManagedSession,
} from './session-controls.js';
import { ConflictError, NotFoundError, ValidationError } from './mesh-errors.js';
import { errorMessage } from '@agent-mesh/wire';

export type { AdapterCapabilitySnapshot };
export {
  invalidateProjectFileCache,
  listProjectFiles,
  type ProjectFileEntry,
} from './project-file-index.js';
export { normalizePromptContent } from './prompt-content.js';
export type { AdapterDetailView } from './adapter-catalog.js';
export type {
  PendingPermissionView,
  PermissionResolution,
} from './approval-queue.js';
export type {
  AgentMeshPluginConfig,
  MeshCloseOptions,
  MeshEvent,
  MeshSessionView,
  MeshSpawnOptions,
  MeshWarmRequest,
  QuickAskOptions,
  QuickAskResult,
  SessionMcpAttachment,
  SessionMcpProvider,
} from './service-contracts.js';

const DEFAULT_MESH_WARM_POOL_MAX_TOTAL = 12;

export class AgentMeshService {
  private readonly sessionManager = new AcpSessionManager({
    onDiagnostic: (event) => this.reportAcpDiagnostic(event),
  });
  private readonly warmPool: AcpWarmPool;
  private readonly customSpecs = new Map<string, AcpLaunchSpec>();
  private readonly sessionMcpProviders = new Set<SessionMcpProvider>();
  private readonly interactiveWarm: InteractiveWarmCoordinator;
  private readonly scheduler: StartupScheduler;
  private readonly sessions: SessionLifecycle;
  private readonly asks: QuickAsks;
  private readonly meshListeners = new Set<(event: MeshEvent) => void>();
  private readonly pendingApprovals = new Map<string, PendingApprovalRecord>();
  private readonly skillCatalog: SkillCatalogCapture;
  private readonly capabilities: CapabilityCache;
  private readonly quotas: QuotaCache;
  private readonly unsubManager: () => void;
  private settings: AgentMeshSettings;
  private bindings: Record<string, SessionBindingRecord>;
  private disposed = false;
  private disposal?: Promise<void>;

  constructor(readonly config: AgentMeshPluginConfig = {}, private readonly questions = false) {
    const reportCleanupFailure = (scope: string, error: unknown) => this.reportCleanupFailure(scope, error);
    this.skillCatalog = new SkillCatalogCapture({ configFile: config.configFile, reportCleanupFailure });
    this.warmPool = new AcpWarmPool({
      maxTotal: config.warmPoolLimits?.maxTotal ?? DEFAULT_MESH_WARM_POOL_MAX_TOTAL,
      ...(config.warmPoolLimits?.maxPerAdapter !== undefined
        ? { maxPerAdapter: config.warmPoolLimits.maxPerAdapter }
        : {}),
      onDiagnostic: (event) => this.reportAcpDiagnostic(event),
    });
    this.scheduler = new StartupScheduler(config.startupLimits, () => {
      if (this.meshListeners.size) {
        this.emitEvent({ type: 'startup_updated', startup: this.startupStats(), timestamp: new Date().toISOString() });
      }
    });
    this.settings = loadSettingsSync(config.configFile);
    this.bindings = loadBindingsSync(config.configFile);
    this.capabilities = new CapabilityCache(loadCapabilitiesSync(config.configFile), {
      configFile: config.configFile,
      resolveLaunchSpec: (adapterId) => this.resolveLaunchSpec(adapterId),
      knownAdapterIds: () => this.listDiscoveredAdapters().map((entry) => entry.id),
      reportCleanupFailure: (scope, error) => this.reportCleanupFailure(scope, error),
      onCapabilitiesUpdated: (adapterId, capabilities, timestamp) =>
        this.emitEvent({ type: 'capabilities_updated', adapterId, capabilities, timestamp }),
    });
    this.quotas = new QuotaCache(loadQuotasSync(config.configFile), {
      configFile: config.configFile,
      isDisposed: () => this.disposed,
      getSettings: () => this.settings,
      knownAdapterIds: () => this.listDiscoveredAdapters().map((entry) => entry.id),
      listDiscoveredAdapters: () => this.listDiscoveredAdapters(),
      getCachedAccountTier: (adapterId) => this.capabilities.getAccountTier(adapterId),
      fetchQuota: config.quotaFetcher ?? fetchAdapterQuota,
      reportCleanupFailure: (scope, error) => this.reportCleanupFailure(scope, error),
      onQuotaUpdated: (adapterId, quota, timestamp) =>
        this.emitEvent({ type: 'quota_updated', adapterId, quota, timestamp }),
      onDiagnostic: (event) => this.reportAcpDiagnostic(event),
    });
    if (config.defaultPermissionPolicy) {
      this.settings = {
        ...this.settings,
        defaultPermissionPolicy: config.defaultPermissionPolicy,
      };
    }
    if (config.customSpecs) {
      for (const [id, spec] of Object.entries(config.customSpecs)) {
        this.customSpecs.set(id, spec);
      }
    }
    this.unsubManager = this.sessionManager.onEvent((event) => {
      this.skillCatalog.captureEvent(event, (sessionId) =>
        this.sessionManager.get(sessionId, { includeEvents: false }),
      );
      if (event.type === 'session_closed' || (event.type === 'session_status' && event.status === 'error')) {
        this.cancelApprovalsForSession(event.sessionId);
      }
      this.emitEvent(event);
    });
    this.interactiveWarm = new InteractiveWarmCoordinator({
      enableElicitation: id => this.questions && id !== 'dsh',
      mode: () => this.settings.interactiveWarmMode,
      canPrewarm: (adapter) => this.scheduler.canPrewarm(adapter),
      changed: () => this.scheduler.changed(),
      isDisposed: () => this.disposed,
      isAdapterEnabled: (adapterId) => this.settings.adapters[adapterId]?.enabled !== false,
      resolveLaunchSpec: (adapterId) => this.resolveLaunchSpec(adapterId),
      listSessions: () => this.listSessions({ includeEvents: false })
        .filter((view) => this.sessions.canAutoReuse(view)).map((view) => view.session),
      warm: (request) => this.warmInPool(request, false),
      pool: this.warmPool,
      sessionMcpProviders: this.sessionMcpProviders,
      recordCapabilities: (adapterId, caps) => void this.capabilities.record(adapterId, caps),
      reportCleanupFailure: (scope, error) => this.reportCleanupFailure(scope, error),
    });
    this.sessions = new SessionLifecycle({
      enableElicitation: id => this.questions && id !== 'dsh',
      controls: this,
      sessionManager: this.sessionManager, scheduler: this.scheduler, warmPool: this.warmPool,
      interactiveWarm: this.interactiveWarm, sessionMcpProviders: this.sessionMcpProviders,
      settings: () => this.settings,
      assertNotDisposed: () => this.assertNotDisposed(),
      resolveLaunchSpec: (adapter) => this.resolveLaunchSpec(adapter),
      createAskUserHandler: (adapter, id, early) => this.createAskUserHandler(adapter, id, early),
      resolveApproval: (id, resolution) => this.resolveApproval(id, resolution),
      cancelApprovalsForSession: (id) => this.cancelApprovalsForSession(id),
      awaitingApproval: (id) => Array.from(this.pendingApprovals.values()).some((p) => p.view.sessionId === id),
      onReady: (session) => this.emitEvent({
        type: 'session_status', sessionId: session.id, status: session.status, timestamp: new Date().toISOString(),
      }),
      capture: (session) => {
        void this.capabilities.record(session.adapterId, {
          modes: session.modes,
          models: session.models,
          configOptions: session.configOptions,
          features: extractAdapterFeatures(session.initMeta, session.agentCapabilities),
        }).catch((error) => this.reportCleanupFailure('capability-cache.record', error));
        // An announce that arrived before the manager attached its listeners is stored on the
        // snapshot and never replayed as a live turn event.
        this.skillCatalog.captureSession(session);
      },
      reportCleanupFailure: (scope, error) => this.reportCleanupFailure(scope, error),
    });
    this.asks = new QuickAsks({
      send: (id, prompt, options) => this.send(id, prompt, options),
      controls: this,
      sessions: this.sessions, manager: this.sessionManager, settings: () => this.settings,
      setPolicy: (id, policy) => this.setPermissionPolicy(id, policy),
      emit: (event) => this.emitEvent(event),
      assertNotDisposed: () => this.assertNotDisposed(),
    });
  }

  /**
   * Full records, transcripts included. Exactly one caller may use this: the endpoint that
   * restores a conversation after a reload. Everything else gets a summary.
   */
  listBindings(): Record<string, SessionBindingRecord> {
    return structuredClone(this.bindings);
  }

  /**
   * The snapshot/event shape: metadata only. Summaries have no `messages` field at all, so a
   * consumer that wants the transcript must fetch the full record instead of reading a field
   * the payload never carried.
   */
  listBindingSummaries(): Record<string, SessionBindingSummary> {
    const out: Record<string, SessionBindingSummary> = {};
    for (const [id, record] of Object.entries(this.bindings)) {
      const { messages, ...summary } = record;
      out[id] = { ...summary, hasMessages: messages.length > 0 };
    }
    return out;
  }

  getBinding(dshSessionId: string): SessionBindingRecord | undefined {
    if (!Object.hasOwn(this.bindings, dshSessionId)) return undefined;
    const rec = this.bindings[dshSessionId];
    return rec ? structuredClone(rec) : undefined;
  }

  async upsertBinding(
    dshSessionId: string,
    input: Partial<SessionBindingRecord> & { adapterId: string },
  ): Promise<SessionBindingRecord> {
    this.assertNotDisposed();
    const existing = this.bindings[dshSessionId];
    // The UI uses this as a revision for scoped transcript reads, even on back-to-back saves.
    const previous = Date.parse(existing?.updatedAt ?? '');
    const now = Date.now();
    const merged = normalizeBindingRecord(dshSessionId, {
      ...existing,
      ...input,
      dshSessionId,
      updatedAt: new Date(previous >= now ? previous + 1 : now).toISOString(),
    });
    if (!merged) {
      throw new ValidationError(`Invalid session binding payload for '${dshSessionId}'.`);
    }
    this.bindings = {
      ...this.bindings,
      [dshSessionId]: merged,
    };
    await saveBindings(this.config.configFile, this.bindings);
    this.emitEvent({
      type: 'bindings_updated',
      bindings: this.listBindingSummaries(),
      timestamp: merged.updatedAt,
    });
    return structuredClone(merged);
  }

  async deleteBinding(dshSessionId: string): Promise<boolean> {
    this.assertNotDisposed();
    if (!this.bindings[dshSessionId]) return false;
    const next = { ...this.bindings };
    delete next[dshSessionId];
    this.bindings = next;
    await saveBindings(this.config.configFile, this.bindings);
    this.emitEvent({
      type: 'bindings_updated',
      bindings: this.listBindingSummaries(),
      timestamp: new Date().toISOString(),
    });
    return true;
  }

  getSettings(): AgentMeshSettings {
    return structuredClone(this.settings);
  }

  async updateSettings(patch: Partial<AgentMeshSettings>): Promise<AgentMeshSettings> {
    this.assertNotDisposed();
    assertProjectSettings(patch);
    const merged: AgentMeshSettings = normalizeSettings(
      {
        ...this.settings,
        ...patch,
      },
      this.settings,
    );
    await saveSettings(this.config.configFile, merged);
    this.settings = merged;
    if (patch.adapters !== undefined) {
      // Enabling, disabling or re-pointing an adapter changes what discovery must find.
      invalidateAdapterCache();
    }
    await this.interactiveWarm.reconcile();
    this.emitEvent({
      type: 'config_updated',
      settings: structuredClone(merged),
      timestamp: new Date().toISOString(),
    });
    return this.getSettings();
  }

  private emitEvent(event: MeshEvent): void {
    for (const listener of this.meshListeners) {
      try {
        listener(event);
      } catch (error) {
        // A throwing observer must not break orchestration, and reporting it through the same
        // event bus would recurse into this loop; stderr is the last-resort sink.
        console.warn('[agent-mesh] mesh event listener threw', error);
      }
    }
  }

  /**
   * Reports a degraded-but-survivable failure. Cleanup paths must call this instead of
   * swallowing the error: silent loss of a worktree/branch/attachment is not observable.
   */
  reportCleanupFailure(scope: string, error: unknown): void {
    this.emitEvent({
      type: 'diagnostics',
      level: 'warning',
      scope,
      message: errorMessage(error),
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Turns an ACP kernel diagnostic into a service diagnostics event. The kernel callback is the
   * last observability boundary: it must never throw and must not report through a channel that
   * could re-enter the same callback.
   */
  private reportAcpDiagnostic(event: AcpDiagnosticEvent): void {
    try {
      const raw = event.error;
      const message =
        raw instanceof Error
          ? raw.message
          : typeof raw === 'string'
            ? raw
            : raw === null || raw === undefined
              ? ''
              : String(raw);
      const scope = event.scope?.trim() ? event.scope.trim() : 'acp.diagnostic';
      this.reportCleanupFailure(scope, message.trim() ? message : 'Unknown ACP failure');
    } catch (error) {
      // Diagnostics are best-effort; a broken sink must stay visible without recursing.
      console.warn('[agent-mesh] failed to report an ACP diagnostic', error);
    }
  }

  subscribe(listener: (event: MeshEvent) => void): () => void {
    this.meshListeners.add(listener);
    return () => {
      this.meshListeners.delete(listener);
    };
  }

  listPendingApprovals(): PendingPermissionView[] {
    return Array.from(this.pendingApprovals.values(), (entry) => ({
      ...entry.view,
      options: [...entry.view.options],
    }));
  }

  resolveApproval(approvalId: string, resolution: PermissionResolution): boolean {
    const pending = this.pendingApprovals.get(approvalId);
    if (!pending) return false;
    this.pendingApprovals.delete(approvalId);
    const response = toPermissionResponse(resolution);
    pending.resolve(response);
    this.emitEvent({
      type: 'approval_resolved',
      approvalId,
      sessionId: pending.view.sessionId,
      resolution,
      timestamp: new Date().toISOString(),
    });
    return true;
  }

  private createAskUserHandler(
    adapterId: string,
    getSessionId: () => string | undefined,
    earlyApprovals?: PendingPermissionView[],
  ): AcpPermissionDecisionHandler {
    return createAskUserHandler(adapterId, {
      isDisposed: () => {
        const id = getSessionId();
        return this.disposed || Boolean(id && this.sessionManager.get(id, { includeEvents: false })?.status === 'closed');
      },
      getSessionId,
      ...(earlyApprovals ? { earlyApprovals } : {}),
      pendingApprovals: this.pendingApprovals,
      emitApprovalRequested: (approval, timestamp) =>
        this.emitEvent({ type: 'approval_requested', approval, timestamp }),
    });
  }

  private cancelApprovalsForSession(sessionId: string): void {
    for (const [approvalId, pending] of this.pendingApprovals.entries()) {
      if (pending.view.sessionId === sessionId) {
        this.resolveApproval(approvalId, { outcome: 'cancelled' });
      }
    }
  }

  private assertNotDisposed(): void {
    if (this.disposed) {
      throw new Error('AgentMeshService has been disposed.');
    }
  }

  registerCustomAdapter(spec: AcpLaunchSpec): void {
    this.assertNotDisposed();
    this.customSpecs.set(spec.id, spec);
    invalidateAdapterCache();
  }

  /**
   * Warms one agent process (`spawn` → `initialize` → `session/new`) so a later session can
   * adopt it. Never sends a prompt and never touches model / config options.
   */
  async prewarmSession(request: MeshWarmRequest): Promise<AcpPrewarmedSession> {
    return this.warmInPool(request, true);
  }

  private async warmInPool(
    request: MeshWarmRequest,
    evictInteractive: boolean,
  ): Promise<AcpPrewarmedSession> {
    this.assertNotDisposed();
    const spec = this.resolveLaunchSpec(request.adapterId);
    if (!spec) {
      throw new NotFoundError(`Adapter '${request.adapterId}' is not available on this machine.`);
    }
    return this.scheduler.run(spec.id, 'warm', (onStartupStage) => {
      this.assertNotDisposed();
      if (this.settings.adapters[request.adapterId]?.enabled === false) {
        throw new ConflictError(`Adapter '${request.adapterId}' is disabled in Agent Mesh settings.`);
      }
      if (evictInteractive) {
        this.evictInteractiveForCapacity(spec.id);
      }
      return this.warmPool.warm({ spec, cwd: request.cwd, mcpServers: request.mcpServers ?? [], onStartupStage,
        enableElicitation: this.questions && spec.id !== 'dsh' });
    });
  }

  private evictInteractiveForCapacity(adapterId: string): void {
    this.warmPool.sweep();
    const stats = this.warmPool.stats();
    const bucket = stats.perAdapter[adapterId];
    const adapterLive = bucket ? bucket.idle + bucket.warming + bucket.acquired : 0;
    let totalLive = stats.idle + stats.warming + stats.acquired;
    if (adapterLive >= stats.limits.maxPerAdapter) {
      if (this.interactiveWarm.evictIdle({ adapterId })) totalLive -= 1;
    }
    if (totalLive >= stats.limits.maxTotal) {
      this.interactiveWarm.evictIdle();
    }
  }

  /**
   * Takes a warm entry that matches adapter, cwd and MCP servers. `undefined` means a miss,
   * and the caller must cold-start explicitly.
   */
  acquireWarmSession(request: MeshWarmRequest): AcpPrewarmedSession | undefined {
    this.assertNotDisposed();
    const spec = this.resolveLaunchSpec(request.adapterId);
    if (!spec) return undefined;
    return this.warmPool.acquire({
      enableElicitation: this.questions && spec.id !== 'dsh',
      spec,
      cwd: request.cwd,
      mcpServers: request.mcpServers ?? [],
    });
  }

  /** Destroys a warm entry this service still owns (never one already handed to a session). */
  async destroyWarmSession(entry: AcpPrewarmedSession): Promise<void> {
    if (entry.state === 'handed_off') return;
    await this.warmPool
      .destroy(entry, 'manual')
      .catch((error) => this.reportCleanupFailure('destroy-warm-session', error));
  }

  startupStats(): import('./service-contracts.js').StartupSnapshot {
    return { ...this.scheduler.stats(), interactiveWarm: this.interactiveWarm.stats() };
  }

  warmPoolStats(): AcpWarmPoolStats {
    return this.warmPool.stats();
  }

  /**
   * Starts warming an interactive `inherit` session in the background (with real `cwd` and
   * real MCP attachments) so the user's first prompt adopts it in < 5ms instead of paying a
   * 2.5–4.2s CLI cold start. Idempotent and safe to fire-and-forget.
   */
  prewarmInteractiveSession(
    adapterId: string,
    cwd: string,
  ): { status: 'ready' | 'warming' | 'live' | 'skipped' } {
    return this.interactiveWarm.prewarm(adapterId, cwd);
  }

  /**
   * Registers a provider that attaches extra MCP servers to every external session
   * this plugin creates. Returns a disposer.
   */
  addSessionMcpProvider(provider: SessionMcpProvider): () => void {
    this.sessionMcpProviders.add(provider);
    return () => {
      this.sessionMcpProviders.delete(provider);
    };
  }

  resolveLaunchSpec(id: string): AcpLaunchSpec | undefined {
    return resolveLaunchSpec(id, this.settings, this.customSpecs);
  }

  listDiscoveredAdapters(): DiscoveredAcpAdapter[] {
    return listDiscoveredAdapters(this.settings, this.customSpecs);
  }

  listAdapterDetails(options?: { cloneCapabilities?: boolean }): AdapterDetailView[] {
    return listAdapterDetails(options, this.settings, this.customSpecs, this.capabilities, this.quotas);
  }

  /**
   * Operator "re-detect": drops the discovery TTL cache so a CLI installed a moment ago is found
   * now instead of after the cache expires. Filesystem lookups only; no Agent process is spawned.
   */
  rediscoverAdapters(): AdapterDetailView[] {
    this.assertNotDisposed();
    invalidateAdapterCache();
    return this.listAdapterDetails({ cloneCapabilities: false });
  }

  async refreshAdapterQuota(id: string, cwd?: string): Promise<AdapterQuotaSnapshot> {
    return this.quotas.refresh(id, { cwd });
  }

  async refreshAllAdapterQuotas(
    options: { cwd?: string; adapterIds?: string[] } = {},
  ): Promise<Record<string, AdapterQuotaSnapshot>> {
    return this.quotas.refreshAll(options);
  }

  /**
   * Adapter-declared announce capability. Only a measured `false` hides slash commands; an
   * absent declaration stays true so an unprobed adapter never hides skills it does have.
   */
  adapterAdvertisesSkillCommands(adapterId: string): boolean {
    return this.skillCatalog.advertises(adapterId);
  }

  async probeAdapter(id: string, cwd?: string): Promise<AcpProbeReport> {
    this.assertNotDisposed();
    // Probe in the directory a real session would use. Without this the announce is filed under
    // whatever cwd the CLI happened to inherit, so the cache gains a key no project ever reads.
    const probeCwd = cwd?.trim() || this.settings.defaultCwd.trim() || process.cwd();
    if (this.settings.adapters[id]?.enabled === false) {
      return buildProbeFailureReport(id, 'DISABLED', `Adapter '${id}' is disabled in Agent Mesh settings.`, cwd, this.settings);
    }
    let spec: AcpLaunchSpec | undefined;
    try {
      spec = this.resolveLaunchSpec(id);
    } catch (err) {
      return buildProbeFailureReport(id, 'GUARDRAIL_VIOLATION', errorMessage(err), cwd, this.settings);
    }
    if (!spec) {
      return buildProbeFailureReport(id, 'NOT_FOUND', `Adapter '${id}' was not found on this machine.`, cwd, this.settings);
    }
    const report = await probeAcpAgent(spec, {
      cwd: probeCwd,
      onDiagnostic: (event) => this.reportAcpDiagnostic(event),
    });
    if (report.ok) {
      await this.capabilities.record(id, {
        modes: report.modes ?? null,
        models: report.models ?? null,
        configOptions: report.configOptions ?? null,
        features: extractAdapterFeatures(report.initMeta, report.agentCapabilities),
        accountTier: extractAccountTier(report.sessionMeta),
      });
      if (report.availableCommands) {
        // A measured announce (even an empty one) is the strongest evidence the probe tier
        // can produce; a cache failure must not replace the report it was derived from.
        await this.skillCatalog.captureProbe(id, report.cwd, report.availableCommands);
      }
    }
    return report;
  }

  async spawnSession(options: MeshSpawnOptions): Promise<MeshSessionView> {
    return this.sessions.spawnSession(options);
  }

  async send(
    sessionId: string,
    prompt: string,
    options: AcpPromptTurnOptions & Pick<QuickAskOptions, 'askUser'> = {},
  ): Promise<AcpPromptTurnResult> {
    this.assertNotDisposed();
    const { askUser, ...turn } = options;
    const adapter = askUser && this.sessionManager.get(sessionId, { includeEvents: false })?.adapterId;
    if (askUser && adapter && adapter !== 'dsh') {
      turn.onElicitation = (params, signal) => answerForm(params, askUser, signal, `${adapter} · ${sessionId.slice(0, 8)}`);
    }
    return this.sessionManager.send(sessionId, prompt, turn);
  }

  /**
   * Runs one turn and keeps it cancellable by `options.requestKey` for as long as it is in flight.
   * Without a key the call behaves exactly like the plain one-shot ask.
   */
  async quickAsk(options: QuickAskOptions): Promise<QuickAskResult> {
    return this.asks.quickAsk(options);
  }

  cancelPendingAsk(requestKey: string): boolean {
    return this.asks.cancelPendingAsk(requestKey);
  }

  async cancel(sessionId: string): Promise<void> {
    this.assertNotDisposed();
    await this.sessionManager.cancel(sessionId);
  }

  async steerSession(
    sessionId: string,
    prompt: string,
    options?: AcpSteerOptions,
  ): Promise<AcpSteerResult> {
    this.assertNotDisposed();
    return steerManagedSession(this.controlDeps(), sessionId, prompt, options);
  }

  async rewindSession(sessionId: string, cursorId: string): Promise<ManagedAcpSession> {
    this.assertNotDisposed();
    return rewindManagedSession(this.controlDeps(), sessionId, cursorId);
  }

  async forkSession(
    sessionId: string,
    options?: { cursorId?: string },
  ): Promise<MeshSessionView> {
    this.assertNotDisposed();
    return forkManagedSession(this.controlDeps(), sessionId, options);
  }

  private controlDeps() {
    return {
      sessionManager: this.sessionManager,
      getSession: (id: string, opts?: { includeEvents?: boolean }) => this.getSession(id, opts),
      spawnSession: (opts: MeshSpawnOptions) => this.spawnSession(opts),
      resolveLaunchSpec: (id: string) => this.resolveLaunchSpec(id),
    };
  }

  async setMode(sessionId: string, modeId: string): Promise<AcpSetModeResult> {
    this.assertNotDisposed();
    return this.sessionManager.setMode(sessionId, modeId);
  }

  async setModel(
    sessionId: string,
    modelId: string,
    options?: AcpSetModelOptions,
  ): Promise<void> {
    this.assertNotDisposed();
    await this.sessionManager.setModel(sessionId, modelId, options);
  }

  async setConfigOption(
    sessionId: string,
    configId: string,
    value: string,
  ): Promise<AcpSetConfigOptionResult> {
    this.assertNotDisposed();
    return this.sessionManager.setConfigOption(sessionId, configId, value);
  }

  setPermissionPolicy(sessionId: string, policy: AcpPermissionPolicy): MeshSessionView {
    this.assertNotDisposed();
    const view = this.getSession(sessionId);
    if (!view) {
      throw new NotFoundError(`Managed session not found: ${sessionId}`);
    }
    const handler =
      policy === 'ask_user'
        ? this.createAskUserHandler(view.session.adapterId, () => sessionId)
        : policy === 'read_only' ? this.sessions.readOnlyHandler(() => sessionId) : undefined;
    this.sessionManager.setPermissionPolicy(sessionId, policy, handler);

    if (policy !== 'ask_user') {
      for (const [approvalId, pending] of Array.from(this.pendingApprovals.entries())) {
        if (pending.view.sessionId !== sessionId) continue;
        const decided = decidePermissionByPolicy(policy, {
          sessionId: view.session.acpSessionId,
          toolCall: pending.view.toolCall,
          options: pending.view.options,
        });
        const resolution: PermissionResolution =
          decided.outcome.outcome === 'selected'
            ? { outcome: 'selected', optionId: decided.outcome.optionId }
            : { outcome: 'cancelled' };
        this.resolveApproval(approvalId, resolution);
      }
    }

    return this.getSession(sessionId) ?? view;
  }

  getSession(sessionId: string, options?: { includeEvents?: boolean }): MeshSessionView | undefined {
    return this.sessions.getSession(sessionId, options);
  }

  listSessions(options?: { includeEvents?: boolean }): MeshSessionView[] {
    return this.sessions.listSessions(options);
  }

  /** Lists living background descendant processes spawned by one or more managed sessions. */
  async listBackgroundProcesses(
    sessionIds?: readonly string[],
    options?: { force?: boolean },
  ): Promise<Record<string, import('@agent-mesh/acp-core').AcpBackgroundProcess[]>> {
    return this.sessionManager.listBackgroundProcesses(sessionIds, options);
  }

  async diff(sessionId: string, options?: DiffWorktreeOptions): Promise<WorktreeDiff> {
    this.assertNotDisposed();
    const view = this.getSession(sessionId);
    if (!view) {
      throw new NotFoundError(`Managed session not found: ${sessionId}`);
    }
    const targetPath = view.worktree?.worktreePath ?? view.session.cwd;
    return diffWorktree(targetPath, {
      baseRef: options?.baseRef ?? view.worktree?.baseCommit,
      maxDiffBytes: options?.maxDiffBytes,
    });
  }

  async merge(
    sessionId: string,
    options?: MergeWorktreeOptions,
  ): Promise<MergeWorktreeResult> {
    this.assertNotDisposed();
    const view = this.getSession(sessionId);
    if (!view) {
      throw new NotFoundError(`Managed session not found: ${sessionId}`);
    }
    if (!view.worktree) {
      throw new ConflictError(`Session '${sessionId}' is not running inside an isolated worktree.`);
    }
    const result = await mergeWorktree(view.worktree, options);
    if (result.merged) {
      this.emitEvent({
        type: 'session_merged',
        sessionId,
        result,
        timestamp: new Date().toISOString(),
      });
    }
    return result;
  }

  /**
   * Filesystem roots the read-only project file index may touch: temp dir, the config dir, the
   * configured default project, live session workspaces (including worktrees), and bound DSH
   * conversation workspaces (excluding filesystem/home roots).
   */
  private allowedProjectRoots(): string[] {
    const bindingCwds = Object.values(this.bindings).map((binding) => binding.cwd ?? '');
    return allowedProjectRoots(
      this.config.configFile,
      this.settings.defaultCwd,
      this.listSessions({ includeEvents: false }),
      bindingCwds,
    );
  }

  /**
   * Lists project files for `@` mentions, confined to the same roots a caller may legitimately
   * browse. `/api/files` must use this instead of the raw scanner: a model/HTTP supplied `cwd`
   * would otherwise let anyone enumerate the whole disk.
   */
  async listProjectFiles(
    cwd: string,
    options: { query?: string; limit?: number } = {},
  ): Promise<{ files: ProjectFileEntry[]; truncated: boolean }> {
    this.assertNotDisposed();
    const requested = (cwd ?? '').trim();
    if (!requested) {
      throw new ValidationError("Field 'cwd' is required to list project files.");
    }
    const resolved = path.resolve(requested);
    if (!isWithinRoots(resolved, this.allowedProjectRoots())) {
      throw new ValidationError(
        `Project file root is outside the allowed roots (temp dir, config dir, default project, live session workspaces): ${resolved}. ` +
          'Spawn a session in that project (so its workspace becomes allowed) or pass a cwd inside an allowed root.',
      );
    }
    return listProjectFiles({ cwd: resolved, ...options });
  }

  async closeSession(sessionId: string, options: MeshCloseOptions = {}): Promise<void> {
    return this.sessions.closeSession(sessionId, options);
  }

  dispose(): Promise<void> {
    if (!this.disposal) {
      this.disposed = true;
      this.scheduler.dispose();
      this.disposal = Promise.resolve().then(() => this.shutdown());
    }
    return this.disposal;
  }

  private async shutdown(): Promise<void> {
    for (const approvalId of Array.from(this.pendingApprovals.keys())) {
      this.resolveApproval(approvalId, { outcome: 'cancelled' });
    }
    this.asks.dispose();
    this.unsubManager();
    await Promise.all([
      this.interactiveWarm.disposeAll(),
      this.skillCatalog.dispose(),
      this.warmPool.drain(),
      this.sessions.closeAll(),
    ]);
    this.meshListeners.clear();
    this.sessionMcpProviders.clear();
  }
}
