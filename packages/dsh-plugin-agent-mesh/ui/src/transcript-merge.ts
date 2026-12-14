/**
 * Pure merge helper for restoring saved conversation transcripts when live SSE
 * mid-turn activity arrived before `/api/bindings` hydration completed.
 */
import type { AmChatMessage } from './ui-composer-types.js';

/**
 * Prepends `saved` history before `live` mid-turn records (when `live` has no `user` prompt yet),
 * deduplicating any live entry already present in `saved` by `id` or `toolCallId` while letting
 * the newer live state win on overlap.
 */
export function mergeMidTurnTranscript(
  saved: readonly AmChatMessage[],
  live: readonly AmChatMessage[],
): AmChatMessage[] {
  const merged = saved.map((message) => ({ ...message }));
  const idIndex = new Map<string, number>();
  const toolIndex = new Map<string, number>();
  for (let i = 0; i < merged.length; i += 1) {
    const row = merged[i];
    if (row.id) idIndex.set(row.id, i);
    if (row.role === 'tool' && row.toolCallId) toolIndex.set(row.toolCallId, i);
  }
  for (const row of live) {
    const byId = row.id ? idIndex.get(row.id) : undefined;
    if (byId !== undefined) {
      merged[byId] = { ...merged[byId], ...row };
      continue;
    }
    const byTool =
      row.role === 'tool' && row.toolCallId ? toolIndex.get(row.toolCallId) : undefined;
    if (byTool !== undefined) {
      merged[byTool] = { ...merged[byTool], ...row };
      continue;
    }
    const nextIdx = merged.length;
    merged.push({ ...row });
    if (row.id) idIndex.set(row.id, nextIdx);
    if (row.role === 'tool' && row.toolCallId) toolIndex.set(row.toolCallId, nextIdx);
  }
  return merged;
}
