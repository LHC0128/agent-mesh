/**
 * Realtime slice of the mesh store: the single EventSource and its event router.
 * The link state is `sseState`; a disconnect is shown by the connection indicator, never queued
 * as an error notice.
 */
import type { AmServerEvent, MeshStore } from './ui-types.js';
import { handleRuntimeEvent } from './runtime-events.js';
import { mergeObjectiveSnapshot } from './swarm-objective.js';
import type { AmStateSnapshot, AmSwarmEvent, AmTurnEvent } from './ui-models.js';
import { handleQuotaSseEvent } from './quota-state.js';
import type { SwarmDetailView } from './contracts.js';
import { releaseSession, transcripts } from './store-transcripts.js';
import { tr } from './i18n/index.js';

export const sseSlice = {
  connectSse() {
    if (typeof EventSource === 'undefined' || this.es) return;
    const es = new EventSource('/agent-mesh/api/events?lite=1');
    this.es = es;
    this.sseState = 'connecting';
    es.onopen = () => {
      this.sseState = 'open';
      this.scheduleNotify();
    };
    es.onerror = () => {
      // EventSource reconnects on its own; the indicator shows the gap and hides on reopen.
      if (this.sseState === 'error') return;
      this.sseState = 'error';
      this.notify();
    };
    es.onmessage = (msg) => {
      let ev: AmServerEvent;
      try {
        ev = JSON.parse(msg.data) as AmServerEvent;
      } catch (error) {
        this.reportError(tr('common.sourceLiveEvents'), error, { fallback: tr('common.liveEventUnparsable') });
        return;
      }
      try {
        if (ev.type === 'snapshot') {
          const hasInlineSwarms =
            Array.isArray(ev.swarms) &&
            (ev.swarms.length === 0 || Array.isArray(ev.swarms[0]?.board));
          if (hasInlineSwarms) {
            this.swarms = mergeObjectiveSnapshot(this.swarms, ev.swarms as SwarmDetailView[]);
          }
          const previous = this.bindings;
          this.applySnapshot(ev as AmStateSnapshot);
          const requests: Promise<void>[] = [];
          for (const [id, binding] of Object.entries(ev.bindings ?? {})) {
            if (!previous[id] || previous[id].updatedAt === binding.updatedAt) continue;
            const live = this.messagesByPair.get(`${id}:${binding.adapterId}`);
            if (!live?.length) continue;
            const swarm = binding.acpSessionId && this.swarms.some((d) => d.coordinatorSessionId === binding.acpSessionId);
            if (swarm || !live.some((m) => m.role === 'user')) requests.push(transcripts.load(this, id));
          }
          if (requests.length) {
            const loading = Promise.all(requests).then(() => {
              if (this.transcriptsLoading === loading) this.transcriptsLoading = null;
            });
            this.transcriptsLoading = loading;
          }
          if (!hasInlineSwarms) void this.refreshSwarms();
          return;
        }
        if (ev.type === 'capabilities_updated' && ev.adapterId && ev.capabilities) {
          this.adapters = this.adapters.map((a) =>
            a.id === ev.adapterId ? { ...a, capabilities: ev.capabilities } : a,
          );
          this.scheduleNotify();
          return;
        }
        if (handleQuotaSseEvent(ev, this)) return;
        if (ev.type === 'bindings_updated') {
          this.applySnapshot({ bindings: ev.bindings || {} });
          return;
        }
        if (handleRuntimeEvent(ev, this)) return;
        if (ev.type === 'ask_bound' && ev.requestKey && ev.sessionId) {
          if (ev.view) this.mergeSessionView(ev.view);
          this.clearBoundSession(ev.sessionId);
          this.boundSessionByPair.set(ev.requestKey, ev.sessionId);
          this.syncSessionDerived();
          this.scheduleNotify();
          return;
        }
        if (ev.type === 'turn_event') {
          this.appendTurnEvent(ev.sessionId as string, ev.event as AmTurnEvent);
          return;
        }
        if (ev.type === 'swarm_inbox') {
          // The server ships the whole derived projection; replacing it is the increment.
          this.inbox = ev.inbox ?? this.inbox;
          this.scheduleNotify();
          return;
        }
        if (typeof ev.type === 'string' && ev.type.startsWith('swarm_')) {
          if (!this.applySwarmEvent(ev as unknown as AmSwarmEvent)) void this.refreshSwarms();
          return;
        }
        if (
          ev.type === 'session_status' ||
          ev.type === 'session_closed' ||
          ev.type === 'session_spawned'
        ) {
          if (ev.view && this.mergeSessionView(ev.view)) {
            if (ev.type === 'session_closed') {
              releaseSession(this, ev.view.session.id);
            }
            this.syncSessionDerived();
            this.scheduleNotify();
            return;
          }
          if (ev.type === 'session_spawned') {
            void this.refreshState();
            return;
          }
          const status = ev.type === 'session_closed' ? 'closed' : ev.status;
          if (ev.type === 'session_closed' && ev.sessionId) {
            releaseSession(this, ev.sessionId);
          }
          if (this.patchSession(ev.sessionId, { status })) this.scheduleNotify();
          else void this.refreshState();
          return;
        }
        if (ev.type === 'config_updated' && ev.settings) {
          this.applySnapshot({ settings: ev.settings });
          return;
        }
        if (ev.type === 'session_merged' || ev.type === 'config_updated') {
          void this.refreshState();
        }
      } catch (error) {
        this.reportError(tr('common.sourceLiveEvents'), error, { fallback: tr('common.liveEventFailed') });
      }
    };
  },
} satisfies Partial<MeshStore> & ThisType<MeshStore>;
