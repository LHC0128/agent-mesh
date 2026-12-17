import {
  type AcpStartupStage,
  decidePermissionByPolicy,
  mcpServersSignature, type AcpLaunchSpec, type AcpPermissionDecisionHandler,
  type AcpPrewarmedSession, type AcpSessionManager, type AcpWarmPool, type ManagedAcpSession,
} from '@agent-mesh/acp-core';
import { createWorktree, removeWorktree, type ManagedWorktree } from '@agent-mesh/worktree-manager';
import type { PendingPermissionView, PermissionResolution } from './approval-queue.js';
import type { AgentMeshSettings } from './config-store.js';
import type { InteractiveWarmCoordinator } from './interactive-warm.js';
import type { MeshCloseOptions, MeshSessionView, MeshSpawnOptions, SessionMcpProvider } from './service-contracts.js';
import { SessionAttachments } from './session-attachments.js';
import { applySessionPreferences, type PreferenceControls } from './session-preferences.js';
import type { StartupScheduler } from './startup-scheduler.js';
import { ConflictError, NotFoundError } from './mesh-errors.js';

interface LifecycleDeps {
  enableElicitation(adapter: string): boolean;
  sessionManager: AcpSessionManager;
  scheduler: StartupScheduler;
  warmPool: AcpWarmPool;
  interactiveWarm: InteractiveWarmCoordinator;
  sessionMcpProviders: ReadonlySet<SessionMcpProvider>;
  settings(): AgentMeshSettings;
  controls: PreferenceControls;
  assertNotDisposed(): void;
  resolveLaunchSpec(adapterId: string): AcpLaunchSpec | undefined;
  createAskUserHandler(adapter: string, id: () => string | undefined, early: PendingPermissionView[]): AcpPermissionDecisionHandler;
  resolveApproval(id: string, resolution: PermissionResolution): boolean;
  cancelApprovalsForSession(id: string): void;
  awaitingApproval(id: string): boolean;
  capture(session: ManagedAcpSession): void;
  onReady(session: ManagedAcpSession): void;
  reportCleanupFailure(scope: string, error: unknown): void;
}

export class SessionLifecycle {
  readOnlyHandler(currentId: () => string | undefined): AcpPermissionDecisionHandler {
    return async request => {
      const id = currentId();
      if (id && request.toolCall.kind === 'other') {
        const once = request.options.find(option => option.kind === 'allow_once');
        if (once && request.options.filter(option => option.optionId === once.optionId).length === 1) {
          for (const provider of this.deps.sessionMcpProviders) {
            if (provider.permitsReadOnlyCall?.(id, request)) {
              return { outcome: { outcome: 'selected', optionId: once.optionId } };
            }
          }
        }
      }
      return decidePermissionByPolicy('read_only', request);
    };
  }

  private readonly meshMeta = new Map<
    string,
    { workspaceMode: 'inherit' | 'worktree'; worktree?: ManagedWorktree; ready: boolean }
  >();
  private readonly closing = new Map<string, Promise<void>>();

  constructor(private readonly deps: LifecycleDeps) {}

