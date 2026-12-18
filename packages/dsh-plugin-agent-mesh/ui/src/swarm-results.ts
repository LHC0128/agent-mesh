import type { SwarmDetailView, SwarmBoardMessage } from './contracts.js';
import type { AmChatMessage } from './ui-composer-types.js';
import { tr } from './i18n/index.js';

/** A reconnect can miss the end of a background turn. Keep the live tool rows and
 * never rewind an answer that has advanced beyond the saved version. */
export function catchUpSwarmReplies(live: AmChatMessage[], saved: AmChatMessage[]): AmChatMessage[] {
  const lastPrompt = (messages: AmChatMessage[]) => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i]?.role === 'user') return i;
    }
    return -1;
  };
  const here = lastPrompt(live);
  const there = lastPrompt(saved);
  if (there < 0) return live;
  // The first SSE delta can arrive before the initial transcript fetch finishes.
  if (here < 0) return catchUpSwarmReplies([...saved.slice(0, there + 1), ...live], saved);
  if (live[here]?.text !== saved[there]?.text) return live;
  const answers = saved.slice(there + 1).filter((m) => m.role === 'assistant');
  const current = live.slice(here + 1).filter((m) => m.role === 'assistant');
  const prefix = current.map((m) => m.text).join('');
  const complete = answers.map((m) => m.text).join('');
  if (!complete || !complete.startsWith(prefix)) return live;
  if (complete === prefix && !current.some((m) => m.streaming)) return live;
  const output = live.map((row) => row.streaming ? { ...row, streaming: false } : row);
  let seen = prefix.length;
  for (const answer of answers) {
    if (seen === 0) {
      output.push(answer);
    } else if (seen < answer.text.length) {
      // Keep a partially received paragraph intact for Markdown and formula rendering.
      const last = current.at(-1);
      const index = last ? live.lastIndexOf(last) : -1;
      const row = output[index];
      if (row) output[index] = { ...row, text: row.text + answer.text.slice(seen) };
    }
    seen = Math.max(0, seen - answer.text.length);
  }
  return output;
}

/** Recover board-only answers, including old chats saved before coordinator replies were durable.
 * Match each result to its operator prompt. Never write this projection into the ACP transcript. */
export function withBoardResults(history: AmChatMessage[], detail: SwarmDetailView): AmChatMessage[] {
  const board = detail.board;
  if (!history.length || !board.some((post) => post.kind === 'result')) return history;
  const results = new Map<number, SwarmBoardMessage[]>();
  const owners = new Map<number, number>();
  let prompt = -1;
  for (const post of board) {
    if (post.sender === null && (post.kind === 'brief' || post.kind === 'directive')) {
      prompt = post.seq;
      owners.set(post.seq, prompt);
      continue;
    }
    const key = post.replyToSeq ? owners.get(post.replyToSeq) : prompt;
    if (key === undefined || key < 0) continue;
    owners.set(post.seq, key);
    if (post.kind === 'result' && post.sender && post.body.trim()) {
      const group = results.get(key) ?? [];
      group.push(post);
      results.set(key, group);
    }
  }
  const output = history.slice();
  let end = history.length;
  for (let index = board.length - 1; index >= 0; index--) {
    const post = board[index];
    if (!post || post.sender !== null || (post.kind !== 'brief' && post.kind !== 'directive')) continue;
    const [head = ''] = post.body.split('\n\n<user_assigned_agents>');
    const question = head.trim();
    let start = end - 1;
    while (start >= 0 && (history[start]?.role !== 'user' || history[start]?.text.trim() !== question)) start--;
    if (start < 0) continue;
    let next = start + 1;
    while (next < end && history[next]?.role !== 'user') next++;
    const turn = history.slice(start + 1, next);
    if (!turn.some((m) => m.role === 'assistant' && m.text.trim())) {
      const replies = results.get(post.seq) ?? [];
      output.splice(next, 0, ...replies.map((result): AmChatMessage => ({
        id: `board:${detail.swarm.id}:${result.seq}`,
        role: 'assistant',
        text: result.body,
        boardSource: {
          label: tr('swarm.boardResultLabel', { sender: result.sender, seq: result.seq }),
          adapterId: detail.members.find((member) => member.name === result.sender)?.adapterId,
        },
      })));
    }
    end = start;
  }
  return output;
}
