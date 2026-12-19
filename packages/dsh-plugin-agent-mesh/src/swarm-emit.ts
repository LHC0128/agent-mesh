import type { SwarmMemberRecord, SwarmPostResult, SwarmStructureEvent } from '@agent-mesh/swarm';

import type { SwarmHost } from './swarm-host.js';
import type { SwarmRuntime } from './swarm-types.js';
import { errorMessage } from '@agent-mesh/wire';

/** What the turn scheduler reports outward: swarm events, the bound chat and structure cursors. */

// The panel may be closed when a background turn finishes. Only the coordinator's
// public text belongs in the bound chat, never injected prompts or worker streams.
export async function saveSwarmMessage(
  host: SwarmHost, rt: SwarmRuntime, role: 'user' | 'assistant', text: string, id: string,
): Promise<void> {
  if (!text.trim() || !rt.coordinatorSessionId) return;
  const dshSessionId = rt.conversationId ?? Object.values(host.service.listBindingSummaries())
    .find((entry) => entry.acpSessionId === rt.coordinatorSessionId)?.dshSessionId;
  if (!dshSessionId) return;
  const current = host.service.getBinding(dshSessionId);
  if (current?.acpSessionId !== rt.coordinatorSessionId || current.messages.some((message) => message.id === id)) return;
  try {
    await host.service.upsertBinding(dshSessionId, {
      adapterId: current.adapterId, messages: [...current.messages, { id, role, text }],
    });
  } catch (error) {
    // A storage error must never fail or reschedule an already completed ACP turn.
    host.emitWarning(rt.id, `保存协同对话失败：${errorMessage(error)}`);
  }
}

export async function markStructureDeltaSeen(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string, events: readonly SwarmStructureEvent[]): Promise<void> {
  const through = events.reduce((max, event) => Math.max(max, event.seq), 0);
  if (through <= 0) return;
  try {
    await rt.store.markStructureSeen(memberName, through);
  } catch (error) {
    // The member may be gone (killed / swarm closed); a repeated roster tail is harmless, but the
    // missed cursor update must stay observable instead of vanishing.
    host.emitWarning(
      rt.id,
      `Could not advance the structure cursor of "${memberName}"; its next delta may repeat the last roster change: ${errorMessage(error)}`,
    );
  }
}

export function emitMember(
  host: SwarmHost,
  rt: SwarmRuntime, member: SwarmMemberRecord): void {
  host.emit({
    type: 'swarm_member_state',
    swarmId: rt.id,
    member,
    timestamp: host.timestamp(),
  });
}

export function emitBoardPost(
  host: SwarmHost,
  rt: SwarmRuntime, result: SwarmPostResult): void {
  host.emit({
    type: 'swarm_board_posted',
    swarmId: rt.id,
    message: result.message,
    plannedWakes: result.plannedWakes,
    skipped: result.skipped,
    breakers: result.breakers,
    warnings: result.warnings,
    breakerMessages: result.breakerMessages,
    boardHeadSeq: rt.store.readBoardStats().headSeq,
    timestamp: host.timestamp(),
  });
}

export function emitBudgetIfChanged(
  host: SwarmHost,
  rt: SwarmRuntime): void {
  const swarm = rt.store.readSwarmRecord();
  const budget = rt.store.readBudget();
  const key = [swarm.status, swarm.attentionReason ?? '', budget.used, budget.limit].join('|');
  if (key === rt.lastBudgetKey) return;
  rt.lastBudgetKey = key;
  host.emit({
    type: 'swarm_budget',
    swarmId: rt.id,
    status: swarm.status,
    attentionReason: swarm.attentionReason,
    budget,
    timestamp: host.timestamp(),
  });
}
