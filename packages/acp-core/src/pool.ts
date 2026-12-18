import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import path from 'node:path';
import type {
  InitializeResponse,
  McpServer,
  SessionNotification,
} from '@agentclientprotocol/sdk';
import { AcpConnection } from './client.js';
import { reportDiagnostic } from './diagnostics.js';
import { onSettled } from '@agent-mesh/wire';
import type { AcpTurnEvent } from './events.js';
import { findLaunchSpecViolation } from './launch-guard.js';
import { RingBuffer } from './ring-buffer.js';
import type {
  AcpAgentId,
  AcpStartupStage,
  AcpDiagnosticListener,
  AcpLaunchSpec,
  AcpNewSessionResult,
  AcpPermissionPolicy,
} from './types.js';

const DEFAULT_MAX_PER_ADAPTER = 2;
const DEFAULT_MAX_TOTAL = 6;
const DEFAULT_IDLE_TIMEOUT_MS = 180_000;
const DEFAULT_SWEEP_INTERVAL_MS = 30_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 25_000;
const DEFAULT_MAX_BUFFERED_NOTIFICATIONS = 256;

export type AcpWarmEntryState = 'warming' | 'idle' | 'acquired' | 'handed_off' | 'destroyed';

export type AcpWarmDestroyReason =
  | 'manual'
  | 'idle_timeout'
  | 'process_exit'
  | 'drain'
  | 'warm_failed';

export type AcpWarmPoolErrorCode =
  | 'POOL_FULL'
  | 'INVALID_CWD'
  | 'WARM_FAILED'
  | 'ABORTED'
  | 'DRAINED'
  | 'INVALID_STATE';

export class AcpWarmPoolError extends Error {
  readonly code: AcpWarmPoolErrorCode;
  readonly stderrTail: string | undefined;

  constructor(
    code: AcpWarmPoolErrorCode,
    message: string,
    options?: { cause?: unknown; stderrTail?: string },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'AcpWarmPoolError';
    this.code = code;
    this.stderrTail = options?.stderrTail;
  }
}

export interface AcpWarmPoolOptions {
  /** Live entries (warming + idle + acquired) allowed per adapter id. Default 2. */
  maxPerAdapter?: number;
  /** Live entries (warming + idle + acquired) allowed across all adapters. Default 6. */
  maxTotal?: number;
  /** Idle entries older than this are recycled. Default 180_000. */
  idleTimeoutMs?: number;
  /** Background idle sweep period; 0 disables the timer (`sweep()` stays callable). Default 30_000. */
  sweepIntervalMs?: number;
  /** Per-RPC timeout while warming. Default 25_000. */
  requestTimeoutMs?: number;
  /** Policy used while warming. No prompt is ever sent while warming. Default `deny_all`. */
  permissionPolicy?: AcpPermissionPolicy;
  /** Cap of notifications buffered per warm entry before handoff. Default 256. */
  maxBufferedNotifications?: number;
  /** Receives best-effort warm/teardown/observer failures; omitted keeps them silent. */
  onDiagnostic?: AcpDiagnosticListener;
}

export interface AcpWarmRequest {
  enableElicitation?: boolean;
  onStartupStage?: (stage: AcpStartupStage) => void;
  spec: AcpLaunchSpec;
  /** Real project or worktree root. Must exist and be a directory. */
  cwd: string;
  mcpServers?: McpServer[];
}

export interface AcpWarmHandoff {
  /** Turn events received while warming, oldest first. */
  events: AcpTurnEvent[];
  /** Raw session notifications received while warming, oldest first. */
  updates: SessionNotification[];
}

export interface AcpPrewarmedSession {
  readonly entryId: string;
  readonly spec: AcpLaunchSpec;
  /** Resolved absolute cwd the process and its first session were started with. */
  readonly cwd: string;
  readonly mcpServers: readonly McpServer[];
  readonly connection: AcpConnection;
  readonly initialize: InitializeResponse;
  readonly session: AcpNewSessionResult;
  readonly warmedAt: number;
  readonly warmDurationMs: number;
  readonly state: AcpWarmEntryState;
  /** True once the agent process is gone. */
  readonly dead: boolean;
  /** Session notifications buffered so far for the adopting session (observable without taking over). */
  readonly bufferedUpdates: number;
  /**
   * Synchronously transfers lifecycle ownership to the caller and returns everything
   * the pool buffered while warming. Must be called exactly once, on an `acquired`
   * entry, before any `await` — `AcpSessionManager.spawn` does this.
   */
  takeOver(): AcpWarmHandoff;
}

