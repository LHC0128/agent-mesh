import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export type CollabMessageKind = 'update' | 'question' | 'blocker' | 'review' | 'done';

export interface CollabMessage {
  id: string;
  from: string;
  to?: string;
  kind: CollabMessageKind;
  body: string;
  createdAt: string;
}

export interface CollabHandoff {
  key: string;
  author: string;
  title: string;
  content: string;
  updatedAt: string;
}

export type CollabTaskStatus = 'pending' | 'in_progress' | 'blocked' | 'review' | 'done';

export interface CollabTask {
  taskId: string;
  owner: string;
  status: CollabTaskStatus;
  summary: string;
  updatedAt: string;
}

export interface CollabBoardData {
  messages: CollabMessage[];
  handoffs: Record<string, CollabHandoff>;
  tasks: Record<string, CollabTask>;
}

export interface PostMessageInput {
  from: string;
  to?: string;
  kind?: CollabMessageKind;
  body: string;
}

export interface ReadMessagesOptions {
  sinceId?: string;
  limit?: number;
}

export interface BoardView {
  messages: CollabMessage[];
  tasks: Record<string, CollabTask>;
}

export interface ReadStats {
  fileReads: number;
  cacheHits: number;
}

export interface WriteHandoffInput {
  key: string;
  author: string;
  title: string;
  content: string;
}

export interface UpdateTaskStatusInput {
  taskId: string;
  owner: string;
  status: CollabTaskStatus;
  summary: string;
}

const TRANSIENT_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const LOCK_TIMEOUT_MS = 5_000;
const STALE_LOCK_AGE_MS = 15_000;
const RENAME_MAX_ATTEMPTS = 12;

/** A stale lock may be reclaimed at most this many times before failing instead of spinning. */
export const COLLAB_LOCK_STEAL_MAX_ATTEMPTS = 5;

function getErrnoCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function lockBackoffMs(attempt: number): number {
  return Math.min(40, 5 + attempt * 3) + Math.floor(Math.random() * 10);
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function createEmptyBoard(): CollabBoardData {
  return {
    messages: [],
    handoffs: {},
    tasks: {},
  };
}

function selectMessages(messages: CollabMessage[], options: ReadMessagesOptions): CollabMessage[] {
  let result = messages.slice();

  if (options.sinceId) {
    const idx = result.findIndex((msg) => msg.id === options.sinceId);
    if (idx !== -1) {
      result = result.slice(idx + 1);
    }
  }

  if (options.limit !== undefined && options.limit >= 0) {
    const limit = Math.floor(options.limit);
    result = options.sinceId ? result.slice(0, limit) : limit === 0 ? [] : result.slice(-limit);
  }

  return result;
}

function statKey(stat: { mtimeMs: number; size: number; ctimeMs: number }): string {
  return `${stat.mtimeMs}:${stat.size}:${stat.ctimeMs}`;
}

function normalizeBoard(raw: unknown): CollabBoardData {
  if (!isPlainRecord(raw)) {
    return createEmptyBoard();
  }
  const messages = Array.isArray(raw.messages) ? (raw.messages as CollabMessage[]) : [];
  const handoffs = isPlainRecord(raw.handoffs) ? (raw.handoffs as Record<string, CollabHandoff>) : {};
  const tasks = isPlainRecord(raw.tasks) ? (raw.tasks as Record<string, CollabTask>) : {};
  return { messages, handoffs, tasks };
}

/**
 * Test seam for the lock protocol. Production uses node:fs/promises; tests inject failing
 * operations to prove the deadline/ownership invariants without depending on real antivirus
 * or permission errors.
 */
export interface CollabLockIo {
  /** Create the lock file exclusively; must fail with EEXIST when it already exists. */
  writeFile(filePath: string, data: string, flag: 'wx'): Promise<void>;
  stat(filePath: string): Promise<{ mtimeMs: number }>;
  readFile(filePath: string): Promise<string>;
  unlink(filePath: string): Promise<void>;
}

export interface CollabBoardStoreOptions {
  lockIo?: CollabLockIo;
  sleep?: (ms: number) => Promise<void>;
  lockTimeoutMs?: number;
  staleLockAgeMs?: number;
}

const DEFAULT_LOCK_IO: CollabLockIo = {
  writeFile: (filePath, data) => fs.writeFile(filePath, data, { encoding: 'utf8', flag: 'wx' }),
  stat: (filePath) => fs.stat(filePath),
  readFile: (filePath) => fs.readFile(filePath, 'utf8'),
  unlink: (filePath) => fs.unlink(filePath),
};

interface CollabLockOwner {
  pid: number;
  token: string;
  acquiredAt: string;
}

function createLockPayload(token: string): string {
  const owner: CollabLockOwner = {
    pid: process.pid,
    token,
    acquiredAt: new Date().toISOString(),
  };
  return `${JSON.stringify(owner)}\n`;
}

function parseLockOwner(raw: string): CollabLockOwner | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainRecord(parsed) || typeof parsed.token !== 'string' || parsed.token.length === 0) {
      return null;
    }
    return {
      pid: typeof parsed.pid === 'number' ? parsed.pid : -1,
      token: parsed.token,
      acquiredAt: typeof parsed.acquiredAt === 'string' ? parsed.acquiredAt : '',
    };
  } catch {
    // Unreadable lock content cannot prove ownership, so it is never deleted by a releaser;
    // stale reclamation by mtime still applies.
    return null;
  }
}

