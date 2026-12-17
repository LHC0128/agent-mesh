/**
 * Member lifecycle and Fork-Join barrier writes. The store keeps the state and the single write
 * queue; this module owns the transitions and the ordering of their board and join-group effects.
 */
import { randomUUID } from 'node:crypto';
import {
  SWARM_COORDINATOR_NAME,
  SwarmError,
  assertAutonomyMode,
  assertJoinGroupId,
  assertMemberName,
  assertPostBody,
  computeEpochWakeLimit,
  hasPendingSwarmWake,
  normalizeMaxActiveWorkers,
  permissionRank,
  sanitizeMemberSummary,
  summarizeBriefScope,
  type SwarmApproveResult,
  type SwarmAutonomyMode,
  type SwarmBoardMessage,
  type SwarmDiscardResult,
  type SwarmProposalResult,
  type SwarmProposalUpdateInput,
  type SwarmJoinGroup,
  type SwarmMemberRecord,
  type SwarmMemberState,
  type SwarmPermission,
  type SwarmRecord,
  type SwarmSessionVersion,
  type SwarmPlannedWake,
  type SwarmSpawnInput,
  type SwarmSpawnResult,
  type SwarmStructureEvent,
  type SwarmStructureEventInput,
  type SwarmTurnEnvelope,
  type SwarmTurnOutcome,
  type SwarmTurnSettleInput,
  type SwarmTurnSettleResult,
} from './contracts.js';
import {
  appendJoinCompletions,
  clearJoinCompletion,
  cloneJoinCompletion,
  joinGroupNotices,
  recordUnpostedCompletion,
  resolveJoinCompletionOutcome,
  restoreJoinCompletions,
} from './join-completions.js';
import type { SwarmBoardReads } from './store-board.js';
import type { SwarmRouteResult } from './router.js';
import {
  cloneMember,
  cloneMessage,
  cloneSkipped,
  cloneSwarm,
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
  readDelta: SwarmBoardReads['readDelta'];
  replaySpawn(record: SwarmIntentRecord): SwarmSpawnResult;
  /** Structure events recorded after `seq` (the member's delivered cursor). */
  readStructureEventsAfter(seq: number): SwarmStructureEvent[];
  /** Appends one roster topology change; the caller persists when it decides to. */
  appendStructureEvent(input: SwarmStructureEventInput): SwarmStructureEvent;
  /** Registers the version row for a session that was just assigned to this member. */
  ensureMemberSessionVersion(
    name: string,
    sessionId: string,
    seed: { worktreeCommit: string | null; reason: string | null; nativeSessionId?: string | null },
  ): SwarmSessionVersion;
}

