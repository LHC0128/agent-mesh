/**
 * Fork-Join completion notices: host-side records of workers that left a barrier without a
 * barrier-closing board post (silent end, failure, cancellation or kill). They live beside the
 * board cursor so an owner is woken and told who finished even when no board sequence advanced.
 */
import {
  SWARM_PENDING_JOIN_COMPLETIONS_MAX,
  sanitizeMemberSummary,
  type SwarmJoinCompletion,
  type SwarmJoinCompletionOutcome,
  type SwarmJoinGroup,
  type SwarmMemberRecord,
} from './contracts.js';

export function cloneJoinCompletion(notice: SwarmJoinCompletion): SwarmJoinCompletion {
  return { ...notice };
}

/** Best outcome available from persisted member state (used for legacy groups and kills). */
export function inferJoinCompletionOutcome(
  member: SwarmMemberRecord | undefined,
): SwarmJoinCompletionOutcome {
  if (member?.state === 'killed') return 'killed';
  if (member?.state === 'failed') return 'failed';
  return 'succeeded';
}

/** Explicit turn outcome when present, otherwise the outcome visible on the settled member. */
export function resolveJoinCompletionOutcome(
  member: SwarmMemberRecord | undefined,
  outcome?: SwarmJoinCompletionOutcome,
): SwarmJoinCompletionOutcome {
  return outcome === 'succeeded' || outcome === 'failed' || outcome === 'cancelled'
    ? outcome
    : inferJoinCompletionOutcome(member);
}

/** Builds one bounded notice from data already persisted on the member (zero model calls). */
export function buildJoinCompletion(
  memberName: string,
  member: SwarmMemberRecord | undefined,
  outcome: SwarmJoinCompletionOutcome,
  completedAt: string,
): SwarmJoinCompletion {
  const raw = outcome === 'failed' || outcome === 'killed'
    ? member?.lastError ?? member?.lastSummary ?? null
    : member?.lastSummary ?? null;
  return {
    memberName,
    outcome,
    detail: sanitizeMemberSummary(raw),
    completedAt,
  };
}

/**
 * Notices this group still owes its owner. Groups created by current code initialize the list to
 * []; only a persisted pre-notice group falls back to reporting its completed members.
 */
export function joinGroupNotices(
  group: SwarmJoinGroup,
  findMember: (name: string) => SwarmMemberRecord | undefined,
): SwarmJoinCompletion[] {
  if (group.unpostedCompletions !== undefined) {
    return group.unpostedCompletions.map(cloneJoinCompletion);
  }
  return group.completedMembers.map((name) => {
    const member = findMember(name);
    return buildJoinCompletion(
      name,
      member,
      inferJoinCompletionOutcome(member),
      group.updatedAt,
    );
  });
}

/** Records one worker that settled the barrier through turn end/failure/kill rather than a post. */
export function recordUnpostedCompletion(
  group: SwarmJoinGroup,
  memberName: string,
  member: SwarmMemberRecord | undefined,
  outcome: SwarmJoinCompletionOutcome,
  completedAt: string,
  findMember: (name: string) => SwarmMemberRecord | undefined,
): void {
  const prior = group.unpostedCompletions !== undefined
    ? group.unpostedCompletions.map(cloneJoinCompletion)
    : group.completedMembers
      .filter((name) => name !== memberName)
      .map((name) => {
        const completed = findMember(name);
        return buildJoinCompletion(
          name,
          completed,
          inferJoinCompletionOutcome(completed),
          group.updatedAt,
        );
      });
  group.unpostedCompletions = [
    ...prior.filter((notice) => notice.memberName !== memberName),
    buildJoinCompletion(memberName, member, outcome, completedAt),
  ].slice(-SWARM_PENDING_JOIN_COMPLETIONS_MAX);
}

/** Re-adding a member to a group makes any earlier settlement notice for it stale. */
export function clearJoinCompletion(group: SwarmJoinGroup, memberName: string): void {
  if (group.unpostedCompletions === undefined) return;
  group.unpostedCompletions = group.unpostedCompletions.filter(
    (notice) => notice.memberName !== memberName,
  );
}

/** Queues notices for the owner without consuming any board sequence or cursor. */
export function appendJoinCompletions(
  owner: SwarmMemberRecord,
  notices: readonly SwarmJoinCompletion[],
): void {
  if (notices.length === 0) return;
  owner.pendingJoinCompletions = [
    ...(owner.pendingJoinCompletions ?? []),
    ...notices.map(cloneJoinCompletion),
  ].slice(-SWARM_PENDING_JOIN_COMPLETIONS_MAX);
}

/** Puts notices consumed by a turn that was never dispatched back in front of newer ones. */
export function restoreJoinCompletions(
  owner: SwarmMemberRecord,
  notices: readonly SwarmJoinCompletion[] | undefined,
): void {
  if (!notices?.length) return;
  owner.pendingJoinCompletions = [
    ...notices.map(cloneJoinCompletion),
    ...(owner.pendingJoinCompletions ?? []),
  ].slice(-SWARM_PENDING_JOIN_COMPLETIONS_MAX);
}
