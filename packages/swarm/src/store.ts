import { createHash, randomUUID } from 'node:crypto';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  SWARM_BOARD_ARCHIVE_CHUNK,
  SWARM_BOARD_LOG_VERSION,
  SWARM_BOARD_MAX_LIVE_MESSAGES,
  SWARM_BUDGET_REFILL_DEFAULT,
  SWARM_COORDINATOR_NAME,
  SWARM_DEFAULT_MAX_ACTIVE_WORKERS,
  SWARM_DELTA_KEEP_RECENT_POSTS,
  SWARM_DELTA_MAX_CHARS,
  SWARM_DELTA_MAX_POSTS,
  SWARM_MAX_MENTIONS,
  SWARM_STATE_FILE_VERSION,
  SwarmError,
  assertCharter,
  assertJoinGroupId,
  assertMemberName,
  assertPostBody,
  computeEpochWakeLimit,
  permissionRank,
  summarizeBriefScope,
  type SwarmBoardMessage,
  type SwarmBoardQuery,
  type SwarmBoardStats,
  type SwarmBreaker,
  type SwarmBudget,
  type SwarmCreateInput,
  type SwarmJoinGroup,
  type SwarmLoopEdge,
  type SwarmLoopPolicy,
  type SwarmMemberRecord,
  type SwarmMemberState,
  type SwarmMemberStatus,
  type SwarmPermission,
  type SwarmPlannedWake,
  type SwarmPostInput,
  type SwarmPostResult,
  type SwarmRecord,
  type SwarmRosterEntry,
  type SwarmSkippedWake,
  type SwarmSnapshot,
  type SwarmSpawnInput,
  type SwarmSpawnResult,
  type SwarmStatus,
  type SwarmTurnEnvelope,
  type SwarmTurnSettleInput,
  type SwarmTurnSettleResult,
} from './contracts.js';
import { routePost, type SwarmRouteResult } from './router.js';

/**
 * Idempotency record. It never stores a body: the message is re-read from the board by `seq`
 * and only the body-free routing digest is kept so a replay returns the original result.
 */
interface SwarmIntentRecord {
  key: string;
  requestHash: string;
  kind: 'post' | 'spawn';
  seq: number;
  breakerSeqs: number[];
  plannedWakes: SwarmPlannedWake[];
  skipped: SwarmSkippedWake[];
  breakers: SwarmBreaker[];
  warnings: string[];
  member?: SwarmMemberRecord;
}

interface SwarmBoardLogEntry {
  message: SwarmBoardMessage;
  intent?: SwarmIntentRecord;
}

/** Legacy single-file format. Read by `open()` and migrated to version 2 on the spot. */
interface SwarmStateFileV1 {
  version: 1;
  swarm: SwarmRecord;
  members: SwarmMemberRecord[];
  board: SwarmBoardMessage[];
  edges: SwarmLoopEdge[];
  intents: Record<string, { requestHash: string; result: unknown }>;
}

interface SwarmStateFileV2 {
  version: 2;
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

const TRANSIENT_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_MAX_ATTEMPTS = 8;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hashRequest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function cloneMessage(message: SwarmBoardMessage): SwarmBoardMessage {
  return { ...message, mentions: message.mentions.slice() };
}

function cloneMember(member: SwarmMemberRecord): SwarmMemberRecord {
  return { ...member, recentWakeAt: member.recentWakeAt.slice() };
}

function normalizeLoopPolicy(policy: SwarmLoopPolicy | undefined): SwarmLoopPolicy | undefined {
  if (!policy || typeof policy !== 'object') return undefined;
  const out: SwarmLoopPolicy = {};
  const assign = (key: keyof SwarmLoopPolicy) => {
    const value = policy[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
      out[key] = Math.floor(value);
    }
  };
  assign('textOnlySoftWarnHops');
  assign('textOnlyHardPauseHops');
  assign('pairHardCap');
  assign('maxReviewRoundsPerPair');
  return Object.keys(out).length > 0 ? out : undefined;
}

function cloneSwarm(swarm: SwarmRecord): SwarmRecord {
  return {
    ...swarm,
    allowedAdapters: swarm.allowedAdapters.slice(),
    ...(swarm.loopPolicy ? { loopPolicy: { ...swarm.loopPolicy } } : {}),
  };
}

function cloneEdge(edge: SwarmLoopEdge): SwarmLoopEdge {
  return { ...edge };
}

function cloneJoinGroup(group: SwarmJoinGroup): SwarmJoinGroup {
  return {
    ...group,
    pendingMembers: group.pendingMembers.slice(),
    completedMembers: group.completedMembers.slice(),
  };
}

function cloneWake(wake: SwarmPlannedWake): SwarmPlannedWake {
  return { ...wake };
}

function cloneSkipped(skipped: SwarmSkippedWake): SwarmSkippedWake {
  return { ...skipped };
}

function cloneBreaker(breaker: SwarmBreaker): SwarmBreaker {
  return { ...breaker };
}

function serializeEntry(entry: SwarmBoardLogEntry): string {
  return `${JSON.stringify({
    v: SWARM_BOARD_LOG_VERSION,
    message: entry.message,
    ...(entry.intent ? { intent: entry.intent } : {}),
  })}\n`;
}

function isBoardLogEntry(value: unknown): value is { v: number; message: SwarmBoardMessage; intent?: SwarmIntentRecord } {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as { v?: unknown; message?: unknown };
  if (record.v !== SWARM_BOARD_LOG_VERSION) return false;
  if (typeof record.message !== 'object' || record.message === null) return false;
  const message = record.message as { seq?: unknown };
  return typeof message.seq === 'number' && Number.isFinite(message.seq);
}

interface BoardLogParseResult {
  entries: SwarmBoardLogEntry[];
  warnings: string[];
  /** Byte offset where the last complete record ends; a torn tail must be cut here before appending. */
  truncateToBytes: number | null;
  /** The last complete record was accepted but the file lost the newline that separates records. */
  missingTrailingNewline: boolean;
}

function parseBoardLog(raw: string, filePath: string): BoardLogParseResult {
  const lines = raw.split('\n');
  const entries: SwarmBoardLogEntry[] = [];
  const warnings: string[] = [];
  let consumedBytes = 0;
  let truncateToBytes: number | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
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

interface SwarmBoardLogTail {
  tailSeq: number;
  tailCreatedAt: string | null;
}

const STATE_SWARM_STATUSES: readonly SwarmStatus[] = ['active', 'paused', 'needs_attention', 'closed'];
const STATE_MEMBER_STATES: readonly SwarmMemberState[] = [
  'spawning',
  'queued',
  'working',
  'waiting',
  'stopped',
  'failed',
  'killed',
];

function corruptState(filePath: string, detail: string): SwarmError {
  return new SwarmError('INVALID_REQUEST', `Corrupt swarm state file ${filePath}: ${detail}.`);
}

function stateObject(value: unknown, label: string, filePath: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw corruptState(filePath, `${label} must be a JSON object`);
  }
  return value as Record<string, unknown>;
}

function stateSequence(value: unknown, label: string, filePath: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw corruptState(filePath, `${label} must be a non-negative integer`);
  }
  return value;
}

/**
 * The state file is a cache of member/edge/turn pointers plus the board head. A structurally
 * invalid one cannot be repaired without guessing, so it is rejected instead of reset to defaults.
 */
