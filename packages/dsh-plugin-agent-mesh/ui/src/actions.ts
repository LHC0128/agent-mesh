/**
 * session binding, queueing, composer takeover and right-pane navigation actions.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmBindingExtra, AmHostContext, AmSendOptions, AmSessionListRow, AmSessionsSnapshot, AmSlotOwner, AmStartConversationOptions, AmSteerOptions } from './ui-types.js';
import { store } from './store.js';
import { appCtx, createWorkspaceSession, getBetterSidebarService, getLayoutService, getSessionsService, getSidebarRightService, getUiWorkspaceService, getWorkspacesService, renameReferencedSession, standaloneHost } from './host.js';
import { apiJson, cancelAsk, cancelSession, closeAcpSession, deleteBinding, describeError, forkSession, prepareHandoff, rewindSession, steerSession } from './api.js';
import { MeshConversation } from './components/conversation.js';
import { pendingQuestionOf } from './components/question-card.js';
import { formatHandoffReceipt } from './components/handoff-card.js';
import { displayAdapterName } from './marks.js';
import type { AmAskResponse, AmPromptContent } from './ui-models.js';
import type { AmDisplayAttachment, AmRightPanePatch } from './ui-composer-types.js';
import { BOARD_PANEL_KEY, RIGHT_TAB_ID } from './theme.js';
import type { HandoffBundle, SessionBindingRecord, SessionBindingSummary } from './contracts.js';
import { transcripts } from './store-transcripts.js';
import { sessionSupportsNativeSteering, sliceMessagesBefore } from './session-rewind.js';
import { tr } from './i18n/index.js';
export let takeoverDispose: (() => void) | null | undefined = null;

export let takeoverSignature = '';

let warnedMissingStatus = false;
const runningRows = new Set<string>();

/** Detaches the tracked composer takeover (called when apply() is disposed). */
export function resetTakeover(): void {
  for (const id of runningRows) getSessionsService()?.handleSessionStatus?.(id, false);
  runningRows.clear();
  takeoverDispose?.();
  takeoverDispose = null;
  takeoverSignature = '';
}


export function resolveSessionCwd(ctx: AmHostContext | null, sessionId?: string): string {
  try {
    const sessionsSvc = getSessionsService(ctx);
    const snap = sessionsSvc?.list?.getSnapshot?.();
    const targetId = sessionId || snap?.current;
    if (targetId && snap?.byId?.[targetId]?.cwd) {
      return snap.byId[targetId].cwd;
    }
    const wsSvc = getWorkspacesService(ctx);
    const wsSnap = wsSvc?.list?.getSnapshot?.();
    if (targetId && Array.isArray(wsSnap?.items)) {
      const hit = wsSnap.items.find(
        (w) => Array.isArray(w.sessionIds) && w.sessionIds.includes(targetId),
      );
      if (hit?.path) return hit.path;
    }
    // A missing row during a workspace switch must never route an existing chat into another repo.
    if (targetId && store.bindings[targetId]?.cwd) return store.bindings[targetId].cwd;
    if (!targetId && Array.isArray(wsSnap?.items) && wsSnap.items[0]?.path) {
      return wsSnap.items[0].path;
    }
  } catch (error) {
    console.warn('[agent-mesh] could not resolve session cwd:', error);
  }
  return store.settings?.defaultCwd || '';
}


export function hostTitle(id: string): string {
  return getSessionsService()?.list?.getSnapshot?.()?.byId?.[id]?.title?.trim() || '';
}


export function getArchivedDshSessionIds(): Set<string> {
  try {
    const ids = getWorkspacesService()?.list?.getSnapshot?.()?.archivedSessionIds;
    if (Array.isArray(ids) && ids.length > 0) return new Set(ids);
  } catch (error) {
    console.warn('[agent-mesh] could not read archived sessions:', error);
  }
  return new Set<string>();
}


export function isDshSessionArchived(
  dshSessionId: string | undefined,
  listSnap?: AmSessionsSnapshot | null,
  archivedIds?: Set<string>,
): boolean {
  if (!dshSessionId) return false;
  const set = archivedIds || getArchivedDshSessionIds();
  if (set.has(dshSessionId)) return true;
  const row = listSnap?.byId?.[dshSessionId];
  return Boolean(row && (row.archived || row.archivedAt));
}


export function isDshSessionOpenable(
  dshSessionId: string | undefined,
  listSnap?: AmSessionsSnapshot | null,
  archivedIds?: Set<string>,
): boolean {
  if (!dshSessionId || dshSessionId === '__hero__' || standaloneHost) return false;
  const snap = listSnap || getSessionsService()?.list?.getSnapshot?.();
  if (isDshSessionArchived(dshSessionId, snap, archivedIds)) return false;
  if (snap && snap.phase === 'ready') {
    return Boolean(snap.byId?.[dshSessionId]);
  }
  return true;
}


export function collectAcpSessionsForDsh(dshSessionId: string): string[] {
  const ids = new Set<string>();
  const binding = store.bindings[dshSessionId];
  if (binding?.acpSessionId) ids.add(binding.acpSessionId);
  const prefix = `${dshSessionId}:`;
  for (const [pair, acpId] of store.boundSessionByPair.entries()) {
    if (pair.startsWith(prefix) && acpId) ids.add(acpId);
  }
  return [...ids];
}


