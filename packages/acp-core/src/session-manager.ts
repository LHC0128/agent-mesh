import { randomUUID } from 'node:crypto';
import type {
  AgentCapabilities,
  AvailableCommand,
  Implementation,
  InitializeResponse,
  McpServer,
  PlanEntry,
  SessionConfigOption,
  SessionModeState,
  SessionNotification,
} from '@agentclientprotocol/sdk';
import { AcpConnection } from './client.js';
import { reportDiagnostic } from './diagnostics.js';
import type { AcpTurnEvent } from './events.js';
import { mcpServersSignature, sameAcpCwd, type AcpPrewarmedSession } from './pool.js';
import { listDescendantProcesses, type AcpBackgroundProcess } from './process.js';
import { RingBuffer } from './ring-buffer.js';
import type {
  AcpAgentId,
  AcpStartupStage,
  AcpDiagnosticListener,
  AcpForkSessionResult,
  AcpLaunchSpec,
  AcpModelState,
  AcpNewSessionResult,
  AcpPermissionDecisionHandler,
  AcpPermissionPolicy,
  AcpPromptTurnOptions,
  AcpPromptTurnResult,
  AcpSessionCursor,
  AcpSetConfigOptionResult,
  AcpSetModeResult,
  AcpSteerOptions,
  AcpSteerResult,
  AcpUsageSnapshot,
} from './types.js';

const DEFAULT_MAX_RECENT_EVENTS = 200;
const DEFAULT_MAX_ARCHIVED_SESSIONS = 50;
const DEFAULT_MAX_CURSORS = 200;

export type ManagedAcpSessionStatus = 'idle' | 'running' | 'closed' | 'error';

export type ManagedSessionEvent =
  | { type: 'session_spawned'; session: ManagedAcpSession; timestamp: string }
  | {
      type: 'session_status';
      sessionId: string;
      status: ManagedAcpSessionStatus;
      timestamp: string;
    }
  | { type: 'turn_event'; sessionId: string; event: AcpTurnEvent; timestamp: string }
  | { type: 'session_closed'; sessionId: string; timestamp: string };