/** Member and join-group operations, split out of the store to keep each transition reviewable. */
export class SwarmMemberOps {
  constructor(private readonly deps: SwarmMemberDeps) {}
  async spawnMember(input: SwarmSpawnInput): Promise<SwarmSpawnResult> {
    this.deps.requireActive();
    // The duplicate-name check runs after the idempotency replay so a retried spawn returns its
    // original result instead of colliding with the member that very request created (#12). Every
    // other target validation still runs first, and nothing below mutates state before the replay.
    const { parent, workspaceMode, body, joinGroup } = this.validateSpawnTarget(input, {
      skipNameConflict: true,
    });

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
          ...(input.standby ? { standby: true } : {}),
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

    if (this.deps.membersByName.has(input.name)) {
      throw new SwarmError('CONFLICT', `Member "${input.name}" already exists.`);
    }
    // Hard concurrency gate: a rejected spawn leaves no member, structure event, board row or
    // idempotency record behind, so a later retry after a retire starts from a clean slate.
    this.assertActiveWorkerCapacity(1);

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
      ...(input.standby ? { standby: true } : {}),
      activeVersion: 1,
      sessionHistory: [],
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
    // Keep the role brief unread: the first ordinary wake delivers it with the actual task.
    const routed = member.standby ? { planned: [], skipped: [] } : this.deps.route(briefEntry.message, false);
    if (joinGroup && routed.planned.length > 0) {
      this.registerJoinMembers(parent.name, joinGroup, [member.name]);
    }

    const activeWorkers = this.countActiveWorkers();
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

  private validateSpawnTarget(
    input: SwarmSpawnInput,
    options: { skipNameConflict?: boolean } = {},
  ): {
    parent: SwarmMemberRecord;
    workspaceMode: 'inherit' | 'worktree';
    body: string;
    joinGroup: string | undefined;
  } {
    if (input.permission !== 'read_only' && input.permission !== 'workspace_full') {
      throw new SwarmError('INVALID_REQUEST', `Unknown permission "${String(input.permission)}".`);
    }
    if (
      input.workspaceMode !== undefined &&
      input.workspaceMode !== 'inherit' &&
      input.workspaceMode !== 'worktree'
    ) {
      throw new SwarmError(
        'INVALID_REQUEST',
        `Unknown workspace mode "${String(input.workspaceMode)}".`,
      );
    }
    const parent = this.deps.getMember(input.caller);
    if (parent.state === 'killed') {
      throw new SwarmError('STATE_CONFLICT', `Member "${parent.name}" is killed and cannot spawn.`);
    }
    if (parent.depth >= 2) {
      throw new SwarmError('DEPTH_LIMIT', 'Members at depth 2 cannot spawn further members.');
    }
    assertMemberName(input.name);
    if (!options.skipNameConflict && this.deps.membersByName.has(input.name)) {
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
    if (input.standby !== undefined && typeof input.standby !== 'boolean') {
      throw new SwarmError('INVALID_REQUEST', 'standby must be a boolean.');
    }
    if (input.standby && input.joinGroup !== undefined) {
      throw new SwarmError('INVALID_REQUEST', 'A standby member cannot join a batch before dispatch.');
    }
    const joinGroup = input.joinGroup !== undefined ? assertJoinGroupId(input.joinGroup) : undefined;
    return { parent, workspaceMode, body, joinGroup };
  }

  /**
   * Records a proposed member instead of starting one: no ACP session, no worktree, no warm slot
   * claim, no board post and no planned wake. Approval is the only path that can start it.
   */
  async proposeMember(input: SwarmSpawnInput): Promise<SwarmProposalResult> {
    this.deps.requireActive();
    // Names are checked after the idempotency replay so a retried proposal keeps returning its
    // original result instead of colliding with the member it already created.
    const { parent, workspaceMode, body, joinGroup } = this.validateSpawnTarget(input, {
      skipNameConflict: true,
    });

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
          ...(input.standby ? { standby: true } : {}),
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
        const current = existing.member
          ? this.deps.membersByName.get(existing.member.name)
          : undefined;
        if (!current || current.state !== 'proposed') {
          throw new SwarmError(
            'STATE_CONFLICT',
            `Proposal "${input.name}" is no longer pending; it was already approved or discarded.`,
          );
        }
        return { member: cloneMember(current), joinGroup: current.joinGroup ?? null };
      }
    }

    if (this.deps.membersByName.has(input.name)) {
      throw new SwarmError('CONFLICT', `Member "${input.name}" already exists.`);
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
      state: 'proposed',
      deliveredSeq: headSeq,
      ackedSeq: headSeq,
      pendingWakeSeq: headSeq,
      wakeCountedSeq: headSeq,
      recentWakeAt: [],
      lastTurnHadExternalEvidence: true,
      sessionTurnCount: 0,
      scopeSummary: summarizeBriefScope(body) || null,
      brief: body,
      ...(input.standby ? { standby: true } : {}),
      joinGroup: joinGroup ?? null,
      activeVersion: 1,
      sessionHistory: [],
      lastError: null,
      createdAt: iso,
      updatedAt: iso,
    };
    this.deps.members.push(member);
    this.deps.membersByName.set(member.name, member);
    // #9: recording a proposal is a roster topology change too; the member never runs a turn
    // before approval, so its cursor starts past its own proposal.
    const proposedEvent = this.deps.appendStructureEvent({
      kind: 'proposed',
      memberName: member.name,
      role: member.role,
      adapterId: member.adapterId,
    });
    member.structureSeenSeq = proposedEvent.seq;
    if (intentKey) {
      const record: SwarmIntentRecord = {
        key: intentKey,
        requestHash,
        kind: 'propose',
        seq: headSeq,
        breakerSeqs: [],
        plannedWakes: [],
        skipped: [],
        breakers: [],
        warnings: [],
        member: cloneMember(member),
      };
      this.deps.intents.set(intentKey, record);
    }
    this.deps.markDirty();
    await this.deps.persist();
    return { member: cloneMember(member), joinGroup: member.joinGroup ?? null };
  }