  async spawnSession(options: MeshSpawnOptions, reserve?: (id: string) => void): Promise<MeshSessionView> {
    this.deps.assertNotDisposed();
    options.signal?.throwIfAborted();
    if (this.deps.settings().adapters[options.adapterId]?.enabled === false) {
      throw new ConflictError(`Adapter '${options.adapterId}' is disabled in Agent Mesh settings.`);
    }
    const spec = this.deps.resolveLaunchSpec(options.adapterId);
    if (!spec) {
      throw new NotFoundError(`Adapter '${options.adapterId}' is not available on this machine.`);
    }

    const override = this.deps.settings().adapters[options.adapterId];
    const workspaceMode = options.workspaceMode ?? override?.workspaceMode ?? 'inherit';
    let worktree: ManagedWorktree | undefined;
    let effectiveCwd = options.cwd;
    let prewarmed = options.prewarmed;
    let attachments: SessionAttachments | undefined;
    const effectivePolicy =
      options.permissionPolicy ??
      override?.permissionPolicy ??
      this.deps.settings().defaultPermissionPolicy;

    const sessionBox: { sessionId?: string } = {};
    const earlyApprovals: PendingPermissionView[] = [];
    const permissionHandler: AcpPermissionDecisionHandler | undefined =
      options.onPermissionRequest ??
      (effectivePolicy === 'ask_user'
        ? this.deps.createAskUserHandler(options.adapterId, () => sessionBox.sessionId, earlyApprovals)
        : effectivePolicy === 'read_only' ? this.readOnlyHandler(() => sessionBox.sessionId) : undefined);

    try {
      if (options.worktree) {
        if (workspaceMode !== 'worktree') {
          throw new Error(
            "A prebuilt worktree can only be adopted together with workspaceMode 'worktree'.",
          );
        }
        worktree = options.worktree;
        effectiveCwd = worktree.worktreePath;
      } else if (workspaceMode === 'worktree') {
        worktree = await createWorktree(options.cwd, {
          label: options.label ?? options.adapterId,
          baseRef: options.baseRef,
          baseDir: options.worktreeBaseDir,
        });
        effectiveCwd = worktree.worktreePath;
      }

      this.deps.assertNotDisposed();
      if (!prewarmed && workspaceMode === 'inherit' && !options.resumeSessionId && !options.mcpServers?.length) {
        const claimed = await this.deps.interactiveWarm.claim(options.adapterId, effectiveCwd);
        prewarmed = claimed?.entry;
        attachments = claimed?.attachments;
      }
      this.deps.assertNotDisposed();
      attachments ??= await SessionAttachments.prepare(
        this.deps.sessionMcpProviders, options.adapterId, effectiveCwd,
        (scope, error) => this.deps.reportCleanupFailure(scope, error), options.mcpServers,
        effectivePolicy,
      );
      this.deps.assertNotDisposed();
      const mcpServers = attachments.servers;
      if (
        prewarmed &&
        mcpServersSignature(prewarmed.mcpServers) !== mcpServersSignature(mcpServers)
      ) {
        throw new Error(
          `Prewarmed entry for '${options.adapterId}' was warmed with a different MCP server list; ` +
            'pass the exact list the entry was warmed with or cold-start without it.',
        );
      }

      const launch = (onStartupStage?: (stage: AcpStartupStage) => void) => {
        this.deps.assertNotDisposed();
        options.signal?.throwIfAborted();
        if (this.deps.settings().adapters[options.adapterId]?.enabled === false) {
          throw new ConflictError(`Adapter '${options.adapterId}' is disabled in Agent Mesh settings.`);
        }
        return this.deps.sessionManager.spawn(spec, {
          enableElicitation: this.deps.enableElicitation(spec.id),
          onStartupStage,
          cwd: effectiveCwd,
          permissionPolicy: effectivePolicy,
          onPermissionRequest: permissionHandler,
          mcpServers,
          resumeSessionId: options.resumeSessionId,
          ...(options.resumeStrategy ? { resumeStrategy: options.resumeStrategy } : {}),
          metadata: {
            ...(options.metadata ?? {}),
            workspaceMode,
            permissionPolicy: effectivePolicy,
            ...(worktree ? { worktreePath: worktree.worktreePath, branch: worktree.branch } : {}),
          },
          ...(prewarmed ? { prewarmed } : {}),
        });
      };
      const priority = options.metadata?.swarmId || options.metadata?.swarmCoordinator ? 'swarm' : 'interactive';
      const session = prewarmed ? await launch()
        : await this.deps.scheduler.run(spec.id, priority, launch, options.signal, options.metadata);
      sessionBox.sessionId = session.id;
      this.deps.assertNotDisposed();
      attachments.bind(session.id);
      for (const view of earlyApprovals) {
        view.sessionId = session.id;
      }
      const meta = { workspaceMode, worktree, ready: false };
      this.meshMeta.set(session.id, meta);
      this.deps.capture(session);
      options.signal?.throwIfAborted();
      if (options.applySessionPreferences !== false) {
        await applySessionPreferences(this.deps.sessionManager, this.deps.controls, session.id, {
          modeId: options.modeId ?? override?.defaultModeId,
          modelId: options.modelId ?? override?.defaultModelId,
          reasoningEffort: options.reasoningEffort ?? override?.defaultReasoningEffort,
          ...(override?.defaultConfigOptions ? { configOptions: override.defaultConfigOptions } : {}),
          ...(override?.defaultContextLimit !== undefined
            ? { contextLimit: override.defaultContextLimit }
            : {}),
        });
      }
      this.deps.assertNotDisposed();
      options.signal?.throwIfAborted();
      const current = this.deps.sessionManager.get(session.id);
      if (!current || current.status === 'closed' || current.status === 'error') {
        throw new Error(`Managed session ended during startup: ${session.id}`);
      }
      reserve?.(session.id);
      meta.ready = true;
      this.deps.onReady(current);
      return this.view(current);
    } catch (error) {
      if (sessionBox.sessionId) {
        // Preferences can fail after spawn. Stop the agent before removing its worktree.
        await this.closeSession(sessionBox.sessionId).catch((cleanupError) =>
          this.deps.reportCleanupFailure('close-session-after-spawn-failure', cleanupError),
        );
      } else if (prewarmed) {
        await this.discardWarmEntry(prewarmed);
      }
      attachments?.discard();
      for (const view of earlyApprovals) {
        this.deps.resolveApproval(view.id, { outcome: 'cancelled' });
      }
      if (worktree && !options.worktree) {
        await removeWorktree(worktree, { deleteBranch: true, force: true }).catch((cleanupError) =>
          this.deps.reportCleanupFailure('remove-worktree-after-spawn-failure', cleanupError),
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
        this.deps.warmPool.release(entry);
        return;
      }
      if (entry.state === 'handed_off' || entry.state === 'destroyed') return;
      await this.deps.warmPool.destroy(entry, 'manual');
    } catch (error) {
      // The pool may already have reclaimed it (process exit, idle timeout or drain); the
      // failed destroy still has to stay observable instead of vanishing.
      this.deps.reportCleanupFailure('discard-warm-entry', error);
    }
  }

  private phase(session: ManagedAcpSession): MeshSessionView['phase'] {
    if (session.status === 'closed' || session.status === 'error') return session.status;
    if (this.deps.awaitingApproval(session.id)) return 'awaiting_approval';
    if (!this.meshMeta.get(session.id)?.ready) return 'initializing';
    return session.status === 'running' ? 'running' : 'ready';
  }

  private view(session: ManagedAcpSession): MeshSessionView {
    const meta = this.meshMeta.get(session.id);
    return {
      session, phase: this.phase(session),
      workspaceMode: meta?.workspaceMode ?? (session.metadata?.workspaceMode === 'worktree' ? 'worktree' : 'inherit'),
      ...(meta?.worktree ? { worktree: meta.worktree } : {}),
    };
  }

  getSession(sessionId: string, options?: { includeEvents?: boolean }): MeshSessionView | undefined {
    const session = this.deps.sessionManager.get(sessionId, options);
    return session && this.view(session);
  }

  listSessions(options?: { includeEvents?: boolean }): MeshSessionView[] {
    return this.deps.sessionManager.list(options).map((session) => this.view(session));
  }

  canAutoReuse(view: MeshSessionView): boolean {
    if (view.phase !== 'ready' || view.session.metadata?.swarmId || view.session.metadata?.swarmCoordinator) return false;
    for (const provider of this.deps.sessionMcpProviders) {
      if (provider.isSessionReserved?.(view.session.id)) return false;
    }
    return true;
  }

  async closeSession(sessionId: string, options: MeshCloseOptions = {}): Promise<void> {
    const pending = this.closing.get(sessionId);
    if (pending) return pending;
    const task = this.teardown(sessionId, options);
    this.closing.set(sessionId, task);
    try {
      await task;
    } finally {
      this.closing.delete(sessionId);
    }
  }

  private async teardown(sessionId: string, options: MeshCloseOptions): Promise<void> {
    this.deps.cancelApprovalsForSession(sessionId);
    const meta = this.meshMeta.get(sessionId);
    await this.deps.sessionManager.close(sessionId);
    if (!this.meshMeta.delete(sessionId)) return;
    for (const provider of this.deps.sessionMcpProviders) {
      try {
        provider.onSessionClosed?.(sessionId);
      } catch (error) {
        // Provider bookkeeping errors must not break session teardown, but they must be visible.
        this.deps.reportCleanupFailure('notify-session-closed', error);
      }
    }
    if (options.removeWorktree && meta?.worktree) {
      await removeWorktree(meta.worktree, {
        deleteBranch: options.deleteBranch,
        force: options.force,
      });
    }
  }

  async closeAll(): Promise<void> {
    await Promise.all([
      ...this.closing.values(),
      ...Array.from(this.meshMeta.keys(), (id) => this.closeSession(id)),
      this.deps.sessionManager.closeAll(),
    ]);
  }
}
