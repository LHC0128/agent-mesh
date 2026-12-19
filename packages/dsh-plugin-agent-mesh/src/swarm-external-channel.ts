import type { SwarmBoardMessage, SwarmPlannedWake, SwarmTurnEnvelope } from '@agent-mesh/swarm';

import { emitBudgetIfChanged, emitMember, markStructureDeltaSeen } from './swarm-emit.js';
import type { ExternalDelivery, ExternalMessage } from './swarm-external-mailbox.js';
import type { SwarmHost } from './swarm-host.js';
import { cappedBody } from './swarm-reports.js';
import type { SwarmRuntime } from './swarm-types.js';

/** The mailbox a swarm with an external coordinator delivers coordinator wakes into. */
export interface ExternalCoordinatorChannel {
  /** Resolves when the delivery is safe on disk; the kernel turn settles only after that. */
  deliver(delivery: ExternalDelivery): Promise<void>;
}

// Keyed by runtime so the runtime type stays untouched: only external swarms ever have an entry.
const channels = new WeakMap<SwarmRuntime, ExternalCoordinatorChannel>();

export function attachExternalChannel(rt: SwarmRuntime, channel: ExternalCoordinatorChannel): void {
  channels.set(rt, channel);
}

export function externalChannelOf(rt: SwarmRuntime): ExternalCoordinatorChannel | undefined {
  return channels.get(rt);
}

export function toExternalMessage(message: SwarmBoardMessage): ExternalMessage {
  return {
    seq: message.seq,
    sender: message.sender,
    kind: message.kind,
    priority: message.priority,
    mentions: [...message.mentions],
    replyToSeq: message.replyToSeq,
    ...(message.outcome ? { outcome: message.outcome } : {}),
    body: cappedBody(message),
  };
}

function toExternalDelivery(
  envelope: SwarmTurnEnvelope,
  coordinatorName: string,
  deliveredAt: string,
): ExternalDelivery {
  return {
    fromSeq: envelope.fromSeq,
    toSeq: envelope.toSeq,
    messages: envelope.messages
      .filter((message) => message.sender !== coordinatorName)
      .map(toExternalMessage),
    ...(envelope.joinCompletions?.length
      ? {
          joinCompletions: envelope.joinCompletions.map((entry) => ({
            memberName: entry.memberName,
            outcome: entry.outcome,
            detail: entry.detail,
          })),
        }
      : {}),
    ...(envelope.foldedCount > 0
      ? { folded: { count: envelope.foldedCount, seqRange: envelope.foldedSeqRange } }
      : {}),
    deliveredAt,
  };
}

/**
 * The coordinator is a CLI outside the mesh: the wake cannot prompt it, so the delta goes to its
 * mailbox (collected by `swarm_wait`) and the turn settles at once. 0 model calls on the mesh side.
 */
export async function deliverExternalTurn(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  envelope: SwarmTurnEnvelope,
  external: ExternalCoordinatorChannel,
): Promise<{ requeue: boolean; releasedWakes: SwarmPlannedWake[] }> {
  await external.deliver(toExternalDelivery(envelope, memberName, host.timestamp()));
  await markStructureDeltaSeen(host, rt, memberName, envelope.structureEvents ?? []);
  const settled = await rt.store.endTurn(memberName, {
    outcome: 'succeeded',
    // The caller acts outside the mesh, so the anti-loop text-only heuristics must not trip on it.
    hadExternalEvidence: true,
    summary: `delivered board #${envelope.fromSeq}-#${envelope.toSeq} to the external caller`,
  });
  emitMember(host, rt, settled.member);
  host.emit({
    type: 'swarm_turn',
    swarmId: rt.id,
    memberName,
    phase: 'settled',
    outcome: 'succeeded',
    hadExternalEvidence: true,
    sessionId: null,
    timestamp: host.timestamp(),
  });
  emitBudgetIfChanged(host, rt);
  return { requeue: settled.requeue, releasedWakes: settled.releasedWakes };
}
