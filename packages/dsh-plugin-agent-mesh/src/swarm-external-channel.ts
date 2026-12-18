import type { SwarmTurnEnvelope } from '@agent-mesh/swarm';

import type { SwarmRuntime } from './swarm-types.js';

/**
 * What an external coordinator receives for one coordinator wake: the board delta the kernel
 * handed to that turn, without the ACP prompt framing (protocol, charter, overlays) that only
 * makes sense for a mesh-hosted agent.
 */
export interface ExternalDelivery {
  fromSeq: number;
  toSeq: number;
  messages: Array<{
    seq: number;
    sender: string | null;
    kind: string;
    priority: string;
    mentions: string[];
    replyToSeq: number | null;
    body: string;
  }>;
  joinCompletions?: Array<{ memberName: string; outcome: string; detail: string | null }>;
  folded?: { count: number; seqRange: [number, number] | null };
  deliveredAt: string;
}

/** The mailbox a swarm with an external coordinator delivers coordinator wakes into. */
export interface ExternalCoordinatorChannel {
  deliver(delivery: ExternalDelivery): void;
}

// Keyed by runtime so the runtime type stays untouched: only external swarms ever have an entry.
const channels = new WeakMap<SwarmRuntime, ExternalCoordinatorChannel>();

export function attachExternalChannel(rt: SwarmRuntime, channel: ExternalCoordinatorChannel): void {
  channels.set(rt, channel);
}

export function externalChannelOf(rt: SwarmRuntime): ExternalCoordinatorChannel | undefined {
  return channels.get(rt);
}

export function toExternalDelivery(
  envelope: SwarmTurnEnvelope,
  coordinatorName: string,
  deliveredAt: string,
): ExternalDelivery {
  return {
    fromSeq: envelope.fromSeq,
    toSeq: envelope.toSeq,
    messages: envelope.messages
      .filter((message) => message.sender !== coordinatorName)
      .map((message) => ({
        seq: message.seq,
        sender: message.sender,
        kind: message.kind,
        priority: message.priority,
        mentions: [...message.mentions],
        replyToSeq: message.replyToSeq,
        body: message.body,
      })),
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
