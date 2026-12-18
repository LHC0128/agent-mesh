import {
  SWARM_COORDINATOR_NAME,
  SWARM_DEFAULT_MAX_REVIEW_ROUNDS_PER_PAIR,
  SWARM_NON_WAKING_KINDS,
  SWARM_PEER_WAKE_DEBOUNCE_MS,
  SWARM_RATE_LIMIT_MAX_WAKES,
  SWARM_RATE_LIMIT_WINDOW_MS,
  SWARM_TEXT_ONLY_HARD_PAUSE_HOPS,
  SWARM_TEXT_ONLY_SOFT_WARN_HOPS,
  SwarmError,
  canonicalPairKey,
  type SwarmBoardMessage,
  type SwarmBreaker,
  type SwarmJoinGroup,
  type SwarmLoopEdge,
  type SwarmMemberRecord,
  type SwarmPlannedWake,
  type SwarmRecord,
  type SwarmSkippedWake,
} from './contracts.js';
import { appendJoinCompletions, joinGroupNotices } from './join-completions.js';
import { effectivePairHardCap, rollHopWindow } from './loop-edges.js';

export interface SwarmRouteInput {
  swarm: SwarmRecord;
  members: SwarmMemberRecord[];
  edges: SwarmLoopEdge[];
  joinGroups?: SwarmJoinGroup[];
  message: SwarmBoardMessage;
  now: number;
  userOrigin: boolean;
}

export interface SwarmRouteResult {
  planned: SwarmPlannedWake[];
  skipped: SwarmSkippedWake[];
  breakers: SwarmBreaker[];
  warnings: string[];
  budgetExhausted: boolean;
  /** True when routing changed a member, an edge or the swarm record (callers use it to skip state writes). */
  mutated: boolean;
}

function findMember(members: SwarmMemberRecord[], name: string): SwarmMemberRecord | undefined {
  return members.find((m) => m.name === name);
}

function getOrCreateEdge(
  edges: SwarmLoopEdge[],
  pairKey: string,
  nowIso: string,
): { edge: SwarmLoopEdge; created: boolean } {
  let edge = edges.find((e) => e.pairKey === pairKey);
  if (!edge) {
    edge = {
      pairKey,
      textOnlyStreak: 0,
      totalHops: 0,
      hopWindowStartedAt: nowIso,
      reviewRounds: 0,
      paused: false,
      pauseReason: null,
      updatedAt: nowIso,
    };
    edges.push(edge);
    return { edge, created: true };
  }
  return { edge, created: false };
}

