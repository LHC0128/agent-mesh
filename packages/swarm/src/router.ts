import {
  SWARM_COORDINATOR_NAME,
  SWARM_DEFAULT_PAIR_HARD_CAP,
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
  type SwarmLoopEdge,
  type SwarmMemberRecord,
  type SwarmPlannedWake,
  type SwarmRecord,
  type SwarmSkippedWake,
} from './contracts.js';

export interface SwarmRouteInput {
  swarm: SwarmRecord;
  members: SwarmMemberRecord[];
  edges: SwarmLoopEdge[];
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
}

function findMember(members: SwarmMemberRecord[], name: string): SwarmMemberRecord | undefined {
  return members.find((m) => m.name === name);
}

function getOrCreateEdge(
  edges: SwarmLoopEdge[],
  pairKey: string,
  nowIso: string,
): SwarmLoopEdge {
  let edge = edges.find((e) => e.pairKey === pairKey);
  if (!edge) {
    edge = {
      pairKey,
      textOnlyStreak: 0,
      totalHops: 0,
      paused: false,
      pauseReason: null,
      updatedAt: nowIso,
    };
    edges.push(edge);
  }
  return edge;
}

function isRateLimited(member: SwarmMemberRecord, now: number): boolean {
  const recent = member.recentWakeAt.filter((t) => now - t < SWARM_RATE_LIMIT_WINDOW_MS);
  member.recentWakeAt = recent;
  return recent.length >= SWARM_RATE_LIMIT_MAX_WAKES;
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

export function routePost(input: SwarmRouteInput): SwarmRouteResult {
  const { swarm, members, edges, message, now, userOrigin } = input;
  const planned: SwarmPlannedWake[] = [];
  const breakers: SwarmBreaker[] = [];
  const warnings: string[] = [];
  let budgetExhausted = false;

  const { targets, skipped } = resolveTargets(input);
  const nowIso = new Date(now).toISOString();
  const sender = message.sender ? findMember(members, message.sender) : null;
  const nonWaking = SWARM_NON_WAKING_KINDS.includes(message.kind);
  const peerAuto = !userOrigin && message.sender !== null && message.kind !== 'brief';

  for (const target of targets) {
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
      const edge = getOrCreateEdge(edges, pairKey, nowIso);

      if (edge.paused) {
        skipped.push({ memberName: target.name, reason: 'edge_paused' });
        continue;
      }
      if (isRateLimited(target, now)) {
        skipped.push({ memberName: target.name, reason: 'rate_limited' });
        continue;
      }
      if (swarm.epochWakeCount >= swarm.epochWakeLimit) {
        budgetExhausted = true;
        skipped.push({ memberName: target.name, reason: 'epoch_budget' });
        continue;
      }

      edge.totalHops += 1;
      edge.textOnlyStreak = sender?.lastTurnHadExternalEvidence === false ? edge.textOnlyStreak + 1 : 0;
      edge.updatedAt = nowIso;

      if (edge.totalHops > SWARM_DEFAULT_PAIR_HARD_CAP) {
        edge.paused = true;
        edge.pauseReason = 'PAIR_HARD_CAP';
        breakers.push({ pairKey, reason: 'PAIR_HARD_CAP', escalatedTo: SWARM_COORDINATOR_NAME });
        skipped.push({ memberName: target.name, reason: 'pair_hard_cap' });
        continue;
      }
      if (edge.textOnlyStreak >= SWARM_TEXT_ONLY_HARD_PAUSE_HOPS) {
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
      if (edge.textOnlyStreak >= SWARM_TEXT_ONLY_SOFT_WARN_HOPS) {
        warnings.push(
          `Pair ${pairKey} reached ${edge.textOnlyStreak} consecutive text-only hops; converge or attach evidence.`,
        );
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

    const reason: SwarmPlannedWake['reason'] =
      message.kind === 'brief'
        ? 'brief'
        : userOrigin
          ? 'user'
          : message.priority === 'urgent'
            ? 'urgent'
            : 'mention';
    const delayMs =
      userOrigin || message.kind === 'brief' || message.priority === 'urgent'
        ? 0
        : SWARM_PEER_WAKE_DEBOUNCE_MS;

    planned.push({
      memberName: target.name,
      delayMs,
      reason,
      fromSeq: target.deliveredSeq,
    });
  }

  return { planned, skipped, breakers, warnings, budgetExhausted };
}
