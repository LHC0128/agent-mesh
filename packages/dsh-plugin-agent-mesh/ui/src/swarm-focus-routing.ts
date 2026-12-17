/**
 * Focus-aware board routing for the left main conversation (#15).
 *
 * A running swarm has exactly one operator send path: one board `/send`. The conversation the
 * operator is in decides the recipient (the focused member, else the coordinator); a `@name`
 * written in the body is only a reference and never reroutes the message. Nothing in this module
 * spawns a member: a lone `@Agent` chip is a slot preference carried by that same board message,
 * never an implicit direct dispatch. The per-member state checks only decide the feedback and
 * whether sending is useful.
 */
import type { SwarmMemberRecord } from './contracts.js';
import { SWARM_COORDINATOR } from './swarm-shared.js';
import { tr } from './i18n/index.js';

export type SwarmFocusSendGate = 'ready' | 'queued' | 'blocked';
export type SwarmFocusBlockReason = 'killed' | 'stopped' | 'proposed';

export interface SwarmFocusSendPlan {
  /** Names handed to `/send` as `mentions`; always exactly the focused recipient. */
  mentions: string[];
  gate: SwarmFocusSendGate;
  blockReason: SwarmFocusBlockReason | null;
  /** Addressed recipient, used for the target's own state feedback. */
  target: SwarmMemberRecord | null;
  /** State-derived hint shown before sending, or instead of sending when blocked. */
  hint: string;
  /** Confirmation shown after `/send` resolves; empty when the plan is blocked. */
  confirmation: string;
}

/** Members a user-origin post can actually wake; a paused member waits for an explicit resume. */
export function canWakeMember(member: SwarmMemberRecord): boolean {
  return member.state !== 'killed' && member.state !== 'stopped' && member.state !== 'proposed';
}

function blockReasonOf(member: SwarmMemberRecord): SwarmFocusBlockReason | null {
  if (member.state === 'killed') return 'killed';
  if (member.state === 'stopped') return 'stopped';
  if (member.state === 'proposed') return 'proposed';
  return null;
}

function addressed(member: SwarmMemberRecord): string {
  return member.name === SWARM_COORDINATOR ? '@coordinator' : `@${member.name}`;
}

function oneLine(value: string | null | undefined, fallback: string): string {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text) return fallback;
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
}

/**
 * Resolves the current focus into the board call the left pane must make.
 *
 * Rules, in order:
 * 1. the recipient is the focused member, falling back to the coordinator;
 * 2. a target that can never wake (`killed` / `stopped` / `proposed`) blocks the send;
 * 3. a single working target is honest about queueing: the board cursor delivers it when the turn
 *    ends, so the composer says 入队 instead of pretending the message was delivered;
 * 4. a failed target keeps the failure reason visible and allows a retry that wakes it again.
 */
export function planFocusedSend(
  members: readonly SwarmMemberRecord[] | undefined,
  focusMember: SwarmMemberRecord | null | undefined,
): SwarmFocusSendPlan {
  const roster = Array.isArray(members) ? [...members] : [];
  const coordinator =
    roster.find((member) => member.role === 'coordinator') ||
    roster.find((member) => member.name === SWARM_COORDINATOR) ||
    null;
  const focused =
    focusMember && roster.some((member) => member.name === focusMember.name)
      ? focusMember
      : coordinator;
  const mentions = [focused?.name || SWARM_COORDINATOR];
  const targetText = focused ? addressed(focused) : '@coordinator';

  if (focused && !canWakeMember(focused)) {
    const reason = blockReasonOf(focused);
    const label =
      reason === 'killed'
        ? tr('swarm.blockedKilled')
        : reason === 'stopped'
          ? tr('swarm.blockedStopped')
          : reason === 'proposed'
            ? tr('swarm.blockedProposed')
            : tr('swarm.blockedUnwakeable');
    return {
      mentions,
      gate: 'blocked',
      blockReason: reason,
      target: focused,
      hint: tr('swarm.routeBlockedHint', { subject: addressed(focused), label }),
      confirmation: '',
    };
  }

  if (focused && focused.state === 'failed') {
    const reason = oneLine(focused.lastError, tr('swarm.reasonUnrecorded'));
    return {
      mentions,
      gate: 'ready',
      blockReason: null,
      target: focused,
      hint: tr('swarm.routeFailedHint', { member: addressed(focused), reason }),
      confirmation: tr('swarm.routeFailedConfirm', { target: targetText, member: addressed(focused), reason }),
    };
  }

  if (focused && (focused.state === 'working' || focused.state === 'queued')) {
    return {
      mentions,
      gate: 'queued',
      blockReason: null,
      target: focused,
      hint: tr('swarm.routeBusyHint', { member: addressed(focused) }),
      confirmation: tr('swarm.routeBusyConfirm', { member: addressed(focused) }),
    };
  }

  return {
    mentions,
    gate: 'ready',
    blockReason: null,
    target: focused,
    hint: tr('swarm.routeWakeHint', { target: targetText }),
    confirmation: tr('swarm.routeSentConfirm', { target: targetText }),
  };
}
