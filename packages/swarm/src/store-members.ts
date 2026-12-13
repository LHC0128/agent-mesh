/**
 * Member lifecycle and Fork-Join barrier writes. The store keeps the state and the single write
 * queue; this module owns the transitions and the ordering of their board and join-group effects.
 */
import { randomUUID } from 'node:crypto';
import {
  SwarmError,
  assertJoinGroupId,
  assertMemberName,
  assertPostBody,
  computeEpochWakeLimit,
  permissionRank,
  sanitizeMemberSummary,
  summarizeBriefScope,
  type SwarmBoardMessage,
  type SwarmJoinGroup,
  type SwarmMemberRecord,
  type SwarmMemberState,
  type SwarmRecord,
  type SwarmPlannedWake,
  type SwarmSpawnInput,
  type SwarmSpawnResult,
  type SwarmStructureEvent,
  type SwarmStructureEventInput,
  type SwarmTurnEnvelope,
  type SwarmTurnSettleInput,
  type SwarmTurnSettleResult,
} from './contracts.js';
import { foldDelta } from './delta.js';
import type { SwarmRouteResult } from './router.js';
import {
  cloneMember,
  cloneMessage,
  cloneSkipped,
  cloneWake,
  type SwarmBoardMessageInput,
} from './store-records.js';
import type { SwarmBoardLogEntry, SwarmIntentRecord } from './store-types.js';

/** Everything the member transitions need from the store; the store owns the live instances. */
export interface SwarmMemberDeps {
  readonly swarm: SwarmRecord;
  readonly members: SwarmMemberRecord[];
  readonly membersByName: Map<string, SwarmMemberRecord>;
  readonly joinGroups: SwarmJoinGroup[];
  readonly intents: Map<string, SwarmIntentRecord>;
  now(): Date;
  hashRequest(value: unknown): string;
  isDirty(): boolean;
  markDirty(): void;
  persist(): Promise<void>;
  requireActive(): void;
  getMember(name: string): SwarmMemberRecord;
  createMessage(input: SwarmBoardMessageInput): SwarmBoardMessage;
  appendMessage(message: SwarmBoardMessage): SwarmBoardLogEntry;
  route(message: SwarmBoardMessage, userOrigin: boolean): SwarmRouteResult;
  collectRange(fromSeq: number, toSeq: number): SwarmBoardMessage[];
  findMessageSender(seq: number): string | null | undefined;
  replaySpawn(record: SwarmIntentRecord): SwarmSpawnResult;
  /** Structure events recorded after `seq` (the member's delivered cursor). */
  readStructureEventsAfter(seq: number): SwarmStructureEvent[];
  /** Appends one roster topology change; the caller persists when it decides to. */
  appendStructureEvent(input: SwarmStructureEventInput): SwarmStructureEvent;
}

/** Member and join-group operations, split out of the store to keep each transition reviewable. */
export class SwarmMemberOps {
  constructor(private readonly deps: SwarmMemberDeps) {}
  async spawnMember(input: SwarmSpawnInput): Promise<SwarmSpawnResult> {
    this.deps.requireActive();
    const parent = this.deps.getMember(input.caller);
    if (parent.state === 'killed') {
      throw new SwarmError('STATE_CONFLICT', `Member "${parent.name}" is killed and cannot spawn.`);
    }
    if (parent.depth >= 2) {
      throw new SwarmError('DEPTH_LIMIT', 'Members at depth 2 cannot spawn further members.');
    }
    assertMemberName(input.name);
    if (this.deps.membersByName.has(input.name)) {
      throw new SwarmError('CONFLICT', `Member "${input.name}" already exists.`);
    }
    if (!this.deps.swarm.allowedAdapters.includes(input.adapterId)) {
      throw new SwarmError(
        'SCOPE_DENIED',
        `Adapter "${input.adapterId}" is not in this swarm's allowed adapters: ${this.deps.swarm.allowedAdapters.join(', ')}.`,
      );
    }
    if (
      permissionRank(input.permission) > permissionRank(parent.permission) ||
      permissionRank(input.permission) > permissionRank(this.deps.swarm.permissionCeiling)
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
      ? this.deps.hashRequest({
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
      const existing = this.deps.intents.get(intentKey);
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new SwarmError(
            'CONFLICT',
            `Idempotency key "${input.idempotencyKey}" was already used with a different payload.`,
          );
        }
        const replayed = this.deps.replaySpawn(existing);
        await this.deps.persist();
        return replayed;
      }
    }

    const iso = this.deps.now().toISOString();
    const headSeq = this.deps.swarm.boardHeadSeq;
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
    this.deps.members.push(member);
    this.deps.membersByName.set(member.name, member);
    // Record the spawn before fixing the new member's cursor, so the member does not receive
    // its own spawn in its first delta while every other member does.
    const spawnEvent = this.deps.appendStructureEvent({
      kind: 'spawned',
      memberName: member.name,
      role: member.role,
      adapterId: member.adapterId,
    });
    member.structureSeenSeq = spawnEvent.seq;
    this.deps.markDirty();

    const briefMessage = this.deps.createMessage({
      sender: parent.name,
      senderDepth: parent.depth,
      kind: 'brief',
      priority: 'normal',
      mentions: [member.name],
      replyToSeq: null,
      body,
    });
    const briefEntry = this.deps.appendMessage(briefMessage);
    const routed = this.deps.route(briefEntry.message, false);
    if (joinGroup && routed.planned.length > 0) {
      this.registerJoinMembers(parent.name, joinGroup, [member.name]);
    }

    const activeWorkers = this.deps.members.filter(
      (m) => m.role === 'worker' && m.state !== 'killed',
    ).length;
    this.deps.swarm.epochWakeLimit = Math.max(
      this.deps.swarm.epochWakeLimit,
      computeEpochWakeLimit(activeWorkers),
    );
    this.deps.markDirty();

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
      this.deps.intents.set(intentKey, record);
    }

