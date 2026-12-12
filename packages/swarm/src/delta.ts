import {
  SWARM_DELTA_KEEP_RECENT_POSTS,
  SWARM_DELTA_MAX_CHARS,
  SWARM_DELTA_MAX_POSTS,
  type SwarmBoardMessage,
  type SwarmMemberRecord,
} from './contracts.js';

function isRelevantToWorker(
  message: SwarmBoardMessage,
  memberName: string,
  lookupSender: (seq: number) => string | null | undefined,
): boolean {
  if (message.mentions.includes(memberName) || message.mentions.includes('all')) {
    return true;
  }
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

function foldBySize(
  messages: SwarmBoardMessage[],
  memberName: string,
): { kept: SwarmBoardMessage[]; folded: SwarmBoardMessage[] } {
  const totalChars = messages.reduce((sum, m) => sum + m.body.length, 0);
  if (messages.length <= SWARM_DELTA_MAX_POSTS && totalChars <= SWARM_DELTA_MAX_CHARS) {
    return { kept: messages, folded: [] };
  }

  const recentFrom = messages.length - SWARM_DELTA_KEEP_RECENT_POSTS;
  const kept: SwarmBoardMessage[] = [];
  const folded: SwarmBoardMessage[] = [];
  messages.forEach((message, index) => {
    const isRecent = index >= recentFrom;
    const mentionsMe = message.mentions.includes(memberName) || message.mentions.includes('all');
    const isImportant = message.sender === null || message.kind === 'brief' || message.kind === 'directive';
    if (isRecent || mentionsMe || isImportant) {
      kept.push(message);
    } else {
      folded.push(message);
    }
  });
  return { kept, folded };
}

export function foldDelta(
  unread: SwarmBoardMessage[],
  member: Pick<SwarmMemberRecord, 'name' | 'role'>,
  lookupSender: (seq: number) => string | null | undefined,
): { kept: SwarmBoardMessage[]; folded: SwarmBoardMessage[] } {
  if (member.role === 'coordinator') {
    return foldBySize(unread, member.name);
  }

  // Workers get a narrow inbox: keep messages relevant to them and fold unrelated peer chatter
  // out of the prompt delta (still recoverable via `swarm_read_board`).
  const relevant: SwarmBoardMessage[] = [];
  const unrelated: SwarmBoardMessage[] = [];
  for (const message of unread) {
    if (isRelevantToWorker(message, member.name, lookupSender)) {
      relevant.push(message);
    } else {
      unrelated.push(message);
    }
  }

  const sized = foldBySize(relevant, member.name);
  if (unrelated.length === 0) {
    return sized;
  }
  const combinedFolded = [...unrelated, ...sized.folded].sort((a, b) => a.seq - b.seq);
  return { kept: sized.kept, folded: combinedFolded };
}
