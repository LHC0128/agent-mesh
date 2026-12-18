import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  SWARM_BOARD_ARCHIVE_CHUNK,
  SWARM_BOARD_MAX_LIVE_MESSAGES,
  SWARM_BREAKER_BODY_PREFIX,
  SWARM_BUDGET_REFILL_DEFAULT,
  SWARM_COORDINATOR_NAME,
  SWARM_MAX_MENTIONS,
  SWARM_NON_WAKING_KINDS,
  SWARM_STATE_FILE_VERSION,
  SWARM_STRUCTURE_DETAIL_MAX_CHARS,
  SWARM_STRUCTURE_EVENT_MAX,
  SwarmError,
  assertJoinGroupId,
  assertPostBody,
  normalizeAutonomyMode,
  sanitizeSwarmText,
  type SwarmApproveResult,
  type SwarmAutonomyMode,
  type SwarmBoardMessage,
  type SwarmBoardQuery,
  type SwarmBoardStats,
  type SwarmBudget,
  type SwarmCreateInput,
  type SwarmDiscardResult,
  type SwarmGoalActor,
  type SwarmGoalUpdate,
  type SwarmJoinGroup,
  type SwarmLoopEdge,
  type SwarmMemberRecord,
  type SwarmMemberState,
  type SwarmMemberStatus,
  type SwarmPermission,
  type SwarmPlannedWake,
  type SwarmPostInput,
  type SwarmProposalResult,
  type SwarmProposalUpdateInput,
  type SwarmPostResult,
  type SwarmRecord,
  type SwarmRosterEntry,
  type SwarmSessionSealInput,
  type SwarmSessionVersion,
  type SwarmSessionVersionInput,
  type SwarmSnapshot,
  type SwarmSpawnInput,
  type SwarmSpawnResult,
  type SwarmStatus,
  type SwarmStructureEvent,
  type SwarmStructureEventInput,
  type SwarmTurnEnvelope,
  type SwarmTurnSettleInput,
  type SwarmTurnSettleResult,
} from './contracts.js';
import { routePost, type SwarmRouteResult } from './router.js';
import { resolveReview } from './review-handoff.js';
import {
  appendArchiveChunk,
  writeFileAtomically,
  healArchiveTailBeforeAppend,
  writeBoardLogAtomically as writeBoardLogFileAtomically,
} from './board-archive.js';
import {
  loadBoardLogFile,
  readArchiveLog,
  serializeEntry,
  type SwarmBoardLogTail,
} from './board-log.js';
import { assertStateFileV3, parseStateFileJson, serializeStateFile } from './state-file.js';
import {
  buildBoardMessage,
  buildCoordinatorMember,
  buildSwarmRecord,
  cloneBreaker,
  cloneEdge,
  cloneJoinGroup,
  cloneMember,
  cloneMessage,
  cloneSkipped,
  cloneSwarm,
  cloneWake,
  normalizeStructureEvents,
  projectRoster,
  type SwarmBoardMessageInput,
} from './store-records.js';
import { SwarmMemberOps } from './store-members.js';
import { SwarmHistoryOps, normalizeMemberSessionHistory } from './store-history.js';
import { SwarmBoardReads } from './store-board.js';
import { applyGoalUpdate } from './store-goal.js';
import {
  applyLoopPolicyPatch,
  edgesUnderPairCap,
  releaseLoopEdge,
  restartHopWindow,
  type SwarmLoopPolicyPatch,
} from './loop-edges.js';
import type {
  SwarmBoardLogEntry,
  SwarmIntentRecord,
  SwarmStoreOptions,
} from './store-types.js';

export type { SwarmStoreOptions } from './store-types.js';