  /** Edits a still-unapproved proposal; every non-proposed target is a state conflict. */
  async updateProposedMember(
    name: string,
    patch: SwarmProposalUpdateInput,
  ): Promise<SwarmMemberRecord> {
    this.deps.requireActive();
    const member = this.deps.getMember(name);
    if (member.state !== 'proposed') {
      throw new SwarmError(
        'STATE_CONFLICT',
        `Member "${name}" is not a pending proposal (state: ${member.state}).`,
      );
    }
    if (Object.keys(patch).length === 0) {
      throw new SwarmError('INVALID_REQUEST', 'A proposal patch requires at least one field.');
    }
    // Validate the complete patch before touching the record: a partially applied edit would be
    // visible in memory even though the request failed and was never persisted.
    let brief = member.brief ?? null;
    let scopeSummary = member.scopeSummary ?? null;
    if (patch.brief !== undefined) {
      const body = assertPostBody(patch.brief);
      brief = body;
      scopeSummary = summarizeBriefScope(body) || null;
    }
    let adapterId = member.adapterId;
    if (patch.adapterId !== undefined) {
      adapterId = patch.adapterId.trim();
      if (!adapterId) {
        throw new SwarmError('INVALID_REQUEST', 'Proposal adapterId must not be empty.');
      }
      if (!this.deps.swarm.allowedAdapters.includes(adapterId)) {
        throw new SwarmError(
          'INVALID_REQUEST',
          `Adapter "${adapterId}" is not in this swarm's allowed adapters: ${this.deps.swarm.allowedAdapters.join(', ')}.`,
        );
      }
    }
    let permission = member.permission;
    if (patch.permission !== undefined) {
      if (patch.permission !== 'read_only' && patch.permission !== 'workspace_full') {
        throw new SwarmError('INVALID_REQUEST', `Unknown permission "${String(patch.permission)}".`);
      }
      permission = patch.permission;
    }
    // The ceiling is a hard cap; the parent's permission and the swarm ceiling both apply.
    const parent = member.spawnedBy
      ? this.deps.membersByName.get(member.spawnedBy)
      : undefined;
    if (
      (parent && permissionRank(permission) > permissionRank(parent.permission)) ||
      permissionRank(permission) > permissionRank(this.deps.swarm.permissionCeiling)
    ) {
      throw new SwarmError(
        'INVALID_REQUEST',
        `Proposal permission "${permission}" exceeds the parent or swarm ceiling.`,
      );
    }
    let workspaceMode = member.workspaceMode;
    if (patch.workspaceMode !== undefined) {
      if (patch.workspaceMode !== 'inherit' && patch.workspaceMode !== 'worktree') {
        throw new SwarmError(
          'INVALID_REQUEST',
          `Unknown workspace mode "${String(patch.workspaceMode)}".`,
        );
      }
      workspaceMode = patch.workspaceMode;
    }
    if (workspaceMode === 'worktree' && permission === 'read_only') {
      throw new SwarmError('INVALID_REQUEST', 'read_only members cannot use an isolated worktree.');
    }
    let model = member.model;
    if (patch.model !== undefined) {
      model = patch.model === null ? null : patch.model.trim() || null;
    }
    let reasoningEffort = member.reasoningEffort;
    if (patch.reasoningEffort !== undefined) {
      reasoningEffort =
        patch.reasoningEffort === null ? null : patch.reasoningEffort.trim() || null;
    }
    member.brief = brief;
    member.scopeSummary = scopeSummary;
    member.adapterId = adapterId;
    member.permission = permission;
    member.workspaceMode = workspaceMode;
    member.model = model;
    member.reasoningEffort = reasoningEffort;
    member.updatedAt = this.deps.now().toISOString();
    this.deps.markDirty();
    await this.deps.persist();
    return cloneMember(member);
  }

