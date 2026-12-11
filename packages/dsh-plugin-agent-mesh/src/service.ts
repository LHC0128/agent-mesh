import { randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  AcpSessionManager,
  probeAcpAgent,
  type AcpLaunchSpec,
  type AcpPermissionDecisionHandler,
  type AcpPermissionPolicy,
  type AcpProbeReport,
  type AcpPromptTurnOptions,
  type AcpPromptTurnResult,
  type AcpSetConfigOptionResult,
  type AcpSetModeResult,
  type ManagedAcpSession,
  type ManagedSessionEvent,
  type McpServer,
  type PermissionOption,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
} from '@agent-mesh/acp-core';
import {
  discoverAllAdapters,
  findAdapter,
  type DiscoveredAcpAdapter,
} from '@agent-mesh/adapters';
import {
  CollabBoardStore,
  createCollabMcpServerEntry,
  type CollabBoardData,
} from '@agent-mesh/collab-mcp';
import {
  createWorktree,
  diffWorktree,
  mergeWorktree,
  removeWorktree,
  type DiffWorktreeOptions,
  type ManagedWorktree,
  type MergeWorktreeOptions,
  type MergeWorktreeResult,
  type RemoveWorktreeOptions,
  type WorktreeDiff,
} from '@agent-mesh/worktree-manager';

export interface AgentMeshPluginConfig {
  defaultPermissionPolicy?: AcpPermissionPolicy;
  customSpecs?: Record<string, AcpLaunchSpec>;
  trustedHosts?: string[];
}

export interface MeshSpawnOptions {
  adapterId: string;
  cwd: string;
  workspaceMode?: 'inherit' | 'worktree';
  label?: string;
  baseRef?: string;
  worktreeBaseDir?: string;
  permissionPolicy?: AcpPermissionPolicy;
  onPermissionRequest?: AcpPermissionDecisionHandler;
  enableCollabBoard?: boolean;
  boardFile?: string;
  agentName?: string;
  mcpServers?: McpServer[];
  resumeSessionId?: string;
  metadata?: Record<string, unknown>;
}

export interface MeshSessionView {
  session: ManagedAcpSession;
  workspaceMode: 'inherit' | 'worktree';
  worktree?: ManagedWorktree;
  boardFile?: string;
}

export interface PendingPermissionView {
  id: string;
  sessionId: string;
  adapterId: string;
  title: string;
  kind?: string;
  toolCall: RequestPermissionRequest['toolCall'];
  options: PermissionOption[];
  createdAt: string;
}

export type PermissionResolution =
  | { outcome: 'selected'; optionId: string }
  | { outcome: 'cancelled' };

export type MeshEvent =
  | ManagedSessionEvent
  | { type: 'approval_requested'; approval: PendingPermissionView; timestamp: string }
  | {
      type: 'approval_resolved';
      approvalId: string;
      sessionId: string;
      resolution: PermissionResolution;
      timestamp: string;
    }
  | {
      type: 'session_merged';
      sessionId: string;
      result: MergeWorktreeResult;
      timestamp: string;
    };

export interface MeshCloseOptions extends RemoveWorktreeOptions {
  removeWorktree?: boolean;
}

export class AgentMeshService {
  private readonly sessionManager = new AcpSessionManager();
  private readonly customSpecs = new Map<string, AcpLaunchSpec>();
  private readonly meshMeta = new Map<
    string,
    { workspaceMode: 'inherit' | 'worktree'; worktree?: ManagedWorktree; boardFile?: string }
  >();
  private readonly meshListeners = new Set<(event: MeshEvent) => void>();
  private readonly pendingApprovals = new Map<
    string,
    { view: PendingPermissionView; resolve: (response: RequestPermissionResponse) => void }
  >();
  private readonly unsubManager: () => void;
  private disposed = false;

  constructor(readonly config: AgentMeshPluginConfig = {}) {
    if (config.customSpecs) {
      for (const [id, spec] of Object.entries(config.customSpecs)) {
        this.customSpecs.set(id, spec);
      }
    }
    this.unsubManager = this.sessionManager.onEvent((event) => {
      this.emitEvent(event);
    });
  }

