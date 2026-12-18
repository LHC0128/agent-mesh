/**
 * The observable mesh store and its React hook. Domain slices live in their own modules
 * (store-transcripts, store-swarm, store-swarm-view, store-sse, store-notices, quota-state,
 * skill-catalog-state); this file owns the shared state, the session snapshot and the target
 * bindings, and composes the slices into the one `store` object every component reads.
 */
import type { MeshStore } from './ui-types.js';
import { apiJson, deleteBinding, describeError } from './api.js';
import { setStartup } from './runtime-events.js';
import { clearBoundPairsForDsh, closeAcpSessionSafe, collectAcpSessionsForDsh, forgetConversationRows, hostTitle, keepRowsVisible, persistBinding, pruneDeadBindings, resolveSessionCwd, syncTakeover } from './actions.js';
import type { AmProbeReport, AmSkillSyncInspectionReport, AmStateSnapshot } from './ui-models.js';
import { appCtx } from './host.js';
import { displayAdapterName } from './marks.js';
import { React } from './runtime.js';
import { bindSkillCatalogNotifier } from './skill-catalog-state.js';
import { bindQuotaStore } from './quota-state.js';
import type { ManagedAcpSession } from './contracts.js';
import { cancelTranscriptReads, releaseSession, transcriptSlice, transcripts } from './store-transcripts.js';
import { swarmSlice } from './store-swarm.js';
import { swarmViewSlice } from './store-swarm-view.js';
import { sseSlice } from './store-sse.js';
import { noticeSlice, upsertToast } from './store-notices.js';
import { tr } from './i18n/index.js';

