import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import { SWARM_BOARD_LOG_VERSION, SwarmError, type SwarmBoardMessage } from './contracts.js';
import type { SwarmBoardLogEntry, SwarmIntentRecord } from './store-types.js';

export function serializeEntry(entry: SwarmBoardLogEntry): string {
  return `${JSON.stringify({
    v: SWARM_BOARD_LOG_VERSION,
    message: entry.message,
    ...(entry.intent ? { intent: entry.intent } : {}),
  })}\n`;
}

function isBoardLogEntry(
  value: unknown,
): value is { v: number; message: SwarmBoardMessage; intent?: SwarmIntentRecord } {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as { v?: unknown; message?: unknown };
  if (record.v !== SWARM_BOARD_LOG_VERSION) return false;
  if (typeof record.message !== 'object' || record.message === null) return false;
  const message = record.message as { seq?: unknown };
  return typeof message.seq === 'number' && Number.isFinite(message.seq);
}

export interface BoardLogParseResult {
  entries: SwarmBoardLogEntry[];
  warnings: string[];
  /** Byte offset where the last complete record ends; a torn tail must be cut here before appending. */
  truncateToBytes: number | null;
  /** The last complete record was accepted but the file lost the newline that separates records. */
  missingTrailingNewline: boolean;
}

export function parseBoardLog(raw: string, filePath: string): BoardLogParseResult {
  const lines = raw.split('\n');
  const entries: SwarmBoardLogEntry[] = [];
  const warnings: string[] = [];
  let consumedBytes = 0;
  let truncateToBytes: number | null = null;

  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim();
    const recordStart = consumedBytes;
    const nextRecordStart = recordStart + Buffer.byteLength(line, 'utf8') + (index < lines.length - 1 ? 1 : 0);

    if (!trimmed) {
      consumedBytes = nextRecordStart;
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      const hasLaterContent = lines.slice(index + 1).some((rest) => rest.trim().length > 0);
      if (hasLaterContent) {
        throw new SwarmError(
          'INVALID_REQUEST',
          `Corrupt board log ${filePath} at line ${index + 1}: not valid JSON.`,
        );
      }
      truncateToBytes = recordStart;
      warnings.push(
        `Dropped an incomplete trailing record at line ${index + 1} of ${filePath} (interrupted append); the log is truncated to the last complete record before new appends.`,
      );
      break;
    }

    if (!isBoardLogEntry(parsed)) {
      throw new SwarmError(
        'INVALID_REQUEST',
        `Corrupt board log ${filePath} at line ${index + 1}: unsupported record shape.`,
      );
    }

    entries.push({ message: parsed.message, ...(parsed.intent ? { intent: parsed.intent } : {}) });
    consumedBytes = nextRecordStart;
  }

  return {
    entries,
    warnings,
    truncateToBytes,
    missingTrailingNewline: truncateToBytes === null && raw.length > 0 && !raw.endsWith('\n'),
  };
}

export interface SwarmBoardLogTail {
  tailSeq: number;
  tailCreatedAt: string | null;
}

export interface LoadedBoardLog {
  board: SwarmBoardMessage[];
  intents: SwarmIntentRecord[];
  tail: SwarmBoardLogTail;
}

/**
 * Only a writer may heal the two crash artefacts in the append-only board log:
 * a torn trailing record (truncated away) and a missing record separator (restored). A torn
 * record is reported as an open warning; complete records are never dropped.
 */
export async function loadBoardLogFile(
  boardLogPath: string,
  archivedThroughSeq: number,
  repair: boolean,
  onWarning: (message: string) => void,
): Promise<LoadedBoardLog> {
  let raw: string;
  try {
    raw = await fs.readFile(boardLogPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { board: [], intents: [], tail: { tailSeq: 0, tailCreatedAt: null } };
    }
    throw error;
  }

  const parsed = parseBoardLog(raw, boardLogPath);
  for (const warning of parsed.warnings) onWarning(warning);
  if (repair && parsed.truncateToBytes !== null) {
    await fs.truncate(boardLogPath, parsed.truncateToBytes);
  } else if (repair && parsed.missingTrailingNewline) {
    await fs.appendFile(boardLogPath, '\n', 'utf8');
  }

  const seen = new Set<number>();
  const board: SwarmBoardMessage[] = [];
  const intents: SwarmIntentRecord[] = [];
  let tailSeq = 0;
  let tailCreatedAt: string | null = null;
  for (const entry of parsed.entries) {
    const { seq } = entry.message;
    if (seq > tailSeq) {
      tailSeq = seq;
      tailCreatedAt = entry.message.createdAt;
    }
    if (seq <= archivedThroughSeq || seen.has(seq)) continue;
    seen.add(seq);
    board.push(entry.message);
    if (entry.intent) intents.push(entry.intent);
  }
  board.sort((a, b) => a.seq - b.seq);
  return { board, intents, tail: { tailSeq, tailCreatedAt } };
}

function archiveStatKey(stat: fsSync.Stats): string {
  return `${stat.mtimeMs}:${stat.size}:${stat.ctimeMs}`;
}

export interface ArchiveLogCache {
  key: string;
  messages: SwarmBoardMessage[];
}

/** Reads the archive JSONL, reusing the caller-owned cache while the file's stat key is unchanged. */
export function readArchiveLog(
  archivePath: string,
  cache: ArchiveLogCache | null,
  onWarning: (message: string) => void,
): ArchiveLogCache | null {
  let stat: fsSync.Stats;
  try {
    stat = fsSync.statSync(archivePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }

  const key = archiveStatKey(stat);
  if (cache && cache.key === key) {
    return cache;
  }

  const parsed = parseBoardLog(fsSync.readFileSync(archivePath, 'utf8'), archivePath);
  for (const warning of parsed.warnings) onWarning(warning);
  // Retrying a rotation after a crash can repeat a prefix of the last chunk.
  // Normalize once so both range reads and parent lookups use the first copy.
  const messages = parsed.entries.map((entry) => entry.message);
  const previousSeq = (list: SwarmBoardMessage[], i: number): number => list[i - 1]?.seq ?? -Infinity;
  if (messages.some((m, i) => m.seq <= previousSeq(messages, i))) {
    messages.sort((a, b) => a.seq - b.seq);
    return { key, messages: messages.filter((m, i) => m.seq !== previousSeq(messages, i)) };
  }
  return { key, messages };
}