export function clearBoundPairsForDsh(dshSessionId: string): void {
  const prefix = `${dshSessionId}:`;
  for (const pair of [...store.boundSessionByPair.keys()]) {
    if (pair.startsWith(prefix)) store.boundSessionByPair.delete(pair);
  }
}


/**
 * Drops what this tab still shows of a conversation whose saved record is being deleted. Rows that
 * outlive the record would reappear on the next Agent pick and look like context no Agent holds.
 */
export function forgetConversationRows(dshSessionId: string): void {
  const prefix = `${dshSessionId}:`;
  const maps = [
    store.messagesByPair,
    store.queueByPair,
    store.planByPair,
    store.noticesByPair,
    store.diffByPair,
    store.statsByPair,
    store.usageByPair,
    store.tokenTotalsByPair,
  ];
  for (const map of maps) {
    for (const pair of [...map.keys()]) if (pair.startsWith(prefix)) map.delete(pair);
  }
  store.pendingHandoffBySession.delete(dshSessionId);
}


export async function clearBindingAcpSession(
  dshSessionId: string,
  binding: SessionBindingSummary,
): Promise<void> {
  if (!dshSessionId || !binding?.adapterId || !binding.acpSessionId) return;
  if (store.clearingBindingIds.has(dshSessionId)) return;
  store.clearingBindingIds.add(dshSessionId);
  try {
    await apiJson(`/agent-mesh/api/bindings/${encodeURIComponent(dshSessionId)}`, {
      method: 'POST',
      body: JSON.stringify({
        adapterId: binding.adapterId,
        acpSessionId: '',
      }),
    });
    if (store.bindings[dshSessionId]?.acpSessionId === binding.acpSessionId) {
      const next = { ...store.bindings[dshSessionId] };
      delete next.acpSessionId;
      store.bindings = { ...store.bindings, [dshSessionId]: next };
    }
  } catch (error) {
    store.reportError(tr('chat.srcUpdateArchivedBinding'), error, {
      retry: () => clearBindingAcpSession(dshSessionId, binding),
    });
  } finally {
    store.clearingBindingIds.delete(dshSessionId);
  }
}


export async function closeAcpSessionSafe(
  acpSessionId: string,
  options: { worktree?: boolean } = {},
): Promise<void> {
  if (!acpSessionId || store.closingSessionIds.has(acpSessionId)) return;
  store.closingSessionIds.add(acpSessionId);
  try {
    const dependentSwarms = store.swarms.filter(
      (entry) => entry?.coordinatorSessionId === acpSessionId && entry?.swarm?.id,
    );
    for (const entry of dependentSwarms) {
      const swarmId = entry.swarm.id;
      if (store.closingSwarmIds.has(swarmId)) continue;
      store.closingSwarmIds.add(swarmId);
      try {
        await store.swarmAction(swarmId, '/hibernate', {});
        store.swarms = store.swarms.filter((item) => item.swarm.id !== swarmId);
      } finally {
        store.closingSwarmIds.delete(swarmId);
      }
    }
    await closeAcpSession(acpSessionId, dependentSwarms.length ? { worktree: false } : options);
    store.clearBoundSession(acpSessionId);
    store.activityBySession.delete(acpSessionId);
    store.patchSession(acpSessionId, { status: 'closed' });
    store.notify();
  } finally {
    store.closingSessionIds.delete(acpSessionId);
  }
}


export function pruneDeadBindings(): void {
  const sessions = getSessionsService();
  const snap = sessions?.list?.getSnapshot?.();
  const archivedIds = getArchivedDshSessionIds();
  const ready = Boolean(snap?.phase === 'ready' && snap.byId);
  if (!ready && archivedIds.size === 0) return;

  const byId: Record<string, AmSessionListRow> = snap?.byId || {};
  const candidateIds = new Set([
    ...store.externalIds(),
    ...Object.keys(store.bindings || {}),
  ]);
  let changed = false;

  for (const id of candidateIds) {
    if (!id || id === '__hero__') continue;
    const binding = store.bindings[id];
    const acpIds = collectAcpSessionsForDsh(id);

    // 1. Archived DSH session: keep binding metadata and hibernate dependent swarms.
    if (isDshSessionArchived(id, snap, archivedIds)) {
      store.seenInList.delete(id);
      store.nudgedIds.delete(id);
      const liveIds = acpIds.filter((acpId) => {
        if (!store.sessionsLoaded) return true;
        const view = store.sessions.find((v) => v.session?.id === acpId);
        return Boolean(view && view.session?.status !== 'closed');
      });
      if (liveIds.length > 0 || binding?.acpSessionId) {
        clearBoundPairsForDsh(id);
        changed = true;
        for (const acpId of liveIds) {
          const close = () => closeAcpSessionSafe(acpId, { worktree: false });
          void close().catch((error) => store.reportError(tr('chat.srcCleanArchived'), error, { retry: close }));
        }
        if (binding?.acpSessionId) {
          void clearBindingAcpSession(id, binding);
        }
      }
      continue;
    }

    if (!ready) continue;

    if (byId[id]) {
      store.seenInList.add(id);
      continue;
    }

    // A cold client has no authority to delete bindings it has never seen in the host catalog.
    if (!store.seenInList.delete(id)) continue;
    store.nudgedIds.delete(id);
    store.targetBySession.delete(id);
    store.pendingHandoffBySession.delete(id);
    clearBoundPairsForDsh(id);
    changed = true;

    for (const acpId of acpIds) {
      const view = store.sessions.find((v) => v.session?.id === acpId);
      if (!store.sessionsLoaded || (view && view.session?.status !== 'closed')) {
        const close = () => closeAcpSessionSafe(acpId, { worktree: false });
        void close().catch((error) => store.reportError(tr('chat.srcCleanDeleted'), error, { retry: close }));
      }
    }
    if (binding && !store.deletingBindingIds.has(id)) {
      store.deletingBindingIds.add(id);
      void deleteBinding(id)
        .catch((error) => store.reportError(tr('common.sourceUnbind'), error, { retry: () => deleteBinding(id) }))
        .finally(() => store.deletingBindingIds.delete(id));
    }
  }

  if (changed) {
    syncTakeover();
    store.scheduleNotify();
  }
}