const coreSlice = {
  notify() {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch (error) {
        // Queued without notifying: the broken subscriber would fail again on the next render.
        this.toasts = upsertToast(this.toasts, tr('common.sourceUiUpdate'), describeError(error, tr('common.uiUpdateFailed')));
        console.error('[agent-mesh] store listener failed:', error);
      }
    }
  },

  /** Coalesces SSE-driven updates to animation-frame cadence (60fps) for smooth streaming. */
  scheduleNotify() {
    if (this.notifyRaf || this.notifyTimer) return;
    if (typeof requestAnimationFrame === 'function') {
      this.notifyRaf = requestAnimationFrame(() => {
        this.notifyRaf = null;
        this.notify();
      });
      return;
    }
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = null;
      this.notify();
    }, 16);
  },

  prewarmAgent(adapterId, cwd) {
    if (!adapterId || this.settings?.interactiveWarmMode === 'economy') return;
    const effectiveCwd = cwd || this.settings?.defaultCwd || '';
    if (!effectiveCwd) return;
    const adapter = this.adapters.find((a) => a.id === adapterId);
    if (adapter && (!adapter.found || !adapter.enabled)) return;
    const key = `${adapterId}:${effectiveCwd}`;
    const last = this.prewarmedAt.get(key) || 0;
    if (Date.now() - last < 15_000) return;
    this.prewarmedAt.set(key, Date.now());
    void apiJson('/agent-mesh/api/prewarm', {
      method: 'POST',
      body: JSON.stringify({ adapterId, cwd: effectiveCwd }),
    }).catch(() => {});
  },

  /** Patches one session in place; false when the session is not in the current snapshot. */
  patchSession(sessionId: string | undefined, patch: Partial<ManagedAcpSession>) {
    let hit = false;
    this.sessions = this.sessions.map((view) => {
      if (view.session?.id !== sessionId) return view;
      hit = true;
      return { ...view, session: { ...view.session, ...patch } };
    });
    return hit;
  },

  /** Replaces (or appends) one session view; the lifecycle events already carry it. */
  mergeSessionView(view) {
    if (!view?.session?.id) return false;
    const index = this.sessions.findIndex((item) => item.session?.id === view.session.id);
    if (index < 0) {
      this.sessions = [...this.sessions, view];
      return true;
    }
    const next = this.sessions.slice();
    next[index] = view;
    this.sessions = next;
    return true;
  },

  /** The mesh session bound to a DSH session, preferring the adapter it currently targets. */
  coordinatorDefault(dshSessionId) {
    if (!dshSessionId) return '';
    const target = this.targetBySession.get(dshSessionId);
    if (target) {
      const bound = this.boundSessionByPair.get(`${dshSessionId}:${target}`);
      if (bound) return bound;
    }
    for (const [pair, sessionId] of this.boundSessionByPair.entries()) {
      if (pair.startsWith(`${dshSessionId}:`)) return sessionId;
    }
    return '';
  },

  /** The newest prompt the user sent through Agent Mesh in this DSH session. */
  lastUserPrompt(dshSessionId) {
    if (!dshSessionId) return '';
    const target = this.targetBySession.get(dshSessionId);
    const pairs = [...this.messagesByPair.keys()].filter((pair) =>
      pair.startsWith(`${dshSessionId}:`),
    );
    const preferred = target ? `${dshSessionId}:${target}` : '';
    if (preferred && pairs.includes(preferred)) {
      pairs.splice(pairs.indexOf(preferred), 1);
      pairs.unshift(preferred);
    }
    for (const pair of pairs) {
      const hit = (this.messagesByPair.get(pair) || [])
        .filter((message) => message.role === 'user' && message.text)
        .pop();
      if (hit) return hit.text;
    }
    return '';
  },

  subscribe(fn) {
    this.listeners.add(fn);
    this.retain();
    return () => {
      this.listeners.delete(fn);
      this.release();
    };
  },

  retain() {
    this.refCount += 1;
    if (this.refCount === 1) {
      if (typeof EventSource !== 'undefined') {
        this.connectSse();
      } else {
        void this.refreshState();
      }
    }
  },

  release() {
    this.refCount = Math.max(0, this.refCount - 1);
    if (!this.refCount) cancelTranscriptReads();
    if (this.refCount === 0 && this.es) {
      this.es.close();
      this.es = null;
    }
    if (this.refCount === 0 && this.notifyTimer) {
      clearTimeout(this.notifyTimer);
      this.notifyTimer = null;
    }
    if (this.refCount === 0 && this.notifyRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.notifyRaf);
      this.notifyRaf = null;
    }
  },

  applySnapshot(data) {
    if (data.startup) setStartup(this, data.startup);
    if (Array.isArray(data.adapters)) this.adapters = data.adapters;
    if (data.settings) {
      if (this.settings?.interactiveWarmMode !== data.settings.interactiveWarmMode) this.prewarmedAt.clear();
      this.settings = data.settings;
    }
    if (Array.isArray(data.sessions)) {
      const live = new Set(data.sessions.filter((v) => v.session.status !== 'closed').map((v) => v.session.id));
      for (const { session } of this.sessions) {
        if (session.status !== 'closed' && !live.has(session.id)) releaseSession(this, session.id);
      }
      this.sessions = data.sessions;
      this.sessionsLoaded = true;
    }
    if (Array.isArray(data.pendingApprovals)) this.pendingApprovals = data.pendingApprovals;
    if (data.inbox) this.inbox = data.inbox;
    if (Array.isArray(data.recovered)) this.recovered = data.recovered;
    if (data.bindings) {
      transcripts.prune(data.bindings);
      this.bindings = data.bindings;
      for (const id of [...this.targetBySession.keys()]) {
        if (this.bindings[id]) continue;
        this.targetBySession.delete(id);
        this.nudgedIds.delete(id);
        this.seenInList.delete(id);
        clearBoundPairsForDsh(id);
      }
      for (const [dshId, b] of Object.entries(this.bindings)) {
        if (b.adapterId) this.targetBySession.set(dshId, b.adapterId);
        const pair = `${dshId}:${b.adapterId}`;
        if (b.acpSessionId && this.boundSessionByPair.get(pair) !== b.acpSessionId) {
          const live = this.sessions.find(
            (v) => v.session?.id === b.acpSessionId && v.session.adapterId === b.adapterId && v.session.status !== 'closed',
          );
          if (live && !this.findPairByBoundSession(b.acpSessionId)) this.boundSessionByPair.set(pair, b.acpSessionId);
        }
        if (b.modelId && !this.selectedModelByPair.has(pair)) {
          this.selectedModelByPair.set(pair, b.modelId);
        }
        if (b.reasoningEffort && !this.selectedEffortByPair.has(pair)) {
          this.selectedEffortByPair.set(pair, b.reasoningEffort);
        }
        if (b.modeId && !this.selectedModeByPair.has(pair)) {
          this.selectedModeByPair.set(pair, b.modeId);
        }
        if (b.permissionPolicy && !this.selectedPermissionByPair.has(pair)) {
          this.selectedPermissionByPair.set(pair, b.permissionPolicy);
        }
      }
    }
    syncTakeover();
    pruneDeadBindings();
    this.syncSessionDerived();
    this.notify();
  },

  syncSessionDerived() {
    keepRowsVisible();
    for (const view of this.sessions) {
      const session = view.session;
      if (!session || session.status === 'closed') continue;
      if (Array.isArray(session.availableCommands)) {
        this.commandsBySession.set(session.id, session.availableCommands);
      }
      const pair = this.findPairByBoundSession(session.id);
      if (!pair) continue;
      if (session.usage) this.usageByPair.set(pair, session.usage);
      if (Array.isArray(session.plan)) this.planByPair.set(pair, session.plan);
    }
  },

  enqueue(pair, item) {
    const list = this.queueByPair.get(pair) || [];
    this.queueByPair.set(pair, [...list, item]);
    this.notify();
  },

  dequeue(pair, id) {
    const list = this.queueByPair.get(pair) || [];
    this.queueByPair.set(pair, list.filter((item) => item.id !== id));
    this.notify();
  },

  dismissNotice(pair, id) {
    const list = this.noticesByPair.get(pair) || [];
    this.noticesByPair.set(
      pair,
      list.filter((item) => item.id !== id),
    );
    this.notify();
  },

  bumpStats(pair, patch) {
    const prev = this.statsByPair.get(pair) || { turns: 0, sentChars: 0, recvChars: 0, lastMs: 0 };
    this.statsByPair.set(pair, { ...prev, ...patch });
    this.notify();
  },

  async refreshState() {
    try {
      this.applySnapshot(await apiJson<AmStateSnapshot>('/agent-mesh/api/state?lite=1'));
      this.clearErrors(tr('common.sourceLoadState'));
    } catch (error) {
      this.reportError(tr('common.sourceLoadState'), error, { retry: () => this.refreshState() });
    }
  },

  /** Drops the server discovery cache, then re-reads state: a CLI installed a moment ago shows now. */
  async rediscoverAdapters() {
    const source = tr('settings.sourceRedetect');
    try {
      await apiJson('/agent-mesh/api/adapters/rediscover', { method: 'POST' });
      this.clearErrors(source);
    } catch (error) {
      this.reportError(source, error, { retry: () => this.rediscoverAdapters() });
      return;
    }
    await this.refreshState();
  },

  async refreshSkills(scope = 'global', projectDir = '') {
    try {
      const params = new URLSearchParams({ scope });
      if (projectDir) params.set('projectDir', projectDir);
      this.skillsReport = await apiJson<AmSkillSyncInspectionReport>(
        `/agent-mesh/api/skills/status?${params.toString()}`,
      );
      this.notify();
      this.clearErrors(tr('common.sourceLoadSkillState'));
    } catch (error) {
      this.reportError(tr('common.sourceLoadSkillState'), error, {
        retry: () => this.refreshSkills(scope, projectDir),
      });
    }
  },

  async probeAdapter(adapterId, cwd = '') {
    if (this.probingIds.has(adapterId)) return null;
    this.probingIds.add(adapterId);
    this.notify();
    const source = tr('common.sourceProbe', { adapter: displayAdapterName(adapterId) });
    try {
      const report = await apiJson<AmProbeReport>(
        `/agent-mesh/api/adapters/${encodeURIComponent(adapterId)}/probe`,
        {
          method: 'POST',
          body: JSON.stringify(cwd ? { cwd } : {}),
        },
      );
      this.clearErrors(source);
      await this.refreshState();
      return report;
    } catch (error) {
      this.reportError(source, error, { retry: () => this.probeAdapter(adapterId, cwd) });
      return null;
    } finally {
      this.probingIds.delete(adapterId);
      this.notify();
    }
  },

  ensureProbed(adapterId) {
    if (!adapterId) return;
    const adapter = this.adapters.find((a) => a.id === adapterId);
    if (!adapter || !adapter.found || !adapter.enabled) return;
    if (adapter.capabilities || this.autoProbedOnce.has(adapterId)) return;
    this.autoProbedOnce.add(adapterId);
    void this.probeAdapter(adapterId);
  },

  findPairByBoundSession(acpSessionId) {
    for (const [pair, sid] of this.boundSessionByPair.entries()) {
      if (sid === acpSessionId) return pair;
    }
    return null;
  },

  clearBoundSession(acpSessionId) {
    if (!acpSessionId) return;
    for (const [pair, sid] of [...this.boundSessionByPair.entries()]) {
      if (sid === acpSessionId) this.boundSessionByPair.delete(pair);
    }
  },

  findDshSessionByAcpSession(acpSessionId) {
    if (!acpSessionId) return '';
    for (const [dshId, binding] of Object.entries(this.bindings)) {
      if (binding?.acpSessionId === acpSessionId) return dshId;
    }
    const pair = this.findPairByBoundSession(acpSessionId);
    if (pair) {
      const splitAt = pair.lastIndexOf(':');
      if (splitAt > 0) return pair.slice(0, splitAt);
    }
    return '';
  },

  targetFor(sessionId) {
    return this.targetBySession.get(sessionId) || 'dsh';
  },

  isExternal(sessionId) {
    return this.targetBySession.has(sessionId);
  },

  externalIds() {
    const ids = [];
    for (const [id, adapterId] of this.targetBySession.entries()) {
      if (adapterId) ids.push(id);
    }
    return ids;
  },

  messageCount(sessionId) {
    let total = 0;
    for (const [pair, list] of this.messagesByPair.entries()) {
      if (pair.startsWith(`${sessionId}:`)) total += list.length;
    }
    return total;
  },

  getWorkspaceMode(key) {
    return (
      this.workspaceModeByKey.get(key) ||
      this.bindings[key]?.workspaceMode ||
      this.settings?.defaultWorkspaceMode ||
      'inherit'
    );
  },

  setWorkspaceMode(key, mode) {
    this.workspaceModeByKey.set(key, mode);
    this.notify();
  },

  setPendingHandoff(sessionId, handoff) {
    if (!sessionId) return;
    if (handoff) this.pendingHandoffBySession.set(sessionId, handoff);
    else this.pendingHandoffBySession.delete(sessionId);
    this.notify();
  },

  setNativeHandoff(sessionId, handoff) {
    if (!sessionId) return;
    if (handoff) this.nativeHandoffBySession.set(sessionId, handoff);
    else if (!this.nativeHandoffBySession.delete(sessionId)) return;
    this.notify();
  },

  clearPendingHandoff(sessionId) {
    if (!sessionId || !this.pendingHandoffBySession.delete(sessionId)) return;
    this.notify();
  },

  async setTarget(sessionId, adapterId, options = {}) {
    if (!sessionId || sessionId === '__hero__') return;
    if (adapterId === 'dsh' && !options.takeover) {
      const boundIds = collectAcpSessionsForDsh(sessionId);
      this.targetBySession.delete(sessionId);
      clearBoundPairsForDsh(sessionId);
      forgetConversationRows(sessionId);
      syncTakeover();
      this.notify();
      for (const acpId of boundIds) {
        const view = this.sessions.find((v) => v.session?.id === acpId);
        if (!this.sessionsLoaded || (view && view.session?.status !== 'closed')) {
          // Handing a chat back to DSH never discards work: worktrees are merged or dropped only
          // from the worktree bar, where the action is explicit and preflighted.
          await closeAcpSessionSafe(acpId, { worktree: false })
            .catch((error) => this.reportError(tr('common.sourceCloseSession'), error));
        }
      }
      try {
        await deleteBinding(sessionId);
      } catch (error) {
        this.reportError(tr('common.sourceUnbind'), error, { retry: () => deleteBinding(sessionId) });
      }
      if (this.sseState !== 'open') await this.refreshState();
      return;
    }
    const cwd = resolveSessionCwd(appCtx, sessionId);
    this.targetBySession.set(sessionId, adapterId);
    syncTakeover();
    this.notify();
    if (this.getWorkspaceMode(sessionId) === 'inherit') this.prewarmAgent(adapterId, cwd);
    await persistBinding(sessionId, adapterId, {
      title: hostTitle(sessionId) || displayAdapterName(adapterId),
      cwd,
      workspaceMode: this.getWorkspaceMode(sessionId),
    });
    if (this.sseState !== 'open') await this.refreshState();
  },
} satisfies Partial<MeshStore> & ThisType<MeshStore>;

