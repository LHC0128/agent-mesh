import { SWARM_COORDINATOR_NAME, type SwarmMemberRecord, type SwarmStore } from '@agent-mesh/swarm';
import type { SwarmHost } from './swarm-host.js';
import type { SwarmRuntime } from './swarm-types.js';
import { errorMessage } from '@agent-mesh/wire';

/** On old snapshots only a unique Mesh session match proves which chat owned the graph. */
export function legacyConversationId(host: SwarmHost, store: SwarmStore): string | undefined {
  const member = store.listMembers().find(({ name }) => name === SWARM_COORDINATOR_NAME);
  const previous = member?.sessionId ?? member?.sessionHistory?.find(
    ({ version }) => version === member.activeVersion,
  )?.sessionId;
  if (!previous) return undefined;
  const matches = Object.values(host.service.listBindingSummaries()).filter(
    (binding) => binding.acpSessionId === previous && binding.adapterId === member?.adapterId,
  );
  return matches.length === 1 ? matches[0]?.dshSessionId : undefined;
}

/** Re-read after spawn: the operator may have deleted or repurposed the chat meanwhile. */
export async function reconnectConversation(
  host: SwarmHost, rt: SwarmRuntime, previous: SwarmMemberRecord,
): Promise<void> {
  if (!rt.conversationId) return;
  const binding = host.service.getBinding(rt.conversationId);
  if (!binding || binding.adapterId !== previous.adapterId ||
      (binding.cwd && binding.cwd !== rt.projectRoot)) return;
  // Hibernation clears the pointer; a crash leaves the coordinator's sealed attempt.
  if (binding.acpSessionId && !previous.sessionHistory?.some(
    (entry) => entry.version === previous.activeVersion && entry.sessionId === binding.acpSessionId,
  )) return;
  try {
    await host.service.upsertBinding(rt.conversationId, {
      adapterId: binding.adapterId, acpSessionId: rt.coordinatorSessionId,
    });
  } catch (error) {
    host.emitWarning(rt.id, `恢复协同对话绑定失败：${errorMessage(error)}`);
  }
}