export interface AcpWarmPoolCounters {
  warmed: number;
  warmFailed: number;
  hits: number;
  misses: number;
  released: number;
  handedOff: number;
  destroyed: number;
  destroyedByReason: Record<AcpWarmDestroyReason, number>;
}

export interface AcpWarmPoolAdapterStats {
  idle: number;
  warming: number;
  acquired: number;
}

export interface AcpWarmPoolStats {
  idle: number;
  warming: number;
  acquired: number;
  perAdapter: Record<string, AcpWarmPoolAdapterStats>;
  limits: { maxPerAdapter: number; maxTotal: number; idleTimeoutMs: number };
  counters: AcpWarmPoolCounters;
  lastWarmMs: number | null;
  avgWarmMs: number | null;
  drained: boolean;
}

export type AcpWarmPoolEvent =
  | { type: 'warm_started'; entryId: string; adapterId: AcpAgentId; cwd: string; timestamp: string }
  | {
      type: 'warm_succeeded';
      entryId: string;
      adapterId: AcpAgentId;
      cwd: string;
      durationMs: number;
      timestamp: string;
    }
  | {
      type: 'warm_failed';
      entryId: string;
      adapterId: AcpAgentId;
      cwd: string;
      durationMs: number;
      error: { code: AcpWarmPoolErrorCode; message: string };
      timestamp: string;
    }
  | { type: 'acquired'; entryId: string; adapterId: AcpAgentId; cwd: string; timestamp: string }
  | { type: 'miss'; adapterId: AcpAgentId; cwd: string; timestamp: string }
  | { type: 'released'; entryId: string; adapterId: AcpAgentId; cwd: string; timestamp: string }
  | { type: 'handed_off'; entryId: string; adapterId: AcpAgentId; cwd: string; timestamp: string }
  | {
      type: 'destroyed';
      entryId: string;
      adapterId: AcpAgentId;
      cwd: string;
      reason: AcpWarmDestroyReason;
      timestamp: string;
    };

