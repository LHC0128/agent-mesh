import {
  SWARM_COORDINATOR_NAME,
  SWARM_NON_WAKING_KINDS,
  SwarmError,
  type SwarmMemberRecord,
  type SwarmPostKind,
  type SwarmPostOutcome,
  type SwarmPriority,
  type SwarmReview,
} from './contracts.js';

export interface SwarmPostInput {
  reviewer?: string;
  reviewAction?: Exclude<SwarmReview['action'], 'assign'>;
  artifactRef?: string;
  /** Host gate suppression, never accepted from MCP. */
  reviewGateFailed?: boolean;
  caller: string | null;
  kind: SwarmPostKind;
  body: string;
  mentions?: string[];
  priority?: SwarmPriority;
  replyToSeq?: number | null;
  joinGroup?: string;
  idempotencyKey?: string;
  outcome?: SwarmPostOutcome;
}

/** A member post of a waking kind that would wake nobody is refused before it is stored. */
export function assertAddressed(
  input: SwarmPostInput,
  mentions: readonly string[],
  senderRole: SwarmMemberRecord['role'] | undefined,
): void {
  const { caller, kind } = input;
  if (caller === null || input.reviewGateFailed || SWARM_NON_WAKING_KINDS.includes(kind)) return;
  const addressed = mentions.filter((name) => name !== caller);
  if (addressed.length === 0) {
    throw new SwarmError(
      'INVALID_REQUEST',
      kind === 'blocker' || kind === 'question'
        ? `A ${kind} must mention at least one member to wake (for example mentions: ["coordinator"]); without mentions nobody receives it.`
        : `A ${kind} post must mention at least one member to wake (for example mentions: ["coordinator"]); use kind "status_update" or "ack" for a non-waking note.`,
    );
  }
  if (kind === 'blocker' && senderRole === 'worker' && !addressed.includes(SWARM_COORDINATOR_NAME)) {
    throw new SwarmError(
      'INVALID_REQUEST',
      'A worker blocker must mention coordinator so the coordinator is woken to resolve it.',
    );
  }
}