export const store: MeshStore = {
  adapters: [],
  settings: null,
  sessions: [],
  pendingApprovals: [],
  bindings: {},
  targetBySession: new Map(),
  workspaceModeByKey: new Map(),
  boundSessionByPair: new Map(),
  messagesByPair: new Map(),
  selectedModelByPair: new Map(),
  selectedEffortByPair: new Map(),
  selectedModeByPair: new Map(),
  selectedPermissionByPair: new Map(),
  busyPairs: new Set(),
  diffByPair: new Map(),
  probingIds: new Set(),
  autoProbedOnce: new Set(),
  prewarmedAt: new Map(),
  nudgedIds: new Set(),
  seenInList: new Set(),
  closingSessionIds: new Set(),
  closingSwarmIds: new Set(),
  deletingBindingIds: new Set(),
  clearingBindingIds: new Set(),
  sessionsLoaded: false,
  /**
   * ACP session id -> commands (skills included). Keyed by session, not pair: an
   * `available_commands_update` arrives right after `session/new`, before any DSH conversation
   * is bound, so a pair-keyed store drops the frame and the `/` menu stays empty.
   */
  commandsBySession: new Map(),
  usageByPair: new Map(),
  tokenTotalsByPair: new Map(),
  planByPair: new Map(),
  noticesByPair: new Map(),
  queueByPair: new Map(),
  statsByPair: new Map(),
  splitSessionId: null,
  rightPaneMode: 'chat',
  rightSwarmId: null,
  rightSwarmBySession: new Map(),
  rightSwarmOwnerSessionId: null,
  rightSwarmTab: 'graph',
  rightInspectMember: null,
  memberFocusBySession: new Map(),
  swarmDraftBySession: new Map(),
  pendingHandoffBySession: new Map(),
  nativeHandoffBySession: new Map(),
  composerDrafts: new Map(),
  heroAnchors: new Map(),
  sessionFeedBySessionId: new Map(),
  hydratedFeedSessions: new Set(),
  memberVersionSelection: new Map(),
  memberVersionTranscripts: new Map(),
  memberVersionLoading: new Set(),
  memberVersionErrors: new Map(),
  transcriptsLoaded: false,
  transcriptsLoading: null,
  swarms: [],
  inbox: null,
  recovered: [],
  swarmWarnings: new Map(),
  activityBySession: new Map(),
  listeners: new Set(),
  refCount: 0,
  es: null,
  toasts: [],
  sseState: 'connecting',
  sseIssue: null,
  notifyTimer: null,
  notifyRaf: null,

  ...coreSlice,
  ...noticeSlice,
  ...transcriptSlice,
  ...swarmSlice,
  ...swarmViewSlice,
  ...sseSlice,
};

