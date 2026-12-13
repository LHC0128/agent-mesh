/** Read-only rendering helpers for rolled-over session versions (no ACP calls involved). */
import type { AmChatMessage } from './ui-composer-types.js';
import type { AmTurnEvent } from './ui-models.js';

/**
 * Replays an archived turn-event stream into the same message shape the live activity feed
 * uses. There is no streaming state: a historical transcript is always complete.
 */
export function buildHistoryFeed(events: AmTurnEvent[], sessionId: string): AmChatMessage[] {
  const feed: AmChatMessage[] = [];
  let seq = 0;
  const nextId = (): string => `history-${sessionId}-${++seq}`;
  const appendText = (role: 'assistant' | 'thought', text: string): void => {
    const last = feed[feed.length - 1];
    if (last && last.role === role) {
      feed[feed.length - 1] = { ...last, text: last.text + text };
      return;
    }
    feed.push({ id: nextId(), role, text });
  };

  for (const event of events) {
    switch (event.type) {
      case 'thought_delta':
        appendText('thought', event.text);
        break;
      case 'text_delta':
        appendText('assistant', event.text);
        break;
      case 'tool_call':
        feed.push({
          id: event.toolCallId || nextId(),
          role: 'tool',
          text: event.title || event.kind || '工具调用',
          toolCallId: event.toolCallId,
          ...(event.status ? { status: event.status } : {}),
          ...(event.kind ? { kind: event.kind } : {}),
          ...(event.content ? { content: event.content } : {}),
        });
        break;
      case 'tool_update': {
        const index = feed.findIndex(
          (message) => message.role === 'tool' && message.toolCallId === event.toolCallId,
        );
        if (index >= 0) {
          feed[index] = {
            ...feed[index],
            ...(event.title ? { text: event.title } : {}),
            ...(event.status ? { status: event.status } : {}),
            ...(event.content ? { content: event.content } : {}),
          };
        }
        break;
      }
      case 'permission_requested':
        feed.push({ id: nextId(), role: 'tool', text: `等待授权：${event.title}`, status: 'pending' });
        break;
      default:
        break;
    }
  }
  return feed;
}

/** Short, stable commit label for the read-only version banner. */
export function shortCommit(commit: string | null): string {
  return commit ? commit.slice(0, 12) : '未捕获';
}
