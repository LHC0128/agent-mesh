/**
 * Transcript slice of the mesh store: chat messages per pair, member session feeds, turn events
 * and the restore of saved transcripts.
 */
import type { MeshStore } from './ui-types.js';
import { apiJson, sessionUrl } from './api.js';
import { keepRowsVisible } from './actions.js';
import type { AmFeedInput, AmSessionActivity } from './ui-composer-types.js';
import { pushStreamText } from './stream-reveal.js';
import { attachCursorToLatestUserMessage } from './session-rewind.js';
import { TranscriptLoader, mergeSavedTranscripts } from './transcript-loader.js';
import { applyToolTurnEvent, trimTranscriptMessages } from './turn-tool-events.js';
import type { MeshSessionView, SessionBindingRecord } from './contracts.js';

export const transcripts = new TranscriptLoader();
const feedReads = new Map<string, symbol>();

export function releaseSession(store: MeshStore, id: string): void {
  feedReads.delete(id);
  store.hydratedFeedSessions.delete(id);
  store.commandsBySession.delete(id);
  store.activityBySession.delete(id);
  store.clearBoundSession(id);
  // Keep the visible member feed until the swarm detaches. Never delete chat history.
  if (!store.swarms.some((d) => d.members.some((m) => m.sessionId === id))) {
    store.sessionFeedBySessionId.delete(id);
  }
}

/** Drops every in-flight history read once the last panel subscriber is gone. */
export function cancelTranscriptReads(): void {
  feedReads.clear();
  transcripts.cancelPending();
}

