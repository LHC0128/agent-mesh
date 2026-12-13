import {
  SWARM_COORDINATOR_NAME,
  SWARM_STRUCTURE_EVENT_KINDS,
  SwarmError,
  type SwarmMemberState,
  type SwarmStructureEventKind,
  type SwarmStatus,
} from './contracts.js';
import { writeFileAtomically } from './board-archive.js';
import type { SwarmStateFileV2 } from './store-types.js';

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
export function assertStateFileV2(value: unknown, filePath: string): asserts value is SwarmStateFileV2 {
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
    if (member.lastSummary !== undefined && member.lastSummary !== null && typeof member.lastSummary !== 'string') {
      throw corruptState(filePath, `members[${index}].lastSummary must be a string or null`);
    }
    if (member.structureSeenSeq !== undefined) {
      stateSequence(member.structureSeenSeq, `members[${index}].structureSeenSeq`, filePath);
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

export function parseStateFileJson(raw: string, filePath: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new SwarmError('INVALID_REQUEST', `Swarm state file is not valid JSON: ${filePath}`);
  }
}

/** Serializes the v2 state and swaps it in atomically; the directory must already exist. */
export async function writeStateFile(filePath: string, state: SwarmStateFileV2): Promise<void> {
  await writeFileAtomically(filePath, JSON.stringify(state));
}