function assertStateFileV2(value: unknown, filePath: string): asserts value is SwarmStateFileV2 {
  const root = stateObject(value, 'state', filePath);
  const swarm = stateObject(root.swarm, 'swarm', filePath);
  if (!STATE_SWARM_STATUSES.includes(swarm.status as SwarmStatus)) {
    throw corruptState(filePath, `swarm.status must be one of ${STATE_SWARM_STATUSES.join(', ')}`);
  }
  stateSequence(swarm.boardHeadSeq, 'swarm.boardHeadSeq', filePath);
  stateSequence(swarm.epoch, 'swarm.epoch', filePath);
  stateSequence(swarm.epochWakeCount, 'swarm.epochWakeCount', filePath);
  stateSequence(swarm.epochWakeLimit, 'swarm.epochWakeLimit', filePath);
  if (!Array.isArray(swarm.allowedAdapters) || swarm.allowedAdapters.some((adapter) => typeof adapter !== 'string')) {
    throw corruptState(filePath, 'swarm.allowedAdapters must be an array of strings');
  }
  if (swarm.permissionCeiling !== 'read_only' && swarm.permissionCeiling !== 'workspace_full') {
    throw corruptState(filePath, 'swarm.permissionCeiling must be read_only or workspace_full');
  }
  if (typeof swarm.updatedAt !== 'string') {
    throw corruptState(filePath, 'swarm.updatedAt must be a string');
  }

  if (!Array.isArray(root.members)) {
    throw corruptState(filePath, 'members must be an array');
  }
  const memberNames = new Set<string>();
  root.members.forEach((rawMember, index) => {
    const member = stateObject(rawMember, `members[${index}]`, filePath);
    if (typeof member.name !== 'string' || member.name.length === 0) {
      throw corruptState(filePath, `members[${index}].name must be a non-empty string`);
    }
    if (memberNames.has(member.name)) {
      throw corruptState(filePath, `duplicate member "${member.name}"`);
    }
    memberNames.add(member.name);
    if (member.role !== 'coordinator' && member.role !== 'worker') {
      throw corruptState(filePath, `members[${index}].role must be coordinator or worker`);
    }
    if (member.depth !== 0 && member.depth !== 1 && member.depth !== 2) {
      throw corruptState(filePath, `members[${index}].depth must be 0, 1 or 2`);
    }
    if (member.permission !== 'read_only' && member.permission !== 'workspace_full') {
      throw corruptState(filePath, `members[${index}].permission must be read_only or workspace_full`);
    }
    if (!STATE_MEMBER_STATES.includes(member.state as SwarmMemberState)) {
      throw corruptState(filePath, `members[${index}].state is not a known member state`);
    }
    stateSequence(member.deliveredSeq, `members[${index}].deliveredSeq`, filePath);
    stateSequence(member.ackedSeq, `members[${index}].ackedSeq`, filePath);
    stateSequence(member.pendingWakeSeq, `members[${index}].pendingWakeSeq`, filePath);
    stateSequence(member.wakeCountedSeq, `members[${index}].wakeCountedSeq`, filePath);
    if (
      !Array.isArray(member.recentWakeAt) ||
      member.recentWakeAt.some((at) => typeof at !== 'number' || !Number.isFinite(at))
    ) {
      throw corruptState(filePath, `members[${index}].recentWakeAt must be an array of finite numbers`);
    }
  });
  if (!memberNames.has(SWARM_COORDINATOR_NAME)) {
    throw corruptState(filePath, `members must contain the "${SWARM_COORDINATOR_NAME}" coordinator`);
  }

  if (!Array.isArray(root.edges)) {
    throw corruptState(filePath, 'edges must be an array');
  }
  if (root.joinGroups !== undefined && !Array.isArray(root.joinGroups)) {
    throw corruptState(filePath, 'joinGroups must be an array when present');
  }
  if (root.archivedThroughSeq !== undefined) {
    stateSequence(root.archivedThroughSeq, 'archivedThroughSeq', filePath);
  }
}

export class SwarmStore {
  private readonly filePath: string;
  private readonly boardLogPath: string;
  private readonly archivePath: string;
  private readonly now: () => Date;
  private readonly maxLiveBoardMessages: number;
  private readonly boardArchiveChunk: number;

  private swarm!: SwarmRecord;
  private members: SwarmMemberRecord[] = [];
  private readonly membersByName = new Map<string, SwarmMemberRecord>();
  private edges: SwarmLoopEdge[] = [];
  private joinGroups: SwarmJoinGroup[] = [];
  private board: SwarmBoardMessage[] = [];
  private readonly intents = new Map<string, SwarmIntentRecord>();
  private archivedThroughSeq = 0;
  private openWarnings: string[] = [];

  /** Board records that are in memory but not yet durable in the board log. */
  private readonly pendingEntries: SwarmBoardLogEntry[] = [];
  private stateDirty = false;
  private dirEnsured = false;
  private writeQueue: Promise<unknown> = Promise.resolve();
  private archiveCache: { key: string; entries: SwarmBoardLogEntry[] } | null = null;

  private constructor(filePath: string, now: () => Date, options: SwarmStoreOptions) {
    this.filePath = filePath;
    this.boardLogPath = `${filePath}.board.jsonl`;
    this.archivePath = `${filePath}.board.archive.jsonl`;
    this.now = now;
    this.maxLiveBoardMessages = Math.max(
      1,
      Math.floor(options.maxLiveBoardMessages ?? SWARM_BOARD_MAX_LIVE_MESSAGES),
    );
    this.boardArchiveChunk = Math.max(
      1,
      Math.floor(options.boardArchiveChunk ?? SWARM_BOARD_ARCHIVE_CHUNK),
    );
  }

  static async create(options: SwarmStoreOptions, input: SwarmCreateInput): Promise<SwarmStore> {
    const now = options.now ?? (() => new Date());
    const iso = now().toISOString();
    const permissionCeiling: SwarmPermission = input.permissionCeiling ?? 'workspace_full';
    const allowedAdapters = Array.from(
      new Set([input.coordinatorAdapterId, ...(input.allowedAdapters ?? [])]),
    );
    const loopPolicy = normalizeLoopPolicy(input.loopPolicy);
    const charter = assertCharter(input.charter);
    const swarm: SwarmRecord = {
      id: input.id ?? `swarm_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      projectId: input.projectId,
      hostSessionId: input.hostSessionId,
      title: input.title ?? null,
      goal: input.goal ?? null,
      ...(charter !== null ? { charter } : {}),
      status: 'active',
      attentionReason: null,
      permissionCeiling,
      allowedAdapters,
      ...(loopPolicy ? { loopPolicy } : {}),
      epoch: 1,
      epochWakeCount: 0,
      epochWakeLimit: computeEpochWakeLimit(0),
      maxActiveWorkers: input.maxActiveWorkers ?? SWARM_DEFAULT_MAX_ACTIVE_WORKERS,
      boardHeadSeq: 0,
      createdAt: iso,
      updatedAt: iso,
    };
    const coordinator: SwarmMemberRecord = {
      name: SWARM_COORDINATOR_NAME,
      memberId: `sm_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      role: 'coordinator',
      depth: 0,
      spawnedBy: null,
      adapterId: input.coordinatorAdapterId,
      model: input.coordinatorModel ?? null,
      reasoningEffort: input.coordinatorReasoningEffort ?? null,
      permission: permissionCeiling,
      workspaceMode: 'inherit',
      sessionId: input.hostSessionId,
      worktreePath: null,
      branch: null,
      state: 'waiting',
      deliveredSeq: 0,
      ackedSeq: 0,
      pendingWakeSeq: 0,
      wakeCountedSeq: 0,
      recentWakeAt: [],
      lastTurnHadExternalEvidence: true,
      sessionTurnCount: 0,
      scopeSummary: null,
      lastError: null,
      createdAt: iso,
      updatedAt: iso,
    };

    const store = new SwarmStore(options.filePath, now, options);
    store.swarm = swarm;
    store.setMembers([coordinator]);
    store.edges = [];
    store.joinGroups = [];
    store.board = [];
    store.archivedThroughSeq = 0;
    store.stateDirty = true;
    await store.ensureDir();
    await fs.appendFile(store.boardLogPath, '', 'utf8');
    await store.persist();
    return store;
  }