  /**
   * Approves pending proposals. start posts each brief, registers its Fork-Join barrier and
   * plans the first wake; waiting parks the member (no board post, no wake, no budget spent).
   */
  async approveProposedMembers(
    names: string[] | undefined,
    mode: 'start' | 'waiting',
  ): Promise<SwarmApproveResult> {
    this.deps.requireActive();
    if (mode !== 'start' && mode !== 'waiting') {
      throw new SwarmError('INVALID_REQUEST', `Unknown approval mode "${String(mode)}".`);
    }
    const targets = this.resolveProposalTargets(names);
    // Approval is the other member-start path: apply the batch capacity gate before any target
    // changes state, so operator approval can never bypass the hard worker limit (#12). Targets
    // still in `proposed` add a slot; parked `waiting` targets are already counted.
    this.assertActiveWorkerCapacity(
      targets.filter((member) => member.state === 'proposed').length,
    );
    const briefMessages: SwarmBoardMessage[] = [];
    const plannedWakes: SwarmPlannedWake[] = [];
    const skipped: SwarmApproveResult['skipped'] = [];
    const joinGroupIds = new Set<string>();
    const iso = this.deps.now().toISOString();

    for (const member of targets) {
      member.state = mode === 'start' ? 'spawning' : 'waiting';
      member.updatedAt = iso;
      this.deps.appendStructureEvent({
        kind: 'approved',
        memberName: member.name,
        role: member.role,
        adapterId: member.adapterId,
        detail: mode === 'start' ? 'approved: starting' : 'approved: parked waiting',
      });
      if (mode === 'waiting') continue;
      const body = assertPostBody(member.brief ?? '');
      const sender = member.spawnedBy ?? SWARM_COORDINATOR_NAME;
      const senderMember = this.deps.membersByName.get(sender);
      const brief = this.deps.createMessage({
        sender,
        senderDepth: senderMember?.depth ?? 0,
        kind: 'brief',
        priority: 'normal',
        mentions: [member.name],
        replyToSeq: null,
        body,
      });
      const entry = this.deps.appendMessage(brief);
      briefMessages.push(cloneMessage(entry.message));
      if (member.standby) continue;
      const routed = this.deps.route(entry.message, false);
      plannedWakes.push(...routed.planned.map(cloneWake));
      skipped.push(...routed.skipped.map(cloneSkipped));
      if (member.joinGroup && routed.planned.length > 0) {
        this.registerJoinMembers(sender, member.joinGroup, [member.name]);
        joinGroupIds.add(member.joinGroup);
      }
    }

    if (mode === 'start') {
      const activeWorkers = this.countActiveWorkers();
      this.deps.swarm.epochWakeLimit = Math.max(
        this.deps.swarm.epochWakeLimit,
        computeEpochWakeLimit(activeWorkers),
      );
    }
    this.deps.markDirty();
    await this.deps.persist();
    return {
      approved: targets.map(cloneMember),
      briefMessages,
      plannedWakes,
      skipped,
      joinGroupIds: Array.from(joinGroupIds),
    };
  }

