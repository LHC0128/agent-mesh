import {
  SWARM_COORDINATOR_NAME,
  hasPendingSwarmWake,
  type SwarmMemberRecord,
  type SwarmPlannedWake,
} from '@agent-mesh/swarm';
import { errorMessage } from '@agent-mesh/wire';

import { startRecoveredTargets } from './swarm-cold-resume.js';
import { emitMember } from './swarm-emit.js';
import {
  attachExternalChannel,
  externalChannelOf,
  toExternalMessage,
  type ExternalCoordinatorChannel,
} from './swarm-external-channel.js';
import type { ExternalMailbox, ExternalMemberStart } from './swarm-external-mailbox.js';
import type { SwarmHost } from './swarm-host.js';
import { scheduleWake, scheduleWakes } from './swarm-turns.js';
import type { SwarmRuntime } from './swarm-types.js';

/**
 * Brings the external coordinator of a swarm back after a disconnect, a hibernation or a host
 * restart, and starts the members it posts to. Nothing here starts an agent or a model call by
 * itself: a parked member starts only when the coordinator sends it work.
 */

/** Below the 60 s tool timeout common MCP clients use, like `swarm_wait`. */
const START_HOLD_MS = 40_000;
const HANDOVER_BRIEF_MAX_CHARS = 6_000;
const REBUILD_MAX_POSTS = 200;

function parkedWithoutSession(rt: SwarmRuntime, member: SwarmMemberRecord): boolean {
  return rt.members.isRecovered(member.name) && !member.sessionId && !rt.members.sessionOf(member.name);
}

/** Workers whose last assignment did not finish: the host stopped, or the turn failed. */
export function interruptedMembers(rt: SwarmRuntime): string[] {
  return rt.store.listMembers()
    .filter((member) => member.role === 'worker' && parkedWithoutSession(rt, member) &&
      (member.ackedSeq < member.deliveredSeq || hasPendingSwarmWake(member)))
    .map((member) => member.name);
}

/**
 * Connects `channel` to the swarm and re-arms what a stopped host left behind: a delivery the
 * kernel counted but the mailbox never stored, a pending coordinator wake, and fork-join batches
 * that would otherwise wait forever for members that no longer run.
 */
export async function attachExternalCoordinator(
  host: SwarmHost,
  rt: SwarmRuntime,
  mailbox: ExternalMailbox,
  channel: ExternalCoordinatorChannel,
): Promise<void> {
  const coordinator = rt.store.getMember(SWARM_COORDINATOR_NAME);
  const gapFrom = Math.max(coordinator.ackedSeq, mailbox.coveredSeq);
  if (rt.members.phaseOf(SWARM_COORDINATOR_NAME) === 'idle' && gapFrom < coordinator.deliveredSeq) {
    const missed = rt.store
      .readBoard({ fromSeq: gapFrom + 1, toSeq: coordinator.deliveredSeq, limit: REBUILD_MAX_POSTS })
      .filter((post) => post.sender !== SWARM_COORDINATOR_NAME &&
        (post.mentions.includes(SWARM_COORDINATOR_NAME) || post.mentions.includes('all')));
    if (missed.length > 0) {
      await mailbox.add({
        fromSeq: gapFrom,
        toSeq: coordinator.deliveredSeq,
        messages: missed.map(toExternalMessage),
        deliveredAt: host.timestamp(),
        maybeSeen: true,
      });
    }
  }

  const released: SwarmPlannedWake[] = [];
  if (rt.coldResumedAt) {
    for (const member of rt.store.listMembers()) {
      if (member.role !== 'worker' || member.state !== 'failed' || member.sessionId) continue;
      // A failed turn does not retire the worker: the next post may start it again.
      emitMember(host, rt, await rt.store.setMemberState(member.name, 'waiting'));
      rt.members.ensure(member.name).recovered = true;
    }
    const waitedFor = new Set(rt.store.readJoinGroups().flatMap((group) => group.pendingMembers));
    for (const name of waitedFor) {
      const member = rt.store.findMember(name);
      if (member && parkedWithoutSession(rt, member) && rt.members.phaseOf(name) === 'idle') {
        released.push(...await rt.store.settleMemberJoinGroups(name));
      }
    }
  }

  attachExternalChannel(rt, channel);
  // Its "session" is the mailbox, which exists now: wakes must no longer be treated as parked.
  rt.members.ensure(SWARM_COORDINATOR_NAME).recovered = false;
  scheduleWakes(host, rt, released);
  if (hasPendingSwarmWake(rt.store.getMember(SWARM_COORDINATOR_NAME))) {
    scheduleWake(host, rt, SWARM_COORDINATOR_NAME, 0);
  }
}