/** Thrown when the board file exists but is not a JSON object; the file is never overwritten. */
export class CollabBoardCorruptError extends Error {
  readonly code = 'COLLAB_BOARD_CORRUPT';
  readonly boardFile: string;

  constructor(boardFile: string, cause: unknown) {
    super(`Collab board file is corrupt: ${boardFile}: ${describeError(cause)}`, {
      cause,
    });
    this.name = 'CollabBoardCorruptError';
    this.boardFile = boardFile;
  }
}

/** Base for lock acquisition failures; always carries the lock path and elapsed time. */
export class CollabBoardLockError extends Error {
  readonly code: string;
  readonly lockFile: string;
  readonly elapsedMs: number;
  readonly attempts: number;

  constructor(
    message: string,
    details: { code: string; lockFile: string; elapsedMs: number; attempts: number; cause?: unknown },
  ) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.name = 'CollabBoardLockError';
    this.code = details.code;
    this.lockFile = details.lockFile;
    this.elapsedMs = details.elapsedMs;
    this.attempts = details.attempts;
  }
}

export class CollabLockTimeoutError extends CollabBoardLockError {
  constructor(lockFile: string, elapsedMs: number, attempts: number, cause?: unknown) {
    super(`Timed out after ${elapsedMs}ms waiting for collab board lock: ${lockFile} (attempts: ${attempts})`, {
      code: 'COLLAB_LOCK_TIMEOUT',
      lockFile,
      elapsedMs,
      attempts,
      cause,
    });
    this.name = 'CollabLockTimeoutError';
  }
}

export class CollabStaleLockError extends CollabBoardLockError {
  constructor(lockFile: string, elapsedMs: number, attempts: number, cause?: unknown) {
    super(
      `Failed to reclaim stale collab board lock after ${attempts} attempts in ${elapsedMs}ms: ${lockFile}`,
      { code: 'COLLAB_LOCK_UNRECLAIMABLE', lockFile, elapsedMs, attempts, cause },
    );
    this.name = 'CollabStaleLockError';
  }
}

/**
 * Cross-process safe JSON-backed collaboration board store.
 * Read-modify-write runs under an exclusive lock file whose content names its owner; a stale lock is
 * reclaimed under a bounded deadline, and a board file that cannot be parsed is reported instead of
 * being overwritten. Writes use a unique temp file + rename with brief backoff retries for Windows
 * EPERM/EBUSY contention.
 */