export function keepRowsVisible(): void {
  const sessions = getSessionsService();
  if (!sessions?.handleSessionStatus) {
    if (!warnedMissingStatus) {
      warnedMissingStatus = true;
      console.warn('[agent-mesh] sessions.handleSessionStatus unavailable; bound rows stay hidden');
    }
    return;
  }
  const snap = sessions.list?.getSnapshot?.();
  const byId: Record<string, AmSessionListRow> = snap?.byId || {};
  const archivedIds = getArchivedDshSessionIds();
  const running = new Set(store.sessions.filter((v) => v.session.status === 'running').map((v) => v.session.id));
  for (const id of runningRows) {
    if (store.isExternal(id) && byId[id] && !isDshSessionArchived(id, snap, archivedIds)) continue;
    runningRows.delete(id);
    if (byId[id]) sessions.handleSessionStatus(id, false);
  }
  for (const id of store.externalIds()) {
    if (isDshSessionArchived(id, snap, archivedIds)) continue;
    const row = byId[id];
    if (!row) continue;
    const sid = store.boundSessionByPair.get(`${id}:${store.targetFor(id)}`);
    const active = Boolean(sid && running.has(sid));
    const engaged = store.nudgedIds.has(id);
    if (engaged && active === runningRows.has(id)) continue;
    // Marking a bound row "engaged" turns the host's blank session into a started conversation,
    // which ends the hero phase and docks the composer to the page bottom. An unsent conversation
    // stays blank. Another client needs the summary bit: hidden rows cannot be selected to load history.
    if (!engaged && !active && store.bindings[id]?.hasMessages !== true && store.messageCount(id) === 0) continue;
    store.nudgedIds.add(id);
    if (active) runningRows.add(id);
    else runningRows.delete(id);
    try {
      if (!engaged && !active) sessions.handleSessionStatus(id, true);
      sessions.handleSessionStatus(id, active);
    } catch (error) {
      store.nudgedIds.delete(id);
      console.warn('[agent-mesh] could not mark bound session row:', error);
    }
    const bindingTitle = store.bindings[id]?.title;
    if (!engaged && bindingTitle && !row.title) void renameDshSession(id, bindingTitle);
  }
}


/** What the takeover selector offers the elected MeshConversation. */
export interface TakeoverMatch {
  sessionId: string;
  pendingQuestion?: NonNullable<ReturnType<typeof pendingQuestionOf>>;
}

const TAKEOVER_ENTRY = { name: 'conversation.composer', priority: -1 };

/**
 * Routes the composer seat to the Mesh conversation for externally bound sessions. A question
 * the host bridges from the bound agent is rendered inside the Mesh conversation instead of
 * yielding the seat: declining would unmount the transcript (and the native view would replace it
 * with an empty conversation) until the question is answered. Unknown pending interactions still
 * decline so the host's own surfaces can take the seat.
 */
export function selectTakeover(owner: AmSlotOwner | null | undefined): TakeoverMatch | null {
  if (!owner || !owner.sessionId || !store.isExternal(owner.sessionId)) return null;
  if (!owner.pendingInteraction) return { sessionId: owner.sessionId };
  const pendingQuestion = pendingQuestionOf(owner.pendingInteraction);
  return pendingQuestion ? { sessionId: owner.sessionId, pendingQuestion } : null;
}

/**
 * Re-elect the composer takeover whenever the set of externally bound sessions changes.
 * The entry itself is registered once and kept: replacing it gives the chain a new entry
 * identity, which remounts every already-elected MeshConversation (replaying turn animations and
 * dropping scroll, focus and composer state). A transient declining entry still bumps the slot's
 * ledger version, so mounted composer outlets re-run the selector and only the sessions whose
 * binding actually changed mount or unmount.
 */
export function syncTakeover(): void {
  const ids = store.externalIds();
  const signature = ids.slice().sort().join('|');
  if (signature === takeoverSignature) return;
  const slots = appCtx?.slots;
  if (!slots?.register) return;
  if (!takeoverDispose) {
    if (ids.length === 0) {
      takeoverSignature = signature;
      return;
    }
    // Keep `slots` as the receiver: DSH's SlotRegistry.prototype.register reads `this.ctx`.
    takeoverDispose = slots.register({ ...TAKEOVER_ENTRY, select: selectTakeover }, MeshConversation);
    takeoverSignature = signature;
    return;
  }
  const ping = slots.register({ ...TAKEOVER_ENTRY, select: () => null }, MeshConversation);
  ping?.();
  takeoverSignature = signature;
}