    await this.deps.persist();
    return result;
  }

  async beginTurn(name: string): Promise<SwarmTurnEnvelope | null> {
    this.deps.requireActive();
    const member = this.deps.getMember(name);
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
    const toSeq = this.deps.swarm.boardHeadSeq;
    const unread = this.deps.collectRange(fromSeq + 1, toSeq);
    const { kept, folded } = foldDelta(unread, member, (seq) => this.deps.findMessageSender(seq));

    member.state = 'working';
    member.deliveredSeq = toSeq;
    member.updatedAt = this.deps.now().toISOString();
    this.deps.markDirty();
    await this.deps.persist();

    return {
      memberName: name,
      fromSeq,
      toSeq,
      messages: kept.map(cloneMessage),
      foldedCount: folded.length,
      foldedSeqRange: folded.length > 0 ? [folded[0].seq, folded[folded.length - 1].seq] : null,
      structureEvents: this.deps.readStructureEventsAfter(member.structureSeenSeq ?? 0),
      structureThroughSeq: this.deps.swarm.structureSeq ?? 0,
    };
  }

  async endTurn(name: string, input: SwarmTurnSettleInput): Promise<SwarmTurnSettleResult> {
    const member = this.deps.getMember(name);
    if (member.state === 'killed') {
      throw new SwarmError('STATE_CONFLICT', `Member "${name}" is killed.`);
    }

    // The host extracts the summary deterministically from the ACP turn result (0 model calls);
    // the store is the only place that sanitizes and caps it, so every persisted summary is clean.
    if (input.summary !== undefined) {
      member.lastSummary = sanitizeMemberSummary(input.summary);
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
        !this.deps.joinGroups.some((group) => group.owner === name));
    if (settledInParents) {
      releasedWakes = this.settleMemberInParentJoinGroups(name);
    }

    member.updatedAt = this.deps.now().toISOString();
    this.deps.markDirty();
    await this.deps.persist();

    return { member: cloneMember(member), requeue: member.state === 'queued', releasedWakes };
  }

  /**
   * Settles a member out of any parent Fork-Join barriers (for example when spawn fails
   * before the member ever runs a turn) and returns any owner wakes released as a result.
   */
  async settleMemberJoinGroups(name: string): Promise<SwarmPlannedWake[]> {
    const releasedWakes = this.settleMemberInParentJoinGroups(name);
    if (this.deps.isDirty()) await this.deps.persist();
    return releasedWakes;
  }

  async setMemberSession(
    name: string,
    session: { sessionId?: string | null; worktreePath?: string | null; branch?: string | null },
  ): Promise<SwarmMemberRecord> {
    const member = this.deps.getMember(name);
    if (session.sessionId !== undefined) {
      if (session.sessionId !== member.sessionId) {
        member.sessionTurnCount = 0;
      }
      member.sessionId = session.sessionId;
    }
    if (session.worktreePath !== undefined) member.worktreePath = session.worktreePath;
    if (session.branch !== undefined) member.branch = session.branch;
    member.updatedAt = this.deps.now().toISOString();
    this.deps.markDirty();
    await this.deps.persist();
    return cloneMember(member);
  }

  async setMemberState(
    name: string,
    state: SwarmMemberState,
    error?: string | null,
  ): Promise<SwarmMemberRecord> {
    const member = this.deps.getMember(name);
    member.state = state;
    if (error !== undefined) member.lastError = error;
    member.updatedAt = this.deps.now().toISOString();
    this.deps.markDirty();
    await this.deps.persist();
    return cloneMember(member);
  }

  async killMember(
    name: string,
  ): Promise<{
    member: SwarmMemberRecord;
    killed: SwarmMemberRecord[];
    releasedWakes: SwarmPlannedWake[];
  }> {
    const member = this.deps.getMember(name);
    const killed: SwarmMemberRecord[] = [];
    const queue = [member];
    const iso = this.deps.now().toISOString();
    while (queue.length > 0) {
      const current = queue.shift() as SwarmMemberRecord;
      if (current.state === 'killed') continue;
      current.state = 'killed';
      current.updatedAt = iso;
      killed.push(cloneMember(current));
      for (const child of this.deps.members) {
        if (child.spawnedBy === current.name) queue.push(child);
      }
    }
    for (const killedMember of killed) {
      this.deps.appendStructureEvent({
        kind: 'retired',
        memberName: killedMember.name,
        role: killedMember.role,
        adapterId: killedMember.adapterId,
      });
    }
    const killedNames = new Set(killed.map((entry) => entry.name));
    for (let i = this.deps.joinGroups.length - 1; i >= 0; i -= 1) {
      if (killedNames.has(this.deps.joinGroups[i].owner)) {
        this.deps.joinGroups.splice(i, 1);
      }
    }
    const releasedWakes: SwarmPlannedWake[] = [];
    for (const killedMember of killed) {
      releasedWakes.push(...this.settleMemberInParentJoinGroups(killedMember.name));
    }
    this.deps.markDirty();
    await this.deps.persist();
    return { member: cloneMember(member), killed, releasedWakes };
  }

  registerJoinMembers(owner: string, groupId: string, memberNames: string[]): void {
    const targets = Array.from(new Set(memberNames)).filter((name) => name !== owner);
    if (targets.length === 0) return;
    const iso = this.deps.now().toISOString();
    let group = this.deps.joinGroups.find((entry) => entry.owner === owner && entry.id === groupId);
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
      this.deps.joinGroups.push(group);
    }
    for (const name of targets) {
      group.completedMembers = group.completedMembers.filter((done) => done !== name);
      if (!group.pendingMembers.includes(name)) {
        group.pendingMembers.push(name);
      }
    }
    group.updatedAt = iso;
    this.deps.markDirty();
  }

  private hasActiveDescendants(memberName: string): boolean {
    const queue = [memberName];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      for (const candidate of this.deps.members) {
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
    const owner = this.deps.membersByName.get(group.owner);
    if (!owner || owner.state === 'killed') return null;
    const releaseSeq = Math.max(group.heldWakeSeq, minSeq);
    if (releaseSeq <= owner.deliveredSeq) return null;
    owner.pendingWakeSeq = Math.max(owner.pendingWakeSeq, releaseSeq);
    if (owner.wakeCountedSeq < releaseSeq) {
      owner.wakeCountedSeq = releaseSeq;
      this.deps.swarm.epochWakeCount += 1;
    }
    owner.recentWakeAt.push(this.deps.now().getTime());
    owner.updatedAt = this.deps.now().toISOString();
    this.deps.markDirty();
    return {
      memberName: owner.name,
      delayMs: 0,
      reason: 'join',
      fromSeq: owner.deliveredSeq,
    };
  }

  private releaseCompletedOwnedJoinGroups(owner: SwarmMemberRecord): void {
    for (let i = this.deps.joinGroups.length - 1; i >= 0; i -= 1) {
      const group = this.deps.joinGroups[i];
      if (group.owner !== owner.name || group.pendingMembers.length > 0) continue;
      this.deps.joinGroups.splice(i, 1);
      this.deps.markDirty();
      if (group.heldWakeSeq > owner.deliveredSeq) {
        this.releaseJoinGroupForOwner(group, group.heldWakeSeq);
      }
    }
  }

  private settleMemberInParentJoinGroups(memberName: string): SwarmPlannedWake[] {
    const releasedWakes: SwarmPlannedWake[] = [];
    const iso = this.deps.now().toISOString();
    for (let i = this.deps.joinGroups.length - 1; i >= 0; i -= 1) {
      const group = this.deps.joinGroups[i];
      if (!group.pendingMembers.includes(memberName)) continue;
      group.pendingMembers = group.pendingMembers.filter((name) => name !== memberName);
      if (!group.completedMembers.includes(memberName)) {
        group.completedMembers.push(memberName);
      }
      group.heldWakeSeq = Math.max(group.heldWakeSeq, this.deps.swarm.boardHeadSeq);
      group.updatedAt = iso;
      this.deps.markDirty();

      if (group.pendingMembers.length === 0) {
        const owner = this.deps.membersByName.get(group.owner);
        if (!owner || owner.state === 'killed') {
          this.deps.joinGroups.splice(i, 1);
          continue;
        }
        if (owner.state !== 'working') {
          this.deps.joinGroups.splice(i, 1);
          const wake = this.releaseJoinGroupForOwner(group, this.deps.swarm.boardHeadSeq);
          if (wake) releasedWakes.push(wake);
        }
      }
    }
    return releasedWakes;
  }
}
