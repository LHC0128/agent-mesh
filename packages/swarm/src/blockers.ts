import {
  SWARM_COORDINATOR_NAME,
  type SwarmBoardMessage,
} from './contracts.js';

/**
 * A member's blocker/question that is addressed to the coordinator (or to everyone) and has not
 * been answered yet. The host keeps such a member idle instead of restarting it from older queued
 * wakes: a worker that asked for a decision must not resolve its own blocker by proceeding.
 */
function coordinatorAddressed(message: SwarmBoardMessage): boolean {
  if (message.kind !== 'blocker' && message.kind !== 'question') return false;
  return (
    message.mentions.includes(SWARM_COORDINATOR_NAME) || message.mentions.includes('all')
  );
}

function answeredAfter(board: readonly SwarmBoardMessage[], blocker: SwarmBoardMessage): boolean {
  const asker = blocker.sender;
  if (asker === null) return false;
  for (const message of board) {
    if (message.seq <= blocker.seq) continue;
    if (message.replyToSeq === blocker.seq) return true;
    if (message.kind === 'ack' || message.kind === 'status_update') continue;
    if (message.sender !== null && message.sender !== SWARM_COORDINATOR_NAME) continue;
    if (message.mentions.includes(asker) || message.mentions.includes('all')) return true;
  }
  return false;
}

/** Open coordinator-addressed blockers/questions raised by one member, oldest first. */
export function openCoordinatorBlockers(
  board: readonly SwarmBoardMessage[],
  memberName: string,
): SwarmBoardMessage[] {
  return board.filter(
    (message) =>
      message.sender === memberName &&
      coordinatorAddressed(message) &&
      !answeredAfter(board, message),
  );
}