export function normalizeAcpCwd(cwd: string): string {
  const resolved = path.resolve(cwd);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function sameAcpCwd(a: string, b: string): boolean {
  return normalizeAcpCwd(a) === normalizeAcpCwd(b);
}

export function mcpServersSignature(mcpServers?: readonly McpServer[]): string {
  return JSON.stringify(mcpServers ?? []);
}

function assertRealCwd(cwd: string): string {
  if (typeof cwd !== 'string' || cwd.trim() === '') {
    throw new AcpWarmPoolError(
      'INVALID_CWD',
      'A warm pool entry needs a real project or worktree root as cwd; got an empty path.',
    );
  }
  const resolved = path.resolve(cwd);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch (error) {
    throw new AcpWarmPoolError('INVALID_CWD', `Warm pool cwd does not exist: ${resolved}`, {
      cause: error,
    });
  }
  if (!stat.isDirectory()) {
    throw new AcpWarmPoolError('INVALID_CWD', `Warm pool cwd is not a directory: ${resolved}`);
  }
  return resolved;
}

/** Rejects launch specs that would cripple the agent or fake its environment. */
function assertWarmableLaunchSpec(spec: AcpLaunchSpec): void {
  const violation = findLaunchSpecViolation(spec);
  if (violation) {
    throw new AcpWarmPoolError('INVALID_STATE', `Refusing to warm '${spec.id}': ${violation}.`);
  }
}

function makeKey(
  spec: AcpLaunchSpec,
  cwd: string,
  mcpServers: readonly McpServer[],
  enableElicitation: boolean,
): string {
  return [
    spec.id,
    normalizeAcpCwd(cwd),
    JSON.stringify([spec.command, spec.args, spec.env ?? null]),
    mcpServersSignature(mcpServers),
    enableElicitation ? 'form' : 'none',
  ].join('\u0000');
}

/** JSON-RPC errors often hide the agent-side reason in `data.details`. */
function describeAcpError(error: unknown): string {
  if (!error || typeof error !== 'object') return String(error);
  const obj = error as { message?: unknown; data?: unknown };
  const base = typeof obj.message === 'string' ? obj.message : String(error);
  const data = obj.data;
  if (data && typeof data === 'object' && 'details' in data) {
    const details = String((data as { details?: unknown }).details ?? '');
    if (details && !base.includes(details)) return `${base}: ${details}`;
  }
  return base;
}

class WarmEntry implements AcpPrewarmedSession {
  readonly entryId = randomUUID();
  state: AcpWarmEntryState = 'warming';
  dead = false;
  idleSince = 0;
  warmedAt = 0;
  warmDurationMs = 0;

  private conn: AcpConnection | undefined;
  private init: InitializeResponse | undefined;
  private sess: AcpNewSessionResult | undefined;
  private readonly events: RingBuffer<AcpTurnEvent>;
  private readonly updates: RingBuffer<SessionNotification>;
  private unsubTurn: (() => void) | undefined;
  private unsubUpdate: (() => void) | undefined;

  constructor(
    readonly spec: AcpLaunchSpec,
    readonly cwd: string,
    readonly mcpServers: readonly McpServer[],
    readonly key: string,
    maxBufferedNotifications: number,
    private readonly onHandedOff: (entry: WarmEntry) => void,
  ) {
    this.events = new RingBuffer<AcpTurnEvent>(maxBufferedNotifications);
    this.updates = new RingBuffer<SessionNotification>(maxBufferedNotifications);
  }

  get connection(): AcpConnection {
    if (!this.conn) {
      throw new AcpWarmPoolError(
        'INVALID_STATE',
        `Warm entry ${this.entryId} (${this.spec.id}) has no connection yet.`,
      );
    }
    return this.conn;
  }

  get initialize(): InitializeResponse {
    if (!this.init) {
      throw new AcpWarmPoolError(
        'INVALID_STATE',
        `Warm entry ${this.entryId} (${this.spec.id}) has not finished initializing.`,
      );
    }
    return this.init;
  }

  get session(): AcpNewSessionResult {
    if (!this.sess) {
      throw new AcpWarmPoolError(
        'INVALID_STATE',
        `Warm entry ${this.entryId} (${this.spec.id}) has no session yet.`,
      );
    }
    return this.sess;
  }

  get hasSession(): boolean {
    return this.sess !== undefined;
  }

  get hasConnection(): boolean {
    return this.conn !== undefined;
  }

  attach(conn: AcpConnection): void {
    this.conn = conn;
    this.unsubTurn = conn.onTurnEvent((event) => this.events.push(event));
    this.unsubUpdate = conn.onSessionUpdate((notification) => this.updates.push(notification));
  }

  markWarm(init: InitializeResponse, session: AcpNewSessionResult, durationMs: number): void {
    this.init = init;
    this.sess = session;
    this.warmDurationMs = durationMs;
    this.warmedAt = Date.now();
  }

  stopBuffering(): void {
    this.unsubTurn?.();
    this.unsubTurn = undefined;
    this.unsubUpdate?.();
    this.unsubUpdate = undefined;
  }

  get bufferedUpdates(): number {
    return this.updates.length;
  }

  takeOver(): AcpWarmHandoff {
    if (this.state !== 'acquired') {
      throw new AcpWarmPoolError(
        'INVALID_STATE',
        `Warm entry ${this.entryId} (${this.spec.id}) is '${this.state}', not 'acquired'; acquire it from the pool before taking it over.`,
      );
    }
    this.state = 'handed_off';
    this.stopBuffering();
    this.onHandedOff(this);
    return { events: this.events.toArray(), updates: this.updates.toArray() };
  }
}

function positiveInt(value: number | undefined, fallback: number, label: string): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive integer, got ${value}`);
  }
  return value;
}

function nonNegative(value: number | undefined, fallback: number, label: string): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative finite number, got ${value}`);
  }
  return value;
}

/**
 * Keeps agent processes warm (spawn -> initialize -> session/new) so a session can
 * start without paying cold start. Warm entries are handed to `AcpSessionManager`,
 * which owns their lifecycle from `takeOver()` on. Warming never sends a prompt and
 * never touches session/set_model or session/set_config_option.
 */
export class AcpWarmPool {
  private readonly maxPerAdapter: number;
  private readonly maxTotal: number;
  private readonly idleTimeoutMs: number;
  private readonly sweepIntervalMs: number;
  private readonly requestTimeoutMs: number;
  private readonly permissionPolicy: AcpPermissionPolicy;
  private readonly maxBufferedNotifications: number;
  private readonly onDiagnostic: AcpDiagnosticListener | undefined;

