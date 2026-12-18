import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import path from 'node:path';

import { DEFAULT_CONFIG_FILE } from './config-store.js';

/**
 * Single-owner lock of one Agent Mesh state directory (config, bindings, swarm state files,
 * external-gateway entry). Every writer saves whole files and the recovery scan treats a state
 * file without a runtime *in this process* as interrupted, so two live owners would silently
 * overwrite each other and could drive the same swarm twice. Exactly one process may own it:
 * the standalone host or a DSH-embedded plugin.
 */
export type OwnerKind = 'daemon' | 'dsh-embedded';

export interface OwnerLockRecord {
  version: 1;
  lockId: string;
  pid: number;
  kind: OwnerKind;
  startedAt: string;
  heartbeatAt: string;
  /** Standalone host only: where its panel/API listens and the credential a local client uses. */
  apiUrl?: string;
  apiToken?: string;
}

export const OWNER_LOCK_FILE_NAME = 'owner.lock';
/** The owner rewrites its heartbeat this often; a record older than the stale window is dead. */
export const OWNER_HEARTBEAT_MS = 30_000;
export const OWNER_STALE_MS = 120_000;

export class OwnerLockHeldError extends Error {
  constructor(readonly holder: OwnerLockRecord, readonly file: string) {
    super(
      `Agent Mesh state in ${path.dirname(file)} is owned by ${holder.kind} (pid ${holder.pid}, since ${holder.startedAt})` +
        (holder.apiUrl ? ` at ${holder.apiUrl}` : '') +
        '. Stop that instance first, or use it instead.',
    );
    this.name = 'OwnerLockHeldError';
  }
}

/** The lock beside the config file; `null` for an in-memory config (nothing shared to guard). */
export function ownerLockPath(configFile: string | null | undefined): string | null {
  if (configFile === null) return null;
  return path.join(path.dirname(configFile ?? DEFAULT_CONFIG_FILE), OWNER_LOCK_FILE_NAME);
}

function parseRecord(raw: string): OwnerLockRecord | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    // A torn or foreign file cannot name a live owner; it is treated as stale and replaced.
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const record = parsed as Partial<OwnerLockRecord>;
  if (
    record.version !== 1 ||
    typeof record.lockId !== 'string' ||
    typeof record.pid !== 'number' ||
    (record.kind !== 'daemon' && record.kind !== 'dsh-embedded') ||
    typeof record.startedAt !== 'string' ||
    typeof record.heartbeatAt !== 'string'
  ) {
    return null;
  }
  return record as OwnerLockRecord;
}

export function readOwnerLock(file: string): OwnerLockRecord | null {
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  return parseRecord(raw);
}

export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to someone else; still alive.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Alive = the process exists and kept its heartbeat (a recycled pid stops heartbeating). */
export function isOwnerLive(record: OwnerLockRecord, now: number = Date.now()): boolean {
  if (!processAlive(record.pid)) return false;
  const beat = Date.parse(record.heartbeatAt);
  return Number.isFinite(beat) && now - beat <= OWNER_STALE_MS;
}

function writeAtomic(file: string, record: OwnerLockRecord): void {
  const temp = `${file}.${process.pid}.${record.lockId.slice(0, 8)}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(record, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temp, file);
}

export class OwnerLock {
  private record: OwnerLockRecord;
  private timer: NodeJS.Timeout | null = null;
  private released = false;

  private constructor(
    readonly file: string,
    record: OwnerLockRecord,
    private readonly onError: (error: unknown) => void,
  ) {
    this.record = record;
    this.timer = setInterval(() => {
      try {
        this.heartbeat();
      } catch (error) {
        // A missed beat is retried on the next tick; the failure itself must stay visible.
        this.onError(error);
      }
    }, OWNER_HEARTBEAT_MS);
    this.timer.unref();
  }

  /**
   * Takes the lock or throws `OwnerLockHeldError`. A dead or silent holder is replaced. The same
   * process may re-acquire as the same kind (a host hot-reloading the plugin overlaps old and new
   * instance); each instance only ever releases its own record.
   */
  static acquire(
    file: string,
    init: { kind: OwnerKind; now?: () => number; onError: (error: unknown) => void },
  ): OwnerLock {
    const now = init.now ?? Date.now;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const iso = new Date(now()).toISOString();
    const record: OwnerLockRecord = {
      version: 1,
      lockId: randomUUID(),
      pid: process.pid,
      kind: init.kind,
      startedAt: iso,
      heartbeatAt: iso,
    };
    const holder = readOwnerLock(file);
    const reentrant = holder?.pid === process.pid && holder.kind === init.kind;
    if (holder && !reentrant && isOwnerLive(holder, now())) {
      throw new OwnerLockHeldError(holder, file);
    }
    writeAtomic(file, record);
    // Two contenders that both saw a stale holder: the last rename wins, the other backs off.
    const winner = readOwnerLock(file);
    if (winner?.lockId !== record.lockId) {
      if (winner) throw new OwnerLockHeldError(winner, file);
      throw new Error(`Owner lock ${file} vanished while it was being acquired.`);
    }
    return new OwnerLock(file, record, init.onError);
  }

  get current(): Readonly<OwnerLockRecord> {
    return this.record;
  }

  /** Publishes host details (panel/API endpoint) in the lock record. */
  update(patch: Pick<OwnerLockRecord, 'apiUrl' | 'apiToken'>): void {
    this.record = { ...this.record, ...patch };
    this.heartbeat();
  }

  private heartbeat(): void {
    if (this.released) return;
    const onDisk = readOwnerLock(this.file);
    if (onDisk && onDisk.lockId !== this.record.lockId) {
      // Another instance of this process (hot reload) took over: stop beating for it.
      this.stopTimer();
      return;
    }
    this.record = { ...this.record, heartbeatAt: new Date().toISOString() };
    writeAtomic(this.file, this.record);
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Removes the lock only if it is still this instance's record. */
  release(): void {
    if (this.released) return;
    this.released = true;
    this.stopTimer();
    const onDisk = readOwnerLock(this.file);
    if (onDisk?.lockId === this.record.lockId) fs.rmSync(this.file, { force: true });
  }
}