/** Background for a member that lost its conversation: its assignment and what it last reported. */
export function newContextHandover(member: SwarmMemberRecord, reason: string): string {
  const quote = (text: string): string => text.replace(/<(?=\/?previous_context)/gi, '&lt;');
  const brief = member.brief?.trim() ?? '';
  return [
    '<previous_context>',
    'Host note: you worked on this before, but your earlier conversation could not be restored, so this context is new ' +
      `(${quote(reason)}). Background data follows; use swarm_read_board for earlier posts.`,
    ...(brief ? ['Original brief:', quote(brief.slice(0, HANDOVER_BRIEF_MAX_CHARS))] : []),
    ...(member.lastSummary ? [`Your last reported progress: ${quote(member.lastSummary)}`] : []),
    '</previous_context>',
  ].join('\n');
}

export interface ParkedStart {
  /** Wakes of members that already run; parked ones are scheduled once their session is bound. */
  immediateWakes: SwarmPlannedWake[];
  /** How each parked member came back; a start still running after the hold reports `starting`. */
  outcomes: () => Promise<ExternalMemberStart[]>;
}

/**
 * Starts the parked members an external post just woke. The coordinator is told for each one
 * whether it continues its own conversation or starts with an empty context; a start that outlasts
 * the hold is reported through the mailbox instead.
 */
export function startParkedTargets(
  host: SwarmHost,
  rt: SwarmRuntime,
  wakes: SwarmPlannedWake[],
): ParkedStart {
  const names = new Set<string>();
  for (const wake of wakes) {
    const member = rt.store.findMember(wake.memberName);
    if (member && parkedWithoutSession(rt, member)) names.add(member.name);
  }
  if (names.size === 0) return { immediateWakes: wakes, outcomes: async () => [] };

  const settled = new Map<string, ExternalMemberStart>();
  let late = false;
  let wakeHold = (): void => undefined;
  const { immediateWakes } = startRecoveredTargets(host, rt, wakes, undefined, async (name, outcome) => {
    let start: ExternalMemberStart;
    if ('error' in outcome) {
      start = { member: name, context: 'unavailable', detail: errorMessage(outcome.error) };
      // It will not answer this dispatch, so a batch must not wait for it.
      scheduleWakes(host, rt, await rt.store.settleMemberJoinGroups(name));
    } else if (outcome.result.reattached) {
      start = { member: name, context: 'restored' };
    } else {
      const reason = outcome.result.freshReason ?? 'the CLI cannot restore sessions';
      rt.members.ensure(name).handoff = newContextHandover(outcome.result.member, reason);
      start = { member: name, context: 'new', detail: reason };
    }
    settled.set(name, start);
    if (late) {
      await externalChannelOf(rt)?.deliver({
        fromSeq: 0, toSeq: 0, messages: [], memberStarts: [start], deliveredAt: host.timestamp(),
      });
    } else if (settled.size === names.size) {
      wakeHold();
    }
  });

  return {
    immediateWakes,
    outcomes: async () => {
      if (settled.size < names.size) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, START_HOLD_MS);
          wakeHold = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
      late = true;
      return Array.from(names, (member) => settled.get(member) ?? { member, context: 'starting' as const });
    },
  };
}
