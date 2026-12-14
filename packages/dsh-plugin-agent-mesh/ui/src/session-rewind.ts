import type { AdapterDetailView, MeshSessionView } from './contracts.js';
import type { AmChatMessage } from './ui-composer-types.js';

/**
 * Attaches a forkable ACP `cursorId` to the latest user message that does not yet carry one.
 * Returns null when no change was needed so store callers can skip redundant re-renders.
 */
export function attachCursorToLatestUserMessage(
  messages: AmChatMessage[],
  cursorId: string,
  capabilities?: { fork?: unknown; [key: string]: unknown } | null,
): AmChatMessage[] | null {
  if (!cursorId) return null;
  if (capabilities && capabilities.fork === undefined && capabilities.rewind === undefined) {
    return null;
  }
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const entry = messages[index];
    if (entry.role !== 'user') continue;
    if (entry.cursorId) return null;
    const next = messages.slice();
    next[index] = { ...entry, cursorId };
    return next;
  }
  return null;
}

/** Splits messages before `messageId` for an in-place rewind. */
export function sliceMessagesBefore(
  messages: AmChatMessage[],
  messageId: string,
): { kept: AmChatMessage[]; target: AmChatMessage | null } {
  const index = messages.findIndex((entry) => entry.id === messageId);
  if (index < 0) return { kept: messages, target: null };
  return {
    kept: messages.slice(0, index),
    target: messages[index] ?? null,
  };
}

/** True when the live session's adapter advertised `_session/steering` support. */
export function sessionSupportsNativeSteering(
  sessionView: MeshSessionView | null | undefined,
  adapter: AdapterDetailView | undefined,
): boolean {
  const initMeta = sessionView?.session?.initMeta as Record<string, unknown> | null | undefined;
  const steering = initMeta?.steering;
  if (steering && typeof steering === 'object' && (steering as { supported?: unknown }).supported === true) {
    return true;
  }
  return Boolean(adapter?.capabilities?.features?.steering);
}

/** True when the live session's adapter advertised `session/fork` support. */
export function sessionSupportsNativeFork(
  sessionView: MeshSessionView | null | undefined,
  adapter: AdapterDetailView | undefined,
): boolean {
  if (sessionView?.session?.agentCapabilities?.sessionCapabilities?.fork) return true;
  return Boolean(adapter?.capabilities?.features?.fork);
}
