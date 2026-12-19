import type { AcpPromptTurnResult, AcpTurnEvent } from '@agent-mesh/acp-core';
import {
  SWARM_COORDINATOR_NAME,
  sanitizeMemberSummary,
  type SwarmPostResult,
  type SwarmTurnEnvelope,
} from '@agent-mesh/swarm';

import type { SwarmHost } from './swarm-host.js';
import { owesDelivery, storeFinalReply } from './swarm-reports.js';
import type { SwarmRuntime } from './swarm-types.js';
import { errorMessage } from '@agent-mesh/wire';

/**
 * What a member's ACP turn leaves behind besides its board posts: the roster summary, and a host
 * relay on the board when the worker ended the turn without posting. All deterministic, 0 model
 * calls: the host only copies text the agent itself produced.
 */

/** Tail of the final reply kept in a relay; the board caps a body at 16000 characters. */
export const RELAY_REPLY_MAX_CHARS = 8_000;

/**
 * Deterministically extracts the member's latest progress summary from the ACP turn result: the
 * last paragraph the agent wrote. Zero model calls; the store sanitizes and caps it again before
 * it reaches the live board. `fallback` is used when the turn produced no assistant text (a
 * cancelled/failed turn), so the board still shows why the member stopped.
 */
export function deriveTurnSummary(
  turn: Pick<AcpPromptTurnResult, 'text'>,
  fallback: string | null = null,
): string | null {
  const paragraphs = (turn.text ?? '')
    .split(/\r?\n\s*\r?\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
    .filter((paragraph) => paragraph.length > 0);
  const last = paragraphs.length > 0 ? paragraphs[paragraphs.length - 1] : fallback;
  return sanitizeMemberSummary(last);
}

/** The last tool call of a turn whose permission request was refused (rejected or cancelled). */
export interface RefusedToolCall {
  title: string;
  kind: string | null;
}

/** Remembers, over one turn, the most recent tool call the agent asked for and did not get. */
export class TurnRefusals {
  private readonly requested = new Map<string, RefusedToolCall>();
  last: RefusedToolCall | null = null;

  observe(event: AcpTurnEvent): void {
    if (event.type === 'permission_requested') {
      this.requested.set(event.toolCallId, { title: event.title, kind: event.kind ?? null });
      return;
    }
    if (event.type !== 'permission_decided') return;
    const refused = event.optionKind
      ? event.optionKind.startsWith('reject')
      : event.outcome === 'cancelled' || event.outcome === 'error';
    if (refused) this.last = this.requested.get(event.toolCallId) ?? { title: '', kind: null };
  }
}

/** Who asked for this turn: the latest member that mentioned the worker, else whoever spawned it. */
function requesterOf(rt: SwarmRuntime, memberName: string, envelope: SwarmTurnEnvelope): string {
  const live = (name: string | null): name is string => {
    if (name === null || name === memberName) return false;
    const member = rt.store.findMember(name);
    return member !== undefined && member.state !== 'killed';
  };
  for (const message of [...envelope.messages].reverse()) {
    if (message.mentions.includes(memberName) && live(message.sender)) return message.sender;
  }
  const spawnedBy = rt.store.findMember(memberName)?.spawnedBy ?? null;
  return live(spawnedBy) ? spawnedBy : SWARM_COORDINATOR_NAME;
}

function relayBody(
  memberName: string,
  permission: string,
  text: string,
  cancelled: boolean,
  refused: RefusedToolCall | null,
  stored: string | null,
): string {
  const lines = [`Host relay: @${memberName} ended its turn without posting to the board.`];
  if (refused) {
    const call = refused.title ? `"${refused.title}"` : 'a tool call';
    lines.push(
      `Its ${call}${refused.kind ? ` (kind ${refused.kind})` : ''} was refused by its ${permission} permission just before.` +
        (permission === 'read_only'
          ? ' A read_only member may only read and search; some agents end the whole turn when a tool call is refused.'
          : ''),
    );
  }
  const reply = text.trim();
  if (!reply) {
    lines.push(cancelled ? 'The turn was cancelled before it wrote a reply.' : 'It wrote no reply.');
  } else if (stored) {
    lines.push('', 'Its final reply:', '', stored);
  } else if (reply.length > RELAY_REPLY_MAX_CHARS) {
    lines.push('', 'Its final reply (earlier text truncated):', '', `…${reply.slice(-RELAY_REPLY_MAX_CHARS)}`);
  } else {
    lines.push('', 'Its final reply:', '', reply);
  }
  return lines.join('\n');
}

/**
 * A worker owes its requester a board post for every turn it is woken for. When the turn ends
 * without one (the agent forgot, or aborted after a refused tool call), the board would show
 * nothing at all. The host then posts a non-waking status note addressed to the requester that
 * carries the worker's own final reply, so the result and the reason are never lost. It wakes
 * nobody, so wake batching, loop edges and the wake budget are untouched; a Fork-Join owner
 * still wakes through its completion notice and finds the note in its delta. Review steps are
 * left to the review protocol. An external coordinator has no other way to learn of it, so for it
 * the note is a delivery, unless the member's batch reports the completion anyway.
 */
export async function relayUnpostedTurn(
  host: SwarmHost,
  rt: SwarmRuntime,
  input: {
    memberName: string;
    envelope: SwarmTurnEnvelope;
    /** Board head when the turn was dispatched: any post by the worker after it counts. */
    headAtStart: number;
    text: string;
    cancelled: boolean;
    refused: RefusedToolCall | null;
  },
): Promise<SwarmPostResult | null> {
  const member = rt.store.findMember(input.memberName);
  if (!member || member.role !== 'worker' || member.state === 'killed') return null;
  // An assigned review keeps its steps between owner and reviewer, and the coordinator sees only
  // the verdict: relaying a review turn would leak the owner's work or add noise to the exchange.
  if (input.envelope.messages.some((message) => message.review && message.mentions.includes(member.name))) return null;
  const posted = rt.store.readBoard({ fromSeq: input.headAtStart + 1, sender: member.name, limit: 1 });
  if (posted.length > 0) return null;
  try {
    const requester = requesterOf(rt, member.name, input.envelope);
    const stored = await storeFinalReply(host, rt, member.name, input.text.trim());
    return await rt.store.post({
      caller: null,
      kind: requester === SWARM_COORDINATOR_NAME && owesDelivery(rt, member.name) ? 'result' : 'status_update',
      body: relayBody(member.name, member.permission, input.text, input.cancelled, input.refused, stored),
      mentions: [requester],
    });
  } catch (error) {
    host.emitWarning(
      rt.id,
      `Member "${member.name}" ended its turn without a board post, and relaying its reply failed: ${errorMessage(error)}`,
    );
    return null;
  }
}
