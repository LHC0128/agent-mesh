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
import { apiJson, ApiError } from './api.js';
import { isServerEvent } from './guards.js';

// EventSource hides HTTP status. Probe the same API guard once per interruption.
async function diagnoseLink() {
  try {
    const state = await apiJson<AmStateSnapshot>('/agent-mesh/api/state?lite=1', {
      redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(8000),
    });
    return Array.isArray(state?.adapters) ? 'sseStream' : 'sseService';
  } catch (error) {
    if (!(error instanceof ApiError)) return 'sseService';
    if (error.status === 401 || (error.status >= 300 && error.status < 400)) return 'sseLogin';
    if (error.status !== 403) return 'sseService';
    if (/untrusted host/i.test(error.message)) return 'sseHost';
    if (/cross-origin|origin does not match/i.test(error.message)) return 'sseOrigin';
    return 'sseDenied';
  }
}

const lifecycleBound = new WeakSet<object>();

function bindSseLifecycle(store: MeshStore): void {
  if (lifecycleBound.has(store)) return;
  lifecycleBound.add(store);
  const closeCurrent = () => {
    if (!store.es) return;
    store.es.close();
    store.es = null;
  };
  const reconnectIfActive = () => {
    if (store.refCount > 0 && !store.es) store.connectSse();
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', closeCurrent);
    window.addEventListener('pageshow', reconnectIfActive);
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        closeCurrent();
      } else if (document.visibilityState === 'visible') {
        reconnectIfActive();
      }
    });
  }
}

export const sseSlice = {
  /** Drop the current link (live, retrying or closed) and open a fresh one now. */
  reconnectSse() {
    this.es?.close();
    this.es = null;
    this.connectSse();
    this.notify();
  },

  connectSse() {
    if (typeof EventSource === 'undefined' || this.es) return;
    bindSseLifecycle(this);
    const es = new EventSource('/agent-mesh/api/events?lite=1');
    this.es = es;
    this.sseState = 'connecting';
    this.sseIssue = null;
    let generation = 0;
    es.onopen = () => {
      if (this.es !== es) return;
      generation++;
      this.sseIssue = null;
      this.sseState = 'open';
      this.scheduleNotify();
    };
    es.onerror = async () => {
      if (this.es !== es) return;
      const closed = es.readyState === 2; // EventSource.CLOSED
      if (this.sseState === 'error' && (!closed || this.sseIssue)) return;
      const attempt = ++generation;
      this.sseState = 'error';
      this.sseIssue = closed ? 'sseStream' : null;
      this.notify();
      await Promise.resolve();
      if (this.es !== es || attempt !== generation) return;
      const issue = await diagnoseLink();
      if (this.es !== es || attempt !== generation) return;
      if (!closed && (issue === 'sseStream' || issue === 'sseService')) return;
      es.close();
      this.es = null;
      this.sseIssue = issue;
      this.notify();
    };
    es.onmessage = (msg) => {
      if (this.es !== es) return;
      let data: unknown;
      try {
        data = JSON.parse(msg.data) as unknown;
      } catch (error) {
        this.reportError(tr('common.sourceLiveEvents'), error, { fallback: tr('common.liveEventUnparsable') });
        return;
      }
      if (!isServerEvent(data)) {
        this.reportError(tr('common.sourceLiveEvents'), new Error('live event is not an object with a type'), {
          fallback: tr('common.liveEventUnparsable'),
        });
        return;
      }
      const ev = data;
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
            const pair = `${id}:${binding.adapterId}`;
            if (this.messagesByPair.get(pair)?.length && !this.busyPairs.has(pair)) {
              requests.push(transcripts.load(this, id));
            }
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
          if (ev.bindings) this.applySnapshot({ bindings: ev.bindings });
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
          if (status && this.patchSession(ev.sessionId, { status })) {
            this.syncSessionDerived();
            this.scheduleNotify();
          } else void this.refreshState();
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
