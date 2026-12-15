import { normalizeAcpCwd, type AcpPermissionPolicy, type AcpSessionManager } from '@agent-mesh/acp-core';
import type { AgentMeshSettings } from './config-store.js';
import type { MeshEvent, MeshSessionView, QuickAskOptions, QuickAskResult } from './service-contracts.js';
import type { SessionLifecycle } from './session-lifecycle.js';
import { applySessionPreferences, type PreferenceControls } from './session-preferences.js';
import { ConflictError, NotFoundError } from './mesh-errors.js';

interface AskDeps {
  send: import('./service.js').AgentMeshService['send'];
  sessions: SessionLifecycle;
  manager: AcpSessionManager;
  settings(): AgentMeshSettings;
  controls: PreferenceControls;
  setPolicy(id: string, policy: AcpPermissionPolicy): void;
  emit(event: MeshEvent): void;
  assertNotDisposed(): void;
}

export class QuickAsks {
  /**
   * In-flight `quickAsk` turns addressable by the caller's request key. A turn can be stopped
   * before its ACP session id is known to the caller, so the key (not the session) is the handle.
   */
  private readonly pendingAsks = new Map<string, AbortController>();
  private readonly claimed = new Set<string>();

  constructor(private readonly deps: AskDeps) {}

  async quickAsk(options: QuickAskOptions): Promise<QuickAskResult> {
    this.deps.assertNotDisposed();
    const requestKey = options.requestKey?.trim();
    if (!requestKey) return this.runQuickAsk(options);
    if (this.pendingAsks.has(requestKey)) {
      throw new ConflictError(`A turn is already running for '${requestKey}'.`);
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
    this.deps.assertNotDisposed();
    const key = requestKey.trim();
    if (!key) return false;
    const controller = this.pendingAsks.get(key);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  private emitAskBound(
    requestKey: string | undefined,
    sessionId: string,
    adapterId: string,
    reused: boolean,
  ): void {
    const key = requestKey?.trim();
    if (!key) return;
    this.deps.emit({
      type: 'ask_bound',
      requestKey: key,
      sessionId,
      adapterId,
      reused,
      timestamp: new Date().toISOString(),
    });
  }

  private async runQuickAsk(options: QuickAskOptions): Promise<QuickAskResult> {
    options.signal?.throwIfAborted();
    const { sessions, manager } = this.deps;
    const settings = this.deps.settings();
    const cwd = options.cwd?.trim() || settings.defaultCwd.trim() || process.cwd();
    const override = settings.adapters[options.adapterId];
    const workspaceMode = options.workspaceMode ?? override?.workspaceMode ?? 'inherit';
    let view: MeshSessionView | undefined;
    if (options.sessionId) {
      view = sessions.getSession(options.sessionId, { includeEvents: false });
      if (!view || view.phase === 'closed') throw new NotFoundError(`Managed session not found: ${options.sessionId}`);
      if (this.claimed.has(options.sessionId) || !['ready', 'error'].includes(view.phase)) {
        throw new ConflictError(`Managed ACP session is busy: ${options.sessionId}`);
      }
    } else {
      if (override?.enabled === false) throw new ConflictError(`Adapter '${options.adapterId}' is disabled in Agent Mesh settings.`);
      if (options.reuseSession !== false) {
        const key = normalizeAcpCwd(cwd);
        view = sessions.listSessions({ includeEvents: false }).find((candidate) =>
          candidate.session.adapterId === options.adapterId && candidate.workspaceMode === workspaceMode &&
          normalizeAcpCwd(candidate.session.cwd) === key && !this.claimed.has(candidate.session.id) &&
          sessions.canAutoReuse(candidate),
        );
      }
    }

    // Reserve synchronously before policy changes, preference RPCs or ask_bound listeners.
    const reused = Boolean(view);
    let claimed: string | undefined;
    const reserve = (id: string) => {
      this.claimed.add(id);
      claimed = id;
    };
    try {
      if (view) {
        reserve(view.session.id);
        if (options.permissionPolicy && view.session.metadata?.permissionPolicy !== options.permissionPolicy) {
          this.deps.setPolicy(view.session.id, options.permissionPolicy);
        }
        await applySessionPreferences(manager, this.deps.controls, view.session.id, options);
      } else {
        view = await sessions.spawnSession({
          adapterId: options.adapterId, cwd, workspaceMode, signal: options.signal,
          permissionPolicy: options.permissionPolicy, modeId: options.modeId,
          modelId: options.modelId, reasoningEffort: options.reasoningEffort,
        }, reserve);
      }
      this.deps.assertNotDisposed();
      const { id, adapterId } = view.session;
      this.emitAskBound(options.requestKey, id, adapterId, reused);
      const turn = await this.deps.send(id, options.prompt, {
        signal: options.signal, content: options.content, askUser: options.askUser,
      });
      return { sessionId: id, adapterId, reused, cwd: view.session.cwd, workspaceMode: view.workspaceMode, turn };
    } finally {
      if (claimed) this.claimed.delete(claimed);
    }
  }

  dispose(): void {
    for (const controller of Array.from(this.pendingAsks.values())) {
      controller.abort();
    }
    this.pendingAsks.clear();
  }
}