export class CollabBoardStore {
  readonly boardFile: string;
  private readonly lockFile: string;
  private readonly lockIo: CollabLockIo;
  private readonly delay: (ms: number) => Promise<void>;
  private readonly lockTimeoutMs: number;
  private readonly staleLockAgeMs: number;
  private cache: { key: string; data: CollabBoardData } | null = null;
  private inFlightRead: Promise<CollabBoardData> | null = null;
  private dirEnsured = false;
  private fileReads = 0;
  private cacheHits = 0;

  constructor(boardFile: string, options: CollabBoardStoreOptions = {}) {
    if (!boardFile || !boardFile.trim()) {
      throw new Error('boardFile must be a non-empty path');
    }
    this.boardFile = path.resolve(boardFile);
    this.lockFile = `${this.boardFile}.lock`;
    this.lockIo = options.lockIo ?? DEFAULT_LOCK_IO;
    this.delay = options.sleep ?? sleep;
    this.lockTimeoutMs = options.lockTimeoutMs ?? LOCK_TIMEOUT_MS;
    this.staleLockAgeMs = options.staleLockAgeMs ?? STALE_LOCK_AGE_MS;
  }

  async postMessage(input: PostMessageInput): Promise<CollabMessage> {
    const body = input.body;
    if (typeof body !== 'string' || body.length === 0) {
      throw new Error('Message body must be a non-empty string');
    }
    const message: CollabMessage = {
      id: `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`,
      from: input.from,
      ...(input.to ? { to: input.to } : {}),
      kind: input.kind ?? 'update',
      body,
      createdAt: new Date().toISOString(),
    };

    await this.withLock(async () => {
      const board = await this.readBoardUnlocked();
      board.messages.push(message);
      await this.writeBoardUnlocked(board);
    });

    return message;
  }

  async readMessages(options: ReadMessagesOptions = {}): Promise<CollabMessage[]> {
    const board = await this.readBoardSnapshot();
    return selectMessages(board.messages, options);
  }

  /** Single-read variant of `readMessages` + `snapshot` used by the `board_read` tool. */
  async readBoardView(options: ReadMessagesOptions = {}): Promise<BoardView> {
    const board = await this.readBoardSnapshot();
    return {
      messages: selectMessages(board.messages, options),
      tasks: { ...board.tasks },
    };
  }

  async writeHandoff(input: WriteHandoffInput): Promise<CollabHandoff> {
    if (!input.key) {
      throw new Error('Handoff key must be non-empty');
    }
    const handoff: CollabHandoff = {
      key: input.key,
      author: input.author,
      title: input.title,
      content: input.content,
      updatedAt: new Date().toISOString(),
    };

    await this.withLock(async () => {
      const board = await this.readBoardUnlocked();
      board.handoffs[input.key] = handoff;
      await this.writeBoardUnlocked(board);
    });

    return handoff;
  }

  async readHandoff(): Promise<Record<string, CollabHandoff>>;
  async readHandoff(key: string): Promise<CollabHandoff | null>;
  async readHandoff(key?: string): Promise<CollabHandoff | Record<string, CollabHandoff> | null>;
  async readHandoff(key?: string): Promise<CollabHandoff | Record<string, CollabHandoff> | null> {
    const board = await this.readBoardSnapshot();
    if (key !== undefined) {
      return board.handoffs[key] ?? null;
    }
    return { ...board.handoffs };
  }

  async updateTaskStatus(input: UpdateTaskStatusInput): Promise<CollabTask> {
    if (!input.taskId) {
      throw new Error('taskId must be non-empty');
    }
    const task: CollabTask = {
      taskId: input.taskId,
      owner: input.owner,
      status: input.status,
      summary: input.summary,
      updatedAt: new Date().toISOString(),
    };

    await this.withLock(async () => {
      const board = await this.readBoardUnlocked();
      board.tasks[input.taskId] = task;
      await this.writeBoardUnlocked(board);
    });

    return task;
  }

  /**
   * Structural copy of the cached board. The nested message, handoff and task objects are shared
   * with the cache and must be treated as read-only.
   */
  async snapshot(): Promise<CollabBoardData> {
    const board = await this.readBoardSnapshot();
    return {
      messages: board.messages.slice(),
      handoffs: { ...board.handoffs },
      tasks: { ...board.tasks },
    };
  }