function resolveLoopPolicy(swarm: SwarmRecord): {
  textOnlySoftWarnHops: number;
  textOnlyHardPauseHops: number;
  /** `null` when the operator turned the pair cap off. */
  pairHardCap: number | null;
  maxReviewRoundsPerPair: number;
} {
  const policy = swarm.loopPolicy;
  const posInt = (value: number | undefined, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback;
  return {
    textOnlySoftWarnHops: posInt(policy?.textOnlySoftWarnHops, SWARM_TEXT_ONLY_SOFT_WARN_HOPS),
    textOnlyHardPauseHops: posInt(policy?.textOnlyHardPauseHops, SWARM_TEXT_ONLY_HARD_PAUSE_HOPS),
    pairHardCap: effectivePairHardCap(policy),
    maxReviewRoundsPerPair: posInt(
      policy?.maxReviewRoundsPerPair,
      SWARM_DEFAULT_MAX_REVIEW_ROUNDS_PER_PAIR,
    ),
  };
}

function isRateLimited(
  member: SwarmMemberRecord,
  now: number,
): { limited: boolean; mutated: boolean } {
  const recent = member.recentWakeAt.filter((t) => now - t < SWARM_RATE_LIMIT_WINDOW_MS);
  const mutated = recent.length !== member.recentWakeAt.length;
  if (mutated) member.recentWakeAt = recent;
  return { limited: recent.length >= SWARM_RATE_LIMIT_MAX_WAKES, mutated };
}

function resolveTargets(
  input: SwarmRouteInput,
): { targets: SwarmMemberRecord[]; skipped: SwarmSkippedWake[] } {
  const { message, members, userOrigin } = input;
  const sender = message.sender;
  const skipped: SwarmSkippedWake[] = [];
  const seen = new Set<string>();
  const targets: SwarmMemberRecord[] = [];

  const wantsAll = message.mentions.includes('all');
  if (wantsAll) {
    const senderMember = sender ? findMember(members, sender) : null;
    const allowed = userOrigin || sender === null || senderMember?.depth === 0;
    if (!allowed) {
      throw new SwarmError(
        'SCOPE_DENIED',
        'Only the coordinator or the user may mention "all".',
      );
    }
    for (const member of members) {
      if (member.name === sender || seen.has(member.name)) continue;
      seen.add(member.name);
      targets.push(member);
    }
    return { targets, skipped };
  }

  for (const name of message.mentions) {
    if (name === sender || seen.has(name)) continue;
    seen.add(name);
    const member = findMember(members, name);
    if (!member) {
      throw new SwarmError('NOT_FOUND', `Unknown member "${name}" in mentions.`);
    }
    targets.push(member);
  }
  return { targets, skipped };
}

function penetratesWorking(
  message: SwarmBoardMessage,
  sender: SwarmMemberRecord | null | undefined,
  userOrigin: boolean,
): boolean {
  if (message.kind === 'blocker' || message.kind === 'question') return true;
  const urgent = message.priority === 'urgent';
  if (userOrigin || message.sender === null) return urgent;
  if (sender?.role === 'coordinator') {
    return urgent || message.kind === 'directive' || message.kind === 'handoff';
  }
  return false;
}

export function routePost(input: SwarmRouteInput): SwarmRouteResult {
  const { swarm, members, edges, message, now, userOrigin } = input;
  const joinGroups = input.joinGroups ?? [];
  const planned: SwarmPlannedWake[] = [];
  const breakers: SwarmBreaker[] = [];
  const warnings: string[] = [];
  let budgetExhausted = false;
  let mutated = false;

  const { targets, skipped } = resolveTargets(input);
  const nowIso = new Date(now).toISOString();
  const sender = message.sender ? findMember(members, message.sender) : null;
  const nonWaking = SWARM_NON_WAKING_KINDS.includes(message.kind);
  const peerAuto = !userOrigin && message.sender !== null && message.kind !== 'brief';
  const limits = resolveLoopPolicy(swarm);

  for (const target of targets) {
    if (target.state === 'proposed') {
      // A proposal owns no session and must never be woken before the operator approves it.
      skipped.push({ memberName: target.name, reason: 'proposed' });
      continue;
    }
    if (target.state === 'killed') {
      skipped.push({ memberName: target.name, reason: 'killed' });
      continue;
    }
    if (nonWaking) {
      skipped.push({ memberName: target.name, reason: 'non_waking_kind' });
      continue;
    }

    if (peerAuto) {
      const pairKey = canonicalPairKey(message.sender as string, target.name);
      const { edge, created } = getOrCreateEdge(edges, pairKey, nowIso);
      if (created) mutated = true;

      if (edge.paused) {
        skipped.push({ memberName: target.name, reason: 'edge_paused' });
        continue;
      }
      const rateLimit = isRateLimited(target, now);
      if (rateLimit.mutated) mutated = true;
      if (rateLimit.limited) {
        skipped.push({ memberName: target.name, reason: 'rate_limited' });
        continue;
      }
      if (swarm.epochWakeCount >= swarm.epochWakeLimit) {
        budgetExhausted = true;
        skipped.push({ memberName: target.name, reason: 'epoch_budget' });
        continue;
      }

      rollHopWindow(edge, now);
      edge.totalHops += 1;
      if (message.kind === 'review_request') {
        edge.reviewRounds = (edge.reviewRounds ?? 0) + 1;
      }
      edge.textOnlyStreak = sender?.lastTurnHadExternalEvidence === false ? edge.textOnlyStreak + 1 : 0;
      edge.updatedAt = nowIso;
      mutated = true;

      if (message.kind === 'review_request' && (edge.reviewRounds ?? 0) > limits.maxReviewRoundsPerPair) {
        edge.paused = true;
        edge.pauseReason = 'REVIEW_ROUND_CAP';
        breakers.push({
          pairKey,
          reason: 'REVIEW_ROUND_CAP',
          escalatedTo: SWARM_COORDINATOR_NAME,
        });
        skipped.push({ memberName: target.name, reason: 'review_round_cap' });
        continue;
      }
      if (limits.pairHardCap !== null && edge.totalHops > limits.pairHardCap) {
        edge.paused = true;
        edge.pauseReason = 'PAIR_HARD_CAP';
        breakers.push({ pairKey, reason: 'PAIR_HARD_CAP', escalatedTo: SWARM_COORDINATOR_NAME });
        skipped.push({ memberName: target.name, reason: 'pair_hard_cap' });
        continue;
      }
      if (edge.textOnlyStreak >= limits.textOnlyHardPauseHops) {
        edge.paused = true;
        edge.pauseReason = 'PING_PONG_TEXT_ONLY';
        breakers.push({
          pairKey,
          reason: 'PING_PONG_TEXT_ONLY',
          escalatedTo: SWARM_COORDINATOR_NAME,
        });
        skipped.push({ memberName: target.name, reason: 'text_only_hard_pause' });
        continue;
      }
      if (edge.textOnlyStreak >= limits.textOnlySoftWarnHops) {
        warnings.push(
          `Pair ${pairKey} reached ${edge.textOnlyStreak} consecutive text-only hops; converge or attach evidence.`,
        );
      }
    }

    let releasedJoin = false;
    const canJoinHold =
      !userOrigin &&
      sender != null &&
      message.priority !== 'urgent' &&
      message.kind !== 'brief' &&
      message.kind !== 'blocker' &&
      message.kind !== 'question';
    if (canJoinHold && sender && joinGroups.length > 0) {
      const senderName = sender.name;
      const matched = joinGroups.filter(
        (group) => group.owner === target.name && group.pendingMembers.includes(senderName),
      );
      if (matched.length > 0) {
        const released = new Set<SwarmJoinGroup>();
        for (const group of matched) {
          group.pendingMembers = group.pendingMembers.filter((name) => name !== senderName);
          if (!group.completedMembers.includes(senderName)) {
            group.completedMembers.push(senderName);
          }
          group.heldWakeSeq = Math.max(group.heldWakeSeq, message.seq);
          group.updatedAt = nowIso;
          mutated = true;
          if (group.pendingMembers.length === 0 && target.state !== 'working') {
            released.add(group);
          }
        }
        if (released.size > 0) {
          for (let i = joinGroups.length - 1; i >= 0; i -= 1) {
            const group = joinGroups[i];
            if (!group || !released.has(group)) continue;
            // A mixed batch may hold silent completions recorded before the last worker posted.
            // Hand them to the owner before deleting the group so they are not lost with it.
            appendJoinCompletions(
              target,
              joinGroupNotices(group, (name) => findMember(members, name)),
            );
            joinGroups.splice(i, 1);
          }
          releasedJoin = true;
        } else {
          skipped.push({ memberName: target.name, reason: 'join_barrier' });
          continue;
        }
      }
    }

    target.pendingWakeSeq = Math.max(target.pendingWakeSeq, message.seq);
    if (target.wakeCountedSeq < message.seq) {
      target.wakeCountedSeq = message.seq;
      if (!userOrigin) {
        swarm.epochWakeCount += 1;
      }
    }
    target.recentWakeAt.push(now);
    target.updatedAt = nowIso;
    mutated = true;

    const reason: SwarmPlannedWake['reason'] = releasedJoin
      ? 'join'
      : message.kind === 'brief'
        ? 'brief'
        : userOrigin
          ? 'user'
          : message.priority === 'urgent'
            ? 'urgent'
            : 'mention';
    const delayMs =
      releasedJoin || userOrigin || message.kind === 'brief' || message.priority === 'urgent'
        ? 0
        : SWARM_PEER_WAKE_DEBOUNCE_MS;

    const penetrate = penetratesWorking(message, sender, userOrigin);
    planned.push({
      memberName: target.name,
      delayMs,
      reason,
      fromSeq: target.deliveredSeq,
      ...(penetrate ? { penetrate: true as const } : {}),
    });
  }

  return { planned, skipped, breakers, warnings, budgetExhausted, mutated };
}
