import type { SessionBindingRecord, SessionBindingSummary } from './contracts.js';
import type { MeshStore } from './ui-types.js';
import { apiJson } from './api.js';
import { keepRowsVisible } from './actions.js';
import { catchUpSwarmReplies } from './swarm-results.js';
import { mergeMidTurnTranscript } from './transcript-merge.js';

function version(binding: SessionBindingSummary): string {
  return JSON.stringify([binding.adapterId, binding.acpSessionId, binding.updatedAt]);
}

/** Cache only the version, not another copy of the transcript. Each store owns its loader. */
export class TranscriptLoader {
  private readonly loaded = new Map<string, string>();
  private readonly pending = new Map<string, { key: string; promise: Promise<void> }>();

  cancelPending(): void {
    this.pending.clear();
  }

  prune(bindings: Record<string, SessionBindingSummary>): void {
    for (const id of this.loaded.keys()) if (!Object.hasOwn(bindings, id)) this.loaded.delete(id);
    for (const id of this.pending.keys()) if (!Object.hasOwn(bindings, id)) this.pending.delete(id);
  }

  ready(store: MeshStore, id: string): boolean {
    const binding = store.bindings[id];
    return Boolean(binding && this.loaded.get(id) === version(binding));
  }

  load(store: MeshStore, id: string): Promise<void> {
    const binding = store.bindings[id];
    if (!binding) return Promise.resolve();
    const key = version(binding);
    const prev = this.pending.get(id);
    if (prev?.key === key) return prev.promise;
    if (this.loaded.get(id) === key) return Promise.resolve();
    const request = { key, promise: Promise.resolve() };
    this.pending.set(id, request);
    request.promise = this.requestRecord(store, id, binding, () => this.pending.get(id) === request)
      .finally(() => { if (this.pending.get(id) === request) this.pending.delete(id); });
    return request.promise;
  }

  private async requestRecord(store: MeshStore, id: string, binding: SessionBindingSummary, current: () => boolean) {
    try {
      const data = await apiJson<{ bindings: Record<string, SessionBindingRecord> }>(
        `/agent-mesh/api/bindings?id=${encodeURIComponent(id)}`,
      );
      if (!current()) return;
      const latest = store.bindings[id];
      if (!latest || latest.adapterId !== binding.adapterId || !store.isExternal(id)) return;
      if (version(latest) !== version(binding)) {
        await this.load(store, id);
        return;
      }
      const record = data.bindings?.[id];
      if (!record || !Array.isArray(record.messages) || record.adapterId !== binding.adapterId ||
          record.acpSessionId !== binding.acpSessionId) return;
      const changed = mergeSavedTranscripts(store, { [id]: record });
      this.loaded.set(id, version(binding));
      if (changed) {
        keepRowsVisible();
        store.notify();
      }
    } catch (error) {
      console.warn('[agent-mesh] could not restore saved transcript:', error);
    }
  }
}

/**
 * Merges the full records returned by the transcript endpoint into the pairs that have none.
 * A live pair wins. A bound swarm can also receive missing text from a completed background turn.
 */
export function mergeSavedTranscripts(
  target: MeshStore,
  records: Record<string, SessionBindingRecord>,
): boolean {
  let restored = false;
  for (const [dshSessionId, record] of Object.entries(records)) {
    const adapterId = record?.adapterId;
    const messages = Array.isArray(record?.messages) ? record.messages : [];
    if (!dshSessionId || !adapterId || messages.length === 0) continue;
    const pair = `${dshSessionId}:${adapterId}`;
    const live = target.messagesByPair.get(pair);
    if (live?.length) {
      if (record.acpSessionId && record.acpSessionId === target.boundSessionByPair.get(pair) &&
          target.findSwarmForSession(dshSessionId)?.coordinatorSessionId === record.acpSessionId) {
        const updated = catchUpSwarmReplies(live, messages);
        if (updated !== live) {
          target.messagesByPair.set(pair, updated);
          restored = true;
        }
      } else if (!live.some((m) => m.role === 'user')) {
        target.messagesByPair.set(pair, mergeMidTurnTranscript(messages, live));
        restored = true;
      }
      continue;
    }
    target.messagesByPair.set(
      pair,
      messages.map((message) => ({ ...message })),
    );
    restored = true;
  }
  return restored;
}