export async function renameDshSession(sessionId: string, title: string): Promise<void> {
  const sessions = getSessionsService();
  if (!sessions || !title) return;
  try {
    if (sessions.using) {
      await sessions.using(sessionId, { source: 'agent-mesh' }, (reference) =>
        renameReferencedSession(reference, title),
      );
      return;
    }
    const binding = sessions.binding?.(sessionId);
    await binding?.session?.rename?.(title);
  } catch (error) {
    console.warn('[agent-mesh] rename failed:', error);
  }
}


export function openDshSession(
  sessionId: string,
  options: { adapterId?: string; acpSessionId?: string } = {},
): boolean {
  if (!sessionId) return false;
  try {
    if (options.adapterId) {
      store.targetBySession.set(sessionId, options.adapterId);
      if (options.acpSessionId) {
        store.boundSessionByPair.set(`${sessionId}:${options.adapterId}`, options.acpSessionId);
      }
      syncTakeover();
      store.notify();
    }
    const uiWorkspace = getUiWorkspaceService();
    const layout = getLayoutService();
    let opened = false;
    if (typeof uiWorkspace?.openSession === 'function') {
      uiWorkspace.openSession(sessionId);
      opened = true;
    } else {
      const sessions = getSessionsService();
      if (typeof sessions?.openSession === 'function') {
        sessions.openSession(sessionId);
        opened = true;
      } else if (typeof sessions?.select === 'function') {
        sessions.select(sessionId);
        opened = true;
      }
    }
    if (typeof layout?.selectPanel === 'function') {
      layout.selectPanel(null);
    }
    if (!opened) {
      store.showError(tr('chat.srcOpenLinked'), tr('chat.openLinkedNoNav'));
      return false;
    }
    if (typeof requestAnimationFrame === 'function' && typeof document !== 'undefined') {
      requestAnimationFrame(() => {
        const input = document.querySelector<HTMLElement>('.am-mesh .am-editor, .am-mesh .am-textarea');
        input?.focus?.();
      });
    }
    return true;
  } catch (error) {
    console.warn('[agent-mesh] open session failed:', error);
    store.reportError(tr('chat.srcOpenLinked'), error, { retry: () => openDshSession(sessionId, options) });
    return false;
  }
}


async function createDshSession(cwd?: string): Promise<string | null> {
  const sessions = appCtx?.get?.('sessions');
  if (!sessions?.create) return null;
  const workspaces = appCtx?.get?.('workspaces')?.list?.getSnapshot?.();
  const match = Array.isArray(workspaces?.items)
    ? workspaces.items.find((w) => w.path && cwd && w.path.toLowerCase() === cwd.toLowerCase())
    : undefined;
  const created = match?.workspaceId
    ? await sessions.create({ workspaceId: match.workspaceId })
    : await sessions.create(cwd ? { cwd } : {});
  return typeof created === 'string' && created ? created : null;
}


/**
 * Writes are queued per DSH session: the transcript is read when a write actually starts, so a
 * slow body can never land after a newer one and drop the messages saved in between.
 */
const bindingWrites = new Map<string, Promise<void>>();


async function writeBinding(
  dshSessionId: string,
  adapterId: string,
  extra?: AmBindingExtra,
): Promise<void> {
  const pair = `${dshSessionId}:${adapterId}`;
  // While a swarm owns the transcript, a permission edit must not overwrite its
  // saved answers with a partial stream from this tab.
  const { replaceMessages, metadataOnly, ...restExtra } = extra || {};
  const msgs = (metadataOnly ? [] : store.messagesByPair.get(pair) || []).map((m) => ({
    id: m.id,
    role: m.role,
    text: m.text,
    ...(m.cursorId ? { cursorId: m.cursorId } : {}),
    ...(m.toolCallId ? { toolCallId: m.toolCallId } : {}),
    ...(m.status ? { status: m.status } : {}),
    ...(m.kind ? { kind: m.kind } : {}),
    ...(m.adapterId ? { adapterId: m.adapterId } : {}),
  }));
  try {
    const { binding } = await apiJson<{ binding?: SessionBindingRecord }>(`/agent-mesh/api/bindings/${encodeURIComponent(dshSessionId)}`, {
      method: 'POST',
      body: JSON.stringify({
        adapterId,
        // Omit an empty transcript unless an explicit rewind truncated it to empty: the server
        // merges, so a page that has not restored its history yet never wipes saved messages.
        ...(msgs.length > 0 || replaceMessages ? { messages: msgs } : {}),
        ...restExtra,
      }),
    });
    if (binding?.updatedAt && (msgs.length || replaceMessages)) transcripts.acknowledge(dshSessionId, binding);
  } catch (error) {
    store.reportError(tr('chat.srcSaveBinding'), error, {
      retry: () => persistBinding(dshSessionId, adapterId, extra),
    });
    return;
  }
  store.clearErrors(tr('chat.srcSaveBinding'));
}


