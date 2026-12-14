import type {
  SwarmBoardMessage,
  SwarmBreaker,
  SwarmJoinGroup,
  SwarmLoopEdge,
  SwarmMemberRecord,
  SwarmPlannedWake,
  SwarmRecord,
  SwarmSkippedWake,
} from './contracts.js';

/**
 * Idempotency record. It never stores a body: the message is re-read from the board by `seq`
 * and only the body-free routing digest is kept so a replay returns the original result.
 */
export interface SwarmIntentRecord {
  key: string;
  requestHash: string;
  kind: 'post' | 'spawn' | 'propose';
  seq: number;
  breakerSeqs: number[];
  plannedWakes: SwarmPlannedWake[];
  skipped: SwarmSkippedWake[];
  breakers: SwarmBreaker[];
  warnings: string[];
  member?: SwarmMemberRecord;
}

export interface SwarmBoardLogEntry {
  message: SwarmBoardMessage;
  intent?: SwarmIntentRecord;
}

export interface SwarmStateFileV3 {
  version: 3;
  swarm: SwarmRecord;
  members: SwarmMemberRecord[];
  edges: SwarmLoopEdge[];
  joinGroups?: SwarmJoinGroup[];
  archivedThroughSeq: number;
}

export interface SwarmStoreOptions {
  filePath: string;
  now?: () => Date;
  /** Overrides `SWARM_BOARD_MAX_LIVE_MESSAGES` (used by tests to exercise archiving). */
  maxLiveBoardMessages?: number;
  /** Overrides `SWARM_BOARD_ARCHIVE_CHUNK`. */
  boardArchiveChunk?: number;
}