  /**
   * Atomically removes pending proposals (or parked manual_step members) and, when feedback is
   * attached, posts it back to the proposer as a directive so the coordinator can re-plan.
   */
  async discardProposedMembers(
    names: string[] | undefined,
    feedback: string | null | undefined,
  ): Promise<SwarmDiscardResult> {
    this.deps.requireActive();
    const targets = this.resolveProposalTargets(names);
    const discarded = targets.map(cloneMember);
    const spawners = new Set(
      targets
        .map((member) => member.spawnedBy)
        .filter((name): name is string => Boolean(name)),
    );
    const recipient =
      spawners.size === 1 ? Array.from(spawners)[0] : SWARM_COORDINATOR_NAME;
    const trimmedFeedback = (feedback ?? '').trim();
    const directiveBody = trimmedFeedback
      ? assertPostBody(
          `提案已被驳回：${discarded.map((member) => member.name).join(', ')}。\n修改意见：${trimmedFeedback}`,
        )
      : null;

    const namesToRemove = new Set(discarded.map((member) => member.name));
    this.deps.members.splice(
      0,
      this.deps.members.length,
      ...this.deps.members.filter((member) => !namesToRemove.has(member.name)),
    );
    for (const name of namesToRemove) this.deps.membersByName.delete(name);
    for (const group of this.deps.joinGroups) {
      group.pendingMembers = group.pendingMembers.filter((name) => !namesToRemove.has(name));
      group.completedMembers = group.completedMembers.filter((name) => !namesToRemove.has(name));
    }
    // #9: a discarded proposal leaves the roster, so other members learn it from the next delta.
    for (const member of discarded) {
      this.deps.appendStructureEvent({
        kind: 'retired',
        memberName: member.name,
        role: member.role,
        adapterId: member.adapterId,
        detail: 'proposal discarded by the operator',
      });
    }

    let directiveMessage: SwarmBoardMessage | null = null;
    const plannedWakes: SwarmPlannedWake[] = [];
    const skipped: SwarmDiscardResult['skipped'] = [];
    if (directiveBody) {
      const message = this.deps.createMessage({
        sender: null,
        senderDepth: null,
        kind: 'directive',
        priority: 'normal',
        mentions: [recipient],
        replyToSeq: null,
        body: directiveBody,
      });
      const routed = this.deps.route(message, true);
      const entry = this.deps.appendMessage(message);
      directiveMessage = cloneMessage(entry.message);
      plannedWakes.push(...routed.planned.map(cloneWake));
      skipped.push(...routed.skipped.map(cloneSkipped));
    }
    this.deps.markDirty();
    await this.deps.persist();
    return { discarded, directiveMessage, plannedWakes, skipped };
  }

  /**
   * Removes exactly one pending proposal. Unlike the batch discard (which also unparks a
   * manual_step approval), this single-card action is proposed-only: any other state is a
   * structured conflict so the UI can show why the ghost cannot be deleted.
   */
  async discardProposedMember(name: string): Promise<SwarmDiscardResult> {
    this.deps.requireActive();
    const member = this.deps.getMember(name);
    if (member.state !== 'proposed') {
      throw new SwarmError(
        'STATE_CONFLICT',
        `Member "${name}" is not a pending proposal (state: ${member.state}); only proposed drafts can be deleted individually.`,
      );
    }
    return this.discardProposedMembers([name], null);
  }

  /** Switches the operator autonomy gate; existing members keep their current lifecycle. */
  async setAutonomyMode(mode: SwarmAutonomyMode): Promise<SwarmRecord> {
    const next = assertAutonomyMode(mode);
    this.deps.swarm.autonomyMode = next;
    this.deps.swarm.updatedAt = this.deps.now().toISOString();
    this.deps.markDirty();
    await this.deps.persist();
    return cloneSwarm(this.deps.swarm);
  }

  /** Read-only projection shared by the hard gate and `swarm_status` (#12). */
  readActiveWorkerCount(): number {
    return this.countActiveWorkers();
  }

  /**
   * Active workers own (or will own) an ACP session and therefore consume a concurrency slot.
   * `killed` members are retired and release their slot (#12); bare `proposed` members have no
   * session or worktree yet, so they must not consume one (#3). Parked manual-step approvals keep
   * the historical roster semantics and are counted here, which is why approval is gated as well.
   */
  private countActiveWorkers(): number {
    return this.deps.members.filter(
      (member) =>
        member.role === 'worker' &&
        member.state !== 'killed' &&
        member.state !== 'proposed',
    ).length;
  }

  /**
   * Hard guardrail for synchronous and batch worker creation (#12). Runs before any mutation and
   * reports both the current active count and the configured ceiling so the error is actionable.
   */
  private assertActiveWorkerCapacity(additional: number): void {
    const limit = normalizeMaxActiveWorkers(this.deps.swarm.maxActiveWorkers);
    const active = this.countActiveWorkers();
    const projected = active + additional;
    if (projected <= limit) return;
    throw new SwarmError(
      'BUDGET_EXHAUSTED',
      `Active worker capacity exhausted: ${active}/${limit} active workers; this operation would add ${additional} more (reaching ${projected}). Retire a worker before spawning or approving another.`,
    );
  }