export function persistBinding(
  dshSessionId: string,
  adapterId: string,
  extra?: AmBindingExtra,
): Promise<void> {
  if (!dshSessionId || dshSessionId === '__hero__') return Promise.resolve();
  const previous = (bindingWrites.get(dshSessionId) || Promise.resolve()).catch(() => undefined);
  const next = previous.then(() => writeBinding(dshSessionId, adapterId, extra));
  bindingWrites.set(dshSessionId, next);
  return next.finally(() => {
    if (bindingWrites.get(dshSessionId) === next) bindingWrites.delete(dshSessionId);
  });
}


export async function startConversation(options: AmStartConversationOptions): Promise<string | null> {
  const { adapterId, baseSessionId, workspaceMode, workspaceId } = options;
  let cwd = options.cwd || '';
  let sessionId: string | null = null;
  try {
    if (workspaceId) {
      const items = appCtx?.get?.('workspaces')?.list?.getSnapshot?.()?.items || [];
      const workspace = items.find((w) => w.workspaceId === workspaceId);
      cwd = workspace?.path || cwd;
      sessionId = (await createWorkspaceSession(workspaceId)) as string | null;
    } else {
      cwd ||= resolveSessionCwd(appCtx, baseSessionId);
      sessionId = await createDshSession(cwd);
    }
  } catch (error) {
    console.warn('[agent-mesh] create session failed:', error);
  }
  if (!sessionId) return null;
  const mode = workspaceMode || store.settings?.defaultWorkspaceMode || 'inherit';
  store.workspaceModeByKey.set(sessionId, mode);
  store.targetBySession.set(sessionId, adapterId);
  if (options.draft) store.composerDrafts.set(sessionId, options.draft);
  if (options.handoff) store.setPendingHandoff(sessionId, options.handoff);
  syncTakeover();
  store.notify();
  openDshSession(sessionId);
  if (mode === 'inherit') store.prewarmAgent(adapterId, cwd);
  const existingHostTitle = hostTitle(sessionId);
  await persistBinding(sessionId, adapterId, {
    ...(existingHostTitle ? { title: existingHostTitle } : {}),
    cwd,
    workspaceMode: mode,
  });
  if (store.sseState !== 'open') await store.refreshState();
  return sessionId;
}


export async function startNativeDshConversation(options: {
  baseSessionId?: string;
  cwd?: string;
  draft?: string;
  handoff?: HandoffBundle | null;
}): Promise<string | null> {
  const cwd = options.cwd || resolveSessionCwd(appCtx, options.baseSessionId);
  let sessionId: string | null = null;
  try {
    sessionId = await createDshSession(cwd);
  } catch (error) {
    console.warn('[agent-mesh] create native DSH session failed:', error);
  }
  if (!sessionId) return null;
  if (options.draft) store.composerDrafts.set(sessionId, options.draft);
  if (options.handoff) store.setPendingHandoff(sessionId, options.handoff);
  openDshSession(sessionId);
  return sessionId;
}


export async function switchConversationWithHandoff(options: {
  sourceSessionId: string;
  sourceAdapterId: string;
  targetAdapterId: string;
  cwd?: string;
  workspaceMode?: 'inherit' | 'worktree';
  draft?: string;
  activateSwarm?: boolean;
}): Promise<string | null> {
  const effectiveCwd = options.cwd || resolveSessionCwd(appCtx, options.sourceSessionId);
  const sourceTitle = hostTitle(options.sourceSessionId);
  let handoff: HandoffBundle | null = null;
  try {
    handoff = await prepareHandoff({
      sourceSessionId: options.sourceSessionId,
      sourceAdapterId: options.sourceAdapterId,
      ...(sourceTitle ? { sourceTitle } : {}),
      cwd: effectiveCwd || undefined,
      workspaceMode: options.workspaceMode,
    });
    store.clearErrors(tr('chat.srcPrepareHandoff'));
  } catch (error) {
    store.reportError(tr('chat.srcPrepareHandoff'), error);
  }

  if (options.targetAdapterId === 'dsh' && !options.activateSwarm) {
    return startNativeDshConversation({
      baseSessionId: options.sourceSessionId,
      cwd: effectiveCwd,
      draft: options.draft,
      handoff,
    });
  }

  const createdId = await startConversation({
    adapterId: options.targetAdapterId,
    baseSessionId: options.sourceSessionId,
    cwd: effectiveCwd,
    workspaceMode: options.workspaceMode,
    draft: options.draft,
    handoff,
  });
  if (createdId && options.activateSwarm) {
    store.setSwarmDraft(createdId, { active: true });
  }
  return createdId;
}


