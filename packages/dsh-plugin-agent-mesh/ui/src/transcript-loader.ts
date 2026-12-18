import type { SessionBindingRecord, SessionBindingSummary } from './contracts.js';
import type { MeshStore } from './ui-types.js';
import type { AmChatMessage } from './ui-composer-types.js';
import { apiJson } from './api.js';
import { keepRowsVisible } from './actions.js';
import { catchUpSwarmReplies } from './swarm-results.js';
import { mergeMidTurnTranscript } from './transcript-merge.js';

function version(binding: Pick<SessionBindingSummary, 'adapterId' | 'acpSessionId' | 'updatedAt'>): string {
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

  /** A completed local save already has the rows that produced this exact server revision. */
  acknowledge(id: string, record: SessionBindingRecord): void {
    this.loaded.set(id, version(record));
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
      if (store.busyPairs.has(`${id}:${binding.adapterId}`)) return;
      const changed = mergeSavedTranscripts(store, { [id]: record }, true);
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
 * Only a scoped, version-checked read may reconcile an existing ordinary conversation.
 * Legacy unversioned restores never rewind a live pair. Swarms have their own receipt rows.
 */
export function mergeSavedTranscripts(
  target: MeshStore,
  records: Record<string, SessionBindingRecord>,
  versioned = false,
): boolean {
  let restored = false;
  for (const [dshSessionId, record] of Object.entries(records)) {
    const adapterId = record?.adapterId;
    const messages = Array.isArray(record?.messages) ? record.messages : [];
    if (!dshSessionId || !adapterId) continue;
    const pair = `${dshSessionId}:${adapterId}`;
    const live = target.messagesByPair.get(pair);
    if (!messages.length) {
      if (versioned && target.bindings[dshSessionId]?.hasMessages === false && live?.length &&
          !live.some((m) => m.streaming)) {
        target.messagesByPair.delete(pair);
        restored = true;
      }
      continue;
    }
    if (live?.length) {
      if (record.acpSessionId && record.acpSessionId === target.boundSessionByPair.get(pair) &&
          target.findSwarmForSession(dshSessionId)?.coordinatorSessionId === record.acpSessionId) {
        const updated = catchUpSwarmReplies(live, messages);
        if (updated !== live) {
          target.messagesByPair.set(pair, updated);
          restored = true;
        }
      } else if (versioned && !target.sessions.some((view) =>
        view.session.id === target.boundSessionByPair.get(pair) && view.session.status === 'running')) {
        // Stream row ids are local to each browser. A settled binding has the canonical ids,
        // but rows the server persisted itself (swarm turns) carry server ids for the same
        // messages. Adopt a row already on screen instead of minting a new id: transcript
        // keys derive from ids, so a changed id remounts the turn (replaying its entrance
        // animation and dropping expanded state) for a message the user is already reading.
        const local = new Map(live.map((row) => [row.id, row]));
        const claimed = new Set<string>();
        const contentKey = (row: { role?: string; text?: string }): string => `${row.role ?? ''}\u0000${row.text ?? ''}`;
        const unclaimedByContent = new Map<string, string[]>();
        for (const row of live) {
          const key = contentKey(row);
          const queue = unclaimedByContent.get(key);
          if (queue) queue.push(row.id);
          else unclaimedByContent.set(key, [row.id]);
        }
        const adopt = (prior: AmChatMessage, row: AmChatMessage): AmChatMessage =>
          prior.role === row.role
            ? { ...prior, ...row, id: prior.id, streaming: false }
            : { ...row };
        target.messagesByPair.set(pair, messages.map((row, index) => {
          const direct = local.get(row.id);
          if (direct && !claimed.has(direct.id)) {
            claimed.add(direct.id);
            return adopt(direct, row);
          }
          const sameContent = (unclaimedByContent.get(contentKey(row)) ?? [])
            .find((id) => !claimed.has(id));
          const positional = live[index];
          const reuse = sameContent
            ?? (positional && !claimed.has(positional.id) && positional.role === row.role
              ? positional.id
              : undefined);
          if (reuse !== undefined) {
            const prior = local.get(reuse);
            if (prior) {
              claimed.add(prior.id);
              return adopt(prior, row);
            }
          }
          return { ...row };
        }));
        restored = true;
      } else if (!live.some((m) => m.role === 'user')) {
        target.messagesByPair.set(pair, mergeMidTurnTranscript(messages, live));
        restored = true;
      } else if (versioned) {
        // Another browser can save a new prompt before its first SSE delta reaches this tab.
        const last = live.filter((row) => row.role === 'user').at(-1);
        const index = messages.findIndex((row) => row.role === 'user' && row.id === last?.id);
        if (index >= 0 && messages.slice(index + 1).some((row) => row.role === 'user')) {
          const streaming = live.filter((row) => row.streaming);
          target.messagesByPair.set(pair, mergeMidTurnTranscript(messages, streaming));
          restored = true;
        }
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
