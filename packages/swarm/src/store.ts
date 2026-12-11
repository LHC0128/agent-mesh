import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  SWARM_BUDGET_REFILL_DEFAULT,
  SWARM_COORDINATOR_NAME,
  SWARM_DEFAULT_MAX_ACTIVE_WORKERS,
  SWARM_DELTA_KEEP_RECENT_POSTS,
  SWARM_DELTA_MAX_CHARS,
  SWARM_DELTA_MAX_POSTS,
  SWARM_MAX_MENTIONS,
  SwarmError,
  assertMemberName,
  assertPostBody,
  computeEpochWakeLimit,
  permissionRank,
  type SwarmBoardMessage,
  type SwarmBoardQuery,
  type SwarmBreaker,
  type SwarmCreateInput,
  type SwarmLoopEdge,
  type SwarmMemberRecord,
  type SwarmMemberState,
  type SwarmPermission,
  type SwarmPlannedWake,
  type SwarmPostInput,
  type SwarmPostResult,
  type SwarmRecord,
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

interface SwarmIntent {
  requestHash: string;
  result: unknown;
}

interface SwarmFile {
  version: 1;
  swarm: SwarmRecord;
  members: SwarmMemberRecord[];
  board: SwarmBoardMessage[];
  edges: SwarmLoopEdge[];
  intents: Record<string, SwarmIntent>;
}

export interface SwarmStoreOptions {
  filePath: string;
  now?: () => Date;
}