export const transcriptSlice = {
  appendSessionFeed(sessionId, te) {
    if (!sessionId || !te) return;
    const list = this.sessionFeedBySessionId.get(sessionId) || [];
    const pushItem = (item: AmFeedInput): void => {
      const last = list[list.length - 1];
      if (
        last &&
        (item.role === 'assistant' || item.role === 'thought') &&
        last.role === item.role &&
        last.streaming
      ) {
        // Streaming answers and thoughts run on their own reveal clock; mutating the live tail
        // keeps the array identity stable so unrelated store ticks never re-render this pane.
        last.text += item.text;
        pushStreamText(`feed:${sessionId}\u0000${last.id}`, last.text);
        return;
      } else {
        const created = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          ...item,
        };
        const next = [
          ...list,
          created,
        ];
        if (created.role === 'assistant' && created.streaming) {
          // A new answer ends the previous one's caret, so a turn never shows two live cursors.
          for (let index = 0; index < next.length - 1; index += 1) {
            const record = next[index];
            if (record?.role === 'assistant' && record.streaming) {
              next[index] = { ...record, streaming: false };
            }
          }
          pushStreamText(`feed:${sessionId}\u0000${created.id}`, created.text);
        } else if (created.role === 'thought' && created.streaming) {
          pushStreamText(`feed:${sessionId}\u0000${created.id}`, created.text);
        }
        if (next.length > 120) {
          this.sessionFeedBySessionId.set(sessionId, trimTranscriptMessages(next, 120));
        } else {
          this.sessionFeedBySessionId.set(sessionId, next);
        }
      }
      this.scheduleNotify();
    };

    if (te.type === 'thought_delta') {
      pushItem({ role: 'thought', text: te.text, streaming: true });
    } else if (te.type === 'text_delta') {
      pushItem({ role: 'assistant', text: te.text, streaming: true });
    } else if (
      te.type === 'tool_call' ||
      te.type === 'tool_update' ||
      te.type === 'permission_requested' ||
      te.type === 'permission_decided'
    ) {
      const next = applyToolTurnEvent(list, te, {
        createId: () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        maxItems: 120,
      });
      if (next) {
        this.sessionFeedBySessionId.set(sessionId, next);
        this.scheduleNotify();
      }
    }
  },

  async loadSessionHistory(sessionId) {
    if (!sessionId || this.hydratedFeedSessions.has(sessionId) || feedReads.has(sessionId)) return;
    const request = Symbol();
    feedReads.set(sessionId, request);
    const before = this.activityBySession.get(sessionId);
    try {
      const view = await apiJson<MeshSessionView>(sessionUrl(sessionId, ''));
      if (feedReads.get(sessionId) !== request) return;
      const unchanged = before === this.activityBySession.get(sessionId);
      const events = view?.session?.recentEvents;
      if (
        Array.isArray(events) &&
        events.length > 0 &&
        (this.sessionFeedBySessionId.get(sessionId)?.length || 0) === 0
      ) {
        for (const te of events) {
          if (unchanged) this.trackActivity(sessionId, te);
          this.appendSessionFeed(sessionId, te);
        }
      }
      if (unchanged && Array.isArray(view?.session?.plan)) {
        const prev = this.activityBySession.get(sessionId) || {};
        this.activityBySession.set(sessionId, { ...prev, plan: view.session.plan });
      }
      this.hydratedFeedSessions.add(sessionId);
      this.notify();
    } catch (error) {
      if (feedReads.get(sessionId) === request) console.warn('[agent-mesh] member history unavailable:', error);
    } finally {
      if (feedReads.get(sessionId) === request) feedReads.delete(sessionId);
    }
  },

  /** Full restore is retained for legacy snapshots without version metadata. */
  hydrateTranscripts() {
    if (this.transcriptsLoaded) return Promise.resolve();
    if (this.transcriptsLoading) return this.transcriptsLoading;
    const run = (async () => {
      try {
        const data = await apiJson<{ bindings?: Record<string, SessionBindingRecord> }>(
          '/agent-mesh/api/bindings',
        );
        if (mergeSavedTranscripts(this, data.bindings || {})) {
          keepRowsVisible();
          this.notify();
        }
        this.transcriptsLoaded = true;
      } catch (error) {
        // Stays retryable: the next opened conversation asks again, and the pane keeps whatever
        // live transcript it already has.
        console.warn('[agent-mesh] could not restore saved transcripts:', error);
      } finally {
        this.transcriptsLoading = null;
      }
    })();
    this.transcriptsLoading = run;
    return run;
  },

  transcriptReady(id, adapterId) {
    const binding = this.bindings[id];
    if (!binding || binding.adapterId !== adapterId) return true;
    if (binding.updatedAt) return transcripts.ready(this, id);
    return this.transcriptsLoaded || Boolean(this.messagesByPair.get(`${id}:${adapterId}`)?.some((m) => m.role === 'user'));
  },

  async restoreBeforeSend(id, adapterId) {
    const binding = this.bindings[id];
    if (!binding || binding.adapterId !== adapterId) return false;
    if (!binding.updatedAt) {
      await this.hydrateTranscripts();
      return this.transcriptsLoaded && this.bindings[id]?.adapterId === adapterId;
    }
    await transcripts.load(this, id);
    return transcripts.ready(this, id) && this.bindings[id]?.adapterId === adapterId;
  },

  ensureTranscript(pair) {
    const id = pair.slice(0, pair.lastIndexOf(':'));
    const binding = this.bindings[id];
    if (!binding || pair !== `${id}:${binding.adapterId}` || !this.isExternal(id)) return;
    if (this.busyPairs.has(pair) || this.transcriptReady(id, binding.adapterId)) return;
    if (binding.updatedAt) void transcripts.load(this, id);
    else void this.hydrateTranscripts();
  },

  appendMessage(pair, item) {
    const list = this.messagesByPair.get(pair) || [];
    const wasEmpty = list.length === 0;
    const last = list[list.length - 1];
    if (
      last &&
      (item.role === 'assistant' || item.role === 'thought') &&
      last.role === item.role &&
      last.streaming
    ) {
      // The streaming row subscribes to this clock directly; keeping the array identity stable
      // prevents unrelated store ticks from re-rendering this conversation tree.
      last.text += item.text;
      pushStreamText(`chat:${pair}\u0000${last.id}`, last.text);
      return;
    } else {
      const created = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ...item,
      };
      const next = [
        ...list,
        created,
      ];
      if (created.role === 'assistant' && created.streaming) {
        for (let index = 0; index < next.length - 1; index += 1) {
          const record = next[index];
          if (record?.role === 'assistant' && record.streaming) {
            next[index] = { ...record, streaming: false };
          }
        }
        pushStreamText(`chat:${pair}\u0000${created.id}`, created.text);
      } else if (created.role === 'thought' && created.streaming) {
        pushStreamText(`chat:${pair}\u0000${created.id}`, created.text);
      }
      const capped = next.length > 150 ? trimTranscriptMessages(next, 150) : next;
      this.messagesByPair.set(pair, capped);
      if (wasEmpty) {
        // Single owner of hero-to-active engagement: any send path that appends a session's
        // first message exits the host's hero phase immediately without per-caller wiring.
        keepRowsVisible();
      }
    }
    this.scheduleNotify();
  },

  /** Latest tool call and plan per session, including sessions no DSH conversation is bound to. */
  trackActivity(sessionId, te) {
    if (!sessionId || !te) return;
    const prev = this.activityBySession.get(sessionId) || {};
    let next: AmSessionActivity | null = null;
    if (te.type === 'tool_call' || te.type === 'tool_update') {
      const nextId = te.toolCallId;
      const nextTitle = te.title || prev.lastTool?.title || '';
      const nextStatus = te.status || prev.lastTool?.status || '';
      if (
        prev.lastTool &&
        prev.lastTool.id === nextId &&
        prev.lastTool.title === nextTitle &&
        prev.lastTool.status === nextStatus
      ) {
        return;
      }
      next = {
        ...prev,
        lastTool: {
          id: nextId,
          title: nextTitle,
          status: nextStatus,
        },
      };
    } else if (te.type === 'plan') {
      next = { ...prev, plan: te.entries || [] };
    } else if (te.type === 'plan_cleared') {
      next = { ...prev, plan: null };
    }
    if (!next) return;
    this.activityBySession.set(sessionId, next);
    this.scheduleNotify();
  },

  appendTurnEvent(acpSessionId, te) {
    this.trackActivity(acpSessionId, te);
    this.appendSessionFeed(acpSessionId, te);
    if (!te) return;
    // Commands land before the binding exists; keep them so the slash menu can list the
    // CLI's skills as soon as the conversation opens.
    if (te.type === 'commands_update') {
      this.commandsBySession.set(acpSessionId, te.commands || []);
      this.scheduleNotify();
      return;
    }
    const pair = this.findPairByBoundSession(acpSessionId);
    if (!pair) return;
    if (te.type === 'thought_delta') {
      this.appendMessage(pair, { role: 'thought', text: te.text, streaming: true });
    } else if (te.type === 'text_delta') {
      this.appendMessage(pair, { role: 'assistant', text: te.text, streaming: true });
    } else if (
      te.type === 'tool_call' ||
      te.type === 'tool_update' ||
      te.type === 'permission_requested' ||
      te.type === 'permission_decided'
    ) {
      const list = this.messagesByPair.get(pair) || [];
      const wasEmpty = list.length === 0;
      const next = applyToolTurnEvent(list, te, {
        createId: () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        appendMissingUpdate: true,
        maxItems: 150,
      });
      if (next) {
        this.messagesByPair.set(pair, next);
        if (wasEmpty && next.length > 0) keepRowsVisible();
        this.scheduleNotify();
      }
    } else if (te.type === 'usage') {
      this.usageByPair.set(pair, {
        used: te.used,
        size: te.size,
        cost: te.cost ?? null,
        updatedAt: new Date().toISOString(),
      });
      this.scheduleNotify();
    } else if (te.type === 'plan') {
      this.planByPair.set(pair, te.entries || []);
      this.scheduleNotify();
    } else if (te.type === 'plan_cleared') {
      this.planByPair.delete(pair);
      this.scheduleNotify();
    } else if (te.type === 'notice') {
      const list = this.noticesByPair.get(pair) || [];
      this.noticesByPair.set(pair, [
        ...list,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          severity: te.severity,
          title: te.title,
          description: te.description,
        },
      ]);
      this.scheduleNotify();
    } else if (te.type === 'config_update') {
      void this.refreshState();
    } else if (te.type === 'cursor_update') {
      const updated = attachCursorToLatestUserMessage(
        this.messagesByPair.get(pair) || [],
        te.cursorId,
        te.capabilities,
      );
      if (updated) {
        this.messagesByPair.set(pair, updated);
        this.scheduleNotify();
      }
    }
  },
} satisfies Partial<MeshStore> & ThisType<MeshStore>;
