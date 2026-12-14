import {
  SWARM_DELTA_KEEP_RECENT_POSTS,
  SWARM_DELTA_MAX_CHARS,
  SWARM_DELTA_MAX_POSTS,
  type SwarmBoardMessage,
  type SwarmMemberRecord,
} from './contracts.js';

function isAddressedTo(
  message: SwarmBoardMessage,
  memberName: string,
  lookupSender: (seq: number) => string | null | undefined,
): boolean {
  if (message.mentions.includes(memberName) || message.mentions.includes('all')) {
    return true;
  }
  // A review parent is a version reference, not an implicit second recipient.
  if (message.review) return false;
  if (message.sender === null && message.mentions.length === 0) {
    return true;
  }
  if (
    message.replyToSeq !== null &&
    message.sender !== memberName &&
    lookupSender(message.replyToSeq) === memberName
  ) {
    return true;
  }
  return false;
}

/** Folded messages stay on the board. Only their count and sequence bounds enter a turn. */
export function foldDelta(
  unread: SwarmBoardMessage[],
  member: Pick<SwarmMemberRecord, 'name' | 'role'>,
  lookupSender: (seq: number) => string | null | undefined,
  audience: 'board' | 'inbox' = 'board',
  isolateReviews = false,
): { nextReviewSeq?: number; kept: SwarmBoardMessage[]; foldedCount: number; foldedBodyChars: number; foldedSeqRange: [number, number] | null } {
  let first = Infinity;
  let last = -Infinity;
  let foldedBodyChars = 0;
  let foldedCount = 0;
  let nextReviewSeq: number | undefined;
  let hasSubmission = false;
  const fold = ({ seq, body }: SwarmBoardMessage) => {
    foldedCount++;
    foldedBodyChars += body.length;
    first = Math.min(first, seq);
    last = Math.max(last, seq);
  };
  const relevant: SwarmBoardMessage[] = [];
  // Only accepted review transitions supersede a parent. Do not collapse by sender,
  // revision label or recency: one artifact can have several independent reviews.
  const advanced = new Set<number>();
  if (audience === 'inbox') {
    for (const step of unread) {
      if (step.review && !step.reviewUndelivered && step.replyToSeq != null) advanced.add(step.replyToSeq);
    }
  }
  let chars = 0;
  for (const message of unread) {
    if (audience === 'inbox' && (message.reviewUndelivered || (message.review && advanced.has(message.seq)))) {
      fold(message);
      continue;
    }
    const coordinator = member.role === 'coordinator';
    // Board readers keep global visibility. Model turns only need direct traffic and escalations.
    const global = coordinator && (audience === 'board' || message.kind === 'blocker' ||
      message.priority === 'urgent' || (message.mentions.length === 0 &&
        (message.kind === 'question' || message.kind === 'result')));
    if (!global && !isAddressedTo(message, member.name, lookupSender)) {
      fold(message);
      continue;
    }
    // Filter superseded steps across the full tail, but charge only this delivery.
    if (isolateReviews && message.review?.action === 'submit' && message.review.reviewer === member.name) {
      if (hasSubmission) {
        nextReviewSeq = message.seq;
        break;
      }
      hasSubmission = true;
    }
    relevant.push(message);
    chars += message.body.length;
  }

  // Apply the recent window to relevant messages only, so peer chatter never displaces a reply.
  let kept = relevant;
  if (relevant.length > SWARM_DELTA_MAX_POSTS || chars > SWARM_DELTA_MAX_CHARS) {
    const recentFrom = relevant.length - SWARM_DELTA_KEEP_RECENT_POSTS;
    kept = relevant.filter((message, index) => {
      if (index >= recentFrom || message.sender === null ||
          message.kind === 'brief' || message.kind === 'directive' ||
          (audience === 'inbox' && (message.kind === 'blocker' || message.priority === 'urgent')) ||
          message.mentions.includes(member.name) || message.mentions.includes('all')) return true;
      fold(message);
      return false;
    });
  }
  return { kept, foldedCount, foldedBodyChars, foldedSeqRange: foldedCount ? [first, last] : null,
    ...(nextReviewSeq !== undefined ? { nextReviewSeq } : {}) };
}