  /** Counters for the lock-free read path; used to verify that reads are cached and deduplicated. */
  readStats(): ReadStats {
    return { fileReads: this.fileReads, cacheHits: this.cacheHits };
  }

  private async ensureParentDir(): Promise<void> {
    if (this.dirEnsured) return;
    await fs.mkdir(path.dirname(this.boardFile), { recursive: true });
    this.dirEnsured = true;
  }

  private async withLock<T>(fn: () => Promise<T>): Promise<T> {
    await this.ensureParentDir();
    const release = await this.acquireLock();
    try {
      return await fn();
    } finally {
      await release();
    }
  }

  private async acquireLock(): Promise<() => Promise<void>> {
    const startedAt = Date.now();
    const deadline = startedAt + this.lockTimeoutMs;
    const token = randomUUID();
    const payload = createLockPayload(token);

    let attempts = 0;
    let stealAttempts = 0;
    let lastError: unknown;

    while (true) {
      // Every retry re-checks the deadline: a failed stale-lock steal must never turn into a tight loop.
      if (Date.now() >= deadline) {
        throw new CollabLockTimeoutError(this.lockFile, Date.now() - startedAt, attempts, lastError);
      }

      try {
        await this.lockIo.writeFile(this.lockFile, payload, 'wx');
        return () => this.releaseLock(token);
      } catch (err) {
        const code = getErrnoCode(err);
        if (code !== 'EEXIST' && !TRANSIENT_FS_CODES.has(code ?? '')) {
          throw err;
        }
        lastError = err;
      }

      let stale = false;
      try {
        stale = await this.isStaleLock();
      } catch (err) {
        lastError = err;
      }

      if (stale) {
        if (stealAttempts >= COLLAB_LOCK_STEAL_MAX_ATTEMPTS) {
          throw new CollabStaleLockError(this.lockFile, Date.now() - startedAt, stealAttempts, lastError);
        }
        stealAttempts += 1;
        try {
          await this.lockIo.unlink(this.lockFile);
          lastError = undefined;
        } catch (err) {
          // ENOENT means a competing process already removed it; any other failure keeps the lock
          // in place and is retried under the same deadline before failing explicitly.
          if (getErrnoCode(err) !== 'ENOENT') {
            lastError = err;
          }
        }
      }

      attempts += 1;
      await this.delay(lockBackoffMs(attempts));
    }
  }

  private async isStaleLock(): Promise<boolean> {
    try {
      const stat = await this.lockIo.stat(this.lockFile);
      return Date.now() - stat.mtimeMs > this.staleLockAgeMs;
    } catch (err) {
      if (getErrnoCode(err) === 'ENOENT') {
        return false;
      }
      throw err;
    }
  }

  private async releaseLock(token: string): Promise<void> {
    let raw: string;
    try {
      raw = await this.lockIo.readFile(this.lockFile);
    } catch (err) {
      if (getErrnoCode(err) === 'ENOENT') {
        return;
      }
      console.warn(
        `[agent-mesh-collab] could not verify lock ownership before release (${this.lockFile}): ${describeError(err)}`,
      );
      return;
    }

    const owner = parseLockOwner(raw);
    if (!owner || owner.token !== token) {
      // Another process reclaimed and re-created the lock; unlinking here would delete its lock.
      return;
    }

    try {
      await this.lockIo.unlink(this.lockFile);
    } catch (err) {
      if (getErrnoCode(err) !== 'ENOENT') {
        console.warn(`[agent-mesh-collab] failed to release collab board lock ${this.lockFile}: ${describeError(err)}`);
      }
    }
  }

