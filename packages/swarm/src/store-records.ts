import { randomUUID } from 'node:crypto';
import {
  SWARM_COORDINATOR_NAME,
  SWARM_STRUCTURE_EVENT_KINDS,
  assertCharter,
  computeEpochWakeLimit,
  SWARM_PAIR_HARD_CAP_UNLIMITED,
  normalizeAutonomyMode,
  normalizeMaxActiveWorkers,
  summarizeBriefScope,
  type SwarmBoardMessage,
  type SwarmBreaker,
  type SwarmCreateInput,
  type SwarmJoinGroup,
  type SwarmLoopEdge,
  type SwarmLoopPolicy,
  type SwarmMemberRecord,
  type SwarmMemberState,
  type SwarmPermission,
  type SwarmPlannedWake,
  type SwarmRecord,
  type SwarmRosterEntry,
  type SwarmSessionVersion,
  type SwarmStructureEvent,
  type SwarmSkippedWake,
  type SwarmSpawnInput,
  type SwarmWorkspaceMode,
} from './contracts.js';
import { cloneJoinCompletion } from './join-completions.js';

export function cloneMessage(message: SwarmBoardMessage): SwarmBoardMessage {
  return { ...message, mentions: message.mentions.slice(),
    ...(message.skippedWakes ? { skippedWakes: message.skippedWakes.map(cloneSkipped) } : {}) };
}

export function cloneSessionVersion(version: SwarmSessionVersion): SwarmSessionVersion {
  return { ...version };
}

export function cloneMember(member: SwarmMemberRecord): SwarmMemberRecord {
  return {
    ...member,
    recentWakeAt: member.recentWakeAt.slice(),
    ...(member.sessionHistory
      ? { sessionHistory: member.sessionHistory.map(cloneSessionVersion) }
      : {}),
    ...(member.pendingJoinCompletions
      ? { pendingJoinCompletions: member.pendingJoinCompletions.map(cloneJoinCompletion) }
      : {}),
  };
}

export function normalizeLoopPolicy(policy: SwarmLoopPolicy | undefined): SwarmLoopPolicy | undefined {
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
  // 0 is the explicit "no pair cap" opt-in; every other field keeps the >= 1 floor.
  if (policy.pairHardCap === SWARM_PAIR_HARD_CAP_UNLIMITED) out.pairHardCap = SWARM_PAIR_HARD_CAP_UNLIMITED;
  else assign('pairHardCap');
  assign('maxReviewRoundsPerPair');
  return Object.keys(out).length > 0 ? out : undefined;
}

export function cloneSwarm(swarm: SwarmRecord): SwarmRecord {
  return {
    ...swarm,
    objective: {
      ...swarm.objective,
      history: swarm.objective.history.map((entry) => ({ ...entry })),
    },
    allowedAdapters: swarm.allowedAdapters.slice(),
    ...(swarm.loopPolicy ? { loopPolicy: { ...swarm.loopPolicy } } : {}),
    ...(swarm.structureEvents
      ? { structureEvents: swarm.structureEvents.map((event) => ({ ...event })) }
      : {}),
  };
}

export function cloneEdge(edge: SwarmLoopEdge): SwarmLoopEdge {
  return { ...edge };
}

export function cloneJoinGroup(group: SwarmJoinGroup): SwarmJoinGroup {
  return {
    ...group,
    pendingMembers: group.pendingMembers.slice(),
    completedMembers: group.completedMembers.slice(),
    ...(group.unpostedCompletions
      ? { unpostedCompletions: group.unpostedCompletions.map(cloneJoinCompletion) }
      : {}),
  };
}

export function cloneWake(wake: SwarmPlannedWake): SwarmPlannedWake {
  return { ...wake };
}

export function cloneSkipped(skipped: SwarmSkippedWake): SwarmSkippedWake {
  return { ...skipped };
}

export function cloneBreaker(breaker: SwarmBreaker): SwarmBreaker {
  return { ...breaker };
}