  /** A pending proposal is either untouched (`proposed`) or parked by a manual_step approval. */
  private resolveProposalTargets(names: string[] | undefined): SwarmMemberRecord[] {
    const isTarget = (member: SwarmMemberRecord): boolean =>
      member.state === 'proposed' ||
      (member.state === 'waiting' && !member.sessionId && Boolean(member.brief));
    if (names === undefined) {
      const targets = this.deps.members.filter(isTarget);
      if (targets.length === 0) {
        throw new SwarmError('STATE_CONFLICT', 'There is no pending proposal.');
      }
      return targets;
    }
    if (names.length === 0) {
      throw new SwarmError('INVALID_REQUEST', 'Proposal names must not be an empty list.');
    }
    const targets: SwarmMemberRecord[] = [];
    for (const raw of names) {
      const name = raw.trim();
      if (!name) {
        throw new SwarmError('INVALID_REQUEST', 'Proposal names must not be empty.');
      }
      const member = this.deps.membersByName.get(name);
      if (!member) {
        throw new SwarmError('NOT_FOUND', `Unknown proposal "${name}".`);
      }
      if (!isTarget(member)) {
        throw new SwarmError(
          'STATE_CONFLICT',
          `Member "${name}" is not a pending proposal (state: ${member.state}).`,
        );
      }
      if (!targets.includes(member)) targets.push(member);
    }
    return targets;
  }

  async beginTurn(name: string, audience: 'board' | 'inbox', isolateReviews = false): Promise<SwarmTurnEnvelope | null> {
    this.deps.requireActive();
    const member = this.deps.getMember(name);
    if (member.state === 'killed') {
      throw new SwarmError('STATE_CONFLICT', `Member "${name}" is killed.`);
    }
    if (member.state === 'stopped') {
      throw new SwarmError(
        'STATE_CONFLICT',
        `Member "${name}" is paused (stopped); resume it before it can run another turn.`,
      );
    }
    if (member.state === 'proposed') {
      throw new SwarmError(
        'STATE_CONFLICT',
        `Member "${name}" is a pending proposal and cannot run a turn.`,
      );
    }
    if (member.state === 'working') {
      return null;
    }
    if (!hasPendingSwarmWake(member)) return null;

    const fromSeq = member.deliveredSeq;
    const split = isolateReviews && audience === 'inbox' && member.role === 'worker' && member.permission === 'read_only';
    const { kept, foldedCount, foldedBodyChars, foldedSeqRange, nextReviewSeq } =
      this.deps.readDelta(member, audience, split);
    const toSeq = nextReviewSeq === undefined ? this.deps.swarm.boardHeadSeq : nextReviewSeq - 1;
    if (nextReviewSeq !== undefined) member.pendingWakeSeq = Math.max(member.pendingWakeSeq, nextReviewSeq);
    const joinCompletions = member.pendingJoinCompletions?.map(cloneJoinCompletion) ?? [];
    if (joinCompletions.length > 0) delete member.pendingJoinCompletions;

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
      foldedCount,
      foldedBodyChars,
      foldedSeqRange,
      structureEvents: this.deps.readStructureEventsAfter(member.structureSeenSeq ?? 0),
      structureThroughSeq: this.deps.swarm.structureSeq ?? 0,
      ...(joinCompletions.length > 0 ? { joinCompletions } : {}),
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
      const unsent = input.undelivered;
      if (unsent && member.state === 'working' && member.deliveredSeq === unsent.toSeq &&
          Number.isSafeInteger(unsent.fromSeq) && unsent.fromSeq >= member.ackedSeq && unsent.fromSeq < unsent.toSeq) {
        member.deliveredSeq = unsent.fromSeq;
      }
      restoreJoinCompletions(member, unsent?.joinCompletions);
      member.state = 'failed';
      member.lastError = input.error ?? 'turn failed';
    } else {
      member.lastError = null;
      if (input.outcome === 'succeeded') {
        member.ackedSeq = member.deliveredSeq;
        member.lastTurnHadExternalEvidence = input.hadExternalEvidence ?? true;
        member.sessionTurnCount = (member.sessionTurnCount ?? 0) + 1;
      }
      member.state = hasPendingSwarmWake(member) ? 'queued' : 'waiting';
    }