export interface ManagedAcpSession {
  id: string;
  adapterId: AcpAgentId;
  title: string;
  cwd: string;
  acpSessionId: string;
  status: ManagedAcpSessionStatus;
  agentInfo: Implementation | null;
  agentCapabilities?: AgentCapabilities;
  initMeta?: Record<string, unknown> | null;
  modes: SessionModeState | null;
  models: AcpModelState | null;
  configOptions: SessionConfigOption[] | null;
  availableCommands?: AvailableCommand[];
  cursors?: AcpSessionCursor[];
  usage?: AcpUsageSnapshot;
  plan?: PlanEntry[];
  recentEvents: AcpTurnEvent[];
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface AcpSessionSpawnOptions {
  enableElicitation?: boolean;
  onStartupStage?: (stage: AcpStartupStage) => void;
  cwd: string;
  permissionPolicy?: AcpPermissionPolicy;
  onPermissionRequest?: AcpPermissionDecisionHandler;
  mcpServers?: McpServer[];
  resumeSessionId?: string;
  /**
   * How `resumeSessionId` is reopened. `load` (default) always uses `session/load`;
   * `resume-or-load` prefers `session/resume` (context only, no history replay) and falls back to
   * `session/load` when the agent does not advertise resume.
   */
  resumeStrategy?: 'load' | 'resume-or-load';
  metadata?: Record<string, unknown>;
  requestTimeoutMs?: number;
  /**
   * A warm entry taken from `AcpWarmPool.acquire()`. The manager adopts its
   * connection and first session instead of spawning a process, and replaces the
   * permission decision path with this call's `permissionPolicy` /
   * `onPermissionRequest`. `resumeSessionId` must not be combined with it.
   */
  prewarmed?: AcpPrewarmedSession;
}

export interface AcpSessionManagerOptions {
  maxRecentEvents?: number;
  /** How many closed sessions stay queryable through `get()` / `list({ includeClosed: true })`. Default 50. */
  maxArchivedSessions?: number;
  /** Receives best-effort spawn/teardown/observer failures; omitted keeps them silent. */
  onDiagnostic?: AcpDiagnosticListener;
}

export interface AcpSetModelOptions {
  /**
   * `auto` (default) keeps the historical behaviour: when the agent advertises a model
   * config option the change goes through `session/set_config_option`.
   * `session_set_model` always uses the `session/set_model` extension and never touches
   * `session/set_config_option` (required when a model change must not rewrite an
   * agent's persisted defaults).
   */
  transport?: 'auto' | 'session_set_model';
}

interface SessionEntry {
  conn: AcpConnection;
  info: Omit<ManagedAcpSession, 'recentEvents'>;
  mcpServers: McpServer[];
  events: RingBuffer<AcpTurnEvent>;
  /** Descendant PIDs already present right after session/new (CLI launcher/runtime chain). */
  baselinePids?: ReadonlySet<number>;
  unsubTurn: () => void;
  unsubUpdate: () => void;
}

/**
 * Manages long-lived multi-turn external ACP sessions over `AcpConnection`.
 */
export class AcpSessionManager {
  private readonly sessions = new Map<string, SessionEntry>();
  private readonly closed = new Map<string, SessionEntry>();
  private readonly closing = new Map<string, Promise<void>>();
  private readonly starting = new Map<AcpConnection, { cancelled: boolean }>();
  private readonly eventListeners = new Set<(event: ManagedSessionEvent) => void>();
  private readonly maxRecentEvents: number;
  private processScanCache: { at: number; byPid: Map<number, AcpBackgroundProcess[]> } | null = null;
  private processScanPending: Promise<Map<number, AcpBackgroundProcess[]>> | null = null;
  private readonly maxArchivedSessions: number;
  private readonly onDiagnostic: AcpDiagnosticListener | undefined;

  constructor(options: AcpSessionManagerOptions = {}) {
    const limit = options.maxRecentEvents ?? DEFAULT_MAX_RECENT_EVENTS;
    this.maxRecentEvents =
      Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : DEFAULT_MAX_RECENT_EVENTS;
    const archived = options.maxArchivedSessions ?? DEFAULT_MAX_ARCHIVED_SESSIONS;
    this.maxArchivedSessions =
      Number.isFinite(archived) && archived > 0
        ? Math.floor(archived)
        : DEFAULT_MAX_ARCHIVED_SESSIONS;
    this.onDiagnostic = options.onDiagnostic;
  }

