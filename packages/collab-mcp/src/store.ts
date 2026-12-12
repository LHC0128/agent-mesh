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
  if (typeof raw !== 'object' || raw === null) {
    return createEmptyBoard();
  }
  const obj = raw as Record<string, unknown>;
  const messages = Array.isArray(obj.messages) ? (obj.messages as CollabMessage[]) : [];
  const handoffs =
    typeof obj.handoffs === 'object' && obj.handoffs !== null && !Array.isArray(obj.handoffs)
      ? (obj.handoffs as Record<string, CollabHandoff>)
      : {};
  const tasks =
    typeof obj.tasks === 'object' && obj.tasks !== null && !Array.isArray(obj.tasks)
      ? (obj.tasks as Record<string, CollabTask>)
      : {};
  return { messages, handoffs, tasks };
}

/**
 * Cross-process safe JSON-backed collaboration board store.
 * Uses an exclusive lock file for read-modify-write atomicity plus unique temp-file
 * write + rename with brief backoff retries for Windows EPERM/EBUSY contention.
 */
export class CollabBoardStore {
  readonly boardFile: string;
  private readonly lockFile: string;
  private cache: { key: string; data: CollabBoardData } | null = null;
  private inFlightRead: Promise<CollabBoardData> | null = null;
  private dirEnsured = false;
  private fileReads = 0;
  private cacheHits = 0;

  constructor(boardFile: string) {
    if (!boardFile || !boardFile.trim()) {
      throw new Error('boardFile must be a non-empty path');
    }
    this.boardFile = path.resolve(boardFile);
    this.lockFile = `${this.boardFile}.lock`;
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
    const deadline = Date.now() + LOCK_TIMEOUT_MS;
    let attempt = 0;

    while (true) {
      try {
        const handle = await fs.open(this.lockFile, 'wx');
        try {
          await handle.writeFile(`${process.pid}\n${new Date().toISOString()}\n`, 'utf8');
        } finally {
          await handle.close();
        }
        return async () => {
          try {
            await fs.unlink(this.lockFile);
          } catch (err) {
            if (getErrnoCode(err) !== 'ENOENT') {
              // Best-effort cleanup; stale lock recovery handles leftover files.
            }
          }
        };
      } catch (err) {
        const code = getErrnoCode(err);
        if (code !== 'EEXIST' && !TRANSIENT_FS_CODES.has(code ?? '')) {
          throw err;
        }

        // Recover stale lock files left by crashed processes.
        if (code === 'EEXIST') {
          try {
            const stat = await fs.stat(this.lockFile);
            if (Date.now() - stat.mtimeMs > STALE_LOCK_AGE_MS) {
              await fs.unlink(this.lockFile).catch(() => undefined);
              continue;
            }
          } catch {
            // Lock vanished between open and stat; retry immediately.
          }
        }

        if (Date.now() >= deadline) {
          throw new Error(`Timed out waiting for collab board lock: ${this.lockFile}`);
        }

        attempt += 1;
        const backoff = Math.min(40, 5 + attempt * 3) + Math.floor(Math.random() * 10);
        await sleep(backoff);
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
      const raw = await fs.readFile(this.boardFile, 'utf8');
      if (!raw.trim()) {
        return createEmptyBoard();
      }
      return normalizeBoard(JSON.parse(raw));
    } catch (err) {
      if (getErrnoCode(err) === 'ENOENT') {
        return createEmptyBoard();
      }
      throw err;
    }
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
        const raw = await fs.readFile(this.boardFile, 'utf8');
        const data = raw.trim() ? normalizeBoard(JSON.parse(raw)) : createEmptyBoard();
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
      await fs.unlink(tempFile).catch(() => undefined);
    }

    // The board we just wrote is authoritative for this process until another writer changes the file.
    const stat = await fs.stat(this.boardFile).catch(() => null);
    this.cache = stat ? { key: statKey(stat), data: board } : null;
  }
}