    let releasedWakes: SwarmPlannedWake[] = [];
    const settledInParents =
      member.state === 'failed' ||
      (member.state === 'waiting' &&
        !this.hasActiveDescendants(name) &&
        !this.deps.joinGroups.some((group) => group.owner === name));
    if (settledInParents) {
      releasedWakes = this.settleMemberInParentJoinGroups(name, input.outcome);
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
    session: {
      sessionId?: string | null;
      nativeSessionId?: string | null;
      worktreePath?: string | null;
      branch?: string | null;
      /** Commit anchor captured when this attempt starts (rollover), otherwise null. */
      worktreeCommit?: string | null;
      /** Why this attempt was created (rollover), otherwise null. */
      reason?: string | null;
    },
  ): Promise<SwarmMemberRecord> {
    const member = this.deps.getMember(name);
    if (session.sessionId !== undefined) {
      if (session.sessionId !== member.sessionId) {
        member.sessionTurnCount = 0;
      }
      member.sessionId = session.sessionId;
      if (session.sessionId) {
        this.deps.ensureMemberSessionVersion(name, session.sessionId, {
          worktreeCommit: session.worktreeCommit ?? null,
          reason: session.reason ?? null,
          nativeSessionId: session.nativeSessionId ?? null,
        });
      }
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

  /** Syncs operator-changed runtime model, reasoning effort, or permission onto a live member. */
  async updateMemberRuntimeConfig(
    name: string,
    patch: {
      model?: string | null;
      reasoningEffort?: string | null;
      permission?: SwarmPermission;
    },
  ): Promise<SwarmMemberRecord> {
    const member = this.deps.getMember(name);
    if (patch.permission !== undefined) {
      if (patch.permission !== 'read_only' && patch.permission !== 'workspace_full') {
        throw new SwarmError('INVALID_REQUEST', `Unknown permission "${String(patch.permission)}".`);
      }
      if (permissionRank(patch.permission) > permissionRank(this.deps.swarm.permissionCeiling)) {
        throw new SwarmError(
          'SCOPE_DENIED',
          `Permission "${patch.permission}" exceeds swarm ceiling "${this.deps.swarm.permissionCeiling}".`,
        );
      }
      member.permission = patch.permission;
    }
    if (patch.model !== undefined) member.model = patch.model;
    if (patch.reasoningEffort !== undefined) member.reasoningEffort = patch.reasoningEffort;
    member.updatedAt = this.deps.now().toISOString();
    this.deps.markDirty();
    await this.deps.persist();
    return cloneMember(member);
  }

  /**
   * Pauses one member. The host cancels its running ACP turn *before* this call (see
   * `SwarmService.pauseMember`), so the store only records the transition: a stopped member is
   * skipped by wake scheduling and refused by `beginTurn`, which is what makes the pause hold.
   *
   * The coordinator is refused on purpose: it is the operator's own entry conversation, and
   * stopping it would leave the swarm without a way to be driven. Idempotent on an already
   * stopped member; `killed` is a terminal state and a pending proposal has no session yet.
   */
  async pauseMember(name: string): Promise<SwarmMemberRecord> {
    const member = this.deps.getMember(name);
    this.assertPausable(member, 'paused');
    if (member.state === 'stopped') return cloneMember(member);
    if (member.state === 'proposed') {
      throw new SwarmError(
        'STATE_CONFLICT',
        `Member "${name}" is a pending proposal; approve or discard the proposal instead of pausing it.`,
      );
    }
    member.state = 'stopped';
    member.updatedAt = this.deps.now().toISOString();
    // #9 structure event: every other member learns the pause on its next turn with 0 model calls.
    // This is the same append+persist path that the public `recordStructureEvent()` exposes.
    this.deps.appendStructureEvent({
      kind: 'paused',
      memberName: member.name,
      role: member.role,
      adapterId: member.adapterId,
    });
    this.deps.markDirty();
    await this.deps.persist();
    return cloneMember(member);
  }

  /**
   * Resumes one paused member. The member goes back to `waiting`; the host re-triggers a wake when
   * its wake cursor is still ahead of its delivered cursor (a message arrived while it was paused),
   * so a paused member never loses work and never spins.
   */
  async resumeMember(name: string): Promise<SwarmMemberRecord> {
    const member = this.deps.getMember(name);
    this.assertPausable(member, 'resumed');
    if (member.state !== 'stopped') {
      throw new SwarmError(
        'STATE_CONFLICT',
        `Member "${name}" is not paused (state: ${member.state}).`,
      );
    }
    member.state = 'waiting';
    member.updatedAt = this.deps.now().toISOString();
    this.deps.appendStructureEvent({
      kind: 'resumed',
      memberName: member.name,
      role: member.role,
      adapterId: member.adapterId,
    });
    this.deps.markDirty();
    await this.deps.persist();
    return cloneMember(member);
  }

  /** Shared fail-closed gate of the single-member pause/resume control plane. */
  private assertPausable(member: SwarmMemberRecord, action: 'paused' | 'resumed'): void {
    if (member.role === 'coordinator' || member.name === SWARM_COORDINATOR_NAME) {
      throw new SwarmError(
        'INVALID_REQUEST',
        `Member "${member.name}" is the coordinator and cannot be ${action}; only workers and sub-agents can.`,
      );
    }
    if (member.state === 'killed') {
      throw new SwarmError(
        'STATE_CONFLICT',
        `Member "${member.name}" is killed and can no longer be ${action}.`,
      );
    }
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
        unpostedCompletions: [],
        createdAt: iso,
        updatedAt: iso,
      };
      this.deps.joinGroups.push(group);
    }
    for (const name of targets) {
      group.completedMembers = group.completedMembers.filter((done) => done !== name);
      clearJoinCompletion(group, name);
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
    const boardWake = releaseSeq > owner.deliveredSeq;
    // Completion notices are an independent wake source. A silent worker advances no board
    // sequence, so gating the whole release on `releaseSeq > deliveredSeq` dropped the wake
    // after the owner had already read the board head (and the group was already removed).
    const notices = joinGroupNotices(
      group,
      (name) => this.deps.membersByName.get(name),
    );
    if (!boardWake && notices.length === 0) return null;
    if (notices.length > 0) appendJoinCompletions(owner, notices);
    if (boardWake) {
      owner.pendingWakeSeq = Math.max(owner.pendingWakeSeq, releaseSeq);
      if (owner.wakeCountedSeq < releaseSeq) {
        owner.wakeCountedSeq = releaseSeq;
        this.deps.swarm.epochWakeCount += 1;
      }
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
      this.releaseJoinGroupForOwner(group, group.heldWakeSeq);
    }
  }

  private settleMemberInParentJoinGroups(
    memberName: string,
    outcome?: SwarmTurnOutcome,
  ): SwarmPlannedWake[] {
    const releasedWakes: SwarmPlannedWake[] = [];
    const iso = this.deps.now().toISOString();
    const member = this.deps.membersByName.get(memberName);
    const findMember = (name: string): SwarmMemberRecord | undefined =>
      this.deps.membersByName.get(name);
    for (let i = this.deps.joinGroups.length - 1; i >= 0; i -= 1) {
      const group = this.deps.joinGroups[i];
      if (!group.pendingMembers.includes(memberName)) continue;
      group.pendingMembers = group.pendingMembers.filter((name) => name !== memberName);
      if (!group.completedMembers.includes(memberName)) {
        group.completedMembers.push(memberName);
      }
      group.heldWakeSeq = Math.max(group.heldWakeSeq, this.deps.swarm.boardHeadSeq);
      recordUnpostedCompletion(
        group, memberName, member, resolveJoinCompletionOutcome(member, outcome), iso, findMember,
      );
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