function hashRequest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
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
  private writeQueue: Promise<void> = Promise.resolve();
  private scheduledWrite: Promise<void> | null = null;

  /** Member transitions live in store-members.ts; this is the live-state port they mutate. */
  private readonly memberOps: SwarmMemberOps;

  /** Session-version transitions live in store-history.ts. */
  private readonly historyOps: SwarmHistoryOps;

  /** Board lookups and idempotent replays live in store-board.ts; this is their read port. */
  private readonly boardReads: SwarmBoardReads;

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

    const store = this;
    this.memberOps = new SwarmMemberOps({
      get swarm() {
        return store.swarm;
      },
      get members() {
        return store.members;
      },
      get membersByName() {
        return store.membersByName;
      },
      get joinGroups() {
        return store.joinGroups;
      },
      get intents() {
        return store.intents;
      },
      now: () => store.now(),
      hashRequest,
      isDirty: () => store.stateDirty,
      markDirty: () => {
        store.stateDirty = true;
      },
      persist: () => store.persist(),
      requireActive: () => store.requireActive(),
      getMember: (name) => store.getMember(name),
      createMessage: (input) => store.createMessage(input),
      appendMessage: (message) => store.appendMessage(message),
      route: (message, userOrigin) => store.route(message, userOrigin),
      readDelta: (member, audience, isolate) => store.boardReads.readDelta(member, audience, isolate),
      replaySpawn: (record) => store.replaySpawn(record),
      readStructureEventsAfter: (seq) => store.readStructureEventsAfter(seq),
      appendStructureEvent: (input) => store.appendStructureEvent(input),
      ensureMemberSessionVersion: (name, sessionId, seed) =>
        store.historyOps.ensureSessionVersion(name, sessionId, seed),
    });

    this.historyOps = new SwarmHistoryOps({
      get membersByName() {
        return store.membersByName;
      },
      now: () => store.now(),
      markDirty: () => {
        store.stateDirty = true;
      },
      persist: () => store.persist(),
    });

    this.boardReads = new SwarmBoardReads({
      get board() {
        return store.board;
      },
      get archivedThroughSeq() {
        return store.archivedThroughSeq;
      },
      get boardHeadSeq() {
        return store.swarm.boardHeadSeq;
      },
      archivePath: store.archivePath,
      warn: (message) => store.warn(message),
    });
  }

  static async create(options: SwarmStoreOptions, input: SwarmCreateInput): Promise<SwarmStore> {
    const now = options.now ?? (() => new Date());
    const iso = now().toISOString();
    const swarm = buildSwarmRecord(input, iso);
    const coordinator = buildCoordinatorMember(input, iso, swarm.permissionCeiling);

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
    return SwarmStore.load(options, 'open');
  }

  /** Recovery scans can inspect interrupted runs without taking ownership of their logs. */
  static async inspectInterrupted(options: SwarmStoreOptions): Promise<SwarmSnapshot | null> {
    const store = await SwarmStore.load(options, 'scan');
    return store.swarm.status === 'closed' ? null : store.snapshot();
  }

  static async inspectBoard(
    options: SwarmStoreOptions,
    query: SwarmBoardQuery = {},
  ): Promise<SwarmBoardMessage[]> {
    return (await SwarmStore.load(options, 'inspect')).readBoard(query);
  }

  private static async readCheckpoint(options: SwarmStoreOptions) {
    const raw = await fs.readFile(options.filePath, 'utf8');
    const parsed = parseStateFileJson(raw, options.filePath);
    const version = parsed && typeof parsed === 'object' && 'version' in parsed ? parsed.version : undefined;
    if (version !== SWARM_STATE_FILE_VERSION) {
      throw new SwarmError('INVALID_REQUEST', `Unsupported swarm file version: ${String(version)}`);
    }

    assertStateFileV3(parsed, options.filePath);
    return parsed;
  }

  /** Checkpoint only: indexing never opens a board, archive, or member transcript. */
  static async inspectSummary(options: SwarmStoreOptions) {
    const { swarm, members } = await SwarmStore.readCheckpoint(options);
    const coordinator = members.find((member) => member.role === 'coordinator');
    const { id, projectId, conversationId, title, goal, status, attentionReason, boardHeadSeq, createdAt, updatedAt } = swarm;
    return {
      id, projectId, title, goal, status, attentionReason, boardHeadSeq, createdAt, updatedAt,
      coordinatorAdapterId: coordinator?.adapterId ?? null,
      coordinatorModel: coordinator?.model ?? null,
      ...(conversationId ? { conversationId } : {}),
      memberCount: members.length,
    };
  }

  /** Read a single consistent snapshot and the newest messages strictly before the cursor. */
  static async inspectHistory(
    options: SwarmStoreOptions,
    query: { beforeSeq?: number; limit?: number } = {},
  ) {
    const store = await SwarmStore.load(options, 'inspect');
    const limit = Math.min(200, Math.max(1, Math.floor(query.limit ?? 50)));
    const before = query.beforeSeq ?? Infinity;
    const messages: SwarmBoardMessage[] = [];
    // Collect one extra row rather than relying on contiguous sequences after an interruption.
    const take = (rows: SwarmBoardMessage[], through: number): void => {
      for (let i = rows.length - 1; i >= 0 && messages.length <= limit; i--) {
        const row = rows[i];
        if (row && row.seq < before && row.seq <= through) messages.push(row);
      }
    };
    take(store.board, store.swarm.boardHeadSeq);
    if (before > 1 && messages.length <= limit && store.archivedThroughSeq > 0) {
      const archive = readArchiveLog(store.archivePath, null, (message) => store.warn(message));
      if (archive) take(archive.messages, store.archivedThroughSeq);
    }
    return {
      snapshot: store.snapshot(),
      messages: messages.slice(0, limit).reverse(),
      hasMore: messages.length > limit,
      warnings: store.readOpenWarnings(),
    };
  }

  private static async load(
    options: SwarmStoreOptions,
    mode: 'open' | 'scan' | 'inspect',
  ): Promise<SwarmStore> {
    const state = await SwarmStore.readCheckpoint(options);
    const store = new SwarmStore(options.filePath, options.now ?? (() => new Date()), options);
    store.swarm = state.swarm;
    if (mode === 'scan' && store.swarm.status === 'closed') return store;
    store.normalizeStructureState();
    // Snapshots written before autonomy modes existed carry no field and load as autonomous.
    store.swarm.autonomyMode = normalizeAutonomyMode(store.swarm.autonomyMode);
    store.setMembers(state.members ?? []);
    normalizeMemberSessionHistory(store.members);
    store.edges = state.edges ?? [];
    store.joinGroups = (state.joinGroups ?? []).map(cloneJoinGroup);
    store.archivedThroughSeq = Number.isFinite(state.archivedThroughSeq)
      ? Math.max(0, Math.floor(state.archivedThroughSeq))
      : 0;
    const boardLogTail = await store.loadBoardLog(mode === 'open');
    store.reconcileWithBoardLog(boardLogTail);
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

  /** Narrow read: per-pair loop edges, cloned. */
  readEdges(): SwarmLoopEdge[] {
    return this.edges.map(cloneEdge);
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
    return projectRoster(this.members);
  }

  /**
   * Narrow read: the same active-worker definition the spawn/approval guardrail uses, so the
   * status projection can never drift from the enforced ceiling (#12).
   */
  readActiveWorkerCount(): number {
    return this.memberOps.readActiveWorkerCount();
  }

  /** Narrow read: one member, cloned. */
  readMember(name: string): SwarmMemberRecord {
    return cloneMember(this.getMember(name));
  }

  /** Like readMember, but undefined for an unknown member instead of throwing NOT_FOUND. */
  tryReadMember(name: string): SwarmMemberRecord | undefined {
    const member = this.membersByName.get(name);
    return member ? cloneMember(member) : undefined;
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
    return this.boardReads.readBoardStats();
  }

  /** Narrow read: a single board message by sequence, or null when it never existed. */
  readMessage(seq: number): SwarmBoardMessage | null {
    return this.boardReads.readMessage(seq);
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

  /** Like getMember, but undefined for an unknown member: use it instead of catching NOT_FOUND. */
  findMember(name: string): SwarmMemberRecord | undefined {
    return this.membersByName.get(name);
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
    return this.boardReads.readBoard(query);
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
          reviewer: input.reviewer,
          reviewAction: input.reviewAction,
          artifactRef: input.artifactRef,
          reviewGateFailed: input.reviewGateFailed,
          // The batch id is runtime-generated per owner turn: a retry in a later turn must still replay.
          ...(joinGroup !== undefined ? { batched: true } : {}),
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

    const step = resolveReview(input, this.membersByName, this.swarm.boardHeadSeq + 1,
      (seq) => this.readMessage(seq), (seq) => this.boardReads.reviewAdvanced(seq));
    const target = step && !input.reviewGateFailed ? step.target : undefined;
    const effectiveMentions = target ? [target] : mentions;
    if (caller !== null && !input.reviewGateFailed &&
        !SWARM_NON_WAKING_KINDS.includes(input.kind)) {
      const addressed = effectiveMentions.filter((name) => name !== caller);
      if (addressed.length === 0) {
        throw new SwarmError(
          'INVALID_REQUEST',
          input.kind === 'blocker' || input.kind === 'question'
            ? `A ${input.kind} must mention at least one member to wake (for example mentions: ["coordinator"]); without mentions nobody receives it.`
            : `A ${input.kind} post must mention at least one member to wake (for example mentions: ["coordinator"]); use kind "status_update" or "ack" for a non-waking note.`,
        );
      }
      if (input.kind === 'blocker' && senderMember?.role === 'worker' &&
          !addressed.includes(SWARM_COORDINATOR_NAME)) {
        throw new SwarmError(
          'INVALID_REQUEST',
          'A worker blocker must mention coordinator so the coordinator is woken to resolve it.',
        );
      }
    }
    // Route the draft before committing it: routePost validates mentions and scopes before it
    // mutates anything, so a rejected post consumes no sequence, no board row and no intent key.
    const message = this.createMessage({
      sender: caller,
      senderDepth: senderMember?.depth ?? null,
      kind: input.kind,
      priority: input.priority ?? 'normal',
      mentions: effectiveMentions,
      replyToSeq: input.replyToSeq ?? null,
      body,
    });
    const routed = this.route(message, caller === null);
    if (!SWARM_NON_WAKING_KINDS.includes(input.kind) && !input.reviewGateFailed &&
        routed.planned.length === 0 &&
        !routed.skipped.some((item) => item.reason === 'join_barrier')) {
      const reasons = routed.skipped
        .filter((item) => item.reason !== 'non_waking_kind')
        .map((item) => `${item.memberName}:${item.reason}`);
      routed.warnings.push(
        `Woke nobody${reasons.length > 0 ? ` (${reasons.join(', ')})` : ''}. Mention a reachable member or use kind "status_update"/"ack" for a non-waking note.`,
      );
    }
    if (step && !target) message.reviewUndelivered = true;
    if (step && target) {
      const blocked = routed.skipped.find((s) => s.memberName === target && s.reason !== 'join_barrier');
      if (!blocked) message.review = step.review;
      else {
        message.reviewUndelivered = true;
        message.mentions = [];
        routed.warnings.push(`Review not advanced (${blocked.reason}); retry with a fresh key or escalate.`);
      }
    }
    const notableSkipped = routed.skipped.filter((item) => item.reason !== 'non_waking_kind');
    if (notableSkipped.length > 0) {
      message.skippedWakes = notableSkipped.map(cloneSkipped);
    }
    const entry = this.appendMessage(message);
    if (joinGroup && caller !== null && routed.planned.length > 0) {
      this.memberOps.registerJoinMembers(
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
        body: `${SWARM_BREAKER_BODY_PREFIX}${breaker.pairKey}: ${breaker.reason}. The edge is paused; summarize and decide the next step.`,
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
    return this.memberOps.spawnMember(input);
  }

  /** Records a proposed member without creating a session, worktree, warm-slot claim or wake. */
  async proposeMember(input: SwarmSpawnInput): Promise<SwarmProposalResult> {
    return this.memberOps.proposeMember(input);
  }

  async updateProposedMember(
    name: string,
    patch: SwarmProposalUpdateInput,
  ): Promise<SwarmMemberRecord> {
    return this.memberOps.updateProposedMember(name, patch);
  }

  async approveProposedMembers(
    names: string[] | undefined,
    mode: 'start' | 'waiting',
  ): Promise<SwarmApproveResult> {
    return this.memberOps.approveProposedMembers(names, mode);
  }

  async discardProposedMembers(
    names: string[] | undefined,
    feedback: string | null | undefined,
  ): Promise<SwarmDiscardResult> {
    return this.memberOps.discardProposedMembers(names, feedback);
  }

  /** Removes one proposed member by name; every other state is a STATE_CONFLICT. */
  async discardProposedMember(name: string): Promise<SwarmDiscardResult> {
    return this.memberOps.discardProposedMember(name);
  }

  async updateGoal(swarmId: string, actor: SwarmGoalActor, input: SwarmGoalUpdate): Promise<SwarmRecord> {
    if (swarmId !== this.swarm.id) throw new SwarmError('NOT_FOUND', 'Swarm ID does not match this store.');
    const changed = applyGoalUpdate(this.swarm, actor, input, this.now);
    const snapshot = cloneSwarm(this.swarm);
    if (changed) {
      this.stateDirty = true;
      await this.persist();
    }
    return snapshot;
  }

  async setAutonomyMode(mode: SwarmAutonomyMode): Promise<SwarmRecord> {
    return this.memberOps.setAutonomyMode(mode);
  }

  async beginTurn(name: string, audience: 'board' | 'inbox' = 'board', isolateReviews = false): Promise<SwarmTurnEnvelope | null> {
    return this.memberOps.beginTurn(name, audience, isolateReviews);
  }

  async endTurn(name: string, input: SwarmTurnSettleInput): Promise<SwarmTurnSettleResult> {
    return this.memberOps.endTurn(name, input);
  }

  /**
   * Settles a member out of any parent Fork-Join barriers (for example when spawn fails
   * before the member ever runs a turn) and returns any owner wakes released as a result.
   */
  async settleMemberJoinGroups(name: string): Promise<SwarmPlannedWake[]> {
    return this.memberOps.settleMemberJoinGroups(name);
  }

  async setMemberSession(
    name: string,
    session: Parameters<SwarmMemberOps['setMemberSession']>[1] & {
      /** Keep the active version: the session reattached the agent-side session of that version. */
      continueVersion?: boolean;
    },
  ): Promise<SwarmMemberRecord> {
    if (session.continueVersion && session.sessionId) {
      this.historyOps.continueActiveVersion(name, session.sessionId);
    }
    return this.memberOps.setMemberSession(name, session);
  }

  /** Cloned session-version history of one member, oldest first. */
  readMemberVersions(name: string): SwarmSessionVersion[] {
    return this.historyOps.readMemberVersions(name);
  }

  /**
   * Appends the next ACP session attempt of a member, or enriches the row of a session that is
   * already registered. Never overwrites an existing session id, so old transcripts stay
   * addressable after a rollover.
   */
  async appendSessionVersion(
    name: string,
    input: SwarmSessionVersionInput,
  ): Promise<SwarmSessionVersion> {
    return this.historyOps.appendSessionVersion(name, input);
  }

  /**
   * Points `activeVersion`/`sessionId` at an existing version. Bookkeeping only: the caller
   * owns the ACP lifecycle, and this never opens or reopens a session.
   */
  async setActiveVersion(name: string, version: number): Promise<SwarmMemberRecord> {
    return this.historyOps.setActiveVersion(name, version);
  }

  /**
   * Seals the ACP attempt the host can no longer reach (crash cold resume): the session row is
   * archived/enriched with the seal reason, `activeVersion` keeps pointing at it and the top-level
   * `sessionId` is cleared. Never opens, closes or validates a live ACP session.
   */
  async archiveActiveSession(
    name: string,
    input: SwarmSessionSealInput = {},
  ): Promise<SwarmSessionVersion | null> {
    return this.historyOps.archiveActiveSession(name, input);
  }

  async setMemberState(
    name: string,
    state: SwarmMemberState,
    error?: string | null,
  ): Promise<SwarmMemberRecord> {
    return this.memberOps.setMemberState(name, state, error);
  }

  /** Syncs operator-changed runtime model, reasoning effort, or permission onto a live member. */
  async updateMemberRuntimeConfig(
    name: string,
    patch: {
      model?: string | null;
      reasoningEffort?: string | null;
      permission?: SwarmPermission;
    },
  ): Promise<SwarmMemberRecord> {
    return this.memberOps.updateMemberRuntimeConfig(name, patch);
  }

  /** Stops one worker/helper slot without killing it; a stopped member is skipped by every wake. */
  async pauseMember(name: string): Promise<SwarmMemberRecord> {
    return this.memberOps.pauseMember(name);
  }

  /** Returns one paused member to `waiting`; the host re-triggers a wake when work is pending. */
  async resumeMember(name: string): Promise<SwarmMemberRecord> {
    return this.memberOps.resumeMember(name);
  }

  /** Reopens a retired (`killed`) worker slot for a new session attempt; the host binds the session. */
  async restartMember(name: string): Promise<SwarmMemberRecord> {
    return this.memberOps.restartMember(name);
  }

  async killMember(name: string): Promise<{
    member: SwarmMemberRecord;
    killed: SwarmMemberRecord[];
    releasedWakes: SwarmPlannedWake[];
  }> {
    return this.memberOps.killMember(name);
  }

  /**
   * Records one roster topology change (proposal, approval, spawn, pause, resume, retire,
   * rollover). Public so host workflows that are not part of this store (#3 approvals, #5
   * pause/retire) can register their transition with zero model calls: every other member's
   * next turn receives a short structural diff at the tail of its `<swarm_board_delta>`.
   */
  async recordStructureEvent(input: SwarmStructureEventInput): Promise<SwarmStructureEvent> {
    const event = this.appendStructureEvent(input);
    await this.persist();
    return event;
  }

  /** Advances a member's structure cursor after its prompt actually carried the diff. */
  async markStructureSeen(name: string, seq: number): Promise<SwarmMemberRecord> {
    const member = this.getMember(name);
    const target = Number.isFinite(seq) ? Math.max(0, Math.floor(seq)) : 0;
    if (target <= (member.structureSeenSeq ?? 0)) return cloneMember(member);
    member.structureSeenSeq = target;
    member.updatedAt = this.now().toISOString();
    this.stateDirty = true;
    await this.persist();
    return cloneMember(member);
  }

  async refillBudget(extra: number = SWARM_BUDGET_REFILL_DEFAULT): Promise<SwarmSnapshot> {
    if (!Number.isFinite(extra) || extra <= 0) {
      throw new SwarmError('INVALID_REQUEST', 'Budget refill must be a positive number.');
    }
    this.swarm.epochWakeLimit += Math.floor(extra);
    // A refill is the operator's "keep going": every pair starts a fresh hop window with it.
    // Paused edges stay paused; only an explicit release reopens them.
    const nowIso = this.now().toISOString();
    for (const edge of this.edges) restartHopWindow(edge, nowIso);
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

  /**
   * Operator release of one loop edge: reopens it and clears its counters. Allowed in any swarm
   * status, because a paused or attention-needing swarm is exactly when the operator decides.
   */
  async releaseEdge(pairKey: string): Promise<SwarmLoopEdge> {
    const edge = this.edges.find((entry) => entry.pairKey === pairKey);
    if (!edge) throw new SwarmError('NOT_FOUND', `Unknown loop edge "${pairKey}".`);
    releaseLoopEdge(edge, this.now().toISOString());
    this.stateDirty = true;
    await this.persist();
    return cloneEdge(edge);
  }

  /**
   * Changes the loop policy of a running swarm. Edges paused only by the pair cap that the new
   * cap no longer trips are released in the same write, so raising the cap takes effect at once.
   */
  async updateLoopPolicy(
    patch: SwarmLoopPolicyPatch,
  ): Promise<{ swarm: SwarmRecord; releasedEdges: SwarmLoopEdge[] }> {
    const next = applyLoopPolicyPatch(this.swarm.loopPolicy, patch);
    if (next) this.swarm.loopPolicy = next;
    else delete this.swarm.loopPolicy;
    const nowIso = this.now().toISOString();
    const released = edgesUnderPairCap(this.edges, this.swarm.loopPolicy);
    for (const edge of released) releaseLoopEdge(edge, nowIso);
    this.swarm.updatedAt = nowIso;
    this.stateDirty = true;
    await this.persist();
    return { swarm: cloneSwarm(this.swarm), releasedEdges: released.map(cloneEdge) };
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

  private createMessage(input: SwarmBoardMessageInput): SwarmBoardMessage {
    return buildBoardMessage(this.swarm, this.now, input);
  }

  /**
   * Restores structure-change state from disk. A missing counter restarts at zero and the head
   * is re-derived from the retained events, so a torn or hand-edited file can never make
   * `structureSeq` run backwards (which would make deltas repeat forever).
   */
  private normalizeStructureState(): void {
    const events = normalizeStructureEvents(this.swarm.structureEvents);
    this.swarm.structureEvents = events;
    const rawHead = this.swarm.structureSeq;
    const head = typeof rawHead === 'number' && Number.isFinite(rawHead) ? Math.max(0, Math.floor(rawHead)) : 0;
    const lastSeq = events.reduce((max, event) => Math.max(max, event.seq), 0);
    this.swarm.structureSeq = Math.max(head, lastSeq);
  }

  private appendStructureEvent(input: SwarmStructureEventInput): SwarmStructureEvent {
    const events = this.swarm.structureEvents ?? [];
    this.swarm.structureEvents = events;
    const seq = (this.swarm.structureSeq ?? 0) + 1;
    // The name is rendered into a prompt line later, so control characters and newlines must
    // never survive here even if a future caller (#3 proposals) passes something odd.
    const memberName = sanitizeSwarmText(input.memberName, 64);
    if (!memberName) {
      throw new SwarmError('INVALID_REQUEST', 'A structure event needs a non-empty member name.');
    }
    const member = this.membersByName.get(memberName);
    const event: SwarmStructureEvent = {
      seq,
      kind: input.kind,
      memberName,
      role: input.role ?? member?.role ?? null,
      adapterId: input.adapterId ?? member?.adapterId ?? null,
      detail: sanitizeSwarmText(input.detail, SWARM_STRUCTURE_DETAIL_MAX_CHARS),
      createdAt: this.now().toISOString(),
    };
    events.push(event);
    if (events.length > SWARM_STRUCTURE_EVENT_MAX) {
      events.splice(0, events.length - SWARM_STRUCTURE_EVENT_MAX);
    }
    this.swarm.structureSeq = seq;
    this.stateDirty = true;
    return { ...event };
  }

  private readStructureEventsAfter(seq: number): SwarmStructureEvent[] {
    const events = this.swarm.structureEvents ?? [];
    return events.filter((event) => event.seq > seq).map((event) => ({ ...event }));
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


  private replayPost(record: SwarmIntentRecord): SwarmPostResult {
    return this.boardReads.replayPost(record);
  }

  private replaySpawn(record: SwarmIntentRecord): SwarmSpawnResult {
    return this.boardReads.replaySpawn(record);
  }

  /** Deduplicated because a torn tail can be observed by a read first and by the append heal later. */
  private warn(message: string): void {
    if (!this.openWarnings.includes(message)) this.openWarnings.push(message);
  }

  /**
   * Loads the append-only board log and heals the only two crash artefacts it can contain:
   * a torn trailing record (truncated away) and a missing record separator (restored). A torn
   * record is reported as an open warning; complete records are never dropped.
   */
  private async loadBoardLog(repair: boolean): Promise<SwarmBoardLogTail> {
    const loaded = await loadBoardLogFile(
      this.boardLogPath, this.archivedThroughSeq, repair, (warning) => this.warn(warning),
    );
    this.board = loaded.board;
    for (const intent of loaded.intents) this.intents.set(intent.key, intent);
    return loaded.tail;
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

  /** Mutations before the next flush share its durability promise. Once I/O starts,
   * new mutations queue behind it and cannot be acknowledged by the earlier rename. */
  private persist(): Promise<void> {
    if (this.scheduledWrite) return this.scheduledWrite;
    const flush = () => {
      this.scheduledWrite = null;
      return this.flush();
    };
    this.writeQueue = this.writeQueue.then(flush, flush);
    this.scheduledWrite = this.writeQueue;
    return this.writeQueue;
  }

  private async flush(): Promise<void> {
    const pending = this.pendingEntries.length;
    const overflow = Math.max(0, this.board.length - this.maxLiveBoardMessages);
    const count = Math.floor(overflow / this.boardArchiveChunk) * this.boardArchiveChunk;
    const through = this.board[count - 1]?.seq ?? this.archivedThroughSeq;
    const state = this.stateDirty || count ? this.checkpoint(through) : null;
    const tail = count ? this.liveEntriesAfter(count) : null;
    this.stateDirty = false;
    try {
      if (pending) {
        const payload = this.pendingEntries.slice(0, pending).map(serializeEntry).join('');
        await fs.appendFile(this.boardLogPath, payload, 'utf8');
        this.pendingEntries.splice(0, pending);
      }
      // Rotate all full chunks together. Keep the old log intact until both the archive
      // and its state checkpoint are durable, even if more posts arrived during append.
      if (tail) {
        const payload = this.board.slice(0, count).map((message) => serializeEntry({ message })).join('');
        healArchiveTailBeforeAppend(this.archivePath, (warning) => this.warn(warning));
        await appendArchiveChunk(this.archivePath, payload);
        this.boardReads.invalidateArchive();
      }
      if (state) {
        await this.ensureDir();
        await writeFileAtomically(this.filePath, state);
      }
      if (tail) {
        this.board.splice(0, count);
        this.archivedThroughSeq = through;
        for (const [key, record] of this.intents) {
          if (record.seq <= through) this.intents.delete(key);
        }
        await this.writeBoardLogAtomically(tail);
      }
    } catch (error) {
      if (state) this.stateDirty = true;
      throw error;
    }
  }

  private liveEntriesAfter(count: number): SwarmBoardLogEntry[] {
    // A proposal has no board row. Its seq is just the head observed at proposal time.
    const bySeq = new Map<number, SwarmIntentRecord>();
    for (const record of this.intents.values()) {
      if (record.kind !== 'propose') bySeq.set(record.seq, record);
    }
    return this.board.slice(count).map((message) => {
      const intent = bySeq.get(message.seq);
      return intent ? { message, intent } : { message };
    });
  }

  private async ensureDir(): Promise<void> {
    if (this.dirEnsured) return;
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    this.dirEnsured = true;
  }

  private async writeBoardLogAtomically(entries: SwarmBoardLogEntry[]): Promise<void> {
    await this.ensureDir();
    await writeBoardLogFileAtomically(this.boardLogPath, entries);
  }

  private checkpoint(archivedThroughSeq: number): string {
    return serializeStateFile({
      version: SWARM_STATE_FILE_VERSION,
      swarm: this.swarm,
      members: this.members,
      edges: this.edges,
      ...(this.joinGroups.length > 0 ? { joinGroups: this.joinGroups } : {}),
      archivedThroughSeq,
    });
  }
}