  private readonly entries = new Map<string, WarmEntry>();
  private readonly byKey = new Map<string, Set<string>>();
  private readonly listeners = new Set<(event: AcpWarmPoolEvent) => void>();
  private readonly inFlightWarms = new Set<Promise<unknown>>();
  private readonly pendingDestroys = new Set<Promise<unknown>>();
  private timer: NodeJS.Timeout | undefined;
  private drained = false;
  private lastWarmMs: number | null = null;
  private totalWarmMs = 0;
  private readonly counters: AcpWarmPoolCounters = {
    warmed: 0,
    warmFailed: 0,
    hits: 0,
    misses: 0,
    released: 0,
    handedOff: 0,
    destroyed: 0,
    destroyedByReason: {
      manual: 0,
      idle_timeout: 0,
      process_exit: 0,
      drain: 0,
      warm_failed: 0,
    },
  };

  constructor(options: AcpWarmPoolOptions = {}) {
    this.maxPerAdapter = positiveInt(options.maxPerAdapter, DEFAULT_MAX_PER_ADAPTER, 'maxPerAdapter');
    this.maxTotal = positiveInt(options.maxTotal, DEFAULT_MAX_TOTAL, 'maxTotal');
    this.idleTimeoutMs = nonNegative(options.idleTimeoutMs, DEFAULT_IDLE_TIMEOUT_MS, 'idleTimeoutMs');
    this.sweepIntervalMs = nonNegative(
      options.sweepIntervalMs,
      DEFAULT_SWEEP_INTERVAL_MS,
      'sweepIntervalMs',
    );
    this.requestTimeoutMs = positiveInt(
      options.requestTimeoutMs,
      DEFAULT_REQUEST_TIMEOUT_MS,
      'requestTimeoutMs',
    );
    this.maxBufferedNotifications = positiveInt(
      options.maxBufferedNotifications,
      DEFAULT_MAX_BUFFERED_NOTIFICATIONS,
      'maxBufferedNotifications',
    );
    this.permissionPolicy = options.permissionPolicy ?? 'deny_all';
    this.onDiagnostic = options.onDiagnostic;
    this.startTimer();
  }