export async function sendToExternalAgent(opts: AmSendOptions): Promise<boolean> {
  const { sessionKey, adapterId, prompt, cwd, content, attachments } = opts;
  const pair = `${sessionKey}:${adapterId}`;
  if (store.busyPairs.has(pair)) return false;
  if (!store.transcriptReady(sessionKey, adapterId) && !(await store.restoreBeforeSend(sessionKey, adapterId))) {
    // No replay from the notice: the composer keeps the draft, so sending again is the retry.
    store.showError(tr('chat.srcSendMessage'), tr('chat.historyNotRestored'), { level: 'warning' });
    return false;
  }
  const rawBoundSessionId = store.boundSessionByPair.get(pair);
  const rawBoundView = rawBoundSessionId
    ? store.sessions.find((v) => v.session?.id === rawBoundSessionId)
    : null;
  const boundSessionId =
    rawBoundSessionId && rawBoundView?.session?.status === 'closed'
      ? undefined
      : rawBoundSessionId;
  const wsMode = store.getWorkspaceMode(sessionKey);
  const adapter = store.adapters.find((a) => a.id === adapterId);
  const modelId = store.selectedModelByPair.get(pair) || adapter?.defaultModelId;
  const reasoningEffort =
    store.selectedEffortByPair.get(pair) || adapter?.defaultReasoningEffort;
  const modeId = store.selectedModeByPair.get(pair) || adapter?.defaultModeId;
  const permissionPolicy =
    store.selectedPermissionByPair.get(pair) ||
    adapter?.permissionPolicy ||
    store.settings?.defaultPermissionPolicy;

  if (store.busyPairs.has(pair)) return false;
  store.busyPairs.add(pair);
  const pendingHandoff = store.pendingHandoffBySession.get(sessionKey) || null;
  if (pendingHandoff) {
    store.clearPendingHandoff(sessionKey);
    store.appendMessage(pair, {
      role: 'tool',
      text: formatHandoffReceipt(pendingHandoff),
      kind: 'handoff_receipt',
    });
  }
  store.appendMessage(pair, {
    role: 'user',
    text: prompt,
    ...(attachments && attachments.length ? { attachments } : {}),
  });
  // Save the prompt before the turn starts: reopening the session mid-turn must not lose it.
  const bindingReady = persistBinding(sessionKey, adapterId);

  const firstTitle = prompt.replace(/\s+/g, ' ').trim().slice(0, 28) || displayAdapterName(adapterId);
  const startedAt = Date.now();
  let replyChars = 0;

  try {
    // The host verifies the binding before offering native questions, including on turn one.
    await bindingReady;
    const data = await apiJson<AmAskResponse>('/agent-mesh/api/ask', {
      method: 'POST',
      body: JSON.stringify({
        adapterId,
        prompt,
        ...(pendingHandoff ? { handoffContext: pendingHandoff.promptBlock } : {}),
        ...(pendingHandoff && !boundSessionId ? { reuseSession: false } : {}),
        ...(content && content.length ? { content } : {}),
        cwd: cwd || undefined,
        dshSessionId: sessionKey === '__hero__' ? undefined : sessionKey,
        sessionId: boundSessionId || undefined,
        workspaceMode: boundSessionId ? undefined : wsMode,
        modelId: modelId || undefined,
        reasoningEffort: reasoningEffort || undefined,
        modeId: modeId || undefined,
        permissionPolicy: permissionPolicy || undefined,
        // Lets the stop button reach this turn before its session id comes back.
        requestKey: pair,
      }),
    });

    // `/ask` streams its answer, so a turn that fails after the headers went out reports the
    // failure in the body instead of the status line; the fetch itself succeeded.
    if (data.error) throw new Error(data.error);

    store.clearErrors(tr('chat.srcSendMessage'));
    if (data.sessionId) {
      store.clearBoundSession(data.sessionId);
      store.boundSessionByPair.set(pair, data.sessionId);
    }
    if (data.turn?.usage) {
      store.tokenTotalsByPair.set(pair, data.turn.usage);
    }

    const list = store.messagesByPair.get(pair) || [];
    const hasStreamedReply = list.some((m) => m.role === 'assistant' && m.streaming);
    store.messagesByPair.set(
      pair,
      list.map((m) => (m.streaming ? { ...m, streaming: false } : m)),
    );
    if (!hasStreamedReply && data.turn?.text) {
      store.appendMessage(pair, { role: 'assistant', text: data.turn.text });
    }
    replyChars = (data.turn?.text || '').length;

    const existingTitle = store.bindings[sessionKey]?.title;
    const isFirstTurn = (store.messagesByPair.get(pair) || []).filter((m) => m.role === 'user').length <= 1;
    const currentTitle = hostTitle(sessionKey);
    const customTitle = currentTitle && currentTitle !== displayAdapterName(adapterId);
    const title = customTitle ? currentTitle : isFirstTurn ? firstTitle : existingTitle || firstTitle;
    await persistBinding(sessionKey, adapterId, {
      acpSessionId: data.sessionId,
      title,
      cwd: data.cwd || cwd || '',
      workspaceMode: data.workspaceMode || wsMode,
      modelId,
      reasoningEffort,
      modeId,
      permissionPolicy,
    });
    if (isFirstTurn && !customTitle && hostTitle(sessionKey) === currentTitle) await renameDshSession(sessionKey, title);

    if (store.sseState !== 'open') await store.refreshState();
  } catch (err) {
    if (pendingHandoff && !boundSessionId) {
      store.setPendingHandoff(sessionKey, pendingHandoff);
    }
    store.appendMessage(pair, {
      role: 'error',
      text: describeError(err, tr('chat.sendFailed')),
    });
    // A failed turn stays on screen after a reload instead of vanishing with the error.
    void persistBinding(sessionKey, adapterId);
  } finally {
    store.busyPairs.delete(pair);
    const prev = store.statsByPair.get(pair) || { turns: 0, sentChars: 0, recvChars: 0, lastMs: 0 };
    store.bumpStats(pair, {
      turns: prev.turns + 1,
      sentChars: prev.sentChars + prompt.length,
      recvChars: prev.recvChars + replyChars,
      lastMs: Date.now() - startedAt,
    });
    void flushQueue(sessionKey, adapterId, cwd);
  }
  return true;
}