  private async readBoardUnlocked(): Promise<CollabBoardData> {
    try {
      if (this.cache) {
        const stat = await fs.stat(this.boardFile);
        if (statKey(stat) === this.cache.key) {
          return {
            messages: this.cache.data.messages.slice(),
            handoffs: { ...this.cache.data.handoffs },
            tasks: { ...this.cache.data.tasks },
          };
        }
      }
      return this.parseBoard(await fs.readFile(this.boardFile, 'utf8'));
    } catch (err) {
      if (getErrnoCode(err) === 'ENOENT') {
        return createEmptyBoard();
      }
      throw err;
    }
  }

  /** Parses the board without ever falling back to an empty board for unparseable content. */
  private parseBoard(raw: string): CollabBoardData {
    if (!raw.trim()) {
      return createEmptyBoard();
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new CollabBoardCorruptError(this.boardFile, err);
    }
    if (!isPlainRecord(parsed)) {
      throw new CollabBoardCorruptError(this.boardFile, new Error('board root must be a JSON object'));
    }
    return normalizeBoard(parsed);
  }

  /**
   * Lock-free read path: concurrent readers share one load, and an unchanged file (same mtime,
   * size and ctime) is served from memory instead of being parsed again.
   */
  private readBoardSnapshot(): Promise<CollabBoardData> {
    if (this.inFlightRead) return this.inFlightRead;
    const tracked = this.loadBoardSnapshot().finally(() => {
      if (this.inFlightRead === tracked) this.inFlightRead = null;
    });
    this.inFlightRead = tracked;
    return tracked;
  }

  private async loadBoardSnapshot(): Promise<CollabBoardData> {
    let attempt = 0;
    while (true) {
      try {
        const stat = await fs.stat(this.boardFile).catch((err) => {
          if (getErrnoCode(err) === 'ENOENT') return null;
          throw err;
        });
        if (!stat) {
          this.cache = null;
          return createEmptyBoard();
        }

        const key = statKey(stat);
        if (this.cache && this.cache.key === key) {
          this.cacheHits += 1;
          return this.cache.data;
        }

        this.fileReads += 1;
        const data = this.parseBoard(await fs.readFile(this.boardFile, 'utf8'));
        this.cache = { key, data };
        return data;
      } catch (err) {
        const code = getErrnoCode(err);
        if (TRANSIENT_FS_CODES.has(code ?? '') && attempt < RENAME_MAX_ATTEMPTS) {
          attempt += 1;
          await sleep(10 + attempt * 5);
          continue;
        }
        throw err;
      }
    }
  }

  private async writeBoardUnlocked(board: CollabBoardData): Promise<void> {
    const dir = path.dirname(this.boardFile);
    const base = path.basename(this.boardFile);
    const tempFile = path.join(dir, `.${base}.${process.pid}.${randomUUID()}.tmp`);
    const payload = `${JSON.stringify(board)}\n`;

    try {
      await fs.writeFile(tempFile, payload, 'utf8');

      let attempt = 0;
      while (true) {
        try {
          await fs.rename(tempFile, this.boardFile);
          break;
        } catch (err) {
          const code = getErrnoCode(err);
          if (TRANSIENT_FS_CODES.has(code ?? '') && attempt < RENAME_MAX_ATTEMPTS) {
            attempt += 1;
            await sleep(8 + attempt * 6 + Math.floor(Math.random() * 8));
            continue;
          }
          throw err;
        }
      }
    } finally {
      try {
        await fs.unlink(tempFile);
      } catch (err) {
        if (getErrnoCode(err) !== 'ENOENT') {
          console.warn(`[agent-mesh-collab] failed to remove temp board file ${tempFile}: ${describeError(err)}`);
        }
      }
    }

    // The board we just wrote is authoritative for this process until another writer changes the file;
    // a failed stat only costs the next read one re-parse, so it must not mask the successful write.
    let cacheKey: string | null = null;
    try {
      cacheKey = statKey(await fs.stat(this.boardFile));
    } catch (err) {
      console.warn(
        `[agent-mesh-collab] failed to stat the collab board after write (${this.boardFile}): ${describeError(err)}`,
      );
    }
    this.cache = cacheKey === null ? null : { key: cacheKey, data: board };
  }
}
