/**
 * Swarm-scoped attention inbox: the workbench only shows the interruptions that belong to the
 * swarm currently selected in the panel, so the inbox stays consistent with the graph/board above
 * it — including after a manual switch in the swarm dropdown. Swarm-anchored rows follow their
 * `swarmId`; an unmapped approval (no swarm node) follows its ACP session when that session is
 * one of the selected swarm's coordinator/member sessions. Without a selected swarm the global
 * projection is kept so nothing is hidden.
 */
import type { SwarmDetailView, SwarmInboxCounts, SwarmInboxView } from './contracts.js';

export function scopeInboxForSwarm(
  inbox: SwarmInboxView | null,
  swarm: SwarmDetailView | null | undefined,
): SwarmInboxView | null {
  if (!inbox) return null;
  if (!swarm) return inbox;
  const swarmId = swarm.swarm.id;
  const ownSessions = new Set<string>();
  if (swarm.coordinatorSessionId) ownSessions.add(swarm.coordinatorSessionId);
  for (const member of swarm.members) {
    if (member.sessionId) ownSessions.add(member.sessionId);
  }
  const items = inbox.items.filter((item) =>
    item.swarmId !== null
      ? item.swarmId === swarmId
      : item.sessionId !== null && ownSessions.has(item.sessionId),
  );
  const counts: SwarmInboxCounts = {
    permission: 0,
    blocker: 0,
    proposal: 0,
    deliverable: 0,
    total: items.length,
  };
  for (const item of items) counts[item.kind] += 1;
  return { items, counts, generatedAt: inbox.generatedAt };
}
