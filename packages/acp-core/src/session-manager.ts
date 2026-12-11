import { randomUUID } from 'node:crypto';
import type {
  AgentCapabilities,
  AvailableCommand,
  Implementation,
  McpServer,
  PlanEntry,
  SessionConfigOption,
  SessionModeState,
  SessionNotification,
} from '@agentclientprotocol/sdk';
import { AcpConnection } from './client.js';
import type { AcpTurnEvent } from './events.js';
import type {
  AcpAgentId,
  AcpLaunchSpec,
  AcpModelState,
  AcpPermissionDecisionHandler,
  AcpPermissionPolicy,
  AcpPromptTurnOptions,
  AcpPromptTurnResult,
  AcpSetConfigOptionResult,
  AcpSetModeResult,
  AcpUsageSnapshot,
} from './types.js';

const DEFAULT_MAX_RECENT_EVENTS = 200;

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
  modes: SessionModeState | null;
  models: AcpModelState | null;
  configOptions: SessionConfigOption[] | null;
  availableCommands?: AvailableCommand[];
  usage?: AcpUsageSnapshot;
  plan?: PlanEntry[];
  recentEvents: AcpTurnEvent[];
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface AcpSessionSpawnOptions {
  cwd: string;
  permissionPolicy?: AcpPermissionPolicy;
  onPermissionRequest?: AcpPermissionDecisionHandler;
  mcpServers?: McpServer[];
  resumeSessionId?: string;
  metadata?: Record<string, unknown>;
  requestTimeoutMs?: number;
}

export interface AcpSessionManagerOptions {
  maxRecentEvents?: number;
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
  info: ManagedAcpSession;
  unsubTurn: () => void;
  unsubUpdate: () => void;
  closePromise?: Promise<void>;
}

/**
 * Manages long-lived multi-turn external ACP sessions over `AcpConnection`.
 */
export class AcpSessionManager {
  private readonly sessions = new Map<string, SessionEntry>();
  private readonly eventListeners = new Set<(event: ManagedSessionEvent) => void>();
  private readonly maxRecentEvents: number;

