import path from 'node:path';
import {
  AcpSessionManager,
  AcpWarmPool,
  decidePermissionByPolicy,
  mcpServersSignature,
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
  type AcpWarmPoolStats,
  type McpServer,
} from '@agent-mesh/acp-core';
import {
  findAdapter,
  invalidateAdapterCache,
  type DiscoveredAcpAdapter,
} from '@agent-mesh/adapters';
import {
  createWorktree,
  diffWorktree,
  mergeWorktree,
  removeWorktree,
  type DiffWorktreeOptions,
  type ManagedWorktree,
  type MergeWorktreeOptions,
  type MergeWorktreeResult,
  type WorktreeDiff,
} from '@agent-mesh/worktree-manager';

import {
  listAdapterDetails,
  listDiscoveredAdapters,
  resolveLaunchSpec,
  type AdapterDetailView,
} from './adapter-catalog.js';
import { CapabilityCache } from './capability-cache.js';
import {
  InteractiveWarmCoordinator,
  discardSessionAttachments,
} from './interactive-warm.js';
import type {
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
import { allowedProjectRoots, isWithinRoots } from './path-confinement.js';
import {
  listProjectFiles,
  type ProjectFileEntry,
} from './project-file-index.js';
import { SkillCatalogCapture } from './skill-catalog-capture.js';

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

export class AgentMeshService {
  private readonly sessionManager = new AcpSessionManager({
    onDiagnostic: (event) => this.reportAcpDiagnostic(event),
  });
  private readonly warmPool = new AcpWarmPool({
    onDiagnostic: (event) => this.reportAcpDiagnostic(event),
  });
  private readonly customSpecs = new Map<string, AcpLaunchSpec>();
  private readonly sessionMcpProviders = new Set<SessionMcpProvider>();
  private readonly interactiveWarm: InteractiveWarmCoordinator;
  private readonly meshMeta = new Map<
    string,
    { workspaceMode: 'inherit' | 'worktree'; worktree?: ManagedWorktree }
  >();
  private readonly meshListeners = new Set<(event: MeshEvent) => void>();
  private readonly pendingApprovals = new Map<string, PendingApprovalRecord>();
  /**
   * In-flight `quickAsk` turns addressable by the caller's request key. A turn can be stopped
   * before its ACP session id is known to the caller, so the key (not the session) is the handle.
   */
  private readonly pendingAsks = new Map<string, AbortController>();
  private readonly skillCatalog = new SkillCatalogCapture({
    reportCleanupFailure: (scope, error) => this.reportCleanupFailure(scope, error),
  });
  private readonly capabilities: CapabilityCache;
  private readonly unsubManager: () => void;
  private settings: AgentMeshSettings;
  private bindings: Record<string, SessionBindingRecord>;
  private disposed = false;

  constructor(readonly config: AgentMeshPluginConfig = {}) {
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
      this.emitEvent(event);
    });
    this.interactiveWarm = new InteractiveWarmCoordinator({
      isDisposed: () => this.disposed,
      isAdapterEnabled: (adapterId) => this.settings.adapters[adapterId]?.enabled !== false,
      resolveLaunchSpec: (adapterId) => this.resolveLaunchSpec(adapterId),
      listSessions: () => this.sessionManager.list({ includeEvents: false }),
      warm: (spec, warmCwd, mcpServers) => this.warmPool.warm({ spec, cwd: warmCwd, mcpServers }),
      acquire: (request) => this.acquireWarmSession(request),
      sessionMcpProviders: this.sessionMcpProviders,
      recordCapabilities: (adapterId, caps) => void this.capabilities.record(adapterId, caps),
      reportCleanupFailure: (scope, error) => this.reportCleanupFailure(scope, error),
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
      const { messages: _messages, ...summary } = record;
      out[id] = summary;
    }
    return out;
  }

  getBinding(dshSessionId: string): SessionBindingRecord | undefined {
    const rec = this.bindings[dshSessionId];
    return rec ? structuredClone(rec) : undefined;
  }

  async upsertBinding(
    dshSessionId: string,
    input: Partial<SessionBindingRecord> & { adapterId: string },
  ): Promise<SessionBindingRecord> {
    this.assertNotDisposed();
    const existing = this.bindings[dshSessionId];
    const merged = normalizeBindingRecord(dshSessionId, {
      ...existing,
      ...input,
      dshSessionId,
      updatedAt: new Date().toISOString(),
    });
    if (!merged) {
      throw new Error(`Invalid session binding payload for '${dshSessionId}'.`);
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
    const merged: AgentMeshSettings = normalizeSettings(
      {
        ...this.settings,
        ...patch,
        adapters: patch.adapters !== undefined ? patch.adapters : this.settings.adapters,
      },
      this.settings,
    );
    await saveSettings(this.config.configFile, merged);
    this.settings = merged;
    if (patch.adapters !== undefined) {
      // Enabling, disabling or re-pointing an adapter changes what discovery must find.
      invalidateAdapterCache();
    }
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
      message: error instanceof Error ? error.message : String(error),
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
      isDisposed: () => this.disposed,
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
    this.assertNotDisposed();
    const spec = this.resolveLaunchSpec(request.adapterId);
    if (!spec) {
      throw new Error(`Adapter '${request.adapterId}' is not available on this machine.`);
    }
    return this.warmPool.warm({
      spec,
      cwd: request.cwd,
      mcpServers: request.mcpServers ?? [],
    });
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
    return listAdapterDetails(options, this.settings, this.customSpecs, this.capabilities);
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
      return {
        id,
        title: id,
        tier: 'native-acp',
        command: id,
        args: [],
        cwd: cwd ?? '',
        ok: false,
        durationMs: 0,
        error: { code: 'DISABLED', message: `Adapter '${id}' is disabled in Agent Mesh settings.` },
      };
    }
    let spec: AcpLaunchSpec | undefined;
    try {
      spec = this.resolveLaunchSpec(id);
    } catch (err) {
      const adapter = findAdapter(id);
      return {
        id,
        title: this.settings.adapters[id]?.title ?? adapter?.title ?? id,
        tier: adapter?.tier ?? 'native-acp',
        command: this.settings.adapters[id]?.command ?? adapter?.searchedPaths[0] ?? id,
        args: this.settings.adapters[id]?.args ?? [],
        cwd: cwd ?? '',
        ok: false,
        durationMs: 0,
        error: {
          code: 'GUARDRAIL_VIOLATION',
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
    if (!spec) {
      const adapter = findAdapter(id);
      return {
        id,
        title: adapter?.title ?? id,
        tier: adapter?.tier ?? 'native-acp',
        command: adapter?.searchedPaths[0] ?? id,
        args: [],
        cwd: cwd ?? '',
        ok: false,
        durationMs: 0,
        error: { code: 'NOT_FOUND', message: `Adapter '${id}' was not found on this machine.` },
      };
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
    this.assertNotDisposed();
    if (this.settings.adapters[options.adapterId]?.enabled === false) {
      throw new Error(`Adapter '${options.adapterId}' is disabled in Agent Mesh settings.`);
    }
    const spec = this.resolveLaunchSpec(options.adapterId);
    if (!spec) {
      throw new Error(`Adapter '${options.adapterId}' is not available on this machine.`);
    }

    const override = this.settings.adapters[options.adapterId];
    const workspaceMode = options.workspaceMode ?? override?.workspaceMode ?? 'inherit';
    let worktree: ManagedWorktree | undefined;
    let effectiveCwd = options.cwd;
    let adoptedWorktree = false;

    if (options.worktree) {
      if (workspaceMode !== 'worktree') {
        throw new Error(
          "A prebuilt worktree can only be adopted together with workspaceMode 'worktree'.",
        );
      }
      worktree = options.worktree;
      adoptedWorktree = true;
      effectiveCwd = worktree.worktreePath;
    } else if (workspaceMode === 'worktree') {
      worktree = await createWorktree(options.cwd, {
        label: options.label ?? options.adapterId,
        baseRef: options.baseRef,
        baseDir: options.worktreeBaseDir,
      });
      effectiveCwd = worktree.worktreePath;
    }

    let mcpServers: McpServer[] = [...(options.mcpServers ?? [])];
    let prewarmed = options.prewarmed;
    const attachments: SessionMcpAttachment[] = [];
    let claimedInteractive = false;

    if (
      !prewarmed &&
      workspaceMode === 'inherit' &&
      !options.resumeSessionId &&
      mcpServers.length === 0
    ) {
      const claimed = await this.interactiveWarm.claim(options.adapterId, effectiveCwd);
      if (claimed) {
        prewarmed = claimed.entry;
        mcpServers = [...claimed.mcpServers];
        attachments.push(...claimed.attachments);
        claimedInteractive = true;
      }
    }

    const effectivePolicy =
      options.permissionPolicy ??
      override?.permissionPolicy ??
      this.settings.defaultPermissionPolicy;

    if (!claimedInteractive) {
      try {
        for (const provider of this.sessionMcpProviders) {
          const attachment = await provider.createAttachment({
            adapterId: options.adapterId,
            cwd: effectiveCwd,
            existing: mcpServers,
          });
          if (!attachment || attachment.entries.length === 0) continue;
          attachments.push(attachment);
          mcpServers.push(...attachment.entries);
        }
      } catch (error) {
        if (worktree && !adoptedWorktree) {
          await removeWorktree(worktree, { deleteBranch: true, force: true }).catch((cleanupError) =>
            this.reportCleanupFailure('remove-worktree-after-attachment-failure', cleanupError),
          );
        }
        throw error;
      }
    }

    const sessionBox: { sessionId?: string } = {};
    const earlyApprovals: PendingPermissionView[] = [];
    const permissionHandler: AcpPermissionDecisionHandler | undefined =
      options.onPermissionRequest ??
      (effectivePolicy === 'ask_user'
        ? this.createAskUserHandler(options.adapterId, () => sessionBox.sessionId, earlyApprovals)
        : undefined);

    if (
      prewarmed &&
      mcpServersSignature(prewarmed.mcpServers) !== mcpServersSignature(mcpServers)
    ) {
      await this.discardWarmEntry(prewarmed);
      throw new Error(
        `Prewarmed entry for '${options.adapterId}' was warmed with a different MCP server list; ` +
          'pass the exact list the entry was warmed with or cold-start without it.',
      );
    }

    try {
      const session = await this.sessionManager.spawn(spec, {
        cwd: effectiveCwd,
        permissionPolicy: effectivePolicy,
        onPermissionRequest: permissionHandler,
        mcpServers,
        resumeSessionId: options.resumeSessionId,
        metadata: {
          ...(options.metadata ?? {}),
          workspaceMode,
          permissionPolicy: effectivePolicy,
          ...(worktree ? { worktreePath: worktree.worktreePath, branch: worktree.branch } : {}),
        },
        ...(prewarmed ? { prewarmed } : {}),
      });
      sessionBox.sessionId = session.id;
      for (const attachment of attachments) {
        try {
          attachment.bind(session.id);
        } catch (error) {
          // A provider that fails to bind must not invalidate an otherwise usable session,
          // but the lost attachment has to stay observable.
          this.reportCleanupFailure('bind-session-mcp-attachment', error);
        }
      }
      for (const view of earlyApprovals) {
        view.sessionId = session.id;
      }
      this.meshMeta.set(session.id, { workspaceMode, worktree });
      void this.capabilities.record(options.adapterId, {
        modes: session.modes,
        models: session.models,
        configOptions: session.configOptions,
      });
      // An announce that arrived before the manager attached its listeners is stored on the
      // snapshot and never replayed as a live turn event.
      this.skillCatalog.captureSession(session);
      if (options.applySessionPreferences !== false) {
        await this.applySessionPreferences(session.id, {
          modeId: options.modeId ?? override?.defaultModeId,
          modelId: options.modelId ?? override?.defaultModelId,
          reasoningEffort: options.reasoningEffort ?? override?.defaultReasoningEffort,
        });
      }
      const updatedSession = this.sessionManager.get(session.id) ?? session;
      return { session: updatedSession, workspaceMode, worktree };
    } catch (error) {
      if (prewarmed) {
        await this.discardWarmEntry(prewarmed);
      }
      discardSessionAttachments(attachments, (scope, error) =>
        this.reportCleanupFailure(scope, error),
      );
      for (const view of earlyApprovals) {
        this.resolveApproval(view.id, { outcome: 'cancelled' });
      }
      if (worktree && !adoptedWorktree) {
        await removeWorktree(worktree, { deleteBranch: true, force: true }).catch((cleanupError) =>
          this.reportCleanupFailure('remove-worktree-after-spawn-failure', cleanupError),
        );
      }
      throw error;
    }
  }

  /**
   * Hands a warm entry back after a failed spawn. An entry the session manager already took
   * over owns its own process, so the pool must not touch it.
   */
  private async discardWarmEntry(entry: AcpPrewarmedSession): Promise<void> {
    try {
      if (entry.state === 'acquired') {
        this.warmPool.release(entry);
        return;
      }
      if (entry.state === 'handed_off' || entry.state === 'destroyed') return;
      await this.warmPool.destroy(entry, 'manual');
    } catch (error) {
      // The pool may already have reclaimed it (process exit, idle timeout or drain); the
      // failed destroy still has to stay observable instead of vanishing.
      this.reportCleanupFailure('discard-warm-entry', error);
    }
  }

  async send(
    sessionId: string,
    prompt: string,
    options?: AcpPromptTurnOptions,
  ): Promise<AcpPromptTurnResult> {
    this.assertNotDisposed();
    return this.sessionManager.send(sessionId, prompt, options);
  }

  private async applySessionPreferences(
    sessionId: string,
    prefs: { modeId?: string; modelId?: string; reasoningEffort?: string },
  ): Promise<void> {
    const current = this.sessionManager.get(sessionId);
    if (!current) return;

    if (
      prefs.modeId &&
      current.modes?.availableModes?.length &&
      current.modes.currentModeId !== prefs.modeId
    ) {
      await this.setMode(sessionId, prefs.modeId);
    }
    if (prefs.modelId) {
      const modelOpt = current.configOptions?.find(
        (opt) => opt.category === 'model' || opt.id === 'model',
      );
      if (modelOpt || current.models) {
        const currentModel = modelOpt?.currentValue ?? current.models?.currentModelId;
        if (currentModel !== prefs.modelId) {
          await this.setModel(sessionId, prefs.modelId);
        }
      }
    }
    if (prefs.reasoningEffort) {
      const latest = this.sessionManager.get(sessionId) ?? current;
      const effortOpt = latest.configOptions?.find(
        (opt) => opt.category === 'thought_level' || /reason|thought|effort/i.test(opt.id),
      );
      if (effortOpt && effortOpt.currentValue !== prefs.reasoningEffort) {
        await this.setConfigOption(sessionId, effortOpt.id, prefs.reasoningEffort);
      }
    }
  }

  /**
   * Runs one turn and keeps it cancellable by `options.requestKey` for as long as it is in flight.
   * Without a key the call behaves exactly like the plain one-shot ask.
   */
  async quickAsk(options: QuickAskOptions): Promise<QuickAskResult> {
    this.assertNotDisposed();
    const requestKey = options.requestKey?.trim();
    if (!requestKey) return this.runQuickAsk(options);
    if (this.pendingAsks.has(requestKey)) {
      throw new Error(`A turn is already running for '${requestKey}'.`);
    }
    const controller = new AbortController();
    const external = options.signal;
    const forwardAbort = () => controller.abort();
    if (external) {
      if (external.aborted) forwardAbort();
      else external.addEventListener('abort', forwardAbort, { once: true });
    }
    this.pendingAsks.set(requestKey, controller);
    try {
      return await this.runQuickAsk({ ...options, signal: controller.signal });
    } finally {
      external?.removeEventListener('abort', forwardAbort);
      this.pendingAsks.delete(requestKey);
    }
  }

  /**
   * Stops the turn registered under `requestKey`. The abort travels the normal signal path, so the
   * agent receives `session/cancel` and the waiting `/ask` response resolves with the cancelled
   * turn instead of hanging. Returns false when nothing was running under that key.
   */
  cancelPendingAsk(requestKey: string): boolean {
    this.assertNotDisposed();
    const key = requestKey.trim();
    if (!key) return false;
    const controller = this.pendingAsks.get(key);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  private async runQuickAsk(options: QuickAskOptions): Promise<QuickAskResult> {
    const effectiveCwd =
      options.cwd?.trim() || this.settings.defaultCwd.trim() || process.cwd();

    if (options.sessionId) {
      const existing = this.getSession(options.sessionId);
      if (!existing) {
        throw new Error(`Managed session not found: ${options.sessionId}`);
      }
      if (
        options.permissionPolicy &&
        existing.session.metadata?.permissionPolicy !== options.permissionPolicy
      ) {
        this.setPermissionPolicy(existing.session.id, options.permissionPolicy);
      }
      await this.applySessionPreferences(existing.session.id, {
        modeId: options.modeId,
        modelId: options.modelId,
        reasoningEffort: options.reasoningEffort,
      });
      const turn = await this.send(existing.session.id, options.prompt, {
        signal: options.signal,
        content: options.content,
      });
      return {
        sessionId: existing.session.id,
        adapterId: existing.session.adapterId,
        reused: true,
        cwd: existing.session.cwd,
        workspaceMode: existing.workspaceMode,
        turn,
      };
    }

    const norm = (p: string) =>
      process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p);

    if (options.reuseSession !== false) {
      const idleMatch = this.listSessions().find(
        (view) =>
          view.session.adapterId === options.adapterId &&
          view.session.status === 'idle' &&
          norm(view.session.cwd) === norm(effectiveCwd),
      );
      if (idleMatch) {
        if (
          options.permissionPolicy &&
          idleMatch.session.metadata?.permissionPolicy !== options.permissionPolicy
        ) {
          this.setPermissionPolicy(idleMatch.session.id, options.permissionPolicy);
        }
        await this.applySessionPreferences(idleMatch.session.id, {
          modeId: options.modeId,
          modelId: options.modelId,
          reasoningEffort: options.reasoningEffort,
        });
        const turn = await this.send(idleMatch.session.id, options.prompt, {
          signal: options.signal,
          content: options.content,
        });
        return {
          sessionId: idleMatch.session.id,
          adapterId: idleMatch.session.adapterId,
          reused: true,
          cwd: idleMatch.session.cwd,
          workspaceMode: idleMatch.workspaceMode,
          turn,
        };
      }
    }

    const override = this.settings.adapters[options.adapterId];
    const workspaceMode = options.workspaceMode ?? override?.workspaceMode ?? 'inherit';
    const spawned = await this.spawnSession({
      adapterId: options.adapterId,
      cwd: effectiveCwd,
      workspaceMode,
      permissionPolicy:
        options.permissionPolicy ??
        override?.permissionPolicy ??
        this.settings.defaultPermissionPolicy,
      modeId: options.modeId ?? override?.defaultModeId,
      modelId: options.modelId ?? override?.defaultModelId,
      reasoningEffort: options.reasoningEffort ?? override?.defaultReasoningEffort,
    });
    const turn = await this.send(spawned.session.id, options.prompt, {
      signal: options.signal,
      content: options.content,
    });
    return {
      sessionId: spawned.session.id,
      adapterId: spawned.session.adapterId,
      reused: false,
      cwd: spawned.session.cwd,
      workspaceMode: spawned.workspaceMode,
      turn,
    };
  }

  async cancel(sessionId: string): Promise<void> {
    this.assertNotDisposed();
    await this.sessionManager.cancel(sessionId);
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
      throw new Error(`Managed session not found: ${sessionId}`);
    }
    const handler =
      policy === 'ask_user'
        ? this.createAskUserHandler(view.session.adapterId, () => sessionId)
        : undefined;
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
    const session = this.sessionManager.get(sessionId, options);
    if (!session) return undefined;
    const meta = this.meshMeta.get(sessionId) ?? { workspaceMode: 'inherit' as const };
    return {
      session,
      workspaceMode: meta.workspaceMode,
      ...(meta.worktree ? { worktree: meta.worktree } : {}),
    };
  }

  listSessions(options?: { includeEvents?: boolean }): MeshSessionView[] {
    return this.sessionManager.list(options).map((session) => {
      const meta = this.meshMeta.get(session.id) ?? { workspaceMode: 'inherit' as const };
      return {
        session,
        workspaceMode: meta.workspaceMode,
        ...(meta.worktree ? { worktree: meta.worktree } : {}),
      };
    });
  }

  async diff(sessionId: string, options?: DiffWorktreeOptions): Promise<WorktreeDiff> {
    this.assertNotDisposed();
    const view = this.getSession(sessionId);
    if (!view) {
      throw new Error(`Managed session not found: ${sessionId}`);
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
      throw new Error(`Managed session not found: ${sessionId}`);
    }
    if (!view.worktree) {
      throw new Error(`Session '${sessionId}' is not running inside an isolated worktree.`);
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
   * configured default project, and the workspaces of live sessions (including worktrees).
   */
  private allowedProjectRoots(): string[] {
    return allowedProjectRoots(
      this.config.configFile,
      this.settings.defaultCwd,
      this.listSessions({ includeEvents: false }),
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
      throw new Error("Field 'cwd' is required to list project files.");
    }
    const resolved = path.resolve(requested);
    if (!isWithinRoots(resolved, this.allowedProjectRoots())) {
      throw new Error(
        `Project file root is outside the allowed roots (temp dir, config dir, default project, live session workspaces): ${resolved}. ` +
          'Spawn a session in that project (so its workspace becomes allowed) or pass a cwd inside an allowed root.',
      );
    }
    return listProjectFiles({ cwd: resolved, ...options });
  }

  async closeSession(sessionId: string, options: MeshCloseOptions = {}): Promise<void> {
    this.cancelApprovalsForSession(sessionId);
    const meta = this.meshMeta.get(sessionId);
    await this.sessionManager.close(sessionId);
    this.meshMeta.delete(sessionId);
    for (const provider of this.sessionMcpProviders) {
      try {
        provider.onSessionClosed?.(sessionId);
      } catch (error) {
        // Provider bookkeeping errors must not break session teardown, but they must be visible.
        this.reportCleanupFailure('notify-session-closed', error);
      }
    }
    if (options.removeWorktree && meta?.worktree) {
      await removeWorktree(meta.worktree, {
        deleteBranch: options.deleteBranch,
        force: options.force,
      });
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    for (const approvalId of Array.from(this.pendingApprovals.keys())) {
      this.resolveApproval(approvalId, { outcome: 'cancelled' });
    }
    for (const controller of Array.from(this.pendingAsks.values())) {
      controller.abort();
    }
    this.pendingAsks.clear();
    this.interactiveWarm.disposeAll();
    this.unsubManager();
    // Let an in-flight catalog write settle; the chain never rejects.
    await this.skillCatalog.dispose();
    this.meshListeners.clear();
    this.sessionMcpProviders.clear();
    await this.warmPool.drain();
    await this.sessionManager.closeAll();
    this.meshMeta.clear();
  }
}
