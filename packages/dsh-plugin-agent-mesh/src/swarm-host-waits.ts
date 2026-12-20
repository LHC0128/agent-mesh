import type { AcpTurnEvent } from '@agent-mesh/acp-core';
import { hasPendingSwarmWake } from '@agent-mesh/swarm';

import type { SwarmHost } from './swarm-host.js';
import type { MemberRuntime } from './swarm-member-phase.js';
import {
  HOST_SUBAGENT_SPAWN_RE,
  HOST_WAIT_TOOL_RE,
  SWARM_TOOL_TITLE_RE,
  type SwarmRuntime,
} from './swarm-types.js';
import { errorMessage } from '@agent-mesh/wire';

/** Tracks an agent's own wait/sub-agent tool calls, which cannot observe swarm board posts. */

function isNativeSubagentSpawnTitle(title: string | undefined): boolean {
  if (!title) return false;
  return !SWARM_TOOL_TITLE_RE.test(title) && HOST_SUBAGENT_SPAWN_RE.test(title);
}

export function unblockWaitingMember(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string): void {
  if (rt.closing || host.isDisposed()) return;
  const member = rt.members.peek(memberName);
  if (!member?.isBlockedInHostWait() || member.promptReturned) return;
  if (member.unblockingWait) return;
  const sessionId = rt.members.sessionOf(memberName);
  if (!sessionId) return;
  member.unblockingWait = true;
  host.emitWarning(
    rt.id,
    `Member "${memberName}" was waiting in host wait_agent while a swarm wake arrived; cancelling the idle wait to deliver the board delta immediately.`,
);
  void host.service
    .cancel(sessionId)
    .catch((error) => host.service.reportCleanupFailure('cancel-host-wait-turn', error));
}

function trackHostWait(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string, member: MemberRuntime, toolCallId: string): void {
  member.addHostWait(toolCallId);
  if (!member.isBlockedInHostWait()) return;
  try {
    const state = rt.store.readMember(memberName);
    if (hasPendingSwarmWake(state)) {
      unblockWaitingMember(host, rt, memberName);
    }
  } catch (error) {
    // The member may have disappeared (killed / swarm closed); the missed unblock has
    // to stay observable instead of vanishing.
    host.emitWarning(
      rt.id,
      `Could not read state for member "${memberName}" while unblocking a host wait; leaving the wake schedule to the next board event: ${errorMessage(error)}`,
    );
  }
}

export function trackTurnEvent(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string, member: MemberRuntime, event: AcpTurnEvent): void {
  if (event.type === 'tool_call') {
    if (isNativeSubagentSpawnTitle(event.title)) {
      member.recordSubagentSpawn(event.toolCallId, event.status);
      return;
    }
    if (HOST_WAIT_TOOL_RE.test(event.title ?? '')) {
      if (event.status === 'completed') {
        member.consumeSubagentWait();
        return;
      }
      if (event.status === 'failed') return;
      trackHostWait(host, rt, memberName, member, event.toolCallId);
    }
    return;
  }

  if (event.type === 'tool_update') {
    if (event.status === 'failed') {
      member.revertSubagentSpawn(event.toolCallId);
    } else if (isNativeSubagentSpawnTitle(event.title)) {
      member.recordSubagentSpawn(event.toolCallId, event.status);
    }
    if (event.status === 'completed' || event.status === 'failed') {
      const wasWaiting = member.deleteHostWait(event.toolCallId);
      if (
        event.status === 'completed' &&
        (wasWaiting || (event.title !== undefined && HOST_WAIT_TOOL_RE.test(event.title)))
      ) {
        member.consumeSubagentWait();
      }
      return;
    }
    if (event.title && HOST_WAIT_TOOL_RE.test(event.title)) {
      trackHostWait(host, rt, memberName, member, event.toolCallId);
    }
  }
}