const TRANSIENT_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_MAX_ATTEMPTS = 8;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hashRequest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export class SwarmStore {
  private readonly filePath: string;
  private readonly now: () => Date;
  private state: SwarmFile;

  private constructor(filePath: string, now: () => Date, state: SwarmFile) {
    this.filePath = filePath;
    this.now = now;
    this.state = state;
  }

  static async create(options: SwarmStoreOptions, input: SwarmCreateInput): Promise<SwarmStore> {
    const now = options.now ?? (() => new Date());
    const iso = now().toISOString();
    const permissionCeiling: SwarmPermission = input.permissionCeiling ?? 'workspace_full';
    const allowedAdapters = Array.from(
      new Set([input.coordinatorAdapterId, ...(input.allowedAdapters ?? [])]),
    );
    const swarm: SwarmRecord = {
      id: input.id ?? `swarm_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      projectId: input.projectId,
      hostSessionId: input.hostSessionId,
      title: input.title ?? null,
      goal: input.goal ?? null,
      status: 'active',
      attentionReason: null,
      permissionCeiling,
      allowedAdapters,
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
      lastError: null,
      createdAt: iso,
      updatedAt: iso,
    };

    const store = new SwarmStore(options.filePath, now, {
      version: 1,
      swarm,
      members: [coordinator],
      board: [],
      edges: [],
      intents: {},
    });
    await store.persist();
    return store;
  }

  static async open(options: SwarmStoreOptions): Promise<SwarmStore> {
    const raw = await fs.readFile(options.filePath, 'utf8');
    const state = JSON.parse(raw) as SwarmFile;
    if (state.version !== 1) {
      throw new SwarmError('INVALID_REQUEST', `Unsupported swarm file version: ${state.version}`);
    }
    return new SwarmStore(options.filePath, options.now ?? (() => new Date()), state);
  }

  snapshot(): SwarmSnapshot {
    const { swarm, members, edges } = this.state;
    return {
      swarm: clone(swarm),
      members: clone(members),
      edges: clone(edges),
      budget: {
        used: swarm.epochWakeCount,
        limit: swarm.epochWakeLimit,
        remaining: Math.max(0, swarm.epochWakeLimit - swarm.epochWakeCount),
      },
    };
  }

  getMember(name: string): SwarmMemberRecord {
    const member = this.state.members.find((m) => m.name === name);
    if (!member) {
      throw new SwarmError('NOT_FOUND', `Unknown member "${name}".`);
    }
    return member;
  }

  listMembers(): SwarmMemberRecord[] {
    return clone(this.state.members);
  }

  readBoard(query: SwarmBoardQuery = {}): SwarmBoardMessage[] {
    const limit = Math.min(200, Math.max(1, query.limit ?? 50));
    const fromSeq = query.fromSeq ?? 1;
    const toSeq = query.toSeq ?? this.state.swarm.boardHeadSeq;
    return clone(
      this.state.board
        .filter((m) => m.seq >= fromSeq && m.seq <= toSeq)
        .filter((m) => (query.sender ? m.sender === query.sender : true))
        .filter((m) =>
          query.mentionsMe ? m.mentions.includes(query.mentionsMe) || m.mentions.includes('all') : true,
        )
        .slice(0, limit),
    );
  }

  async post(input: SwarmPostInput): Promise<SwarmPostResult> {
    this.requireActive();
    const caller = input.caller;
    const senderMember = caller ? this.getMember(caller) : null;
    if (senderMember?.state === 'killed') {
      throw new SwarmError('STATE_CONFLICT', `Member "${caller}" is killed and cannot post.`);
    }

    const body = assertPostBody(input.body);
    const mentions = Array.from(new Set(input.mentions ?? []));
    if (mentions.length > SWARM_MAX_MENTIONS) {
      throw new SwarmError(
        'INVALID_REQUEST',
        `A post may mention at most ${SWARM_MAX_MENTIONS} members (got ${mentions.length}).`,
      );
    }

    const intentKey = input.idempotencyKey ? `${caller ?? 'host'}:${input.idempotencyKey}` : null;
    const requestHash = hashRequest({
      caller,
      kind: input.kind,
      body,
      mentions,
      priority: input.priority ?? 'normal',
      replyToSeq: input.replyToSeq ?? null,
    });
    if (intentKey) {
      const existing = this.state.intents[intentKey];
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new SwarmError(
            'CONFLICT',
            `Idempotency key "${input.idempotencyKey}" was already used with a different payload.`,
          );
        }
        return existing.result as SwarmPostResult;
      }
    }

    const message = this.appendMessage({
      sender: caller,
      senderDepth: senderMember?.depth ?? null,
      kind: input.kind,
      priority: input.priority ?? 'normal',
      mentions,
      replyToSeq: input.replyToSeq ?? null,
      body,
    });

    const routed = this.route(message, caller === null);
    const result: SwarmPostResult = {
      message,
      plannedWakes: routed.planned,
      skipped: routed.skipped,
      breakers: routed.breakers,
      warnings: routed.warnings,
      breakerMessages: [],
    };

    const systemMessages: Array<{ body: string }> = [];
    if (routed.budgetExhausted) {
      this.state.swarm.status = 'needs_attention';
      this.state.swarm.attentionReason = 'EPOCH_WAKE_BUDGET_EXHAUSTED';
      systemMessages.push({
        body: `Epoch wake budget exhausted (${this.state.swarm.epochWakeCount}/${this.state.swarm.epochWakeLimit}). Further autonomous wakes are paused until the budget is refilled.`,
      });
    }
    for (const breaker of routed.breakers) {
      systemMessages.push({
        body: `Circuit breaker on pair ${breaker.pairKey}: ${breaker.reason}. The edge is paused; summarize and decide the next step.`,
      });
    }
    for (const sys of systemMessages) {
      const sysMessage = this.appendMessage({
        sender: null,
        senderDepth: null,
        kind: 'blocker',
        priority: 'urgent',
        mentions: [SWARM_COORDINATOR_NAME],
        replyToSeq: message.seq,
        body: sys.body,
      });
      const sysRouted = this.route(sysMessage, true);
      result.breakerMessages.push(sysMessage);
      result.plannedWakes.push(
        ...sysRouted.planned.map((w) => ({ ...w, reason: 'breaker' as const, delayMs: 0 })),
      );
      result.skipped.push(...sysRouted.skipped);
    }

    if (intentKey) {
      this.state.intents[intentKey] = { requestHash, result: clone(result) };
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
    if (this.state.members.some((m) => m.name === input.name)) {
      throw new SwarmError('CONFLICT', `Member "${input.name}" already exists.`);
    }
    if (!this.state.swarm.allowedAdapters.includes(input.adapterId)) {
      throw new SwarmError(
        'SCOPE_DENIED',
        `Adapter "${input.adapterId}" is not in this swarm's allowed adapters: ${this.state.swarm.allowedAdapters.join(', ')}.`,
      );
    }
    if (
      permissionRank(input.permission) > permissionRank(parent.permission) ||
      permissionRank(input.permission) > permissionRank(this.state.swarm.permissionCeiling)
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

    const intentKey = input.idempotencyKey ? `${input.caller}:${input.idempotencyKey}` : null;
    const requestHash = hashRequest({
      caller: input.caller,
      name: input.name,
      brief: body,
      adapterId: input.adapterId,
      model: input.model ?? null,
      reasoningEffort: input.reasoningEffort ?? null,
      permission: input.permission,
      workspaceMode,
    });
    if (intentKey) {
      const existing = this.state.intents[intentKey];
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new SwarmError(
            'CONFLICT',
            `Idempotency key "${input.idempotencyKey}" was already used with a different payload.`,
          );
        }
        return existing.result as SwarmSpawnResult;
      }
    }

    const iso = this.now().toISOString();
    const headSeq = this.state.swarm.boardHeadSeq;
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
      lastError: null,
      createdAt: iso,
      updatedAt: iso,
    };
    this.state.members.push(member);

    const briefMessage = this.appendMessage({
      sender: parent.name,
      senderDepth: parent.depth,
      kind: 'brief',
      priority: 'normal',
      mentions: [member.name],
      replyToSeq: null,
      body,
    });
    const routed = this.route(briefMessage, false);

    const activeWorkers = this.state.members.filter(
      (m) => m.role === 'worker' && m.state !== 'killed',
    ).length;
    this.state.swarm.epochWakeLimit = Math.max(
      this.state.swarm.epochWakeLimit,
      computeEpochWakeLimit(activeWorkers),
    );

    const result: SwarmSpawnResult = {
      member: clone(member),
      briefMessage,
      plannedWakes: routed.planned,
      skipped: routed.skipped,
    };
    if (intentKey) {
      this.state.intents[intentKey] = { requestHash, result: clone(result) };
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
    const toSeq = this.state.swarm.boardHeadSeq;
    const unread = this.state.board.filter((m) => m.seq > fromSeq && m.seq <= toSeq);
    const { kept, folded } = foldDelta(unread, member.name);

    member.state = 'working';
    member.deliveredSeq = toSeq;
    member.updatedAt = this.now().toISOString();
    await this.persist();

    return {
      memberName: name,
      fromSeq,
      toSeq,
      messages: clone(kept),
      foldedCount: folded.length,
      foldedSeqRange: folded.length > 0 ? [folded[0].seq, folded[folded.length - 1].seq] : null,
    };
  }

  async endTurn(name: string, input: SwarmTurnSettleInput): Promise<SwarmTurnSettleResult> {
    const member = this.getMember(name);
    if (member.state === 'killed') {
      throw new SwarmError('STATE_CONFLICT', `Member "${name}" is killed.`);
    }

    if (input.outcome === 'failed') {
      member.state = 'failed';
      member.lastError = input.error ?? 'turn failed';
    } else {
      member.lastError = null;
      if (input.outcome === 'succeeded') {
        member.ackedSeq = member.deliveredSeq;
        member.lastTurnHadExternalEvidence = input.hadExternalEvidence ?? true;
      }
      member.state = member.pendingWakeSeq > member.deliveredSeq ? 'queued' : 'waiting';
    }
    member.updatedAt = this.now().toISOString();
    await this.persist();

    return { member: clone(member), requeue: member.state === 'queued' };
  }

  async setMemberSession(
    name: string,
    session: { sessionId?: string | null; worktreePath?: string | null; branch?: string | null },
  ): Promise<SwarmMemberRecord> {
    const member = this.getMember(name);
    if (session.sessionId !== undefined) member.sessionId = session.sessionId;
    if (session.worktreePath !== undefined) member.worktreePath = session.worktreePath;
    if (session.branch !== undefined) member.branch = session.branch;
    member.updatedAt = this.now().toISOString();
    await this.persist();
    return clone(member);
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
    await this.persist();
    return clone(member);
  }

  async killMember(name: string): Promise<{ member: SwarmMemberRecord; killed: SwarmMemberRecord[] }> {
    const member = this.getMember(name);
    const killed: SwarmMemberRecord[] = [];
    const queue = [member];
    const iso = this.now().toISOString();
    while (queue.length > 0) {
      const current = queue.shift() as SwarmMemberRecord;
      if (current.state === 'killed') continue;
      current.state = 'killed';
      current.updatedAt = iso;
      killed.push(clone(current));
      for (const child of this.state.members) {
        if (child.spawnedBy === current.name) queue.push(child);
      }
    }
    await this.persist();
    return { member: clone(member), killed };
  }

  async refillBudget(extra: number = SWARM_BUDGET_REFILL_DEFAULT): Promise<SwarmSnapshot> {
    if (!Number.isFinite(extra) || extra <= 0) {
      throw new SwarmError('INVALID_REQUEST', 'Budget refill must be a positive number.');
    }
    this.state.swarm.epochWakeLimit += Math.floor(extra);
    if (
      this.state.swarm.status === 'needs_attention' &&
      this.state.swarm.attentionReason === 'EPOCH_WAKE_BUDGET_EXHAUSTED'
    ) {
      this.state.swarm.status = 'active';
      this.state.swarm.attentionReason = null;
    }
    this.state.swarm.updatedAt = this.now().toISOString();
    await this.persist();
    return this.snapshot();
  }

  async setStatus(status: SwarmStatus, attentionReason: string | null = null): Promise<SwarmSnapshot> {
    this.state.swarm.status = status;
    this.state.swarm.attentionReason = attentionReason;
    this.state.swarm.updatedAt = this.now().toISOString();
    await this.persist();
    return this.snapshot();
  }

  async close(): Promise<SwarmSnapshot> {
    return this.setStatus('closed');
  }

  private requireActive(): void {
    const { status, attentionReason } = this.state.swarm;
    if (status !== 'active') {
      throw new SwarmError(
        'STATE_CONFLICT',
        `Swarm is ${status}${attentionReason ? ` (${attentionReason})` : ''}; no new work is accepted.`,
      );
    }
  }

  private appendMessage(input: {
    sender: string | null;
    senderDepth: number | null;
    kind: SwarmBoardMessage['kind'];
    priority: SwarmBoardMessage['priority'];
    mentions: string[];
    replyToSeq: number | null;
    body: string;
  }): SwarmBoardMessage {
    const { swarm } = this.state;
    const seq = swarm.boardHeadSeq + 1;
    const message: SwarmBoardMessage = {
      seq,
      id: `msg_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      epoch: swarm.epoch,
      sender: input.sender,
      senderDepth: input.senderDepth,
      kind: input.kind,
      priority: input.priority,
      mentions: input.mentions,
      replyToSeq: input.replyToSeq,
      body: input.body,
      createdAt: this.now().toISOString(),
    };
    this.state.board.push(message);
    swarm.boardHeadSeq = seq;
    swarm.updatedAt = message.createdAt;
    return message;
  }

  private route(message: SwarmBoardMessage, userOrigin: boolean): SwarmRouteResult {
    return routePost({
      swarm: this.state.swarm,
      members: this.state.members,
      edges: this.state.edges,
      message,
      now: this.now().getTime(),
      userOrigin,
    });
  }

  private async persist(): Promise<void> {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true });
    const payload = JSON.stringify(this.state, null, 2);
    const tmp = `${this.filePath}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
    await fs.writeFile(tmp, payload, 'utf8');
    for (let attempt = 1; attempt <= RENAME_MAX_ATTEMPTS; attempt += 1) {
      try {
        await fs.rename(tmp, this.filePath);
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (!code || !TRANSIENT_FS_CODES.has(code) || attempt === RENAME_MAX_ATTEMPTS) {
          await fs.rm(tmp, { force: true }).catch(() => {});
          throw error;
        }
        await sleep(25 * attempt);
      }
    }
  }
}

function foldDelta(
  unread: SwarmBoardMessage[],
  memberName: string,
): { kept: SwarmBoardMessage[]; folded: SwarmBoardMessage[] } {
  const totalChars = unread.reduce((sum, m) => sum + m.body.length, 0);
  if (unread.length <= SWARM_DELTA_MAX_POSTS && totalChars <= SWARM_DELTA_MAX_CHARS) {
    return { kept: unread, folded: [] };
  }

  const recentFrom = unread.length - SWARM_DELTA_KEEP_RECENT_POSTS;
  const kept: SwarmBoardMessage[] = [];
  const folded: SwarmBoardMessage[] = [];
  unread.forEach((message, index) => {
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