  private emitEvent(event: MeshEvent): void {
    for (const listener of this.meshListeners) {
      try {
        listener(event);
      } catch {
        // Observer errors must not break mesh orchestration.
      }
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
    const response: RequestPermissionResponse =
      resolution.outcome === 'selected'
        ? { outcome: { outcome: 'selected', optionId: resolution.optionId } }
        : { outcome: { outcome: 'cancelled' } };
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
  }

  resolveLaunchSpec(id: string): AcpLaunchSpec | undefined {
    const custom = this.customSpecs.get(id);
    if (custom) return custom;
    const found = findAdapter(id);
    return found?.found ? found.spec : undefined;
  }

  listDiscoveredAdapters(): DiscoveredAcpAdapter[] {
    const builtIn = discoverAllAdapters();
    const extras: DiscoveredAcpAdapter[] = [];
    for (const [id, spec] of this.customSpecs) {
      if (builtIn.some((entry) => entry.id === id)) continue;
      extras.push({
        id,
        title: spec.title,
        tier: spec.tier,
        primary: false,
        found: true,
        spec,
        searchedPaths: [spec.command],
        notes: spec.notes,
      });
    }
    return [...builtIn, ...extras];
  }

  async probeAdapter(id: string, cwd?: string): Promise<AcpProbeReport> {
    this.assertNotDisposed();
    const custom = this.customSpecs.get(id);
    if (custom) {
      return probeAcpAgent(custom, cwd ? { cwd } : {});
    }
    const adapter = findAdapter(id);
    if (!adapter || !adapter.found || !adapter.spec) {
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
    return probeAcpAgent(adapter.spec, cwd ? { cwd } : {});
  }

  async spawnSession(options: MeshSpawnOptions): Promise<MeshSessionView> {
    this.assertNotDisposed();
    const spec = this.resolveLaunchSpec(options.adapterId);
    if (!spec) {
      throw new Error(`Adapter '${options.adapterId}' is not available on this machine.`);
    }

    const workspaceMode = options.workspaceMode ?? 'inherit';
    let worktree: ManagedWorktree | undefined;
    let effectiveCwd = options.cwd;

    if (workspaceMode === 'worktree') {
      worktree = await createWorktree(options.cwd, {
        label: options.label ?? options.adapterId,
        baseRef: options.baseRef,
        baseDir: options.worktreeBaseDir,
      });
      effectiveCwd = worktree.worktreePath;
    }

    let boardFile = options.boardFile;
    const mcpServers: McpServer[] = [...(options.mcpServers ?? [])];

    if (options.enableCollabBoard) {
      if (!boardFile) {
        const dir = path.join(os.tmpdir(), 'agent-mesh-boards');
        await fs.mkdir(dir, { recursive: true });
        boardFile = path.join(dir, `board-${randomBytes(4).toString('hex')}.json`);
      }
      const agentName =
        options.agentName ?? `${options.adapterId}-${randomBytes(2).toString('hex')}`;
      mcpServers.push(
        createCollabMcpServerEntry({
          boardFile,
          agentName,
        }) as unknown as McpServer,
      );
    }

    const effectivePolicy =
      options.permissionPolicy ?? this.config.defaultPermissionPolicy ?? 'auto_allow';
    const sessionBox: { sessionId?: string } = {};
    const earlyApprovals: PendingPermissionView[] = [];
    const permissionHandler: AcpPermissionDecisionHandler | undefined =
      options.onPermissionRequest ??
      (effectivePolicy === 'ask_user'
        ? (request) => {
            if (this.disposed) {
              return Promise.resolve({ outcome: { outcome: 'cancelled' } });
            }
            const approvalId = randomUUID();
            const now = new Date().toISOString();
            const view: PendingPermissionView = {
              id: approvalId,
              sessionId: sessionBox.sessionId ?? 'pending',
              adapterId: options.adapterId,
              title: request.toolCall?.title ?? 'Permission Request',
              ...(request.toolCall?.kind ? { kind: request.toolCall.kind } : {}),
              toolCall: request.toolCall,
              options: [...(request.options ?? [])],
              createdAt: now,
            };
            if (!sessionBox.sessionId) {
              earlyApprovals.push(view);
            }
            return new Promise<RequestPermissionResponse>((resolve) => {
              this.pendingApprovals.set(approvalId, { view, resolve });
              this.emitEvent({
                type: 'approval_requested',
                approval: { ...view, options: [...view.options] },
                timestamp: now,
              });
            });
          }
        : undefined);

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
          ...(worktree ? { worktreePath: worktree.worktreePath, branch: worktree.branch } : {}),
          ...(boardFile ? { boardFile } : {}),
        },
      });
      sessionBox.sessionId = session.id;
      for (const view of earlyApprovals) {
        view.sessionId = session.id;
      }
      this.meshMeta.set(session.id, { workspaceMode, worktree, boardFile });
      return { session, workspaceMode, worktree, boardFile };
    } catch (error) {
      for (const view of earlyApprovals) {
        this.resolveApproval(view.id, { outcome: 'cancelled' });
      }
      if (worktree) {
        await removeWorktree(worktree, { deleteBranch: true, force: true }).catch(() => {});
      }
      throw error;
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

  async cancel(sessionId: string): Promise<void> {
    this.assertNotDisposed();
    await this.sessionManager.cancel(sessionId);
  }

  async setMode(sessionId: string, modeId: string): Promise<AcpSetModeResult> {
    this.assertNotDisposed();
    return this.sessionManager.setMode(sessionId, modeId);
  }

  async setConfigOption(
    sessionId: string,
    configId: string,
    value: string,
  ): Promise<AcpSetConfigOptionResult> {
    this.assertNotDisposed();
    return this.sessionManager.setConfigOption(sessionId, configId, value);
  }

  getSession(sessionId: string): MeshSessionView | undefined {
    const session = this.sessionManager.get(sessionId);
    if (!session) return undefined;
    const meta = this.meshMeta.get(sessionId) ?? { workspaceMode: 'inherit' as const };
    return {
      session,
      workspaceMode: meta.workspaceMode,
      worktree: meta.worktree,
      boardFile: meta.boardFile,
    };
  }

  listSessions(): MeshSessionView[] {
    return this.sessionManager.list().map((session) => {
      const meta = this.meshMeta.get(session.id) ?? { workspaceMode: 'inherit' as const };
      return {
        session,
        workspaceMode: meta.workspaceMode,
        worktree: meta.worktree,
        boardFile: meta.boardFile,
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
    if (!options?.dryRun && result.merged) {
      this.emitEvent({
        type: 'session_merged',
        sessionId,
        result,
        timestamp: new Date().toISOString(),
      });
    }
    return result;
  }

  async readCollabBoard(boardFile: string): Promise<CollabBoardData> {
    this.assertNotDisposed();
    const store = new CollabBoardStore(boardFile);
    return store.snapshot();
  }

  async closeSession(sessionId: string, options: MeshCloseOptions = {}): Promise<void> {
    this.cancelApprovalsForSession(sessionId);
    const meta = this.meshMeta.get(sessionId);
    await this.sessionManager.close(sessionId);
    this.meshMeta.delete(sessionId);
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
    this.unsubManager();
    this.meshListeners.clear();
    await this.sessionManager.closeAll();
    this.meshMeta.clear();
  }
}