async function flushQueue(sessionKey: string, adapterId: string, cwd: string): Promise<void> {
  const pair = `${sessionKey}:${adapterId}`;
  if (store.busyPairs.has(pair)) return;
  const queue = store.queueByPair.get(pair) || [];
  const [next, ...rest] = queue;
  if (next === undefined) return;
  store.queueByPair.set(pair, rest);
  store.notify();
  await sendToExternalAgent({
    sessionKey,
    adapterId,
    prompt: next.text,
    content: next.content,
    attachments: next.attachments,
    cwd,
  });
}


export async function interjectMessage(opts: {
  sessionKey: string;
  adapterId: string;
  cwd: string;
  prompt: string;
  content?: AmPromptContent[];
  attachments?: AmDisplayAttachment[];
}): Promise<boolean> {
  const { sessionKey, adapterId, cwd, prompt, content, attachments } = opts;
  const pair = `${sessionKey}:${adapterId}`;
  const rawBoundSessionId = store.boundSessionByPair.get(pair);
  const rawBoundView = rawBoundSessionId
    ? store.sessions.find((v) => v.session?.id === rawBoundSessionId)
    : null;
  const boundSessionId =
    rawBoundSessionId && rawBoundView?.session?.status === 'closed'
      ? undefined
      : rawBoundSessionId;
  const adapter = store.adapters.find((a) => a.id === adapterId);
  if (boundSessionId && sessionSupportsNativeSteering(rawBoundView, adapter)) {
    try {
      const steered = await steerSession(boundSessionId, {
        prompt,
        ...(content && content.length > 0 ? { content } : {}),
        idleBehavior: 'promptRequired',
      });
      if (steered.outcome === 'injected' || steered.outcome === 'startedNewTurn') {
        store.appendMessage(pair, {
          role: 'user',
          text: prompt,
          ...(attachments && attachments.length ? { attachments } : {}),
        });
        void persistBinding(sessionKey, adapterId);
        return true;
      }
      if (steered.outcome === 'promptRequired' && !store.busyPairs.has(pair)) {
        return sendToExternalAgent({ sessionKey, adapterId, prompt, content, attachments, cwd });
      }
    } catch (error) {
      store.reportError(tr('chat.srcSteer'), error);
      return false;
    }
  }

  try {
    await cancelAsk(pair);
  } catch (error) {
    console.warn('[agent-mesh] cancelAsk before interject failed:', error);
  }
  if (boundSessionId) {
    try {
      await cancelSession(boundSessionId);
    } catch (error) {
      store.reportError(tr('chat.srcInterrupt'), error);
    }
  }
  for (let attempt = 0; attempt < 40 && store.busyPairs.has(pair); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  if (store.busyPairs.has(pair)) {
    return false;
  }
  return sendToExternalAgent({
    sessionKey,
    adapterId,
    prompt,
    content,
    attachments,
    cwd,
  });
}


export async function steerQueuedItem(opts: AmSteerOptions): Promise<void> {
  const { sessionKey, adapterId, cwd, itemId } = opts;
  const pair = `${sessionKey}:${adapterId}`;
  const queue = store.queueByPair.get(pair) || [];
  const item = queue.find((entry) => entry.id === itemId);
  if (!item) return;
  store.queueByPair.set(
    pair,
    queue.filter((entry) => entry.id !== itemId),
  );
  store.notify();

  const delivered = await interjectMessage({
    sessionKey,
    adapterId,
    cwd,
    prompt: item.text,
    content: item.content,
    attachments: item.attachments,
  });
  if (!delivered) {
    store.queueByPair.set(pair, [item, ...(store.queueByPair.get(pair) || [])]);
    store.notify();
  }
}


export async function rewindConversationToMessage(opts: {
  sessionKey: string;
  adapterId: string;
  messageId: string;
  cursorId: string;
}): Promise<string | null> {
  const { sessionKey, adapterId, messageId, cursorId } = opts;
  const pair = `${sessionKey}:${adapterId}`;
  if (store.busyPairs.has(pair)) {
    store.showError(tr('chat.srcRewind'), tr('chat.rewindWhileRunning'), { level: 'warning' });
    return null;
  }
  const boundSessionId = store.boundSessionByPair.get(pair);
  if (!boundSessionId) {
    store.showError(tr('chat.srcRewind'), tr('chat.rewindNoSession'), { level: 'warning' });
    return null;
  }
  const list = store.messagesByPair.get(pair) || [];
  const { kept, target } = sliceMessagesBefore(list, messageId);
  if (!target) return null;
  try {
    const res = await rewindSession(boundSessionId, cursorId);
    if (res?.session) {
      store.mergeSessionView(res.session);
    }
    store.messagesByPair.set(pair, kept);
    store.planByPair.delete(pair);
    store.noticesByPair.delete(pair);
    store.notify();
    await persistBinding(sessionKey, adapterId, { replaceMessages: true });
    store.clearErrors(tr('chat.srcRewind'));
    return target.text || '';
  } catch (error) {
    store.reportError(tr('chat.srcRewind'), error);
    return null;
  }
}


export async function forkConversation(opts: {
  sessionKey: string;
  adapterId: string;
  cwd: string;
  cursorId?: string;
}): Promise<string | null> {
  const { sessionKey, adapterId, cwd, cursorId } = opts;
  const pair = `${sessionKey}:${adapterId}`;
  if (store.busyPairs.has(pair)) {
    store.showError(tr('chat.srcFork'), tr('chat.forkWhileRunning'), { level: 'warning' });
    return null;
  }
  const boundSessionId = store.boundSessionByPair.get(pair);
  if (!boundSessionId) {
    store.showError(tr('chat.srcFork'), tr('chat.forkNoSession'), { level: 'warning' });
    return null;
  }
  try {
    const forked = await forkSession(boundSessionId, cursorId ? { cursorId } : {});
    const newSessionView = forked.session;
    if (!newSessionView?.session?.id) {
      store.showError(tr('chat.srcFork'), tr('chat.forkNoNewSession'));
      return null;
    }
    const newDshId = await createDshSession(cwd);
    if (!newDshId) {
      store.showError(tr('chat.srcFork'), tr('chat.forkWindowFailed'));
      return null;
    }
    const newPair = `${newDshId}:${adapterId}`;
    const sourceMessages = (store.messagesByPair.get(pair) || []).map((m) => ({ ...m }));
    store.mergeSessionView(newSessionView);
    store.workspaceModeByKey.set(newDshId, newSessionView.workspaceMode || 'inherit');
    store.targetBySession.set(newDshId, adapterId);
    store.boundSessionByPair.set(newPair, newSessionView.session.id);
    if (sourceMessages.length > 0) {
      store.messagesByPair.set(newPair, sourceMessages);
    }
    syncTakeover();
    store.notify();
    openDshSession(newDshId, { adapterId, acpSessionId: newSessionView.session.id });
    const title = tr('chat.forkTitle', { title: store.bindings[sessionKey]?.title || displayAdapterName(adapterId) });
    await persistBinding(newDshId, adapterId, {
      acpSessionId: newSessionView.session.id,
      title,
      cwd: newSessionView.session.cwd || cwd,
      workspaceMode: newSessionView.workspaceMode || 'inherit',
      replaceMessages: true,
    });
    await renameDshSession(newDshId, title);
    store.clearErrors(tr('chat.srcFork'));
    return newDshId;
  } catch (error) {
    store.reportError(tr('chat.srcFork'), error, { retry: () => forkConversation(opts) });
    return null;
  }
}


export function openRightPane(options: AmRightPanePatch = {}): string {
  store.setRightPaneState(options);
  const dshSessionId =
    options.dshSessionId ||
    store.splitSessionId ||
    getSessionsService()?.list?.getSnapshot?.()?.current ||
    '';
  const params = {
    ...(dshSessionId ? { dshSessionId } : {}),
    ...(options.swarmId ? { swarmId: options.swarmId } : {}),
    ...(options.mode ? { mode: options.mode } : {}),
  };
  const betterSidebar = getBetterSidebarService();
  const right = getSidebarRightService();
  let attempted = false;
  let lastError: unknown = null;

  const betterEnabled =
    typeof betterSidebar?.isTabEnabled !== 'function' || betterSidebar.isTabEnabled('agent-mesh');
  if (betterEnabled && typeof betterSidebar?.openTab === 'function') {
    attempted = true;
    try {
      betterSidebar.openTab(
        { type: 'agent-mesh', id: 'agent-mesh', title: tr('swarm.boardTitle') },
        dshSessionId ? { sessionId: dshSessionId } : undefined,
      );
      return '';
    } catch (error) {
      lastError = error;
      console.warn('[agent-mesh] betterSidebar.openTab failed, falling back:', error);
    }
  }

  if (typeof right?.openTab === 'function') {
    attempted = true;
    try {
      right.openTab(RIGHT_TAB_ID, { params });
      return '';
    } catch (error) {
      lastError = error;
      console.warn('[agent-mesh] sidebarRight.openTab failed, falling back:', error);
    }
  }

  if (dshSessionId && typeof right?.openTabIn === 'function') {
    attempted = true;
    try {
      right.openTabIn(dshSessionId, RIGHT_TAB_ID, { params });
      return '';
    } catch (error) {
      lastError = error;
      console.warn('[agent-mesh] sidebarRight.openTabIn failed:', error);
    }
  }

  if (attempted) return describeError(lastError, tr('chat.openRightPaneFailed'));
  return tr('chat.noRightPane');
}


/**
 * Ask the host to show the plugin's full-canvas page (the "放大" affordance of the work graph).
 * When the layout service is missing the dock stays the only surface reachable from here, so the
 * caller keeps working instead of pretending a page opened.
 */
export function openBoardPage(): boolean {
  const layout = getLayoutService();
  if (typeof layout?.selectPanel !== 'function') return false;
  try {
    layout.selectPanel(BOARD_PANEL_KEY);
    return true;
  } catch (error) {
    store.reportError(tr('chat.srcOpenSwarmPage'), error, { retry: () => openBoardPage() });
    return false;
  }
}