  onEvent(listener: (event: AcpWarmPoolEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Spawns a process, initializes it and creates its first session. The entry lands
   * in the idle pool. Throws `AcpWarmPoolError` on any failure; a failed warm leaves
   * nothing behind and terminates the process tree.
   */
  warm(request: AcpWarmRequest): Promise<AcpPrewarmedSession> {
    const promise = this.warmInternal(request);
    this.inFlightWarms.add(promise);
    void promise
      .catch((error) => {
        // The caller still gets the rejection; bookkeeping must not swallow it.
        reportDiagnostic(this.onDiagnostic, 'pool.warm-rejected', error);
      })
      .finally(() => {
        this.inFlightWarms.delete(promise);
      });
    return promise;
  }

  private async warmInternal(request: AcpWarmRequest): Promise<AcpPrewarmedSession> {
    if (this.drained) {
      throw new AcpWarmPoolError('DRAINED', 'The warm pool has been drained; create a new pool.');
    }
    const { spec } = request;
    assertWarmableLaunchSpec(spec);
    const cwd = assertRealCwd(request.cwd);
    const mcpServers = request.mcpServers ?? [];
    this.assertCapacity(spec.id);

    const entry = new WarmEntry(
      spec,
      cwd,
      mcpServers,
      makeKey(spec, cwd, mcpServers, request.enableElicitation === true),
      this.maxBufferedNotifications,
      (handed) => this.handleHandedOff(handed),
    );
    this.track(entry);
    const startedAt = Date.now();
    this.emit({
      type: 'warm_started',
      entryId: entry.entryId,
      adapterId: spec.id,
      cwd,
      timestamp: new Date(startedAt).toISOString(),
    });

    let conn: AcpConnection | undefined;
    try {
      if (this.drained) throw new AcpWarmPoolError('ABORTED', 'Pool drained before launch.');
      request.onStartupStage?.('connect');
      conn = AcpConnection.connect(spec, {
        cwd,
        enableElicitation: request.enableElicitation,
        permissionPolicy: this.permissionPolicy,
        requestTimeoutMs: this.requestTimeoutMs,
        onDiagnostic: this.onDiagnostic,
      });
      entry.attach(conn);
      void conn.exited.then(() => this.handleProcessExit(entry), (e) => reportDiagnostic(this.onDiagnostic, 'pool.exit', e));
      request.onStartupStage?.('initialize');
      const init = await conn.initialize();
      if (this.drained) throw new AcpWarmPoolError('ABORTED', 'Pool drained during initialize.');
      request.onStartupStage?.('session/new');
      const session = await conn.newSession(cwd, mcpServers);
      entry.markWarm(init, session, Date.now() - startedAt);

      if (this.drained || entry.state === 'destroyed') {
        throw new AcpWarmPoolError(
          'ABORTED',
          `Warm entry ${entry.entryId} (${spec.id}) was destroyed while warming.`,
        );
      }

      entry.state = 'idle';
      entry.idleSince = Date.now();
      this.counters.warmed += 1;
      this.lastWarmMs = entry.warmDurationMs;
      this.totalWarmMs += entry.warmDurationMs;
      this.emit({
        type: 'warm_succeeded',
        entryId: entry.entryId,
        adapterId: spec.id,
        cwd,
        durationMs: entry.warmDurationMs,
        timestamp: new Date().toISOString(),
      });
      return entry;
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      if (this.drained && entry.state === 'destroyed') {
        error = new AcpWarmPoolError('ABORTED', 'Pool drained while warming.', { cause: error });
      }
      const aborted = error instanceof AcpWarmPoolError && error.code === 'ABORTED';
      entry.stopBuffering();
      if (entry.state !== 'destroyed') {
        entry.state = 'destroyed';
        this.untrack(entry);
        this.countDestroyed(aborted ? 'drain' : 'warm_failed');
      }
      const stderrTail = conn?.stderrTail();
      if (conn) {
        await conn.close().catch((error) => {
          // Warm already failed; the cleanup failure must not replace the warm error.
          reportDiagnostic(this.onDiagnostic, 'pool.warm-teardown', error);
        });
      }
      const poolError =
        error instanceof AcpWarmPoolError
          ? error
          : new AcpWarmPoolError(
              'WARM_FAILED',
              `${spec.id} warm failed in ${cwd} after ${durationMs}ms: ${describeAcpError(error)}${
                stderrTail ? ` | stderr: ${stderrTail.slice(-400)}` : ''
              }`,
              { cause: error, ...(stderrTail ? { stderrTail } : {}) },
            );
      this.counters.warmFailed += 1;
      this.emit({
        type: 'warm_failed',
        entryId: entry.entryId,
        adapterId: spec.id,
        cwd,
        durationMs,
        error: { code: poolError.code, message: poolError.message },
        timestamp: new Date().toISOString(),
      });
      throw poolError;
    }
  }

  /**
   * Takes the oldest idle entry that matches adapter, cwd, launch spec and MCP
   * servers. Returns `undefined` on a miss so the caller can cold-spawn explicitly.
   * Pin an entry when an interactive slot owns attachments specific to that process.
   */
  acquire(request: AcpWarmRequest, entryId?: string): AcpPrewarmedSession | undefined {
    if (this.drained) {
      throw new AcpWarmPoolError('DRAINED', 'The warm pool has been drained; create a new pool.');
    }
    this.expireIdle();
    const { spec } = request;
    const cwd = assertRealCwd(request.cwd);
    const mcpServers = request.mcpServers ?? [];
    const key = makeKey(spec, cwd, mcpServers, request.enableElicitation === true);

    let chosen: WarmEntry | undefined;
    for (const id of this.byKey.get(key) ?? []) {
      if (entryId !== undefined && id !== entryId) continue;
      const entry = this.entries.get(id);
      if (!entry || entry.state !== 'idle' || entry.dead) continue;
      if (!chosen || entry.idleSince < chosen.idleSince) {
        chosen = entry;
      }
    }

    if (!chosen) {
      this.counters.misses += 1;
      this.emit({
        type: 'miss',
        adapterId: spec.id,
        cwd,
        timestamp: new Date().toISOString(),
      });
      return undefined;
    }

    chosen.state = 'acquired';
    this.counters.hits += 1;
    this.emit({
      type: 'acquired',
      entryId: chosen.entryId,
      adapterId: spec.id,
      cwd,
      timestamp: new Date().toISOString(),
    });
    return chosen;
  }

  /**
   * Puts an acquired entry back into the idle pool. Throws when the entry is no
   * longer pool-owned (process died, destroyed, or already handed off).
   */
  release(entry: AcpPrewarmedSession): void {
    const internal = this.entries.get(entry.entryId);
    if (!internal || internal !== entry || internal.state !== 'acquired') {
      throw new AcpWarmPoolError(
        'INVALID_STATE',
        `Warm entry ${entry.entryId} cannot be released in state '${entry.state}'; it is not an acquired entry of this pool.`,
      );
    }
    internal.state = 'idle';
    internal.idleSince = Date.now();
    this.counters.released += 1;
    this.emit({
      type: 'released',
      entryId: internal.entryId,
      adapterId: internal.spec.id,
      cwd: internal.cwd,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Terminates an idle or acquired entry (whole process tree) and forgets it.
   * Refuses entries already handed off, because a session manager owns them then.
   */
  async destroy(
    entry: AcpPrewarmedSession,
    reason: AcpWarmDestroyReason = 'manual',
  ): Promise<void> {
    if (entry.state === 'handed_off') {
      throw new AcpWarmPoolError(
        'INVALID_STATE',
        `Warm entry ${entry.entryId} was handed off to a session manager; the pool must not terminate it.`,
      );
    }
    const internal = this.entries.get(entry.entryId);
    if (!internal) {
      if (entry.state === 'destroyed') return;
      throw new AcpWarmPoolError(
        'INVALID_STATE',
        `Warm entry ${entry.entryId} is not owned by this pool (state '${entry.state}').`,
      );
    }
    internal.state = 'destroyed';
    this.untrack(internal);
    this.countDestroyed(reason);
    this.emit({
      type: 'destroyed',
      entryId: internal.entryId,
      adapterId: internal.spec.id,
      cwd: internal.cwd,
      reason,
      timestamp: new Date().toISOString(),
    });
    internal.stopBuffering();
    await this.terminateEntry(internal);
  }

  /** Destroys every idle entry matching the filter. Returns how many were destroyed. */
  async destroyIdle(filter?: { adapterId?: AcpAgentId; cwd?: string }): Promise<number> {
    const targets = [...this.entries.values()].filter((entry) => {
      if (entry.state !== 'idle') return false;
      if (filter?.adapterId !== undefined && entry.spec.id !== filter.adapterId) return false;
      if (filter?.cwd !== undefined && !sameAcpCwd(entry.cwd, filter.cwd)) return false;
      return true;
    });
    await Promise.all(targets.map((entry) => this.destroy(entry, 'manual')));
    return targets.length;
  }

  /** Expires idle entries past `idleTimeoutMs`. Terminations run in the background. */
  sweep(): number {
    return this.expireIdle();
  }

  /** Destroys everything the pool still owns and stops the sweep timer. */
  async drain(): Promise<void> {
    this.drained = true;
    this.stopTimer();
    const live = [...this.entries.values()];
    // Interrupt initialize/session-new instead of waiting for the RPC timeout.
    await Promise.all(
      live.map((entry) =>
        this.destroy(entry, 'drain').catch((error) => {
          // Drain must keep tearing down the remaining entries.
          reportDiagnostic(this.onDiagnostic, 'pool.drain-destroy', error);
        }),
      ),
    );
    await Promise.allSettled([...this.inFlightWarms]);
    await Promise.allSettled([...this.pendingDestroys]);
  }

  stats(): AcpWarmPoolStats {
    const perAdapter: Record<string, AcpWarmPoolAdapterStats> = {};
    let idle = 0;
    let warming = 0;
    let acquired = 0;
    for (const entry of this.entries.values()) {
      const bucket = (perAdapter[entry.spec.id] ??= { idle: 0, warming: 0, acquired: 0 });
      if (entry.state === 'idle') {
        idle += 1;
        bucket.idle += 1;
      } else if (entry.state === 'warming') {
        warming += 1;
        bucket.warming += 1;
      } else if (entry.state === 'acquired') {
        acquired += 1;
        bucket.acquired += 1;
      }
    }
    return {
      idle,
      warming,
      acquired,
      perAdapter,
      limits: {
        maxPerAdapter: this.maxPerAdapter,
        maxTotal: this.maxTotal,
        idleTimeoutMs: this.idleTimeoutMs,
      },
      counters: {
        ...this.counters,
        destroyedByReason: { ...this.counters.destroyedByReason },
      },
      lastWarmMs: this.lastWarmMs,
      avgWarmMs: this.counters.warmed > 0 ? this.totalWarmMs / this.counters.warmed : null,
      drained: this.drained,
    };
  }

  private emit(event: AcpWarmPoolEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        // Observer errors must not break pool lifecycle.
        reportDiagnostic(this.onDiagnostic, 'pool.event-listener', error);
      }
    }
  }

  private track(entry: WarmEntry): void {
    this.entries.set(entry.entryId, entry);
    const bucket = this.byKey.get(entry.key) ?? new Set<string>();
    bucket.add(entry.entryId);
    this.byKey.set(entry.key, bucket);
  }

  private untrack(entry: WarmEntry): void {
    this.entries.delete(entry.entryId);
    const bucket = this.byKey.get(entry.key);
    if (!bucket) return;
    bucket.delete(entry.entryId);
    if (bucket.size === 0) {
      this.byKey.delete(entry.key);
    }
  }

  private assertCapacity(adapterId: AcpAgentId): void {
    let total = 0;
    let perAdapter = 0;
    for (const entry of this.entries.values()) {
      total += 1;
      if (entry.spec.id === adapterId) perAdapter += 1;
    }
    if (perAdapter >= this.maxPerAdapter) {
      throw new AcpWarmPoolError(
        'POOL_FULL',
        `Warm pool already holds ${perAdapter}/${this.maxPerAdapter} live entries for adapter '${adapterId}'. Destroy an idle entry or raise maxPerAdapter.`,
      );
    }
    if (total >= this.maxTotal) {
      throw new AcpWarmPoolError(
        'POOL_FULL',
        `Warm pool already holds ${total}/${this.maxTotal} live entries. Destroy an idle entry or raise maxTotal.`,
      );
    }
  }

  private countDestroyed(reason: AcpWarmDestroyReason): void {
    this.counters.destroyed += 1;
    this.counters.destroyedByReason[reason] += 1;
  }

  private handleHandedOff(entry: WarmEntry): void {
    this.untrack(entry);
    this.counters.handedOff += 1;
    this.emit({
      type: 'handed_off',
      entryId: entry.entryId,
      adapterId: entry.spec.id,
      cwd: entry.cwd,
      timestamp: new Date().toISOString(),
    });
  }

  private handleProcessExit(entry: WarmEntry): void {
    entry.dead = true;
    if (entry.state === 'destroyed' || entry.state === 'handed_off') return;
    entry.state = 'destroyed';
    entry.stopBuffering();
    this.untrack(entry);
    this.countDestroyed('process_exit');
    this.emit({
      type: 'destroyed',
      entryId: entry.entryId,
      adapterId: entry.spec.id,
      cwd: entry.cwd,
      reason: 'process_exit',
      timestamp: new Date().toISOString(),
    });
  }

  private expireIdle(): number {
    const now = Date.now();
    let expired = 0;
    for (const entry of [...this.entries.values()]) {
      if (entry.state !== 'idle') continue;
      if (now - entry.idleSince < this.idleTimeoutMs) continue;
      expired += 1;
      void this.destroy(entry, 'idle_timeout').catch((error) => {
        // The sweep must keep expiring the other idle entries.
        reportDiagnostic(this.onDiagnostic, 'pool.idle-timeout-destroy', error);
      });
    }
    return expired;
  }

  private terminateEntry(entry: WarmEntry): Promise<void> {
    const promise = (async () => {
      if (!entry.hasConnection) return;
      const conn = entry.connection;
      if (!entry.dead && entry.hasSession) {
        await conn.closeSessionBestEffort(entry.session.sessionId);
      }
      await conn.close().catch((error) => {
        // Termination is final for the entry; the failure still needs to be observable.
        reportDiagnostic(this.onDiagnostic, 'pool.entry-terminate', error);
      });
    })();
    this.pendingDestroys.add(promise);
    onSettled(promise, () => this.pendingDestroys.delete(promise));
    return promise;
  }

  private startTimer(): void {
    if (this.sweepIntervalMs <= 0) return;
    this.timer = setInterval(() => {
      this.expireIdle();
    }, this.sweepIntervalMs);
    this.timer.unref();
  }

  private stopTimer(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = undefined;
  }
}
