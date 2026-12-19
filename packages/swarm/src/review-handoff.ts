import { SWARM_COORDINATOR_NAME, SwarmError, type SwarmBoardMessage, type SwarmMemberRecord,
  type SwarmReview } from './contracts.js';
import type { SwarmPostInput } from './post-rules.js';

function invalid(reason: string): never {
  throw new SwarmError('INVALID_REQUEST', reason);
}

/** The assignment post is the task ID. Each step consumes one exact, immutable predecessor. */
export function resolveReview(
  input: SwarmPostInput,
  members: ReadonlyMap<string, SwarmMemberRecord>,
  nextSeq: number,
  read: (seq: number) => SwarmBoardMessage | null,
  advanced: (seq: number) => boolean,
  reviewTaskOf: (reviewer: string) => number | null,
): { review: SwarmReview; target: string } | undefined {
  const { caller, reviewer, reviewAction, replyToSeq, artifactRef } = input;
  if (reviewer === undefined && reviewAction === undefined && artifactRef === undefined) return;
  if (!caller || input.joinGroup !== undefined || input.priority === 'urgent') {
    invalid('Review handoffs require a member, normal priority and no wake="all".');
  }
  const participant = (name: string) => {
    const member = members.get(name);
    if (!member || ['killed', 'stopped', 'failed', 'proposed'].includes(member.state)) {
      throw new SwarmError('STATE_CONFLICT', `Review participant ${name} is unavailable.`);
    }
    return member;
  };
  participant(caller);
  if (reviewer !== undefined) {
    if (caller !== SWARM_COORDINATOR_NAME) throw new SwarmError('SCOPE_DENIED', 'Only coordinator assigns reviews.');
    if (input.kind !== 'directive' || input.mentions?.length !== 1 || replyToSeq != null ||
        reviewAction !== undefined || artifactRef !== undefined) {
      invalid('Assign with kind=directive, one owner mention and reviewer only.');
    }
    const [owner] = input.mentions ?? [];
    if (owner === undefined) return invalid('Assign with kind=directive, one owner mention and reviewer only.');
    if (owner === reviewer || participant(owner).role !== 'worker' || participant(reviewer).role !== 'worker' ||
        participant(reviewer).permission !== 'read_only') {
      invalid('Choose distinct workers and a read_only reviewer.');
    }
    // One reviewer, one task: its session would carry the earlier verdict into the next review.
    const bound = reviewTaskOf(reviewer);
    if (bound !== null) {
      throw new SwarmError('CONFLICT', `Reviewer ${reviewer} already has review #${bound}; assign a new read_only worker so this review stays independent.`);
    }
    return { review: { taskSeq: nextSeq, owner, reviewer, action: 'assign' }, target: owner };
  }
  if (!replyToSeq || !Number.isSafeInteger(replyToSeq) || replyToSeq < 1) {
    if (artifactRef !== undefined && reviewAction === undefined) {
      invalid(
        'artifact_ref only applies to a review step assigned by the coordinator. ' +
        'For a plain result, omit artifact_ref/review_action, use kind=result with mentions=["coordinator"], and put the commit hash in the body.',
      );
    }
    invalid(
      'Review steps require reply_to_seq of the current review step (omit mentions). ' +
      'For a plain result, omit artifact_ref/review_action and mention the recipient (usually coordinator).',
    );
  }
  if (input.mentions?.length) {
    invalid(
      'Review replies omit mentions and use reply_to_seq of the current review step. ' +
      'For a plain result, omit artifact_ref/review_action and mention the recipient (usually coordinator).',
    );
  }
  const parent = read(replyToSeq);
  const prior = parent?.review;
  if (!parent || !prior || !parent.mentions.includes(caller) || prior.action === 'pass') {
    if (!prior) {
      invalid(
        `reply_to_seq #${replyToSeq} is not an assigned review step; plain results omit review_action/artifact_ref and mention the recipient (usually coordinator).`,
      );
    }
    throw new SwarmError('SCOPE_DENIED', 'Not your actionable review step.');
  }
  if (advanced(replyToSeq)) throw new SwarmError('CONFLICT', 'Review step already consumed.');
  const { taskSeq, owner, reviewer: judge } = prior;
  if (prior.action === 'assign' || prior.action === 'changes') {
    if (caller !== owner || reviewAction !== 'submit' || input.kind !== 'review_request' ||
        participant(judge).permission !== 'read_only' || typeof artifactRef !== 'string' ||
        !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/.test(artifactRef)) {
      invalid('Owner must submit a review_request with a versioned artifact_ref (1–128 characters).');
    }
    if (artifactRef === prior.artifactRef) invalid('Resubmit a new revision after changes.');
    return { review: { taskSeq, owner, reviewer: judge, action: 'submit', artifactRef }, target: judge };
  }
  if (prior.action !== 'submit' || caller !== judge || artifactRef !== undefined ||
      !((reviewAction === 'pass' && input.kind === 'result') ||
        (reviewAction === 'changes' && input.kind === 'handoff'))) {
    invalid('Reviewer must use result/pass or handoff/changes for this submission.');
  }
  const target = reviewAction === 'pass' ? SWARM_COORDINATOR_NAME : owner;
  participant(target);
  return { review: { ...prior, action: reviewAction }, target };
}