  onEvent(listener: (event: ManagedSessionEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  private emit(event: ManagedSessionEvent): void {
    for (const listener of this.eventListeners) {
      try {
        listener(event);
      } catch (error) {
        // Observer errors must not disrupt session lifecycle.
        reportDiagnostic(this.onDiagnostic, 'session-manager.event-listener', error);
      }
    }
  }

  private snapshot(entry: SessionEntry, includeEvents = true): ManagedAcpSession {
    return {
      ...entry.info,
      ...(entry.info.cursors ? { cursors: entry.info.cursors.map((c) => ({ ...c })) } : {}),
      recentEvents: includeEvents ? entry.events.toArray() : [],
      ...(entry.info.metadata ? { metadata: { ...entry.info.metadata } } : {}),
    };
  }

  private pushEvent(entry: SessionEntry, event: AcpTurnEvent, live = true): void {
    entry.events.push(event);
    const timestamp = new Date().toISOString();
    entry.info.updatedAt = timestamp;
    if (event.type === 'cursor_update') {
      const existing = entry.info.cursors ?? [];
      const filtered = existing.filter((item) => item.cursorId !== event.cursorId);
      filtered.push({
        cursorId: event.cursorId,
        ...(event.capabilities ? { capabilities: event.capabilities } : {}),
        ...(event.anchor !== undefined ? { anchor: event.anchor } : {}),
        updatedAt: timestamp,
      });
      if (filtered.length > DEFAULT_MAX_CURSORS) {
        filtered.splice(0, filtered.length - DEFAULT_MAX_CURSORS);
      }
      entry.info.cursors = filtered;
    }
    if (live) {
      this.emit({
        type: 'turn_event',
        sessionId: entry.info.id,
        event,
        timestamp,
      });
    }
  }

  private applySessionUpdate(info: Omit<ManagedAcpSession, 'recentEvents'>, notification: SessionNotification): void {
    const { update } = notification;
    const now = new Date().toISOString();
    switch (update.sessionUpdate) {
      case 'current_mode_update':
        info.modes = info.modes
          ? { ...info.modes, currentModeId: update.currentModeId }
          : { currentModeId: update.currentModeId, availableModes: [] };
        info.updatedAt = now;
        break;
      case 'config_option_update':
        info.configOptions = update.configOptions;
        info.updatedAt = now;
        break;
      case 'available_commands_update':
        info.availableCommands = update.availableCommands;
        info.updatedAt = now;
        break;
      case 'usage_update':
        info.usage = {
          used: update.used,
          size: update.size,
          cost: update.cost ? { amount: update.cost.amount, currency: update.cost.currency } : null,
          updatedAt: now,
        };
        info.updatedAt = now;
        break;
      case 'plan':
        info.plan = update.entries;
        info.updatedAt = now;
        break;
      case 'plan_update':
        if (update.plan.type === 'items') {
          info.plan = update.plan.entries;
          info.updatedAt = now;
        }
        break;
      case 'plan_removed':
        delete info.plan;
        info.updatedAt = now;
        break;
      default:
        break;
    }
  }

  private requireOpenEntry(id: string): SessionEntry {
    const entry = this.sessions.get(id);
    if (entry) return entry;
    if (this.closed.has(id)) {
      throw new Error(`Managed ACP session is closed: ${id}`);
    }
    throw new Error(`Managed ACP session not found: ${id}`);
  }

  /** Terminal close and process exit win over a late response from an in-flight turn. */
  private transition(entry: SessionEntry, status: 'idle' | 'running' | 'error'): void {
    if (entry.info.status === 'closed' || entry.info.status === status) return;
    if (status === 'idle' && entry.info.status !== 'running') return;
    entry.info.status = status;
    entry.info.updatedAt = new Date().toISOString();
    this.emit({
      type: 'session_status', sessionId: entry.info.id, status, timestamp: entry.info.updatedAt,
    });
  }

  async spawn(spec: AcpLaunchSpec, options: AcpSessionSpawnOptions): Promise<ManagedAcpSession> {
    const policy = options.permissionPolicy ?? 'deny_all';
    const mcpServers = options.mcpServers ?? [];
    const preSpawnEvents: AcpTurnEvent[] = [];
    const preSpawnUpdates: SessionNotification[] = [];
    let attachedEntry: SessionEntry | undefined;
    let unsubTurn: () => void = () => {};
    let unsubUpdate: () => void = () => {};
    let conn: AcpConnection | undefined;

    const attachListeners = (target: AcpConnection): void => {
      unsubTurn = target.onTurnEvent((event) => {
        if (!attachedEntry) {
          preSpawnEvents.push(event);
          return;
        }
        if (event.sessionId !== attachedEntry.info.acpSessionId) return;
        this.pushEvent(attachedEntry, event);
      });
      unsubUpdate = target.onSessionUpdate((notification) => {
        if (!attachedEntry) {
          preSpawnUpdates.push(notification);
          return;
        }
        if (notification.sessionId !== attachedEntry.info.acpSessionId) return;
        this.applySessionUpdate(attachedEntry.info, notification);
      });
    };

    try {
      let init: InitializeResponse;
      let session: AcpNewSessionResult;

      const prewarmed = options.prewarmed;
      if (prewarmed) {
        if (prewarmed.spec.id !== spec.id) {
          throw new Error(
            `Prewarmed entry belongs to adapter '${prewarmed.spec.id}', not '${spec.id}'.`,
          );
        }
        if (options.resumeSessionId) {
          throw new Error(
            'A prewarmed session cannot be resumed; spawn without prewarmed when resumeSessionId is set.',
          );
        }
        if (!sameAcpCwd(prewarmed.cwd, options.cwd)) {
          throw new Error(
            `Prewarmed entry was warmed for '${prewarmed.cwd}', not '${options.cwd}'.`,
          );
        }
        if (mcpServersSignature(prewarmed.mcpServers) !== mcpServersSignature(mcpServers)) {
          throw new Error('Prewarmed entry was warmed with a different MCP server list.');
        }
        if (prewarmed.connection.elicitationEnabled !== (options.enableElicitation === true)) {
          throw new Error('Prewarmed entry was warmed with different elicitation capabilities.');
        }
        // Synchronous on purpose: no notification can slip between the pool's buffer
        // and these listeners.
        const handoff = prewarmed.takeOver();
        conn = prewarmed.connection;
        conn.setPermissionPolicy(policy, options.onPermissionRequest);
        if (options.requestTimeoutMs !== undefined) {
          conn.setRequestTimeoutMs(options.requestTimeoutMs);
        }
        preSpawnEvents.push(...handoff.events);
        preSpawnUpdates.push(...handoff.updates);
        attachListeners(conn);
        init = prewarmed.initialize;
        session = prewarmed.session;
      } else {
        options.onStartupStage?.('connect');
        conn = AcpConnection.connect(spec, {
          cwd: options.cwd,
          enableElicitation: options.enableElicitation,
          permissionPolicy: policy,
          onPermissionRequest: options.onPermissionRequest,
          requestTimeoutMs: options.requestTimeoutMs,
          onDiagnostic: this.onDiagnostic,
        });
        const startup = { cancelled: false };
        this.starting.set(conn, startup);
        const checkStartup = (): void => {
          if (startup.cancelled) throw new Error('Managed ACP session startup cancelled by closeAll.');
        };
        attachListeners(conn);
        options.onStartupStage?.('initialize');
        init = await conn.initialize();
        checkStartup();
        if (options.resumeSessionId) {
          const viaResume = options.resumeStrategy === 'resume-or-load' && conn.supportsResume;
          options.onStartupStage?.(viaResume ? 'session/resume' : 'session/load');
          session = viaResume
            ? await conn.resumeSession(options.resumeSessionId, options.cwd, mcpServers)
            : await conn.loadSession(options.resumeSessionId, options.cwd, mcpServers);
        } else {
          options.onStartupStage?.('session/new');
          session = await conn.newSession(options.cwd, mcpServers);
        }
        checkStartup();
        this.starting.delete(conn);
      }

      const now = new Date().toISOString();
      const info: Omit<ManagedAcpSession, 'recentEvents'> = {
        id: randomUUID(),
        adapterId: spec.id,
        title: spec.title,
        cwd: options.cwd,
        acpSessionId: session.sessionId,
        status: 'idle',
        agentInfo: init.agentInfo ?? null,
        agentCapabilities: init.agentCapabilities,
        initMeta: (init._meta as Record<string, unknown> | null | undefined) ?? null,
        modes: session.modes ?? null,
        models: session.models ?? null,
        configOptions: session.configOptions ?? null,
        ...(options.metadata !== undefined ? { metadata: { ...options.metadata } } : {}),
        createdAt: now,
        updatedAt: now,
      };

      const entry: SessionEntry = {
        conn,
        info,
        mcpServers: [...mcpServers],
        events: new RingBuffer<AcpTurnEvent>(this.maxRecentEvents),
        unsubTurn,
        unsubUpdate,
      };

      for (const update of preSpawnUpdates) {
        if (update.sessionId === info.acpSessionId) {
          this.applySessionUpdate(info, update);
        }
      }
      for (const event of preSpawnEvents) {
        if (event.sessionId === info.acpSessionId) {
          this.pushEvent(entry, event, false);
        }
      }

      attachedEntry = entry;
      this.sessions.set(info.id, entry);
      const snap = this.snapshot(entry);
      this.emit({ type: 'session_spawned', session: snap, timestamp: info.createdAt });

      void conn.exited.then(() => this.transition(entry, 'error')).catch((e) => reportDiagnostic(this.onDiagnostic, 'session.exit', e));

      return snap;
    } catch (error) {
      unsubTurn();
      unsubUpdate();
      if (conn) {
        await conn.close().catch((cleanupError) => {
          // Spawn already failed; the cleanup failure must not replace the spawn error.
          reportDiagnostic(this.onDiagnostic, 'session-manager.spawn-teardown', cleanupError);
        });
        this.starting.delete(conn);
      }
      throw error;
    }
  }

  async send(
    id: string,
    prompt: string,
    options?: AcpPromptTurnOptions,
  ): Promise<AcpPromptTurnResult> {
    const entry = this.requireOpenEntry(id);
    if (entry.info.status === 'running') {
      throw new Error(`Managed ACP session is busy: ${id}`);
    }

    if (options?.signal?.aborted) {
      return { stopReason: 'cancelled', text: '', thoughts: '', toolCalls: [] };
    }
    this.transition(entry, 'running');
    try {
      const result = await entry.conn.promptTurn(entry.info.acpSessionId, prompt, options);
      this.transition(entry, 'idle');
      return result;
    } catch (error) {
      this.transition(entry, 'error');
      throw error;
    }
  }

  async cancel(id: string): Promise<void> {
    const entry = this.requireOpenEntry(id);
    await entry.conn.cancel(entry.info.acpSessionId);
    entry.info.updatedAt = new Date().toISOString();
  }

  async steer(
    id: string,
    prompt: string,
    options?: AcpSteerOptions,
  ): Promise<AcpSteerResult> {
    const entry = this.requireOpenEntry(id);
    return entry.conn.steer(entry.info.acpSessionId, prompt, options);
  }

  async forkSessionId(
    id: string,
    options?: { cursorId?: string; mcpServers?: McpServer[]; cwd?: string },
  ): Promise<AcpForkSessionResult> {
    const entry = this.requireOpenEntry(id);
    if (entry.info.status === 'running') {
      throw new Error(`Managed ACP session is busy: ${id}`);
    }
    return entry.conn.forkSession(
      entry.info.acpSessionId,
      options?.cwd ?? entry.info.cwd,
      {
        mcpServers: options?.mcpServers ?? entry.mcpServers,
        ...(options?.cursorId ? { cursorId: options.cursorId } : {}),
      },
    );
  }

  async rewindToCursor(
    id: string,
    cursorId: string,
    options?: { mcpServers?: McpServer[] },
  ): Promise<ManagedAcpSession> {
    const cleanCursor = cursorId.trim();
    if (!cleanCursor) {
      throw new Error('Rewind requires a non-empty cursorId.');
    }
    const entry = this.requireOpenEntry(id);
    if (entry.info.status === 'running') {
      throw new Error(`Managed ACP session is busy: ${id}`);
    }
    const oldAcpId = entry.info.acpSessionId;
    const forked = await entry.conn.forkSession(oldAcpId, entry.info.cwd, {
      mcpServers: options?.mcpServers ?? entry.mcpServers,
      cursorId: cleanCursor,
    });
    entry.info.acpSessionId = forked.sessionId;
    if (forked.modes !== undefined && forked.modes !== null) {
      entry.info.modes = forked.modes;
    }
    if (forked.models !== undefined && forked.models !== null) {
      entry.info.models = forked.models;
    }
    if (forked.configOptions !== undefined && forked.configOptions !== null) {
      entry.info.configOptions = forked.configOptions;
    }
    if (entry.info.cursors) {
      const idx = entry.info.cursors.findIndex((c) => c.cursorId === cleanCursor);
      if (idx >= 0) {
        entry.info.cursors = entry.info.cursors.slice(0, idx);
      }
    }
    delete entry.info.plan;
    entry.info.updatedAt = new Date().toISOString();
    this.emit({
      type: 'session_status',
      sessionId: id,
      status: entry.info.status,
      timestamp: entry.info.updatedAt,
    });
    await entry.conn.closeSessionBestEffort(oldAcpId);
    return this.snapshot(entry);
  }

  async setMode(id: string, modeId: string): Promise<AcpSetModeResult> {
    const entry = this.requireOpenEntry(id);
    const result = await entry.conn.setMode(entry.info.acpSessionId, modeId);
    entry.info.modes = entry.info.modes
      ? { ...entry.info.modes, currentModeId: modeId }
      : { currentModeId: modeId, availableModes: [] };
    entry.info.updatedAt = new Date().toISOString();
    this.emit({
      type: 'session_status',
      sessionId: id,
      status: entry.info.status,
      timestamp: entry.info.updatedAt,
    });
    return result;
  }

  async setModel(id: string, modelId: string, options?: AcpSetModelOptions): Promise<void> {
    const entry = this.requireOpenEntry(id);
    const modelOption =
      (options?.transport ?? 'auto') === 'auto'
        ? entry.info.configOptions?.find((opt) => opt.category === 'model' || opt.id === 'model')
        : undefined;
    if (modelOption) {
      await this.setConfigOption(id, modelOption.id, modelId);
      return;
    }
    await entry.conn.setModel(entry.info.acpSessionId, modelId);
    entry.info.models = entry.info.models
      ? { ...entry.info.models, currentModelId: modelId }
      : { currentModelId: modelId };
    entry.info.updatedAt = new Date().toISOString();
    this.emit({
      type: 'session_status',
      sessionId: id,
      status: entry.info.status,
      timestamp: entry.info.updatedAt,
    });
  }

  async setConfigOption(
    id: string,
    configId: string,
    value: string,
  ): Promise<AcpSetConfigOptionResult> {
    const entry = this.requireOpenEntry(id);
    const result = await entry.conn.setConfigOption(entry.info.acpSessionId, configId, value);
    entry.info.configOptions = result.configOptions;
    entry.info.updatedAt = new Date().toISOString();
    this.emit({
      type: 'session_status',
      sessionId: id,
      status: entry.info.status,
      timestamp: entry.info.updatedAt,
    });
    return result;
  }

  setPermissionPolicy(
    id: string,
    policy: AcpPermissionPolicy,
    onPermissionRequest?: AcpPermissionDecisionHandler,
  ): void {
    const entry = this.requireOpenEntry(id);
    entry.conn.setPermissionPolicy(policy, onPermissionRequest);
    entry.info.metadata = {
      ...(entry.info.metadata ?? {}),
      permissionPolicy: policy,
    };
    entry.info.updatedAt = new Date().toISOString();
    this.emit({
      type: 'session_status',
      sessionId: id,
      status: entry.info.status,
      timestamp: entry.info.updatedAt,
    });
  }

  get(id: string, options?: { includeEvents?: boolean }): ManagedAcpSession | undefined {
    const entry = this.sessions.get(id) ?? this.closed.get(id);
    return entry ? this.snapshot(entry, options?.includeEvents ?? true) : undefined;
  }

  /** Open sessions by default; closed sessions only with `includeClosed: true`. */
  list(options?: { includeClosed?: boolean; includeEvents?: boolean }): ManagedAcpSession[] {
    const includeEvents = options?.includeEvents ?? true;
    const out: ManagedAcpSession[] = [];
    for (const entry of this.sessions.values()) {
      out.push(this.snapshot(entry, includeEvents));
    }
    if (options?.includeClosed) {
      for (const entry of this.closed.values()) {
        out.push(this.snapshot(entry, includeEvents));
      }
    }
    return out;
  }

  async close(id: string): Promise<void> {
    const inFlight = this.closing.get(id);
    if (inFlight) return inFlight;

    const entry = this.sessions.get(id);
    if (!entry) return;

    this.sessions.delete(id);
    entry.info.status = 'closed';
    entry.info.updatedAt = new Date().toISOString();
    entry.unsubTurn();
    entry.unsubUpdate();
    this.archive(entry);
    const promise = Promise.resolve().then(async () => {
      try {
        await entry.conn.closeSessionBestEffort(entry.info.acpSessionId);
      } finally {
        await entry.conn.close();
      }
    });
    this.closing.set(id, promise);
    this.emit({
      type: 'session_closed',
      sessionId: id,
      timestamp: entry.info.updatedAt,
    });
    try {
      await promise;
    } finally {
      this.closing.delete(id);
    }
  }

  async closeAll(): Promise<void> {
    const ids = [...this.sessions.keys()];
    const inFlight = [...this.closing.values()];
    const startups = [...this.starting].map(([conn, startup]) => {
      startup.cancelled = true;
      return conn.close();
    });
    await Promise.all([...ids.map((id) => this.close(id)), ...inFlight, ...startups]);
  }

  getSessionPid(sessionId: string): number | undefined {
    const entry = this.sessions.get(sessionId);
    if (!entry || entry.info.status === 'closed') return undefined;
    return entry.conn.pid;
  }

  /**
   * Lists living background descendant processes spawned by the requested sessions (or all active
   * sessions when omitted), excluding each session's baseline CLI launcher/runtime PIDs.
   * Results are cached for 3 seconds unless `force: true` is passed.
   */
  async listBackgroundProcesses(
    sessionIds?: readonly string[],
    options: { force?: boolean } = {},
  ): Promise<Record<string, AcpBackgroundProcess[]>> {
    const targetIds = sessionIds ? [...new Set(sessionIds)] : [...this.sessions.keys()];
    const activeEntries: Array<{ id: string; pid: number; entry: SessionEntry }> = [];
    for (const id of targetIds) {
      const entry = this.sessions.get(id);
      if (!entry || entry.info.status === 'closed' || !entry.conn.pid) continue;
      activeEntries.push({ id, pid: entry.conn.pid, entry });
    }
    const out: Record<string, AcpBackgroundProcess[]> = {};
    for (const id of targetIds) out[id] = [];
    if (activeEntries.length === 0) return out;

    const allRootPids = [...new Set([...this.sessions.values()].map((e) => e.conn.pid).filter((p): p is number => Boolean(p)))];
    const now = Date.now();
    let byPid: Map<number, AcpBackgroundProcess[]>;
    if (!options.force && this.processScanCache && now - this.processScanCache.at < 3000) {
      byPid = this.processScanCache.byPid;
    } else if (!options.force && this.processScanPending) {
      byPid = await this.processScanPending;
    } else {
      const scan = listDescendantProcesses(allRootPids, { onDiagnostic: this.onDiagnostic }).then((map) => {
        this.processScanCache = { at: Date.now(), byPid: map };
        return map;
      });
      this.processScanPending = scan;
      try {
        byPid = await scan;
      } finally {
        if (this.processScanPending === scan) this.processScanPending = null;
      }
    }

    for (const { id, pid, entry } of activeEntries) {
      const descendants = byPid.get(pid) ?? [];
      const baseline = entry.baselinePids;
      out[id] = baseline
        ? descendants.filter((proc) => !baseline.has(proc.pid))
        : descendants;
    }
    return out;
  }

  private archive(entry: SessionEntry): void {
    this.closed.set(entry.info.id, entry);
    while (this.closed.size > this.maxArchivedSessions) {
      const oldest = this.closed.keys().next();
      if (oldest.done) break;
      this.closed.delete(oldest.value);
    }
  }
}
