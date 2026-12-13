/**
 * Read side of the append-only board: live/archive range merging, message lookup and replay of
 * idempotent post/spawn results. The store owns the board and its archive path; this module reads
 * them, so the write side cannot grow a second, divergent lookup path.
 */
import {
  SwarmError,
  type SwarmBoardMessage,
  type SwarmBoardQuery,
  type SwarmBoardStats,
  type SwarmPostResult,
  type SwarmSpawnResult,
} from './contracts.js';
import { readArchiveLog } from './board-log.js';
import {
  cloneBreaker,
  cloneMember,
  cloneMessage,
  cloneSkipped,
  cloneWake,
} from './store-records.js';
import type { SwarmBoardLogEntry, SwarmIntentRecord } from './store-types.js';

/** Everything the board read path needs from the store; the sequence counters are live getters. */
export interface SwarmBoardReadDeps {
  /** In-memory board tail, oldest first. */
  readonly board: SwarmBoardMessage[];
  /** Highest sequence evicted into the archive log. */
  readonly archivedThroughSeq: number;
  /** Board head, used as the default query range. */
  readonly boardHeadSeq: number;
  readonly archivePath: string;
  archiveCache(): { key: string; entries: SwarmBoardLogEntry[] } | null;
  setArchiveCache(cache: { key: string; entries: SwarmBoardLogEntry[] } | null): void;
  warn(message: string): void;
}

/** Board reads and idempotency replays, split out of the store to keep each lookup reviewable. */
export class SwarmBoardReads {
  constructor(private readonly deps: SwarmBoardReadDeps) {}

  /** Narrow read: board counters, including how much has been archived. */
  readBoardStats(): SwarmBoardStats {
    return {
      headSeq: this.deps.boardHeadSeq,
      liveCount: this.deps.board.length,
      archivedThroughSeq: this.deps.archivedThroughSeq,
    };
  }

  /** Narrow read: a single board message by sequence, or null when it never existed. */
  readMessage(seq: number): SwarmBoardMessage | null {
    const found = this.collectRange(seq, seq)[0];
    return found ? cloneMessage(found) : null;
  }

  readBoard(query: SwarmBoardQuery = {}): SwarmBoardMessage[] {
    const limit = Math.min(200, Math.max(1, query.limit ?? 50));
    const fromSeq = query.fromSeq ?? 1;
    const toSeq = query.toSeq ?? this.deps.boardHeadSeq;
    const matches: SwarmBoardMessage[] = [];

    for (const message of this.collectRange(fromSeq, toSeq)) {
      if (query.sender && message.sender !== query.sender) continue;
      if (
        query.mentionsMe &&
        !message.mentions.includes(query.mentionsMe) &&
        !message.mentions.includes('all')
      ) {
        continue;
      }
      matches.push(message);
      if (matches.length >= limit) break;
    }

    return matches.map(cloneMessage);
  }

  private findBoardIndexAtOrAfter(seq: number): number {
    let lo = 0;
    let hi = this.deps.board.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.deps.board[mid].seq < seq) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  }

  replayPost(record: SwarmIntentRecord): SwarmPostResult {
    const message = this.requireLiveMessage(record.seq, record.key);
    const breakerMessages = record.breakerSeqs.map((seq) =>
      cloneMessage(this.requireLiveMessage(seq, record.key)),
    );
    return {
      message: cloneMessage(message),
      plannedWakes: record.plannedWakes.map(cloneWake),
      skipped: record.skipped.map(cloneSkipped),
      breakers: record.breakers.map(cloneBreaker),
      warnings: record.warnings.slice(),
      breakerMessages,
    };
  }

  replaySpawn(record: SwarmIntentRecord): SwarmSpawnResult {
    if (record.kind !== 'spawn' || !record.member) {
      throw new SwarmError(
        'CONFLICT',
        `Idempotency key "${record.key}" cannot be replayed: the spawn record is incomplete.`,
      );
    }
    return {
      member: cloneMember(record.member),
      briefMessage: cloneMessage(this.requireLiveMessage(record.seq, record.key)),
      plannedWakes: record.plannedWakes.map(cloneWake),
      skipped: record.skipped.map(cloneSkipped),
    };
  }

  private requireLiveMessage(seq: number, intentKey: string): SwarmBoardMessage {
    const idx = this.findBoardIndexAtOrAfter(seq);
    const message =
      idx < this.deps.board.length && this.deps.board[idx].seq === seq ? this.deps.board[idx] : undefined;
    if (!message) {
      throw new SwarmError(
        'NOT_FOUND',
        `Idempotency key "${intentKey}" points at board message #${seq}, which is no longer live.`,
      );
    }
    return message;
  }

  findMessageSender(seq: number): string | null | undefined {
    const live = this.deps.board.find((m) => m.seq === seq);
    if (live) return live.sender;
    if (seq <= this.deps.archivedThroughSeq) {
      const archived = this.loadArchiveEntries().find((e) => e.message.seq === seq);
      if (archived) return archived.message.sender;
    }
    return undefined;
  }

  collectRange(fromSeq: number, toSeq: number): SwarmBoardMessage[] {
    if (toSeq < fromSeq) return [];
    const collected: SwarmBoardMessage[] = [];
    let lastSeq = 0;

    if (fromSeq <= this.deps.archivedThroughSeq) {
      for (const entry of this.loadArchiveEntries()) {
        const { seq } = entry.message;
        if (seq < fromSeq || seq > toSeq || seq <= lastSeq) continue;
        collected.push(entry.message);
        lastSeq = seq;
      }
    }

    const minLiveSeq = Math.max(fromSeq, this.deps.archivedThroughSeq + 1);
    for (let i = this.findBoardIndexAtOrAfter(minLiveSeq); i < this.deps.board.length; i += 1) {
      const message = this.deps.board[i];
      if (message.seq > toSeq) break;
      if (message.seq <= lastSeq) continue;
      collected.push(message);
      lastSeq = message.seq;
    }

    return collected;
  }

  private loadArchiveEntries(): SwarmBoardLogEntry[] {
    const loaded = readArchiveLog(this.deps.archivePath, this.deps.archiveCache(), (warning) =>
      this.deps.warn(warning),
    );
    this.deps.setArchiveCache(loaded.cache);
    return loaded.entries;
  }
}
