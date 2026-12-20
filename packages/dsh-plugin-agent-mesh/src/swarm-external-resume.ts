import {
  SWARM_COORDINATOR_NAME,
  SWARM_MAX_BODY_CHARS,
  hasPendingSwarmWake,
  type SwarmPlannedWake,
} from '@agent-mesh/swarm';
import { errorMessage } from '@agent-mesh/wire';

import { isParkedWithoutSession, startRecoveredTargets } from './swarm-cold-resume.js';
import {
  attachExternalChannel,
  externalChannelOf,
  toExternalMessage,
  type ExternalCoordinatorChannel,
} from './swarm-external-channel.js';
import type { ExternalMailbox, ExternalMemberStart } from './swarm-external-mailbox.js';
import type { SwarmHost } from './swarm-host.js';
import { afterPost, scheduleWake, scheduleWakes } from './swarm-turns.js';
import type { SwarmRuntime } from './swarm-types.js';

/**
 * Brings the external coordinator of a swarm back after a disconnect, a hibernation or a host
 * restart, and starts the members it posts to. Nothing here starts an agent or a model call by
 * itself: a parked member starts only when the coordinator sends it work.
 */

/** Below the 60 s tool timeout common MCP clients use, like `swarm_wait`. */
const START_HOLD_MS = 40_000;
const REBUILD_MAX_POSTS = 200;

/** Workers whose last assignment did not finish: the host stopped, or the turn failed. */
export function interruptedMembers(rt: SwarmRuntime): string[] {
  return rt.store.listMembers()
    .filter((member) => member.role === 'worker' && isParkedWithoutSession(rt, member) &&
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
    const waitedFor = new Set(rt.store.readJoinGroups().flatMap((group) => group.pendingMembers));
    for (const name of waitedFor) {
      const member = rt.store.findMember(name);
      if (member && isParkedWithoutSession(rt, member) && rt.members.phaseOf(name) === 'idle') {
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

export interface ParkedStart {
  /** Wakes of members that already run; parked ones are scheduled once their session is bound. */
  immediateWakes: SwarmPlannedWake[];
  /** How each parked member came back; a start still running after the hold reports `starting`. */
  outcomes: () => Promise<ExternalMemberStart[]>;
}

/**
 * Starts the parked members a coordinator's post just woke. The coordinator is told for each one
 * whether it continues its own conversation or starts with an empty context. A start that outlasts
 * the hold is reported later: through the mailbox of an external coordinator, while an internal one
 * only hears about a failure, as a board notice.
 */
export function startParkedTargets(
  host: SwarmHost,
  rt: SwarmRuntime,
  wakes: SwarmPlannedWake[],
): ParkedStart {
  const names = new Set<string>();
  for (const wake of wakes) {
    const member = rt.store.findMember(wake.memberName);
    if (member && isParkedWithoutSession(rt, member)) names.add(member.name);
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
      start = { member: name, context: 'new', detail: outcome.result.freshReason ?? 'the CLI cannot restore sessions' };
    }
    settled.set(name, start);
    if (late) {
      const external = externalChannelOf(rt);
      if (external) {
        await external.deliver({
          fromSeq: 0, toSeq: 0, messages: [], memberStarts: [start], deliveredAt: host.timestamp(),
        });
      } else if (start.context === 'unavailable' && !rt.closing) {
        afterPost(host, rt, await rt.store.post({
          caller: null,
          kind: 'blocker',
          body: `Host notice: @${name} could not be started and did not receive your message: ${start.detail ?? ''}`.slice(0, SWARM_MAX_BODY_CHARS),
          mentions: [SWARM_COORDINATOR_NAME],
        }));
      }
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