/** Initial swarm record for a freshly created store. */
export function buildSwarmRecord(input: SwarmCreateInput, iso: string): SwarmRecord {
  const permissionCeiling: SwarmPermission = input.permissionCeiling ?? 'workspace_full';
  const allowedAdapters = Array.from(
    new Set([input.coordinatorAdapterId, ...(input.allowedAdapters ?? [])]),
  );
  const loopPolicy = normalizeLoopPolicy(input.loopPolicy);
  const charter = assertCharter(input.charter);
  return {
    id: input.id ?? `swarm_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
    projectId: input.projectId,
    hostSessionId: input.hostSessionId,
    ...(input.conversationId ? { conversationId: input.conversationId } : {}),
    title: input.title ?? null,
    goal: input.goal ?? null,
    objective: {
      originalGoal: input.goal ?? null,
      focus: null,
      result: null,
      revision: 0,
      locked: false,
      updatedAt: iso,
      updatedBy: 'user',
      history: [],
    },
    ...(charter !== null ? { charter } : {}),
    status: 'active',
    attentionReason: null,
    permissionCeiling,
    allowedAdapters,
    autonomyMode: normalizeAutonomyMode(input.autonomyMode),
    ...(loopPolicy ? { loopPolicy } : {}),
    epoch: 1,
    epochWakeCount: 0,
    epochWakeLimit: computeEpochWakeLimit(0),
    maxActiveWorkers: normalizeMaxActiveWorkers(input.maxActiveWorkers),
    boardHeadSeq: 0,
    structureSeq: 0,
    structureEvents: [],
    createdAt: iso,
    updatedAt: iso,
  };
}

/** Initial depth-0 coordinator member for a freshly created store. */
export function buildCoordinatorMember(
  input: SwarmCreateInput,
  iso: string,
  permissionCeiling: SwarmPermission,
): SwarmMemberRecord {
  return {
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
    // An external CLI coordinator has no ACP session; '' would make the state file unreadable.
    sessionId: input.hostSessionId || null,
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
    activeVersion: 1,
    // The coordinator's managed session id is only known when the host attaches it; the first
    // setMemberSession call records version 1, so a crash between create and attach never leaves
    // a history row pointing at the ACP id instead of the managed session id.
    sessionHistory: [],
    lastError: null,
    createdAt: iso,
    updatedAt: iso,
  };
}
/** What makes two spawn requests with one idempotency key the same request. */
export function spawnIntentPayload(
  input: SwarmSpawnInput,
  body: string,
  workspaceMode: SwarmWorkspaceMode,
  joinGroup: string | undefined,
): Record<string, unknown> {
  return {
    caller: input.caller,
    name: input.name,
    brief: body,
    adapterId: input.adapterId,
    model: input.model ?? null,
    reasoningEffort: input.reasoningEffort ?? null,
    permission: input.permission,
    workspaceMode,
    ...(input.standby ? { standby: true } : {}),
    // The name, not the commit: a branch may move between a request and its retry.
    ...(input.base ? { baseRef: input.base.ref } : {}),
    // The batch id is runtime-generated per owner turn: a retry in a later turn must still replay.
    ...(joinGroup !== undefined ? { batched: true } : {}),
  };
}

/** A new depth-1 worker without a session, as a spawn or a proposal first records it. */
export function buildWorkerMember(
  input: SwarmSpawnInput,
  seed: {
    parent: string;
    body: string;
    workspaceMode: SwarmWorkspaceMode;
    headSeq: number;
    iso: string;
    state: SwarmMemberState;
  },
): SwarmMemberRecord {
  return {
    name: input.name,
    memberId: `sm_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
    role: 'worker',
    depth: 1,
    spawnedBy: seed.parent,
    adapterId: input.adapterId,
    model: input.model ?? null,
    reasoningEffort: input.reasoningEffort ?? null,
    permission: input.permission,
    workspaceMode: seed.workspaceMode,
    sessionId: null,
    worktreePath: null,
    branch: null,
    ...(input.base ? { baseCommit: input.base.commit } : {}),
    state: seed.state,
    deliveredSeq: seed.headSeq,
    ackedSeq: seed.headSeq,
    pendingWakeSeq: seed.headSeq,
    wakeCountedSeq: seed.headSeq,
    recentWakeAt: [],
    lastTurnHadExternalEvidence: true,
    sessionTurnCount: 0,
    scopeSummary: summarizeBriefScope(seed.body) || null,
    ...(input.standby ? { standby: true } : {}),
    activeVersion: 1,
    sessionHistory: [],
    lastError: null,
    createdAt: seed.iso,
    updatedAt: seed.iso,
  };
}

/** Fields the store owns when appending a board message; the sequence is derived from the head. */
export interface SwarmBoardMessageInput {
  sender: string | null;
  senderDepth: number | null;
  kind: SwarmBoardMessage['kind'];
  priority: SwarmBoardMessage['priority'];
  mentions: string[];
  replyToSeq: number | null;
  body: string;
}

export function buildBoardMessage(
  swarm: Pick<SwarmRecord, 'boardHeadSeq' | 'epoch'>,
  now: () => Date,
  input: SwarmBoardMessageInput,
): SwarmBoardMessage {
  const seq = swarm.boardHeadSeq + 1;
  return {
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
    createdAt: now().toISOString(),
  };
}

/** Roster projection: every member without the board or a deep clone of writes. */
export function projectRoster(members: SwarmMemberRecord[]): SwarmRosterEntry[] {
  return members.map((member) => ({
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
    ...(member.brief !== undefined && member.brief !== null ? { brief: member.brief } : {}),
    ...(member.joinGroup !== undefined && member.joinGroup !== null
      ? { joinGroup: member.joinGroup }
      : {}),
    lastError: member.lastError,
    updatedAt: member.updatedAt,
  }));
}

/**
 * Normalizes structure-change state read from disk: invalid counters restart at zero and
 * malformed events are dropped, so a hand-edited or truncated state file cannot break deltas.
 */
export function normalizeStructureEvents(events: unknown): SwarmStructureEvent[] {
  if (!Array.isArray(events)) return [];
  const out: SwarmStructureEvent[] = [];
  for (const raw of events) {
    if (typeof raw !== 'object' || raw === null) continue;
    const candidate = raw as Partial<SwarmStructureEvent>;
    if (typeof candidate.kind !== 'string' || typeof candidate.memberName !== 'string') continue;
    if (!SWARM_STRUCTURE_EVENT_KINDS.includes(candidate.kind as SwarmStructureEvent['kind'])) continue;
    const seq =
      typeof candidate.seq === 'number' && Number.isInteger(candidate.seq) && candidate.seq > 0
        ? candidate.seq
        : 0;
    const createdAt =
      typeof candidate.createdAt === 'string' ? candidate.createdAt : new Date(0).toISOString();
    out.push({
      seq,
      kind: candidate.kind,
      memberName: candidate.memberName,
      role: candidate.role ?? null,
      adapterId: candidate.adapterId ?? null,
      detail: candidate.detail ?? null,
      createdAt,
    });
  }
  return out;
}
