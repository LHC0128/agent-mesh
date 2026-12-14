/**
 * the observable mesh store and its React hook.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmServerEvent, AmSwarmActionResponse, AmSwarmSpawnResult, MeshStore } from './ui-types.js';
import { apiJson, deleteBinding, describeError, sessionUrl } from './api.js';
import { handleRuntimeEvent, setStartup } from './runtime-events.js';
import { mergeObjectiveSnapshot, newerObjective } from './swarm-objective.js';
import { clearBoundPairsForDsh, closeAcpSessionSafe, collectAcpSessionsForDsh, keepRowsVisible, markDshSessionTouched, persistBinding, pruneDeadBindings, resolveSessionCwd, syncTakeover } from './actions.js';
import type { AmMemberVersionTranscript, AmProbeReport, AmSkillSyncInspectionReport, AmStateSnapshot, AmSwarmEvent, AmSwarmsResponse, AmTurnEvent } from './ui-models.js';
import { swarmPermissionFromPolicy } from './config.js';
import { readStoredAutonomyMode, writeStoredAutonomyMode } from './swarm-shared.js';
import type { AmFeedInput, AmSessionActivity, AmSwarmDraftSlot } from './ui-composer-types.js';
import { SSE_DOWN_TEXT } from './theme.js';
import { pushStreamText } from './stream-reveal.js';
import { appCtx } from './host.js';
import { displayAdapterName } from './marks.js';
import { React } from './runtime.js';
import { bindSkillCatalogNotifier } from './skill-catalog-state.js';
import { bindQuotaStore, handleQuotaSseEvent } from './quota-state.js';
import { attachCursorToLatestUserMessage } from './session-rewind.js';
import { SWARM_COORDINATOR } from './swarm-shared.js';
import { TranscriptLoader, mergeSavedTranscripts } from './transcript-loader.js';
import { applyToolTurnEvent, trimTranscriptMessages } from './turn-tool-events.js';
import type { ManagedAcpSession, MeshSessionView, RecoveredSwarmView, SessionBindingRecord, SwarmDetailView, SwarmInboxView, SwarmMemberRecord, SwarmProposalUpdateInput } from './contracts.js';

function memberVersionKey(swarmId: string, memberName: string): string {
  return `${swarmId}:${memberName}`;
}

function memberVersionTranscriptKey(swarmId: string, memberName: string, version: number): string {
  return `${memberVersionKey(swarmId, memberName)}:${version}`;
}

function findSwarmMember(
  swarms: SwarmDetailView[],
  swarmId: string,
  memberName: string,
): SwarmMemberRecord | null {
  const detail = swarms.find((entry) => entry.swarm.id === swarmId);
  return detail?.members.find((member) => member.name === memberName) ?? null;
}


/** The swarm coordinator row: the default left-pane focus of its DSH session. */
function findSwarmCoordinator(detail: SwarmDetailView): SwarmMemberRecord | null {
  return (
    detail.members.find((member) => member.role === 'coordinator') ??
    detail.members.find((member) => member.name === SWARM_COORDINATOR) ??
    null
  );
}

function mergeSwarmMembers(
  existing: SwarmMemberRecord[],
  incoming: SwarmMemberRecord[],
): SwarmMemberRecord[] {
  if (existing.length === 0) return incoming;
  const byName = new Map<string, SwarmMemberRecord>();
  const order: string[] = [];
  for (const member of incoming) {
    if (!member?.name) continue;
    byName.set(member.name, member);
    order.push(member.name);
  }
  for (const member of existing) {
    if (!member?.name || byName.has(member.name)) continue;
    byName.set(member.name, member);
    order.push(member.name);
  }
  return order.map((name) => byName.get(name)!);
}

const transcripts = new TranscriptLoader();
const feedReads = new Map<string, symbol>();

