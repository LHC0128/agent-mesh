import {
  SWARM_AUTONOMY_MODES,
  SWARM_COORDINATOR_NAME,
  SWARM_STRUCTURE_EVENT_KINDS,
  SwarmError,
  type SwarmAutonomyMode,
  type SwarmMemberState,
  type SwarmStructureEventKind,
  type SwarmStatus,
} from './contracts.js';
import type { SwarmStateFileV3 } from './store-types.js';
import { validateObjective } from './store-goal.js';

const STATE_SWARM_STATUSES: readonly SwarmStatus[] = ['active', 'paused', 'needs_attention', 'closed'];
const STATE_MEMBER_STATES: readonly SwarmMemberState[] = [
  'spawning',
  'queued',
  'working',
  'waiting',
  'proposed',
  'stopped',
  'failed',
  'killed',
];
const STATE_COMMIT_ANCHOR_RE = /^[0-9a-f]{7,64}$/;
const STATE_JOIN_COMPLETION_OUTCOMES = ['succeeded', 'failed', 'cancelled', 'killed'] as const;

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

function validateJoinCompletions(value: unknown, label: string, filePath: string): void {
  if (!Array.isArray(value)) {
    throw corruptState(filePath, `${label} must be an array when present`);
  }
  value.forEach((rawNotice, index) => {
    const noticeLabel = `${label}[${index}]`;
    const notice = stateObject(rawNotice, noticeLabel, filePath);
    if (typeof notice.memberName !== 'string' || notice.memberName.length === 0) {
      throw corruptState(filePath, `${noticeLabel}.memberName must be a non-empty string`);
    }
    if (!STATE_JOIN_COMPLETION_OUTCOMES.includes(
      notice.outcome as (typeof STATE_JOIN_COMPLETION_OUTCOMES)[number],
    )) {
      throw corruptState(
        filePath,
        `${noticeLabel}.outcome must be one of ${STATE_JOIN_COMPLETION_OUTCOMES.join(', ')}`,
      );
    }
    if (notice.detail !== null && typeof notice.detail !== 'string') {
      throw corruptState(filePath, `${noticeLabel}.detail must be a string or null`);
    }
    if (typeof notice.completedAt !== 'string' || Number.isNaN(Date.parse(notice.completedAt))) {
      throw corruptState(filePath, `${noticeLabel}.completedAt must be an ISO-8601 string`);
    }
  });
}

/**
 * The state file is a cache of member/edge/turn pointers plus the board head. A structurally
 * invalid one cannot be repaired without guessing, so it is rejected instead of reset to defaults.
 */