  static async open(options: SwarmStoreOptions): Promise<SwarmStore> {
    const raw = await fs.readFile(options.filePath, 'utf8');
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new SwarmError('INVALID_REQUEST', `Swarm state file is not valid JSON: ${options.filePath}`);
    }
    const version = (parsed as { version?: unknown }).version;
    if (version === 1) {
      return SwarmStore.migrateFromV1(options, parsed as SwarmStateFileV1);
    }
    if (version !== SWARM_STATE_FILE_VERSION) {
      throw new SwarmError('INVALID_REQUEST', `Unsupported swarm file version: ${String(version)}`);
    }

    assertStateFileV2(parsed, options.filePath);
    const state = parsed;
    const store = new SwarmStore(options.filePath, options.now ?? (() => new Date()), options);
    store.swarm = state.swarm;
    store.setMembers(state.members ?? []);
    store.edges = state.edges ?? [];
    store.joinGroups = (state.joinGroups ?? []).map(cloneJoinGroup);
    store.archivedThroughSeq = Number.isFinite(state.archivedThroughSeq)
      ? Math.max(0, Math.floor(state.archivedThroughSeq))
      : 0;
    const boardLogTail = await store.loadBoardLog();
    store.reconcileWithBoardLog(boardLogTail);
    return store;
  }

  private static async migrateFromV1(
    options: SwarmStoreOptions,
    legacy: SwarmStateFileV1,
  ): Promise<SwarmStore> {
    const store = new SwarmStore(options.filePath, options.now ?? (() => new Date()), options);
    store.swarm = legacy.swarm;
    store.setMembers(legacy.members ?? []);
    store.edges = legacy.edges ?? [];
    store.joinGroups = [];
    store.board = (legacy.board ?? []).slice().sort((a, b) => a.seq - b.seq);
    store.archivedThroughSeq = 0;

    const intentsBySeq = new Map<number, SwarmIntentRecord>();
    for (const [key, legacyIntent] of Object.entries(legacy.intents ?? {})) {
      const record = migrateIntent(key, legacyIntent);
      if (record) {
        intentsBySeq.set(record.seq, record);
        store.intents.set(key, record);
      } else {
        store.openWarnings.push(
          `Dropped idempotency key "${key}": the legacy record has no recoverable board sequence.`,
        );
      }
    }

    const entries: SwarmBoardLogEntry[] = store.board.map((message) => {
      const intent = intentsBySeq.get(message.seq);
      return intent ? { message, intent } : { message };
    });

    await store.ensureDir();
    await store.writeBoardLogAtomically(entries);
    const tail = entries[entries.length - 1];
    store.reconcileWithBoardLog({
      tailSeq: tail ? tail.message.seq : 0,
      tailCreatedAt: tail ? tail.message.createdAt : null,
    });
    store.stateDirty = true;
    await store.persist();
    return store;
  }

  snapshot(): SwarmSnapshot {
    return {
      swarm: cloneSwarm(this.swarm),
      members: this.members.map(cloneMember),
      edges: this.edges.map(cloneEdge),
      budget: this.readBudget(),
      joinGroups: this.joinGroups.map(cloneJoinGroup),
    };
  }

  /** Narrow read: active Fork-Join barriers, cloned. */
  readJoinGroups(): SwarmJoinGroup[] {
    return this.joinGroups.map(cloneJoinGroup);
  }

  /** Narrow read: budget only, no member or board copy. */
  readBudget(): SwarmBudget {
    const { epochWakeCount, epochWakeLimit } = this.swarm;
    return {
      used: epochWakeCount,
      limit: epochWakeLimit,
      remaining: Math.max(0, epochWakeLimit - epochWakeCount),
    };
  }

  /** Narrow read: swarm record only. */
  readSwarmRecord(): SwarmRecord {
    return cloneSwarm(this.swarm);
  }

  /** Narrow read: roster projection, cheaper than `snapshot().members`. */
  readRoster(): SwarmRosterEntry[] {
    return this.members.map((member) => ({
      name: member.name,
      memberId: member.memberId,
      role: member.role,
      depth: member.depth,
      spawnedBy: member.spawnedBy,
      adapterId: member.adapterId,
      model: member.model,
      reasoningEffort: member.reasoningEffort,
      permission: member.permission,
      workspaceMode: member.workspaceMode,
      sessionId: member.sessionId,
      worktreePath: member.worktreePath,
      branch: member.branch,
      state: member.state,
      deliveredSeq: member.deliveredSeq,
      ackedSeq: member.ackedSeq,
      pendingWakeSeq: member.pendingWakeSeq,
      sessionTurnCount: member.sessionTurnCount ?? 0,
      scopeSummary: member.scopeSummary ?? null,
      lastError: member.lastError,
      updatedAt: member.updatedAt,
    }));
  }

  /** Narrow read: one member, cloned. */
  readMember(name: string): SwarmMemberRecord {
    return cloneMember(this.getMember(name));
  }

  /** Narrow read: turn-relevant fields of one member. */
  readMemberState(name: string): SwarmMemberStatus {
    const member = this.getMember(name);
    return {
      name: member.name,
      state: member.state,
      deliveredSeq: member.deliveredSeq,
      ackedSeq: member.ackedSeq,
      pendingWakeSeq: member.pendingWakeSeq,
      lastError: member.lastError,
      updatedAt: member.updatedAt,
    };
  }

  /** Narrow read: board counters, including how much has been archived. */
  readBoardStats(): SwarmBoardStats {
    return {
      headSeq: this.swarm.boardHeadSeq,
      liveCount: this.board.length,
      archivedThroughSeq: this.archivedThroughSeq,
    };
  }

  /** Narrow read: a single board message by sequence, or null when it never existed. */
  readMessage(seq: number): SwarmBoardMessage | null {
    const found = this.collectRange(seq, seq)[0];
    return found ? cloneMessage(found) : null;
  }

  /**
   * Non-fatal problems found while loading the board/archive logs or healing a torn tail (e.g. a
   * dropped torn record). Archive warnings surface when that log is first read or appended to.
   */
  readOpenWarnings(): string[] {
    return this.openWarnings.slice();
  }

  private setMembers(members: SwarmMemberRecord[]): void {
    this.members = members;
    this.membersByName.clear();
    for (const member of members) {
      this.membersByName.set(member.name, member);
    }
  }

  private findBoardIndexAtOrAfter(seq: number): number {
    let lo = 0;
    let hi = this.board.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.board[mid].seq < seq) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  }

  getMember(name: string): SwarmMemberRecord {
    const member = this.membersByName.get(name);
    if (!member) {
      throw new SwarmError('NOT_FOUND', `Unknown member "${name}".`);
    }
    return member;
  }

  listMembers(): SwarmMemberRecord[] {
    return this.members.map(cloneMember);
  }

  readBoard(query: SwarmBoardQuery = {}): SwarmBoardMessage[] {
    const limit = Math.min(200, Math.max(1, query.limit ?? 50));
    const fromSeq = query.fromSeq ?? 1;
    const toSeq = query.toSeq ?? this.swarm.boardHeadSeq;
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

  async post(input: SwarmPostInput): Promise<SwarmPostResult> {
    this.requireActive();
    const caller = input.caller;
    const senderMember = caller ? this.getMember(caller) : null;
    if (senderMember?.state === 'killed') {
      throw new SwarmError('STATE_CONFLICT', `Member "${caller}" is killed and cannot post.`);
    }

    const body = assertPostBody(input.body);
    const joinGroup = input.joinGroup !== undefined ? assertJoinGroupId(input.joinGroup) : undefined;
    if (joinGroup && caller === null) {
      throw new SwarmError('INVALID_REQUEST', 'Only swarm members may attach a join_group to a post.');
    }
    const mentions = Array.from(new Set(input.mentions ?? []));
    if (mentions.length > SWARM_MAX_MENTIONS) {
      throw new SwarmError(
        'INVALID_REQUEST',
        `A post may mention at most ${SWARM_MAX_MENTIONS} members (got ${mentions.length}).`,
      );
    }

    const intentKey = input.idempotencyKey ? `${caller ?? 'host'}:${input.idempotencyKey}` : null;
    const requestHash = intentKey
      ? hashRequest({
          caller,
          kind: input.kind,
          body,
          mentions,
          priority: input.priority ?? 'normal',
          replyToSeq: input.replyToSeq ?? null,
          ...(joinGroup !== undefined ? { joinGroup } : {}),
        })
      : '';
    if (intentKey) {
      const existing = this.intents.get(intentKey);
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new SwarmError(
            'CONFLICT',
            `Idempotency key "${input.idempotencyKey}" was already used with a different payload.`,
          );
        }
        const replayed = this.replayPost(existing);
        await this.persist();
        return replayed;
      }
    }

    // Route the draft before committing it: routePost validates mentions and scopes before it
    // mutates anything, so a rejected post consumes no sequence, no board row and no intent key.
    const message = this.createMessage({
      sender: caller,
      senderDepth: senderMember?.depth ?? null,
      kind: input.kind,
      priority: input.priority ?? 'normal',
      mentions,
      replyToSeq: input.replyToSeq ?? null,
      body,
    });
    const routed = this.route(message, caller === null);
    const entry = this.appendMessage(message);
    if (joinGroup && caller !== null && routed.planned.length > 0) {
      this.registerJoinMembers(
        caller,
        joinGroup,
        routed.planned.map((wake) => wake.memberName),
      );
    }
    const result: SwarmPostResult = {
      message: cloneMessage(message),
      plannedWakes: routed.planned.map(cloneWake),
      skipped: routed.skipped.map(cloneSkipped),
      breakers: routed.breakers.map(cloneBreaker),
      warnings: routed.warnings.slice(),
      breakerMessages: [],
    };

    const systemMessages: Array<{ body: string }> = [];
    if (routed.budgetExhausted) {
      this.swarm.status = 'needs_attention';
      this.swarm.attentionReason = 'EPOCH_WAKE_BUDGET_EXHAUSTED';
      this.stateDirty = true;
      systemMessages.push({
        body: `Epoch wake budget exhausted (${this.swarm.epochWakeCount}/${this.swarm.epochWakeLimit}). Further autonomous wakes are paused until the budget is refilled.`,
      });
    }
    for (const breaker of routed.breakers) {
      systemMessages.push({
        body: `Circuit breaker on pair ${breaker.pairKey}: ${breaker.reason}. The edge is paused; summarize and decide the next step.`,
      });
    }
    const breakerSeqs: number[] = [];
    for (const sys of systemMessages) {
      const sysMessage = this.createMessage({
        sender: null,
        senderDepth: null,
        kind: 'blocker',
        priority: 'urgent',
        mentions: [SWARM_COORDINATOR_NAME],
        replyToSeq: message.seq,
        body: sys.body,
      });
      const sysRouted = this.route(sysMessage, true);
      const sysEntry = this.appendMessage(sysMessage);
      result.breakerMessages.push(cloneMessage(sysEntry.message));
      breakerSeqs.push(sysEntry.message.seq);
      result.plannedWakes.push(
        ...sysRouted.planned.map((w) => ({ ...w, reason: 'breaker' as const, delayMs: 0 })),
      );
      result.skipped.push(...sysRouted.skipped.map(cloneSkipped));
    }

    if (intentKey) {
      const record: SwarmIntentRecord = {
        key: intentKey,
        requestHash,
        kind: 'post',
        seq: message.seq,
        breakerSeqs,
        plannedWakes: result.plannedWakes.map(cloneWake),
        skipped: result.skipped.map(cloneSkipped),
        breakers: result.breakers.map(cloneBreaker),
        warnings: result.warnings.slice(),
      };
      entry.intent = record;
      this.intents.set(intentKey, record);
    }

    await this.persist();
    return result;
  }

  async spawnMember(input: SwarmSpawnInput): Promise<SwarmSpawnResult> {
    this.requireActive();
    const parent = this.getMember(input.caller);
    if (parent.state === 'killed') {
      throw new SwarmError('STATE_CONFLICT', `Member "${parent.name}" is killed and cannot spawn.`);
    }
    if (parent.depth >= 2) {
      throw new SwarmError('DEPTH_LIMIT', 'Members at depth 2 cannot spawn further members.');
    }
    assertMemberName(input.name);
    if (this.membersByName.has(input.name)) {
      throw new SwarmError('CONFLICT', `Member "${input.name}" already exists.`);
    }
    if (!this.swarm.allowedAdapters.includes(input.adapterId)) {
      throw new SwarmError(
        'SCOPE_DENIED',
        `Adapter "${input.adapterId}" is not in this swarm's allowed adapters: ${this.swarm.allowedAdapters.join(', ')}.`,
      );
    }
    if (
      permissionRank(input.permission) > permissionRank(parent.permission) ||
      permissionRank(input.permission) > permissionRank(this.swarm.permissionCeiling)
    ) {
      throw new SwarmError(
        'SCOPE_DENIED',
        `Child permission "${input.permission}" exceeds the parent or swarm ceiling.`,
      );
    }
    const workspaceMode = input.workspaceMode ?? 'inherit';
    if (workspaceMode === 'worktree' && input.permission === 'read_only') {
      throw new SwarmError('INVALID_REQUEST', 'read_only members cannot use an isolated worktree.');
    }
    const body = assertPostBody(input.brief);
    const joinGroup = input.joinGroup !== undefined ? assertJoinGroupId(input.joinGroup) : undefined;

    const intentKey = input.idempotencyKey ? `${input.caller}:${input.idempotencyKey}` : null;
    const requestHash = intentKey
      ? hashRequest({
          caller: input.caller,
          name: input.name,
          brief: body,
          adapterId: input.adapterId,
          model: input.model ?? null,
          reasoningEffort: input.reasoningEffort ?? null,
          permission: input.permission,
          workspaceMode,
          ...(joinGroup !== undefined ? { joinGroup } : {}),
        })
      : '';
    if (intentKey) {
      const existing = this.intents.get(intentKey);
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new SwarmError(
            'CONFLICT',
            `Idempotency key "${input.idempotencyKey}" was already used with a different payload.`,
          );
        }
        const replayed = this.replaySpawn(existing);
        await this.persist();
        return replayed;
      }
    }

    const iso = this.now().toISOString();
    const headSeq = this.swarm.boardHeadSeq;
    const member: SwarmMemberRecord = {
      name: input.name,
      memberId: `sm_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      role: 'worker',
      depth: (parent.depth + 1) as 1 | 2,
      spawnedBy: parent.name,
      adapterId: input.adapterId,
      model: input.model ?? null,
      reasoningEffort: input.reasoningEffort ?? null,
      permission: input.permission,
      workspaceMode,
      sessionId: null,
      worktreePath: null,
      branch: null,
      state: 'spawning',
      deliveredSeq: headSeq,
      ackedSeq: headSeq,
      pendingWakeSeq: headSeq,
      wakeCountedSeq: headSeq,
      recentWakeAt: [],
      lastTurnHadExternalEvidence: true,
      sessionTurnCount: 0,
      scopeSummary: summarizeBriefScope(body) || null,
      lastError: null,
      createdAt: iso,
      updatedAt: iso,
    };
    this.members.push(member);
    this.membersByName.set(member.name, member);
    this.stateDirty = true;

    const briefMessage = this.createMessage({
      sender: parent.name,
      senderDepth: parent.depth,
      kind: 'brief',
      priority: 'normal',
      mentions: [member.name],
      replyToSeq: null,
      body,
    });
    const briefEntry = this.appendMessage(briefMessage);
    const routed = this.route(briefEntry.message, false);
    if (joinGroup && routed.planned.length > 0) {
      this.registerJoinMembers(parent.name, joinGroup, [member.name]);
    }

    const activeWorkers = this.members.filter(
      (m) => m.role === 'worker' && m.state !== 'killed',
    ).length;
    this.swarm.epochWakeLimit = Math.max(
      this.swarm.epochWakeLimit,
      computeEpochWakeLimit(activeWorkers),
    );
    this.stateDirty = true;

    const result: SwarmSpawnResult = {
      member: cloneMember(member),
      briefMessage: cloneMessage(briefEntry.message),
      plannedWakes: routed.planned.map(cloneWake),
      skipped: routed.skipped.map(cloneSkipped),
    };

    if (intentKey) {
      const record: SwarmIntentRecord = {
        key: intentKey,
        requestHash,
        kind: 'spawn',
        seq: briefEntry.message.seq,
        breakerSeqs: [],
        plannedWakes: result.plannedWakes.map(cloneWake),
        skipped: result.skipped.map(cloneSkipped),
        breakers: [],
        warnings: [],
        member: cloneMember(member),
      };
      briefEntry.intent = record;
      this.intents.set(intentKey, record);
    }

    await this.persist();
    return result;
  }

  async beginTurn(name: string): Promise<SwarmTurnEnvelope | null> {
    this.requireActive();
    const member = this.getMember(name);
    if (member.state === 'killed') {
      throw new SwarmError('STATE_CONFLICT', `Member "${name}" is killed.`);
    }
    if (member.state === 'working') {
      return null;
    }
    if (member.pendingWakeSeq <= member.deliveredSeq) {
      return null;
    }

    const fromSeq = member.deliveredSeq;
    const toSeq = this.swarm.boardHeadSeq;
    const unread = this.collectRange(fromSeq + 1, toSeq);
    const { kept, folded } = foldDelta(unread, member, (seq) => this.findMessageSender(seq));

    member.state = 'working';
    member.deliveredSeq = toSeq;
    member.updatedAt = this.now().toISOString();
    this.stateDirty = true;
    await this.persist();

    return {
      memberName: name,
      fromSeq,
      toSeq,
      messages: kept.map(cloneMessage),
      foldedCount: folded.length,
      foldedSeqRange: folded.length > 0 ? [folded[0].seq, folded[folded.length - 1].seq] : null,
    };
  }

  async endTurn(name: string, input: SwarmTurnSettleInput): Promise<SwarmTurnSettleResult> {
    const member = this.getMember(name);
    if (member.state === 'killed') {
      throw new SwarmError('STATE_CONFLICT', `Member "${name}" is killed.`);
    }

    if (input.outcome !== 'failed') {
      this.releaseCompletedOwnedJoinGroups(member);
    }

    if (input.outcome === 'failed') {
      member.state = 'failed';
      member.lastError = input.error ?? 'turn failed';
    } else {
      member.lastError = null;
      if (input.outcome === 'succeeded') {
        member.ackedSeq = member.deliveredSeq;
        member.lastTurnHadExternalEvidence = input.hadExternalEvidence ?? true;
        member.sessionTurnCount = (member.sessionTurnCount ?? 0) + 1;
      }
      member.state = member.pendingWakeSeq > member.deliveredSeq ? 'queued' : 'waiting';
    }

    let releasedWakes: SwarmPlannedWake[] = [];
    const settledInParents =
      member.state === 'failed' ||
      (member.state === 'waiting' &&
        !this.hasActiveDescendants(name) &&
        !this.joinGroups.some((group) => group.owner === name));
    if (settledInParents) {
      releasedWakes = this.settleMemberInParentJoinGroups(name);
    }

    member.updatedAt = this.now().toISOString();
    this.stateDirty = true;
    await this.persist();

    return { member: cloneMember(member), requeue: member.state === 'queued', releasedWakes };
  }

  /**
   * Settles a member out of any parent Fork-Join barriers (for example when spawn fails
   * before the member ever runs a turn) and returns any owner wakes released as a result.
   */
  async settleMemberJoinGroups(name: string): Promise<SwarmPlannedWake[]> {
    const releasedWakes = this.settleMemberInParentJoinGroups(name);
    if (this.stateDirty) await this.persist();
    return releasedWakes;
  }

  async setMemberSession(
    name: string,
    session: { sessionId?: string | null; worktreePath?: string | null; branch?: string | null },
  ): Promise<SwarmMemberRecord> {
    const member = this.getMember(name);
    if (session.sessionId !== undefined) {
      if (session.sessionId !== member.sessionId) {
        member.sessionTurnCount = 0;
      }
      member.sessionId = session.sessionId;
    }
    if (session.worktreePath !== undefined) member.worktreePath = session.worktreePath;
    if (session.branch !== undefined) member.branch = session.branch;
    member.updatedAt = this.now().toISOString();
    this.stateDirty = true;
    await this.persist();
    return cloneMember(member);
  }

  async setMemberState(
    name: string,
    state: SwarmMemberState,
    error?: string | null,
  ): Promise<SwarmMemberRecord> {
    const member = this.getMember(name);
    member.state = state;
    if (error !== undefined) member.lastError = error;
    member.updatedAt = this.now().toISOString();
    this.stateDirty = true;
    await this.persist();
    return cloneMember(member);
  }

  async killMember(
    name: string,
  ): Promise<{
    member: SwarmMemberRecord;
    killed: SwarmMemberRecord[];
    releasedWakes: SwarmPlannedWake[];
  }> {
    const member = this.getMember(name);
    const killed: SwarmMemberRecord[] = [];
    const queue = [member];
    const iso = this.now().toISOString();
    while (queue.length > 0) {
      const current = queue.shift() as SwarmMemberRecord;
      if (current.state === 'killed') continue;
      current.state = 'killed';
      current.updatedAt = iso;
      killed.push(cloneMember(current));
      for (const child of this.members) {
        if (child.spawnedBy === current.name) queue.push(child);
      }
    }
    const killedNames = new Set(killed.map((entry) => entry.name));
    for (let i = this.joinGroups.length - 1; i >= 0; i -= 1) {
      if (killedNames.has(this.joinGroups[i].owner)) {
        this.joinGroups.splice(i, 1);
      }
    }
    const releasedWakes: SwarmPlannedWake[] = [];
    for (const killedMember of killed) {
      releasedWakes.push(...this.settleMemberInParentJoinGroups(killedMember.name));
    }
    this.stateDirty = true;
    await this.persist();
    return { member: cloneMember(member), killed, releasedWakes };
  }

  async refillBudget(extra: number = SWARM_BUDGET_REFILL_DEFAULT): Promise<SwarmSnapshot> {
    if (!Number.isFinite(extra) || extra <= 0) {
      throw new SwarmError('INVALID_REQUEST', 'Budget refill must be a positive number.');
    }
    this.swarm.epochWakeLimit += Math.floor(extra);
    if (
      this.swarm.status === 'needs_attention' &&
      this.swarm.attentionReason === 'EPOCH_WAKE_BUDGET_EXHAUSTED'
    ) {
      this.swarm.status = 'active';
      this.swarm.attentionReason = null;
    }
    this.swarm.updatedAt = this.now().toISOString();
    this.stateDirty = true;
    await this.persist();
    return this.snapshot();
  }

  async setStatus(status: SwarmStatus, attentionReason: string | null = null): Promise<SwarmSnapshot> {
    this.swarm.status = status;
    this.swarm.attentionReason = attentionReason;
    this.swarm.updatedAt = this.now().toISOString();
    this.stateDirty = true;
    await this.persist();
    return this.snapshot();
  }

  async close(): Promise<SwarmSnapshot> {
    return this.setStatus('closed');
  }

  private requireActive(): void {
    const { status, attentionReason } = this.swarm;
    if (status !== 'active') {
      throw new SwarmError(
        'STATE_CONFLICT',
        `Swarm is ${status}${attentionReason ? ` (${attentionReason})` : ''}; no new work is accepted.`,
      );
    }
  }

  private createMessage(input: {
    sender: string | null;
    senderDepth: number | null;
    kind: SwarmBoardMessage['kind'];
    priority: SwarmBoardMessage['priority'];
    mentions: string[];
    replyToSeq: number | null;
    body: string;
  }): SwarmBoardMessage {
    const seq = this.swarm.boardHeadSeq + 1;
    return {
      seq,
      id: `msg_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      epoch: this.swarm.epoch,
      sender: input.sender,
      senderDepth: input.senderDepth,
      kind: input.kind,
      priority: input.priority,
      mentions: input.mentions,
      replyToSeq: input.replyToSeq,
      body: input.body,
      createdAt: this.now().toISOString(),
    };
  }

  private appendMessage(message: SwarmBoardMessage): SwarmBoardLogEntry {
    if (message.seq !== this.swarm.boardHeadSeq + 1) {
      throw new SwarmError(
        'STATE_CONFLICT',
        `Board sequence #${message.seq} does not follow the current head #${this.swarm.boardHeadSeq}.`,
      );
    }
    const entry: SwarmBoardLogEntry = { message };
    this.board.push(message);
    this.pendingEntries.push(entry);
    // boardHeadSeq and updatedAt are re-derived from the board log on open, so a pure board
    // append does not force a state file rewrite.
    this.swarm.boardHeadSeq = message.seq;
    this.swarm.updatedAt = message.createdAt;
    return entry;
  }

  private route(message: SwarmBoardMessage, userOrigin: boolean): SwarmRouteResult {
    const routed = routePost({
      swarm: this.swarm,
      members: this.members,
      edges: this.edges,
      joinGroups: this.joinGroups,
      message,
      now: this.now().getTime(),
      userOrigin,
    });
    if (routed.mutated) this.stateDirty = true;
    return routed;
  }

  private registerJoinMembers(owner: string, groupId: string, memberNames: string[]): void {
    const targets = Array.from(new Set(memberNames)).filter((name) => name !== owner);
    if (targets.length === 0) return;
    const iso = this.now().toISOString();
    let group = this.joinGroups.find((entry) => entry.owner === owner && entry.id === groupId);
    if (!group) {
      group = {
        id: groupId,
        owner,
        pendingMembers: [],
        completedMembers: [],
        heldWakeSeq: 0,
        createdAt: iso,
        updatedAt: iso,
      };
      this.joinGroups.push(group);
    }
    for (const name of targets) {
      group.completedMembers = group.completedMembers.filter((done) => done !== name);
      if (!group.pendingMembers.includes(name)) {
        group.pendingMembers.push(name);
      }
    }
    group.updatedAt = iso;
    this.stateDirty = true;
  }

  private hasActiveDescendants(memberName: string): boolean {
    const queue = [memberName];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      for (const candidate of this.members) {
        if (candidate.spawnedBy !== current) continue;
        if (
          candidate.state === 'spawning' ||
          candidate.state === 'queued' ||
          candidate.state === 'working'
        ) {
          return true;
        }
        queue.push(candidate.name);
      }
    }
    return false;
  }

  private releaseJoinGroupForOwner(group: SwarmJoinGroup, minSeq: number): SwarmPlannedWake | null {
    const owner = this.membersByName.get(group.owner);
    if (!owner || owner.state === 'killed') return null;
    const releaseSeq = Math.max(group.heldWakeSeq, minSeq);
    if (releaseSeq <= owner.deliveredSeq) return null;
    owner.pendingWakeSeq = Math.max(owner.pendingWakeSeq, releaseSeq);
    if (owner.wakeCountedSeq < releaseSeq) {
      owner.wakeCountedSeq = releaseSeq;
      this.swarm.epochWakeCount += 1;
    }
    owner.recentWakeAt.push(this.now().getTime());
    owner.updatedAt = this.now().toISOString();
    this.stateDirty = true;
    return {
      memberName: owner.name,
      delayMs: 0,
      reason: 'join',
      fromSeq: owner.deliveredSeq,
    };
  }

  private releaseCompletedOwnedJoinGroups(owner: SwarmMemberRecord): void {
    for (let i = this.joinGroups.length - 1; i >= 0; i -= 1) {
      const group = this.joinGroups[i];
      if (group.owner !== owner.name || group.pendingMembers.length > 0) continue;
      this.joinGroups.splice(i, 1);
      this.stateDirty = true;
      if (group.heldWakeSeq > owner.deliveredSeq) {
        this.releaseJoinGroupForOwner(group, group.heldWakeSeq);
      }
    }
  }

  private settleMemberInParentJoinGroups(memberName: string): SwarmPlannedWake[] {
    const releasedWakes: SwarmPlannedWake[] = [];
    const iso = this.now().toISOString();
    for (let i = this.joinGroups.length - 1; i >= 0; i -= 1) {
      const group = this.joinGroups[i];
      if (!group.pendingMembers.includes(memberName)) continue;
      group.pendingMembers = group.pendingMembers.filter((name) => name !== memberName);
      if (!group.completedMembers.includes(memberName)) {
        group.completedMembers.push(memberName);
      }
      group.heldWakeSeq = Math.max(group.heldWakeSeq, this.swarm.boardHeadSeq);
      group.updatedAt = iso;
      this.stateDirty = true;

      if (group.pendingMembers.length === 0) {
        const owner = this.membersByName.get(group.owner);
        if (!owner || owner.state === 'killed') {
          this.joinGroups.splice(i, 1);
          continue;
        }
        if (owner.state !== 'working') {
          this.joinGroups.splice(i, 1);
          const wake = this.releaseJoinGroupForOwner(group, this.swarm.boardHeadSeq);
          if (wake) releasedWakes.push(wake);
        }
      }
    }
    return releasedWakes;
  }

  private replayPost(record: SwarmIntentRecord): SwarmPostResult {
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

  private replaySpawn(record: SwarmIntentRecord): SwarmSpawnResult {
    if (!record.member) {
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
    const message = idx < this.board.length && this.board[idx].seq === seq ? this.board[idx] : undefined;
    if (!message) {
      throw new SwarmError(
        'NOT_FOUND',
        `Idempotency key "${intentKey}" points at board message #${seq}, which is no longer live.`,
      );
    }
    return message;
  }

  private findMessageSender(seq: number): string | null | undefined {
    const live = this.board.find((m) => m.seq === seq);
    if (live) return live.sender;
    if (seq <= this.archivedThroughSeq) {
      const archived = this.loadArchiveEntries().find((e) => e.message.seq === seq);
      if (archived) return archived.message.sender;
    }
    return undefined;
  }

  private collectRange(fromSeq: number, toSeq: number): SwarmBoardMessage[] {
    if (toSeq < fromSeq) return [];
    const collected: SwarmBoardMessage[] = [];
    let lastSeq = 0;

    if (fromSeq <= this.archivedThroughSeq) {
      for (const entry of this.loadArchiveEntries()) {
        const { seq } = entry.message;
        if (seq < fromSeq || seq > toSeq || seq <= lastSeq) continue;
        collected.push(entry.message);
        lastSeq = seq;
      }
    }

    const minLiveSeq = Math.max(fromSeq, this.archivedThroughSeq + 1);
    for (let i = this.findBoardIndexAtOrAfter(minLiveSeq); i < this.board.length; i += 1) {
      const message = this.board[i];
      if (message.seq > toSeq) break;
      if (message.seq <= lastSeq) continue;
      collected.push(message);
      lastSeq = message.seq;
    }

    return collected;
  }

  private archiveStatKey(stat: fsSync.Stats): string {
    return `${stat.mtimeMs}:${stat.size}:${stat.ctimeMs}`;
  }

  /** Deduplicated because a torn tail can be observed by a read first and by the append heal later. */
  private warn(message: string): void {
    if (!this.openWarnings.includes(message)) this.openWarnings.push(message);
  }

  /**
   * Rotation appends straight to the archive, so a tail left by an interrupted rotation must be
   * healed first or the new chunk would be glued onto a half record. Healing never happens on the
   * read path: a reader must not truncate an append that is still in flight.
   */
  private healArchiveTailBeforeAppend(): void {
    let size: number;
    try {
      size = fsSync.statSync(this.archivePath).size;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    if (size === 0) return;
    if (this.archiveEndsWithNewline(size)) return;

    const parsed = parseBoardLog(fsSync.readFileSync(this.archivePath, 'utf8'), this.archivePath);
    for (const warning of parsed.warnings) this.warn(warning);
    if (parsed.truncateToBytes !== null) {
      fsSync.truncateSync(this.archivePath, parsed.truncateToBytes);
    } else if (parsed.missingTrailingNewline) {
      fsSync.appendFileSync(this.archivePath, '\n', 'utf8');
    }
    this.archiveCache = null;
  }

  private archiveEndsWithNewline(size: number): boolean {
    const fd = fsSync.openSync(this.archivePath, 'r');
    try {
      const tail = Buffer.alloc(1);
      const read = fsSync.readSync(fd, tail, 0, 1, size - 1);
      return read === 1 && tail[0] === 0x0a;
    } finally {
      fsSync.closeSync(fd);
    }
  }

  private loadArchiveEntries(): SwarmBoardLogEntry[] {
    let stat: fsSync.Stats;
    try {
      stat = fsSync.statSync(this.archivePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }

    const key = this.archiveStatKey(stat);
    if (this.archiveCache && this.archiveCache.key === key) {
      return this.archiveCache.entries;
    }

    const parsed = parseBoardLog(fsSync.readFileSync(this.archivePath, 'utf8'), this.archivePath);
    for (const warning of parsed.warnings) this.warn(warning);
    this.archiveCache = { key, entries: parsed.entries };
    return parsed.entries;
  }

  /**
   * Loads the append-only board log and heals the only two crash artefacts it can contain:
   * a torn trailing record (truncated away) and a missing record separator (restored). A torn
   * record is reported as an open warning; complete records are never dropped.
   */
  private async loadBoardLog(): Promise<SwarmBoardLogTail> {
    let raw: string;
    try {
      raw = await fs.readFile(this.boardLogPath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { tailSeq: 0, tailCreatedAt: null };
      throw error;
    }

    const parsed = parseBoardLog(raw, this.boardLogPath);
    this.openWarnings.push(...parsed.warnings);
    if (parsed.truncateToBytes !== null) {
      await fs.truncate(this.boardLogPath, parsed.truncateToBytes);
    } else if (parsed.missingTrailingNewline) {
      await fs.appendFile(this.boardLogPath, '\n', 'utf8');
    }

    const seen = new Set<number>();
    const live: SwarmBoardMessage[] = [];
    let tailSeq = 0;
    let tailCreatedAt: string | null = null;
    for (const entry of parsed.entries) {
      const { seq } = entry.message;
      if (seq > tailSeq) {
        tailSeq = seq;
        tailCreatedAt = entry.message.createdAt;
      }
      if (seq <= this.archivedThroughSeq || seen.has(seq)) continue;
      seen.add(seq);
      live.push(entry.message);
      if (entry.intent) this.intents.set(entry.intent.key, entry.intent);
    }
    live.sort((a, b) => a.seq - b.seq);
    this.board = live;
    return { tailSeq, tailCreatedAt };
  }

  /**
   * The board log is the source of truth for the head sequence when the state file lags behind.
   * A state file that claims to be ahead of the log is never rewound (that would reuse board
   * sequences); the mismatch is reported as an open warning instead.
   */
  private reconcileWithBoardLog(tail: SwarmBoardLogTail): void {
    const tailSeq = Math.max(tail.tailSeq, this.archivedThroughSeq);
    if (tailSeq > this.swarm.boardHeadSeq) {
      this.swarm.boardHeadSeq = tailSeq;
      if (tail.tailCreatedAt !== null && tail.tailCreatedAt > this.swarm.updatedAt) {
        this.swarm.updatedAt = tail.tailCreatedAt;
      }
      return;
    }
    if (this.swarm.boardHeadSeq > tailSeq) {
      this.openWarnings.push(
        `Swarm state boardHeadSeq #${this.swarm.boardHeadSeq} is ahead of the ${this.boardLogPath} tail #${tailSeq}; the missing records cannot be rebuilt.`,
      );
    }
  }

  private enqueueWrite<T>(op: () => Promise<T>): Promise<T> {
    const result = this.writeQueue.then(op, op);
    this.writeQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  /**
   * Single write queue: every disk mutation is serialized in memory-mutation order, so a rename
   * can never land before an earlier change.
   */
  private persist(): Promise<void> {
    return this.enqueueWrite(async () => {
      await this.flushBoardEntries();
      await this.archiveOverflow();
      if (this.stateDirty) await this.writeState();
    });
  }

  private async flushBoardEntries(): Promise<void> {
    const count = this.pendingEntries.length;
    if (count === 0) return;
    const entries = this.pendingEntries.slice(0, count);
    await fs.appendFile(this.boardLogPath, entries.map(serializeEntry).join(''), 'utf8');
    this.pendingEntries.splice(0, count);
  }

  private async archiveOverflow(): Promise<void> {
    const chunk = this.boardArchiveChunk;
    while (this.board.length - this.maxLiveBoardMessages >= chunk) {
      const evicted = this.board.slice(0, chunk);
      const payload = evicted.map((message) => serializeEntry({ message })).join('');
      this.healArchiveTailBeforeAppend();
      await fs.appendFile(this.archivePath, payload, 'utf8');

      this.board.splice(0, chunk);
      this.archivedThroughSeq = evicted[evicted.length - 1].seq;
      for (const [key, record] of this.intents) {
        if (record.seq <= this.archivedThroughSeq) this.intents.delete(key);
      }
      this.stateDirty = true;
      await this.writeState();

      const tail = this.board.slice();
      const tailMaxSeq = tail.length > 0 ? tail[tail.length - 1].seq : this.archivedThroughSeq;
      this.removePendingUpTo(tailMaxSeq);
      await this.writeBoardLogAtomically(tail.map((message) => ({ message })));
    }
  }

  private removePendingUpTo(seq: number): void {
    let index = 0;
    while (index < this.pendingEntries.length && this.pendingEntries[index].message.seq <= seq) {
      index += 1;
    }
    if (index > 0) this.pendingEntries.splice(0, index);
  }

  private async ensureDir(): Promise<void> {
    if (this.dirEnsured) return;
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    this.dirEnsured = true;
  }

  private async writeBoardLogAtomically(entries: SwarmBoardLogEntry[]): Promise<void> {
    await this.ensureDir();
    const payload = entries.map(serializeEntry).join('');
    const tmp = `${this.boardLogPath}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
    await fs.writeFile(tmp, payload, 'utf8');
    await this.renameWithRetry(tmp, this.boardLogPath);
  }

  private async writeState(): Promise<void> {
    await this.ensureDir();
    const state: SwarmStateFileV2 = {
      version: SWARM_STATE_FILE_VERSION,
      swarm: this.swarm,
      members: this.members,
      edges: this.edges,
      ...(this.joinGroups.length > 0 ? { joinGroups: this.joinGroups } : {}),
      archivedThroughSeq: this.archivedThroughSeq,
    };
    const payload = JSON.stringify(state);
    const tmp = `${this.filePath}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
    await fs.writeFile(tmp, payload, 'utf8');
    await this.renameWithRetry(tmp, this.filePath);
    this.stateDirty = false;
  }

  private async renameWithRetry(from: string, to: string): Promise<void> {
    for (let attempt = 1; attempt <= RENAME_MAX_ATTEMPTS; attempt += 1) {
      try {
        await fs.rename(from, to);
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (!code || !TRANSIENT_FS_CODES.has(code) || attempt === RENAME_MAX_ATTEMPTS) {
          await fs.rm(from, { force: true }).catch((cleanupError: unknown) => {
            // The rename error below is the actionable failure; a failed cleanup must still be visible.
            console.warn(
              `[agent-mesh-swarm] failed to remove temporary file ${from}: ${
                cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
              }`,
            );
          });
          throw error;
        }
        await sleep(25 * attempt);
      }
    }
  }
}

function migrateIntent(
  key: string,
  legacy: { requestHash: string; result: unknown },
): SwarmIntentRecord | null {
  const result = legacy.result as
    | (Partial<SwarmPostResult> & Partial<SwarmSpawnResult>)
    | undefined
    | null;
  if (!result || typeof result !== 'object') return null;

  const postSeq = result.message?.seq;
  const spawnSeq = result.briefMessage?.seq;
  const isSpawn = typeof spawnSeq === 'number';

  const seq = isSpawn ? spawnSeq : postSeq;
  if (typeof seq !== 'number') return null;

  return {
    key,
    requestHash: legacy.requestHash,
    kind: isSpawn ? 'spawn' : 'post',
    seq,
    breakerSeqs: (result.breakerMessages ?? []).map((m) => m.seq),
    plannedWakes: (result.plannedWakes ?? []).map(cloneWake),
    skipped: (result.skipped ?? []).map(cloneSkipped),
    breakers: (result.breakers ?? []).map(cloneBreaker),
    warnings: (result.warnings ?? []).slice(),
    ...(isSpawn && result.member ? { member: cloneMember(result.member) } : {}),
  };
}

function isRelevantToWorker(
  message: SwarmBoardMessage,
  memberName: string,
  lookupSender: (seq: number) => string | null | undefined,
): boolean {
  if (message.mentions.includes(memberName) || message.mentions.includes('all')) {
    return true;
  }
  if (message.sender === null && message.mentions.length === 0) {
    return true;
  }
  if (
    message.replyToSeq !== null &&
    message.sender !== memberName &&
    lookupSender(message.replyToSeq) === memberName
  ) {
    return true;
  }
  return false;
}

function foldBySize(
  messages: SwarmBoardMessage[],
  memberName: string,
): { kept: SwarmBoardMessage[]; folded: SwarmBoardMessage[] } {
  const totalChars = messages.reduce((sum, m) => sum + m.body.length, 0);
  if (messages.length <= SWARM_DELTA_MAX_POSTS && totalChars <= SWARM_DELTA_MAX_CHARS) {
    return { kept: messages, folded: [] };
  }

  const recentFrom = messages.length - SWARM_DELTA_KEEP_RECENT_POSTS;
  const kept: SwarmBoardMessage[] = [];
  const folded: SwarmBoardMessage[] = [];
  messages.forEach((message, index) => {
    const isRecent = index >= recentFrom;
    const mentionsMe = message.mentions.includes(memberName) || message.mentions.includes('all');
    const isImportant = message.sender === null || message.kind === 'brief' || message.kind === 'directive';
    if (isRecent || mentionsMe || isImportant) {
      kept.push(message);
    } else {
      folded.push(message);
    }
  });
  return { kept, folded };
}

function foldDelta(
  unread: SwarmBoardMessage[],
  member: Pick<SwarmMemberRecord, 'name' | 'role'>,
  lookupSender: (seq: number) => string | null | undefined,
): { kept: SwarmBoardMessage[]; folded: SwarmBoardMessage[] } {
  if (member.role === 'coordinator') {
    return foldBySize(unread, member.name);
  }

  // Workers get a narrow inbox: keep messages relevant to them and fold unrelated peer chatter
  // out of the prompt delta (still recoverable via `swarm_read_board`).
  const relevant: SwarmBoardMessage[] = [];
  const unrelated: SwarmBoardMessage[] = [];
  for (const message of unread) {
    if (isRelevantToWorker(message, member.name, lookupSender)) {
      relevant.push(message);
    } else {
      unrelated.push(message);
    }
  }

  const sized = foldBySize(relevant, member.name);
  if (unrelated.length === 0) {
    return sized;
  }
  const combinedFolded = [...unrelated, ...sized.folded].sort((a, b) => a.seq - b.seq);
  return { kept: sized.kept, folded: combinedFolded };
}