function releaseSession(store: MeshStore, id: string): void {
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
  recentlyCreatedDshIds: new Map(),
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
  rightSwarmTab: 'graph',
  rightInspectMember: null,
  memberFocusBySession: new Map(),
  swarmDraftBySession: new Map(),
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
  lastError: '',
  sseState: 'connecting',
  notifyTimer: null,
  notifyRaf: null,

  notify() {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch (error) {
        // Set without notifying: the broken subscriber would fail again on the next render.
        this.lastError = describeError(error, '界面更新失败');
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

  setError(text) {
    if (this.lastError === text) return;
    this.lastError = text;
    this.notify();
  },

  reportError(error, fallback) {
    this.setError(describeError(error, fallback));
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

  /** Swarm start failures are written for the user; the sanitised hint would hide the reason. */
  reportServerError(error, fallback) {
    const raw = error instanceof Error ? error.message : String(error ?? '');
    this.setError(raw ? `${fallback}：${raw}` : fallback);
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
    if (!this.refCount) {
      feedReads.clear();
      transcripts.cancelPending();
    }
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
        if (!this.bindings[id]) this.targetBySession.delete(id);
      }
      for (const [dshId, b] of Object.entries(this.bindings)) {
        if (b.adapterId) this.targetBySession.set(dshId, b.adapterId);
        const pair = `${dshId}:${b.adapterId}`;
        if (b.acpSessionId && !this.boundSessionByPair.has(pair)) {
          const live = this.sessions.find(
            (v) => v.session?.id === b.acpSessionId && v.session.status !== 'closed',
          );
          if (live) this.boundSessionByPair.set(pair, b.acpSessionId);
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
    keepRowsVisible();
    pruneDeadBindings();
    this.syncSessionDerived();
    this.notify();
  },

  syncSessionDerived() {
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
    } catch (error) {
      this.reportError(error, '读取状态失败');
    }
  },

  /** One request for every swarm; the detail is inlined, so there is no per-swarm follow-up. */
  async refreshSwarms() {
    try {
      const data = await apiJson<AmSwarmsResponse>('/agent-mesh/api/swarms');
      this.swarms = mergeObjectiveSnapshot(this.swarms, data.swarms || []);
      this.recovered = data.recovered || [];
      this.pruneSwarmFocus();
      this.notify();
    } catch (error) {
      this.reportError(error, '读取协同失败');
    }
  },

  /**
   * One plain GET, never a poll: SSE pushes every later projection, this only primes a panel
   * that was opened while no swarm event was flowing.
   */
  async refreshInbox() {
    try {
      this.inbox = await apiJson<SwarmInboxView>('/agent-mesh/api/inbox');
      this.notify();
    } catch (error) {
      this.reportError(error, '读取注意力收件箱失败');
    }
  },

  async startSwarm(input) {
    const detail = await apiJson<SwarmDetailView>('/agent-mesh/api/swarms', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    this.upsertSwarm(detail);
    this.notify();
    return detail;
  },

  /**
   * Explicit cold resume of one interrupted swarm. The POST is the only thing that mounts it:
   * the scan itself never starts a process, and the returned detail replaces the recovered row.
   */
  async resumeRecoveredSwarm(swarmId) {
    const detail = await apiJson<SwarmDetailView>(
      `/agent-mesh/api/swarms/recovered/${encodeURIComponent(swarmId)}/resume`,
      { method: 'POST', body: JSON.stringify({}) },
    );
    this.recovered = this.recovered.filter((entry) => entry.swarmId !== swarmId);
    this.upsertSwarm(detail);
    this.setRightPaneState({ mode: 'swarm', swarmId: detail.swarm.id, tab: 'graph', memberName: null });
    this.notify();
    return detail;
  },

  async swarmAction(swarmId, suffix, payload) {
    return apiJson<AmSwarmActionResponse>(`/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}${suffix}`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    });
  },

  async spawnSwarmMember(swarmId, payload) {
    const result = await apiJson<AmSwarmSpawnResult>(
      `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    if (this.sseState !== 'open') await this.refreshSwarms();
    return result;
  },

  /** Persists one operator edit of a proposed ghost card (#4). */
  async updateSwarmProposal(
    swarmId: string,
    memberName: string,
    patch: SwarmProposalUpdateInput,
  ) {
    const data = await apiJson<{ member: SwarmMemberRecord }>(
      `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members/${encodeURIComponent(memberName)}/proposal`,
      { method: 'PATCH', body: JSON.stringify(patch) },
    );
    return data.member;
  },

  /** Single-card delete of one proposed ghost; the endpoint is proposed-only by design. */
  async deleteSwarmProposal(swarmId: string, memberName: string) {
    return apiJson<{ discardedNames: string[] }>(
      `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members/${encodeURIComponent(memberName)}/proposal`,
      { method: 'DELETE' },
    );
  },

  getSwarmDraft(sessionId) {
    return (
      this.swarmDraftBySession.get(sessionId) || {
        active: false,
        permissionCeiling: 'workspace_full',
        autonomyMode: readStoredAutonomyMode('supervised'),
        slots: [],
      }
    );
  },

  setSwarmDraft(sessionId, patch) {
    if (!sessionId) return;
    if (patch.autonomyMode) {
      writeStoredAutonomyMode(patch.autonomyMode);
    }
    const prev = this.getSwarmDraft(sessionId);
    this.swarmDraftBySession.set(sessionId, { ...prev, ...patch });
    this.notify();
  },

  addSwarmSlot(sessionId, adapterId, options = {}) {
    if (!sessionId || !adapterId) return null;
    const prev = this.getSwarmDraft(sessionId);
    if (options.reuseExisting) {
      const existing = prev.slots.find((slot) => slot.adapterId === adapterId);
      if (existing) {
        this.ensureProbed(adapterId);
        return existing;
      }
    }
    // Fail-closed defaults: a member is never allowed to be more permissive than the swarm
    // ceiling or the workspace-wide policy, and an empty model/effort/workspace means
    // "跟随全局" (the backend resolves it to the adapter override, then the global setting).
    const ceiling = prev.permissionCeiling || 'workspace_full';
    const globalPermission = swarmPermissionFromPolicy(this.settings?.defaultPermissionPolicy);
    const permission =
      ceiling === 'read_only' || globalPermission === 'read_only' ? 'read_only' : 'workspace_full';
    const slot: AmSwarmDraftSlot = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      adapterId,
      name: '',
      model: '',
      reasoningEffort: '',
      permission,
      workspaceMode: permission === 'read_only' ? 'inherit' : '',
    };
    this.swarmDraftBySession.set(sessionId, {
      ...prev,
      active: true,
      slots: [...prev.slots, slot],
    });
    this.ensureProbed(adapterId);
    this.notify();
    return slot;
  },

  updateSwarmSlot(sessionId, slotId, patch) {
    if (!sessionId) return;
    const prev = this.getSwarmDraft(sessionId);
    this.swarmDraftBySession.set(sessionId, {
      ...prev,
      slots: prev.slots.map((slot) => (slot.id === slotId ? { ...slot, ...patch } : slot)),
    });
    this.notify();
  },

  removeSwarmSlot(sessionId, slotId) {
    if (!sessionId) return;
    const prev = this.getSwarmDraft(sessionId);
    this.swarmDraftBySession.set(sessionId, {
      ...prev,
      slots: prev.slots.filter((slot) => slot.id !== slotId),
    });
    this.notify();
  },

  findSwarmForSession(dshSessionId) {
    if (!dshSessionId) return null;
    const candidateIds = new Set<string>();
    const target = this.targetBySession.get(dshSessionId);
    if (target) {
      const bound = this.boundSessionByPair.get(`${dshSessionId}:${target}`);
      if (bound) candidateIds.add(bound);
    }
    for (const [pair, sid] of this.boundSessionByPair.entries()) {
      if (pair.startsWith(`${dshSessionId}:`)) candidateIds.add(sid);
    }
    if (candidateIds.size === 0) return null;
    return (
      this.swarms.find(
        (entry) =>
          candidateIds.has(entry.coordinatorSessionId as string) ||
          (entry.members || []).some((m) => m.sessionId && candidateIds.has(m.sessionId)),
      ) || null
    );
  },

  focusedSwarmMember(dshSessionId) {
    const detail = this.findSwarmForSession(dshSessionId);
    if (!detail) return null;
    const coordinator = findSwarmCoordinator(detail);
    const focus = this.memberFocusBySession.get(dshSessionId);
    // A pin from another swarm, or one whose member vanished, falls back to the coordinator.
    if (!focus || focus.swarmId !== detail.swarm.id) return coordinator;
    const member = detail.members.find((item) => item.name === focus.memberName);
    if (!member || member.role === 'coordinator' || member.name === SWARM_COORDINATOR) {
      return coordinator;
    }
    return member;
  },

  focusedMemberName(dshSessionId) {
    return this.focusedSwarmMember(dshSessionId)?.name || '';
  },

  focusSwarmMember(dshSessionId, memberName) {
    const detail = this.findSwarmForSession(dshSessionId);
    if (!detail || !memberName) return false;
    const member = detail.members.find((item) => item.name === memberName);
    if (!member) return false;
    const isCoordinator = member.role === 'coordinator' || member.name === SWARM_COORDINATOR;
    if (isCoordinator) {
      this.memberFocusBySession.delete(dshSessionId);
    } else {
      this.memberFocusBySession.set(dshSessionId, {
        swarmId: detail.swarm.id,
        memberName: member.name,
      });
    }
    // Focus is pure view state: the binding and the swarm's coordinator session stay untouched.
    this.notify();
    if (!isCoordinator && member.sessionId) void this.loadSessionHistory(member.sessionId);
    return true;
  },

  clearSwarmFocus(dshSessionId) {
    if (this.memberFocusBySession.delete(dshSessionId)) this.notify();
  },

  pruneSwarmFocus() {
    let changed = false;
    for (const [dshSessionId, focus] of [...this.memberFocusBySession.entries()]) {
      const detail = this.swarms.find((entry) => entry.swarm.id === focus.swarmId);
      const member = detail?.members.find((item) => item.name === focus.memberName);
      if (!detail || !member || member.role === 'coordinator' || member.name === SWARM_COORDINATOR) {
        this.memberFocusBySession.delete(dshSessionId);
        changed = true;
      }
    }
    return changed;
  },

  setRightPaneState(patch) {
    if (patch.mode) this.rightPaneMode = patch.mode;
    if (patch.dshSessionId !== undefined) this.splitSessionId = patch.dshSessionId;
    if (patch.swarmId !== undefined) this.rightSwarmId = patch.swarmId;
    if (patch.tab) this.rightSwarmTab = patch.tab;
    if (patch.memberName !== undefined) this.rightInspectMember = patch.memberName;
    this.notify();
  },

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
        const grew = { ...last, text: last.text + item.text };
        const updated = [...list.slice(0, -1), grew];
        this.sessionFeedBySessionId.set(sessionId, updated);
        if (item.role === 'assistant') {
          // Streaming answers run on their own animation clock; a store notification here would
          // repaint every panel subscriber for every token.
          pushStreamText(`feed:${sessionId}\u0000${grew.id}`, grew.text);
          return;
        }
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
            if (record.role === 'assistant' && record.streaming) {
              next[index] = { ...record, streaming: false };
            }
          }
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

  /** Selected historical version, or the member's active version when none is pinned. */
  selectedMemberVersion(swarmId, memberName) {
    const member = findSwarmMember(this.swarms, swarmId, memberName);
    return (
      this.memberVersionSelection.get(memberVersionKey(swarmId, memberName)) ??
      member?.activeVersion ??
      1
    );
  },

  /**
   * Pins the read-only view of one member to a historical version. Selecting the active version
   * clears the pin and restores the live feed; no ACP call is ever made from this path.
   */
  selectMemberVersion(swarmId, memberName, version) {
    const member = findSwarmMember(this.swarms, swarmId, memberName);
    if (!member || !Number.isInteger(version) || version < 1) return;
    const activeVersion = member.activeVersion ?? 1;
    if (!(member.sessionHistory ?? []).some((entry) => entry.version === version)) return;
    const key = memberVersionKey(swarmId, memberName);
    if (version === activeVersion) this.memberVersionSelection.delete(key);
    else this.memberVersionSelection.set(key, version);
    this.notify();
    if (version !== activeVersion) {
      void this.loadMemberVersion(swarmId, memberName, version);
    } else if (member.sessionId) {
      void this.loadSessionHistory(member.sessionId);
    }
  },

  /** Read-only projection for the activity tab; null while the active (live) version is selected. */
  memberHistoryView(swarmId, memberName) {
    const member = findSwarmMember(this.swarms, swarmId, memberName);
    if (!member) return null;
    const selectedVersion = this.selectedMemberVersion(swarmId, memberName);
    if (selectedVersion === (member.activeVersion ?? 1)) return null;
    const meta = (member.sessionHistory ?? []).find((entry) => entry.version === selectedVersion);
    if (!meta) return null;
    const key = memberVersionTranscriptKey(swarmId, memberName, selectedVersion);
    const transcript = this.memberVersionTranscripts.get(key);
    return {
      version: selectedVersion,
      sessionId: transcript?.sessionId ?? meta.sessionId,
      worktreeCommit: transcript?.worktreeCommit ?? meta.worktreeCommit,
      reason: transcript?.reason ?? meta.reason,
      createdAt: transcript?.createdAt ?? meta.createdAt,
      loading: this.memberVersionLoading.has(key),
      error: this.memberVersionErrors.get(key) || '',
      events: transcript?.events ?? [],
    };
  },

  async loadMemberVersion(swarmId, memberName, version) {
    const key = memberVersionTranscriptKey(swarmId, memberName, version);
    if (this.memberVersionTranscripts.has(key) || this.memberVersionLoading.has(key)) return;
    this.memberVersionLoading.add(key);
    this.memberVersionErrors.delete(key);
    this.notify();
    try {
      const data = await apiJson<AmMemberVersionTranscript>(
        `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members/${encodeURIComponent(memberName)}/versions/${version}`,
      );
      this.memberVersionTranscripts.set(key, data);
    } catch (error) {
      this.memberVersionErrors.set(key, describeError(error, '读取历史版本失败'));
    } finally {
      this.memberVersionLoading.delete(key);
      this.notify();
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
    return !binding || binding.adapterId !== adapterId ||
      Boolean(this.messagesByPair.get(`${id}:${adapterId}`)?.some((m) => m.role === 'user')) ||
      (binding.updatedAt ? transcripts.ready(this, id) : this.transcriptsLoaded);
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
    if (this.messagesByPair.get(pair)?.some((m) => m.role === 'user')) return;
    if (binding.updatedAt) void transcripts.load(this, id);
    else void this.hydrateTranscripts();
  },

  upsertSwarm(detail) {
    if (!detail?.swarm?.id) return;
    const index = this.swarms.findIndex((entry) => entry.swarm.id === detail.swarm.id);
    if (index < 0) {
      this.swarms = [...this.swarms, detail];
      return;
    }
    const next = this.swarms.slice();
    next[index] = { ...detail, swarm: newerObjective(detail.swarm, next[index]?.swarm) };
    this.swarms = next;
  },

  patchSwarm(swarmId, patch) {
    const index = this.swarms.findIndex((entry) => entry.swarm.id === swarmId);
    if (index < 0) return false;
    const next = this.swarms.slice();
    next[index] = { ...next[index], ...patch };
    this.swarms = next;
    return true;
  },

  patchSwarmMember(swarmId, member) {
    const entry = this.swarms.find((item) => item.swarm.id === swarmId);
    if (!entry || !member?.name) return false;
    const index = entry.members.findIndex((item) => item.name === member.name);
    const members =
      index < 0
        ? [...entry.members, member]
        : entry.members.map((item, position) => (position === index ? member : item));
    return this.patchSwarm(swarmId, { members });
  },

  /** Merges a swarm event into the snapshot; false when the swarm is unknown. */
  applySwarmEvent(ev) {
    if (ev.type === 'swarm_inbox') {
      this.inbox = ev.inbox;
      this.scheduleNotify();
      return true;
    }
    const swarmId = ev.swarmId;
    const entry = this.swarms.find((item) => item.swarm.id === swarmId);
    if (ev.type === 'swarm_started') {
      // A cold-resumed mount carries its worktree diagnostics and zero-ACP marker; never drop
      // them when the roster event replaces the inlined detail. Also merge already-known
      // members by name so a late swarm_started frame cannot erase a member_state update.
      const coldResume = ev.coldResume ?? entry?.coldResume;
      const worktreeHealth = ev.worktreeHealth ?? entry?.worktreeHealth;
      const mergedMembers = mergeSwarmMembers(entry?.members || [], ev.members || []);
      this.upsertSwarm({
        swarm: ev.swarm,
        members: mergedMembers,
        memberPhases: ev.memberPhases ?? entry?.memberPhases,
        budget: ev.budget,
        edges: entry?.edges || [],
        board: entry?.board || [],
        pendingRestores: entry?.pendingRestores || [],
        joinGroups: entry?.joinGroups || [],
        coordinatorSessionId: ev.coordinatorSessionId,
        filePath: entry?.filePath || '',
        ...(coldResume ? { coldResume } : {}),
        ...(worktreeHealth ? { worktreeHealth } : {}),
      });
      this.scheduleNotify();
      return true;
    }
    if (!entry) return false;

    if (ev.type === 'swarm_turn' && ev.phase !== 'started') {
      const sessionId = ev.sessionId ?? entry.members.find((m) => m.name === ev.memberName)?.sessionId;
      if (sessionId) {
        const feed = this.sessionFeedBySessionId.get(sessionId);
        if (feed) this.sessionFeedBySessionId.set(sessionId, finishStream(feed));
        const pair = this.findPairByBoundSession(sessionId);
        const messages = pair && this.messagesByPair.get(pair);
        if (pair && messages) this.messagesByPair.set(pair, finishStream(messages));
      }
    } else if (ev.type === 'swarm_member_state') {
      if (!this.patchSwarmMember(swarmId, ev.member)) return false;
    } else if (ev.type === 'swarm_member_rollover') {
      // A rollover changes the active version and rewrites the old archive: drop the pinned
      // read-only selection and its cached transcript so the member returns to the live view.
      if (!this.patchSwarmMember(swarmId, ev.member)) return false;
      const key = memberVersionKey(swarmId, ev.member.name);
      this.memberVersionSelection.delete(key);
      for (const transcriptKey of Array.from(this.memberVersionTranscripts.keys())) {
        if (transcriptKey.startsWith(`${key}:`)) this.memberVersionTranscripts.delete(transcriptKey);
      }
    } else if (ev.type === 'swarm_board_posted') {
      const seen = new Set(entry.board.map((post) => post.seq));
      const added = [ev.message, ...(ev.breakerMessages || [])].filter(
        (post) => post && !seen.has(post.seq),
      );
      this.patchSwarm(swarmId, {
        board: [...entry.board, ...added],
        swarm: { ...entry.swarm, boardHeadSeq: ev.boardHeadSeq ?? entry.swarm.boardHeadSeq },
      });
    } else if (ev.type === 'swarm_goal') {
      const swarm = newerObjective(entry.swarm, ev.swarm);
      if (swarm === entry.swarm) return true;
      this.patchSwarm(swarmId, { swarm });
    } else if (ev.type === 'swarm_autonomy') {
      this.patchSwarm(swarmId, { swarm: newerObjective(ev.swarm, entry.swarm) });
    } else if (ev.type === 'swarm_budget') {
      this.patchSwarm(swarmId, {
        budget: ev.budget,
        swarm: { ...entry.swarm, status: ev.status, attentionReason: ev.attentionReason },
      });
    } else if (ev.type === 'swarm_restores') {
      this.patchSwarm(swarmId, { pendingRestores: ev.pendingRestores || [] });
    } else if (ev.type === 'swarm_warning') {
      const list = this.swarmWarnings.get(swarmId) || [];
      this.swarmWarnings.set(swarmId, [...list, ev.message].slice(-3));
    } else if (ev.type === 'swarm_shutdown') {
      this.swarms = this.swarms.filter((item) => item.swarm.id !== swarmId);
      this.swarmWarnings.delete(swarmId);
    }
    // A closed swarm or a vanished member must release the left pane back to the coordinator.
    this.pruneSwarmFocus();
    this.scheduleNotify();
    return true;
  },

  async refreshSkills(scope = 'global', projectDir = '') {
    try {
      const params = new URLSearchParams({ scope });
      if (projectDir) params.set('projectDir', projectDir);
      this.skillsReport = await apiJson<AmSkillSyncInspectionReport>(
        `/agent-mesh/api/skills/status?${params.toString()}`,
      );
      this.notify();
    } catch (error) {
      this.reportError(error, '读取 Skill 状态失败');
    }
  },

  async probeAdapter(adapterId, cwd = '') {
    if (this.probingIds.has(adapterId)) return null;
    this.probingIds.add(adapterId);
    this.notify();
    try {
      const report = await apiJson<AmProbeReport>(
        `/agent-mesh/api/adapters/${encodeURIComponent(adapterId)}/probe`,
        {
          method: 'POST',
          body: JSON.stringify(cwd ? { cwd } : {}),
        },
      );
      await this.refreshState();
      return report;
    } catch (error) {
      this.reportError(error, '探测失败');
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

  connectSse() {
    if (typeof EventSource === 'undefined' || this.es) return;
    const es = new EventSource('/agent-mesh/api/events?lite=1');
    this.es = es;
    this.sseState = 'connecting';
    es.onopen = () => {
      this.sseState = 'open';
      if (this.lastError === SSE_DOWN_TEXT) this.setError('');
      this.scheduleNotify();
    };
    es.onerror = () => {
      this.sseState = 'error';
      this.setError(SSE_DOWN_TEXT);
    };
    es.onmessage = (msg) => {
      let ev: AmServerEvent;
      try {
        ev = JSON.parse(msg.data) as AmServerEvent;
      } catch (error) {
        this.reportError(error, '收到无法解析的实时事件');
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
        this.reportError(error, '处理实时事件失败');
      }
    };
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
      const grew = { ...last, text: last.text + item.text };
      const updated = [...list.slice(0, -1), grew];
      this.messagesByPair.set(pair, updated);
      if (item.role === 'assistant') {
        // The streaming row subscribes to this clock directly; skipping the store notification is
        // what keeps one answer frame from re-rendering the whole conversation tree.
        pushStreamText(`chat:${pair}\u0000${grew.id}`, grew.text);
        return;
      }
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
          if (record.role === 'assistant' && record.streaming) {
            next[index] = { ...record, streaming: false };
          }
        }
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
      next = {
        ...prev,
        lastTool: {
          id: te.toolCallId,
          title: te.title || prev.lastTool?.title || '',
          status: te.status || prev.lastTool?.status || '',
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

  async setTarget(sessionId, adapterId, options = {}) {
    if (!sessionId || sessionId === '__hero__') return;
    if (adapterId === 'dsh' && !options.takeover) {
      const binding = this.bindings[sessionId];
      const boundIds = collectAcpSessionsForDsh(sessionId);
      this.targetBySession.delete(sessionId);
      clearBoundPairsForDsh(sessionId);
      syncTakeover();
      this.notify();
      for (const acpId of boundIds) {
        const view = this.sessions.find((v) => v.session?.id === acpId);
        if (!this.sessionsLoaded || (view && view.session?.status !== 'closed')) {
          await closeAcpSessionSafe(acpId, {
            worktree: Boolean(view?.worktree) || binding?.workspaceMode === 'worktree',
          }).catch((error) => this.reportError(error, '关闭会话失败'));
        }
      }
      try {
        await deleteBinding(sessionId);
      } catch (error) {
        this.reportError(error, '解除绑定失败');
      }
      if (this.sseState !== 'open') await this.refreshState();
      return;
    }
    markDshSessionTouched(sessionId);
    const cwd = resolveSessionCwd(appCtx, sessionId);
    this.targetBySession.set(sessionId, adapterId);
    syncTakeover();
    this.notify();
    if (this.getWorkspaceMode(sessionId) === 'inherit') this.prewarmAgent(adapterId, cwd);
    await persistBinding(sessionId, adapterId, {
      title: displayAdapterName(adapterId),
      cwd,
      workspaceMode: this.getWorkspaceMode(sessionId),
    });
    if (this.sseState !== 'open') await this.refreshState();
  },
};

// The discovered skill catalog keeps its own cache; a finished load repaints the panel here.
bindSkillCatalogNotifier(() => store.notify());
bindQuotaStore(store);




function finishStream<T extends { streaming?: boolean }>(rows: T[]): T[] {
  return rows.map((row) => row.streaming ? { ...row, streaming: false } : row);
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
  return false;
}


export function useMeshStore<T = MeshStore>(selector?: (state: MeshStore) => T): T {
  const [, setTick] = React.useState(0);
  const selRef = React.useRef<((state: MeshStore) => T) | null>(null);
  const prevRef = React.useRef<unknown>(null);
  selRef.current = selector || null;
  const current = typeof selector === 'function' ? selector(store) : (store as unknown as T);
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