  constructor(options: AcpSessionManagerOptions = {}) {
    const limit = options.maxRecentEvents ?? DEFAULT_MAX_RECENT_EVENTS;
    this.maxRecentEvents = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : DEFAULT_MAX_RECENT_EVENTS;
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
      } catch {
        // Observer errors must not disrupt session lifecycle.
      }
    }
  }

  private snapshot(entry: SessionEntry): ManagedAcpSession {
    return {
      ...entry.info,
      recentEvents: [...entry.info.recentEvents],
      ...(entry.info.metadata ? { metadata: { ...entry.info.metadata } } : {}),
    };
  }

  private pushEvent(info: ManagedAcpSession, event: AcpTurnEvent, live = true): void {
    info.recentEvents.push(event);
    if (info.recentEvents.length > this.maxRecentEvents) {
      info.recentEvents.splice(0, info.recentEvents.length - this.maxRecentEvents);
    }
    info.updatedAt = new Date().toISOString();
    if (live) {
      this.emit({
        type: 'turn_event',
        sessionId: info.id,
        event,
        timestamp: info.updatedAt,
      });
    }
  }

  private applySessionUpdate(info: ManagedAcpSession, notification: SessionNotification): void {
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

  private isClosed(entry: SessionEntry): boolean {
    return entry.info.status === 'closed' || entry.closePromise !== undefined;
  }

  private requireOpenEntry(id: string): SessionEntry {
    const entry = this.sessions.get(id);
    if (!entry) {
      throw new Error(`Managed ACP session not found: ${id}`);
    }
    if (this.isClosed(entry)) {
      throw new Error(`Managed ACP session is closed: ${id}`);
    }
    return entry;
  }

  async spawn(spec: AcpLaunchSpec, options: AcpSessionSpawnOptions): Promise<ManagedAcpSession> {
    const conn = AcpConnection.connect(spec, {
      cwd: options.cwd,
      permissionPolicy: options.permissionPolicy,
      onPermissionRequest: options.onPermissionRequest,
      requestTimeoutMs: options.requestTimeoutMs,
    });

    const preSpawnEvents: AcpTurnEvent[] = [];
    const preSpawnUpdates: SessionNotification[] = [];
    let attachedEntry: SessionEntry | undefined;

    const unsubTurn = conn.onTurnEvent((event) => {
      if (!attachedEntry) {
        preSpawnEvents.push(event);
        return;
      }
      if (event.sessionId !== attachedEntry.info.acpSessionId) return;
      this.pushEvent(attachedEntry.info, event);
    });

    const unsubUpdate = conn.onSessionUpdate((notification) => {
      if (!attachedEntry) {
        preSpawnUpdates.push(notification);
        return;
      }
      if (notification.sessionId !== attachedEntry.info.acpSessionId) return;
      this.applySessionUpdate(attachedEntry.info, notification);
    });

    try {
      const init = await conn.initialize();
      const mcpServers = options.mcpServers ?? [];
      const session = options.resumeSessionId
        ? await conn.loadSession(options.resumeSessionId, options.cwd, mcpServers)
        : await conn.newSession(options.cwd, mcpServers);

      const now = new Date().toISOString();
      const info: ManagedAcpSession = {
        id: randomUUID(),
        adapterId: spec.id,
        title: spec.title,
        cwd: options.cwd,
        acpSessionId: session.sessionId,
        status: 'idle',
        agentInfo: init.agentInfo ?? null,
        agentCapabilities: init.agentCapabilities,
        modes: session.modes ?? null,
        models: session.models ?? null,
        configOptions: session.configOptions ?? null,
        recentEvents: [],
        ...(options.metadata !== undefined ? { metadata: { ...options.metadata } } : {}),
        createdAt: now,
        updatedAt: now,
      };

      for (const update of preSpawnUpdates) {
        if (update.sessionId === info.acpSessionId) {
          this.applySessionUpdate(info, update);
        }
      }
      for (const event of preSpawnEvents) {
        if (event.sessionId === info.acpSessionId) {
          this.pushEvent(info, event, false);
        }
      }

      const entry: SessionEntry = {
        conn,
        info,
        unsubTurn,
        unsubUpdate,
      };
      attachedEntry = entry;
      this.sessions.set(info.id, entry);
      const snap = this.snapshot(entry);
      this.emit({ type: 'session_spawned', session: snap, timestamp: info.createdAt });

      void conn.exited.then(() => {
        if (entry.info.status !== 'closed') {
          entry.info.status = 'error';
          entry.info.updatedAt = new Date().toISOString();
          this.emit({
            type: 'session_status',
            sessionId: entry.info.id,
            status: 'error',
            timestamp: entry.info.updatedAt,
          });
        }
      });

      return snap;
    } catch (error) {
      unsubTurn();
      unsubUpdate();
      await conn.close().catch(() => {});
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

    entry.info.status = 'running';
    entry.info.updatedAt = new Date().toISOString();
    this.emit({
      type: 'session_status',
      sessionId: id,
      status: 'running',
      timestamp: entry.info.updatedAt,
    });

    try {
      const result = await entry.conn.promptTurn(entry.info.acpSessionId, prompt, options);
      if (!this.isClosed(entry)) {
        entry.info.status = 'idle';
        entry.info.updatedAt = new Date().toISOString();
        this.emit({
          type: 'session_status',
          sessionId: id,
          status: 'idle',
          timestamp: entry.info.updatedAt,
        });
      }
      return result;
    } catch (error) {
      if (!this.isClosed(entry)) {
        entry.info.status = 'error';
        entry.info.updatedAt = new Date().toISOString();
        this.emit({
          type: 'session_status',
          sessionId: id,
          status: 'error',
          timestamp: entry.info.updatedAt,
        });
      }
      throw error;
    }
  }

  async cancel(id: string): Promise<void> {
    const entry = this.requireOpenEntry(id);
    await entry.conn.cancel(entry.info.acpSessionId);
    entry.info.updatedAt = new Date().toISOString();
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

  get(id: string): ManagedAcpSession | undefined {
    const entry = this.sessions.get(id);
    return entry ? this.snapshot(entry) : undefined;
  }

  list(options?: { includeClosed?: boolean }): ManagedAcpSession[] {
    const includeClosed = options?.includeClosed ?? true;
    const out: ManagedAcpSession[] = [];
    for (const entry of this.sessions.values()) {
      if (!includeClosed && entry.info.status === 'closed') continue;
      out.push(this.snapshot(entry));
    }
    return out;
  }

  async close(id: string): Promise<void> {
    const entry = this.sessions.get(id);
    if (!entry) return;
    if (entry.closePromise) return entry.closePromise;

    entry.info.status = 'closed';
    entry.info.updatedAt = new Date().toISOString();
    entry.unsubTurn();
    entry.unsubUpdate();
    this.emit({
      type: 'session_closed',
      sessionId: id,
      timestamp: entry.info.updatedAt,
    });

    entry.closePromise = (async () => {
      try {
        await entry.conn.closeSessionBestEffort(entry.info.acpSessionId);
      } finally {
        await entry.conn.close();
      }
    })();

    return entry.closePromise;
  }

  async closeAll(): Promise<void> {
    await Promise.all(Array.from(this.sessions.keys(), (id) => this.close(id)));
  }
}