export function assertStateFileV3(value: unknown, filePath: string): asserts value is SwarmStateFileV3 {
  const root = stateObject(value, 'state', filePath);
  const swarm = stateObject(root.swarm, 'swarm', filePath);
  validateObjective(swarm, filePath);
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
  if (swarm.structureSeq !== undefined) {
    stateSequence(swarm.structureSeq, 'swarm.structureSeq', filePath);
  }
  if (swarm.structureEvents !== undefined) {
    if (!Array.isArray(swarm.structureEvents)) {
      throw corruptState(filePath, 'swarm.structureEvents must be an array when present');
    }
    swarm.structureEvents.forEach((rawEvent, index) => {
      const event = stateObject(rawEvent, `swarm.structureEvents[${index}]`, filePath);
      stateSequence(event.seq, `swarm.structureEvents[${index}].seq`, filePath);
      if (typeof event.kind !== 'string' || event.kind.length === 0) {
        throw corruptState(filePath, `swarm.structureEvents[${index}].kind must be a non-empty string`);
      }
      if (!SWARM_STRUCTURE_EVENT_KINDS.includes(event.kind as SwarmStructureEventKind)) {
        throw corruptState(
          filePath,
          `swarm.structureEvents[${index}].kind is not a known structure event kind`,
        );
      }
      if (typeof event.memberName !== 'string' || event.memberName.length === 0) {
        throw corruptState(filePath, `swarm.structureEvents[${index}].memberName must be a non-empty string`);
      }
    });
  }
  if (typeof swarm.updatedAt !== 'string') {
    throw corruptState(filePath, 'swarm.updatedAt must be a string');
  }
  if (swarm.conversationId !== undefined &&
      (typeof swarm.conversationId !== 'string' || !swarm.conversationId.trim())) {
    throw corruptState(filePath, 'swarm.conversationId must be a non-empty string when present');
  }
  // Missing means a snapshot from before autonomy modes; present-but-unknown cannot be trusted.
  if (
    swarm.autonomyMode !== undefined &&
    !SWARM_AUTONOMY_MODES.includes(swarm.autonomyMode as SwarmAutonomyMode)
  ) {
    throw corruptState(filePath, `swarm.autonomyMode must be one of ${SWARM_AUTONOMY_MODES.join(', ')}`);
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
    // Null is a valid, intentional state: a cold-resumed member keeps its last attempt as
    // `activeVersion` while owning no live session until the operator explicitly resumes it.
    if (
      member.sessionId !== undefined &&
      member.sessionId !== null &&
      (typeof member.sessionId !== 'string' || member.sessionId.length === 0)
    ) {
      throw corruptState(filePath, `members[${index}].sessionId must be null or a non-empty string`);
    }
    if (member.lastSummary !== undefined && member.lastSummary !== null && typeof member.lastSummary !== 'string') {
      throw corruptState(filePath, `members[${index}].lastSummary must be a string or null`);
    }
    if (member.structureSeenSeq !== undefined) {
      stateSequence(member.structureSeenSeq, `members[${index}].structureSeenSeq`, filePath);
    }
    if (member.pendingJoinCompletions !== undefined) {
      validateJoinCompletions(
        member.pendingJoinCompletions,
        `members[${index}].pendingJoinCompletions`,
        filePath,
      );
    }
    if (
      member.brief !== undefined &&
      member.brief !== null &&
      typeof member.brief !== 'string'
    ) {
      throw corruptState(filePath, `members[${index}].brief must be a string when present`);
    }
    if (
      member.joinGroup !== undefined &&
      member.joinGroup !== null &&
      typeof member.joinGroup !== 'string'
    ) {
      throw corruptState(filePath, `members[${index}].joinGroup must be a string when present`);
    }
    if (
      member.state === 'proposed' &&
      member.sessionId !== null &&
      member.sessionId !== undefined
    ) {
      throw corruptState(filePath, `members[${index}] is proposed but already owns a session`);
    }
    if (
      member.state === 'proposed' &&
      (typeof member.brief !== 'string' || member.brief.trim().length === 0)
    ) {
      throw corruptState(filePath, `members[${index}] is proposed without a brief`);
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
    validateSessionHistory(member, index, filePath);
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
  if (root.joinGroups !== undefined) {
    root.joinGroups.forEach((rawGroup, index) => {
      const group = stateObject(rawGroup, `joinGroups[${index}]`, filePath);
      if (group.unpostedCompletions !== undefined) {
        validateJoinCompletions(
          group.unpostedCompletions,
          `joinGroups[${index}].unpostedCompletions`,
          filePath,
        );
      }
    });
  }
  if (root.archivedThroughSeq !== undefined) {
    stateSequence(root.archivedThroughSeq, 'archivedThroughSeq', filePath);
  }
}

/**
 * Session versions are append-only and strictly increasing. A history row that cannot be trusted
 * (bad version, commit anchor or timestamp) would silently point at the wrong transcript, so the
 * whole snapshot is rejected instead of guessed at. Missing fields are allowed on purpose: a
 * pre-history snapshot is normalized to version 1 by `normalizeMemberSessionHistory`.
 */
function validateSessionHistory(
  member: Record<string, unknown>,
  memberIndex: number,
  filePath: string,
): void {
  const label = `members[${memberIndex}]`;
  let versions: Array<Record<string, unknown>> | null = null;
  if (member.sessionHistory !== undefined) {
    if (!Array.isArray(member.sessionHistory)) {
      throw corruptState(filePath, `${label}.sessionHistory must be an array when present`);
    }
    versions = [];
    let previousVersion = 0;
    member.sessionHistory.forEach((rawVersion, versionIndex) => {
      const versionLabel = `${label}.sessionHistory[${versionIndex}]`;
      const entry = stateObject(rawVersion, versionLabel, filePath);
      if (
        typeof entry.version !== 'number' ||
        !Number.isInteger(entry.version) ||
        entry.version < 1
      ) {
        throw corruptState(filePath, `${versionLabel}.version must be a positive integer`);
      }
      if (entry.version <= previousVersion) {
        throw corruptState(
          filePath,
          `${label}.sessionHistory versions must be strictly increasing (got ${String(entry.version)} after ${previousVersion})`,
        );
      }
      previousVersion = entry.version;
      if (typeof entry.sessionId !== 'string' || entry.sessionId.length === 0) {
        throw corruptState(filePath, `${versionLabel}.sessionId must be a non-empty string`);
      }
      if (
        entry.nativeSessionId !== undefined &&
        (typeof entry.nativeSessionId !== 'string' || entry.nativeSessionId.length === 0)
      ) {
        throw corruptState(filePath, `${versionLabel}.nativeSessionId must be a non-empty string when present`);
      }
      if (
        entry.worktreeCommit !== null &&
        (typeof entry.worktreeCommit !== 'string' ||
          !STATE_COMMIT_ANCHOR_RE.test(entry.worktreeCommit))
      ) {
        throw corruptState(
          filePath,
          `${versionLabel}.worktreeCommit must be null or 7-64 lower-case hex characters`,
        );
      }
      if (entry.reason !== null && typeof entry.reason !== 'string') {
        throw corruptState(filePath, `${versionLabel}.reason must be null or a string`);
      }
      if (typeof entry.createdAt !== 'string' || Number.isNaN(Date.parse(entry.createdAt))) {
        throw corruptState(filePath, `${versionLabel}.createdAt must be an ISO-8601 string`);
      }
      versions?.push(entry);
    });
  }

  if (member.activeVersion !== undefined) {
    if (
      typeof member.activeVersion !== 'number' ||
      !Number.isInteger(member.activeVersion) ||
      member.activeVersion < 1
    ) {
      throw corruptState(filePath, `${label}.activeVersion must be a positive integer`);
    }
    if (versions && versions.length > 0) {
      const active = versions.find((entry) => entry.version === member.activeVersion);
      if (!active) {
        throw corruptState(
          filePath,
          `${label}.activeVersion ${String(member.activeVersion)} is not present in sessionHistory`,
        );
      }
      if (typeof member.sessionId === 'string' && member.sessionId !== active.sessionId) {
        throw corruptState(
          filePath,
          `${label}.sessionId does not match activeVersion ${String(member.activeVersion)}`,
        );
      }
      // `sessionId === null` is legal on purpose: a sealed attempt (cold resume) keeps
      // `activeVersion` as the last history row while the slot has no live ACP session.
    }
  }
}

export function parseStateFileJson(raw: string, filePath: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new SwarmError('INVALID_REQUEST', `Swarm state file is not valid JSON: ${filePath}`);
  }
}

/** Freeze the checkpoint before any asynchronous board I/O can admit another mutation. */
export function serializeStateFile(state: SwarmStateFileV3): string {
  return JSON.stringify(state);
}