// The discovered skill catalog keeps its own cache; a finished load repaints the panel here.
bindSkillCatalogNotifier(() => store.notify());
bindQuotaStore(store);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!Object.is(a[i], b[i])) return false;
    }
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, key) || !Object.is(a[key], b[key])) return false;
    }
    return true;
  }
  return false;
}

/** Keeps the shared SSE link retained while a shell component is mounted, without re-rendering on store ticks. */
export function useStoreRetention(): void {
  React.useEffect(() => {
    store.retain();
    return () => store.release();
  }, []);
}


export function useMeshStore(): MeshStore;
export function useMeshStore<T>(selector: (state: MeshStore) => T): T;
export function useMeshStore<T>(selector?: (state: MeshStore) => T): T | MeshStore {
  const [, setTick] = React.useState(0);
  const selRef = React.useRef<((state: MeshStore) => T) | null>(null);
  const prevRef = React.useRef<unknown>(null);
  selRef.current = selector || null;
  const current = typeof selector === 'function' ? selector(store) : store;
  prevRef.current = current;
  React.useEffect(
    () =>
      store.subscribe(() => {
        if (typeof selRef.current === 'function') {
          const next = selRef.current(store);
          if (shallowEqual(prevRef.current, next)) return;
          prevRef.current = next;
        }
        setTick((n) => n + 1);
      }),
    [],
  );
  return current;
}
