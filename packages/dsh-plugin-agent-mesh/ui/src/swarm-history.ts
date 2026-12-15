/** Read-only rendering helpers for rolled-over session versions (no ACP calls involved). */
import type { AmChatMessage } from './ui-composer-types.js';
import type { AmTurnEvent } from './ui-models.js';
import { applyToolTurnEvent } from './turn-tool-events.js';
import { tr } from './i18n/index.js';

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
      case 'tool_update':
      case 'permission_requested':
      case 'permission_decided': {
        const next = applyToolTurnEvent(feed, event, { createId: nextId });
        if (next) {
          feed.length = 0;
          feed.push(...next);
        }
        break;
      }
      default:
        break;
    }
  }
  return feed;
}

/** Short, stable commit label for the read-only version banner. */
export function shortCommit(commit: string | null): string {
  return commit ? commit.slice(0, 12) : tr('swarm.commitNotCaptured');
}
