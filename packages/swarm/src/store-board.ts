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
  type SwarmMemberRecord,
  type SwarmPostResult,
  type SwarmSpawnResult,
} from './contracts.js';
import { readArchiveLog, type ArchiveLogCache } from './board-log.js';
import { foldDelta } from './delta.js';
import {
  cloneBreaker,
  cloneMember,
  cloneMessage,
  cloneSkipped,
  cloneWake,
} from './store-records.js';
import type { SwarmIntentRecord } from './store-types.js';

/** Everything the board read path needs from the store; the sequence counters are live getters. */
export interface SwarmBoardReadDeps {
  /** In-memory board tail, oldest first. */
  readonly board: SwarmBoardMessage[];
  /** Highest sequence evicted into the archive log. */
  readonly archivedThroughSeq: number;
  /** Board head, used as the default query range. */
  readonly boardHeadSeq: number;
  readonly archivePath: string;
  warn(message: string): void;
}

/** Normally contiguous. A missing log record or a migration can leave gaps. */
function lowerBound(messages: SwarmBoardMessage[], seq: number): number {
  const first = messages[0];
  if (!first || seq <= first.seq) return 0;
  const offset = seq - first.seq;
  if (messages[offset]?.seq === seq) return offset;
  let lo = 0;
  let hi = messages.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((messages[mid]?.seq ?? Infinity) < seq) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function lookup(messages: SwarmBoardMessage[], seq: number): SwarmBoardMessage | undefined {
  const found = messages[lowerBound(messages, seq)];
  return found?.seq === seq ? found : undefined;
}

/** Board reads and idempotency replays, split out of the store to keep each lookup reviewable. */
export class SwarmBoardReads {
  private archiveCache: ArchiveLogCache | null = null;

  constructor(private readonly deps: SwarmBoardReadDeps) {}

  invalidateArchive(): void {
    this.archiveCache = null;
  }

  private archive(): SwarmBoardMessage[] {
    this.archiveCache = readArchiveLog(this.deps.archivePath, this.archiveCache, (warning) =>
      this.deps.warn(warning),
    );
    return this.archiveCache?.messages ?? [];
  }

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
    const found = lookup(seq <= this.deps.archivedThroughSeq ? this.archive() : this.deps.board, seq);
    return found ? cloneMessage(found) : null;
  }

  /** Only accepted transitions consume a step; old tasks can span an archive rotation. */
  reviewAdvanced(seq: number): boolean {
    const consumed = (m: SwarmBoardMessage) => m.replyToSeq === seq && m.review !== undefined;
    if (this.deps.board.some(consumed)) return true;
    const boundary = this.deps.archivedThroughSeq;
    return seq < boundary && this.archive().some((m) => m.seq <= boundary && consumed(m));
  }

  /** The formal review a reviewer is already bound to, including archived assignments. */
  reviewTaskOf(reviewer: string): number | null {
    const assigned = (m: SwarmBoardMessage) => m.review?.action === 'assign' && m.review.reviewer === reviewer;
    const found = this.deps.board.find(assigned) ??
      (this.deps.archivedThroughSeq > 0 ? this.archive().find((m) => m.seq <= this.deps.archivedThroughSeq && assigned(m)) : undefined);
    return found?.seq ?? null;
  }

  readBoard(query: SwarmBoardQuery = {}): SwarmBoardMessage[] {
    const limit = Math.min(200, Math.max(1, query.limit ?? 50));
    const fromSeq = query.fromSeq ?? 1;
    const toSeq = query.toSeq ?? this.deps.boardHeadSeq;
    const matches: SwarmBoardMessage[] = [];

    const scan = (messages: SwarmBoardMessage[], end: number): void => {
      for (const message of messages.slice(lowerBound(messages, fromSeq))) {
        if (message.seq > end) break;
        if (query.sender && message.sender !== query.sender) continue;
        if (query.mentionsMe && !message.mentions.includes(query.mentionsMe) &&
            !message.mentions.includes('all')) continue;
        matches.push(cloneMessage(message));
        if (matches.length >= limit) break;
      }
    };
    const boundary = this.deps.archivedThroughSeq;
    if (toSeq < fromSeq) return [];
    // Ignore any archive append whose state checkpoint has not committed yet.
    if (fromSeq <= boundary) scan(this.archive(), Math.min(toSeq, boundary));
    if (matches.length < limit && toSeq > boundary) scan(this.deps.board, toSeq);
    return matches;
  }

  /** One synchronous view for the unread tail and all reply parents, including older turns. */
  readDelta(member: SwarmMemberRecord, audience: 'board' | 'inbox'): ReturnType<typeof foldDelta> {
    const boundary = this.deps.archivedThroughSeq;
    const live = this.deps.board;
    const from = member.deliveredSeq + 1;
    let archived: SwarmBoardMessage[] | undefined;
    let unread: SwarmBoardMessage[];
    if (from <= boundary) {
      archived = this.archive();
      const start = lowerBound(archived, from);
      unread = archived.slice(start, lowerBound(archived, boundary + 1)).concat(live);
    } else {
      unread = live.slice(lowerBound(live, from));
    }
    return foldDelta(unread, member, (seq) => {
      if (seq > boundary) return lookup(live, seq)?.sender;
      archived ??= this.archive();
      return lookup(archived, seq)?.sender;
    }, audience);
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
    const message = lookup(this.deps.board, seq);
    if (!message) {
      throw new SwarmError(
        'NOT_FOUND',
        `Idempotency key "${intentKey}" points at board message #${seq}, which is no longer live.`,
      );
    }
    return message;
  }
}
