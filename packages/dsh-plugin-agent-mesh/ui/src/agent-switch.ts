/**
 * In-place Agent switch: the same DSH conversation keeps its visible history while the next turn
 * goes to another Agent. The new Agent never inherits a native session; it receives one bounded,
 * zero-inference `<conversation_handoff>` block with its first prompt, so context stays explicit
 * instead of rotting across Agents.
 */
import { cancelNativeHandoff, requestHandoff } from './api.js';
import { appCtx } from './host.js';
import { closeAcpSessionSafe, hostTitle, persistBinding, resolveSessionCwd, syncTakeover } from './actions.js';
import { store } from './store.js';
import { transcripts } from './store-transcripts.js';
import { displayAdapterName } from './marks.js';
import { tr } from './i18n/index.js';
import type { HandoffBundle, HandoffMessage } from './contracts.js';
import type { AmChatMessage } from './ui-composer-types.js';
import type { AmWorkspaceMode } from './ui-types.js';

function rowId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Rows that stay on screen after the switch. Each is stamped with the Agent that produced it, and
 * loses its rewind cursor: that cursor belongs to a session the next Agent does not own.
 */
export function carryRowsAcrossSwitch(rows: readonly AmChatMessage[], fromAdapterId: string): AmChatMessage[] {
  const out: AmChatMessage[] = [];
  for (const row of rows) {
    if (row.streaming) continue;
    const { cursorId: _cursor, streaming: _streaming, ...rest } = row;
    out.push(rest.adapterId || rest.role === 'user' ? rest : { ...rest, adapterId: fromAdapterId });
  }
  // Switching again before anyone spoke replaces the last divider instead of stacking another.
  while (out.length > 0 && out[out.length - 1].kind === 'agent_switch') out.pop();
  return out;
}

/** Display rows for a native DSH transcript taken over in place. */
export function rowsFromHandoffTranscript(transcript: readonly HandoffMessage[], fromAdapterId: string): AmChatMessage[] {
  return transcript.map((m) => ({
    id: rowId('carried'),
    role: m.role,
    text: m.text,
    ...(m.role === 'assistant' ? { adapterId: m.agent || fromAdapterId } : {}),
  }));
}

export function agentSwitchDivider(fromAdapterId: string, toAdapterId: string, keptWorktree?: string): AmChatMessage {
  const names = { from: displayAdapterName(fromAdapterId), to: displayAdapterName(toAdapterId) };
  return {
    id: rowId('switch'),
    role: 'tool',
    kind: 'agent_switch',
    adapterId: toAdapterId,
    text: keptWorktree
      ? tr('chat.agentSwitchedKeptWorktree', { ...names, path: keptWorktree })
      : tr('chat.agentSwitched', names),
  };
}

async function prepare(
  sessionId: string,
  fromAdapterId: string,
  cwd: string,
  workspaceMode: AmWorkspaceMode,
  includeTranscript: boolean,
  stageNative = false,
): Promise<{ handoff: HandoffBundle | null; transcript: HandoffMessage[]; staged: boolean } | null> {
  const sourceTitle = hostTitle(sessionId);
  try {
    const result = await requestHandoff({
      sourceSessionId: sessionId,
      sourceAdapterId: fromAdapterId,
      ...(sourceTitle ? { sourceTitle } : {}),
      ...(cwd ? { cwd } : {}),
      workspaceMode,
      ...(includeTranscript ? { includeTranscript: true } : {}),
      ...(stageNative
        // The server fills {count}: only it knows how many turns the bounded handoff kept.
        ? { stageNative: true, nativeSummary: tr('chat.handoffTitle', { agent: displayAdapterName(fromAdapterId), count: '{count}' }) }
        : {}),
    });
    store.clearErrors(tr('chat.srcPrepareHandoff'));
    return result;
  } catch (error) {
    store.reportError(tr('chat.srcPrepareHandoff'), error);
    return null;
  }
}

/**
 * Hands an Agent Mesh conversation to another external Agent without leaving it. The previous
 * Agent's session is closed (its worktree, if any, is kept: closing never discards work).
 */
export async function switchAgentInPlace(options: {
  sessionId: string;
  fromAdapterId: string;
  toAdapterId: string;
  cwd?: string;
}): Promise<boolean> {
  const { sessionId, fromAdapterId, toAdapterId } = options;
  if (!sessionId || sessionId === '__hero__' || fromAdapterId === toAdapterId) return false;
  const fromPair = `${sessionId}:${fromAdapterId}`;
  const toPair = `${sessionId}:${toAdapterId}`;
  const boundId = store.boundSessionByPair.get(fromPair) || '';
  const view = boundId ? store.sessions.find((v) => v.session?.id === boundId) : undefined;
  if (store.busyPairs.has(fromPair) || view?.session?.status === 'running') {
    store.showError(tr('chat.srcSwitchAgent'), tr('chat.agentSwitchBusy', { agent: displayAdapterName(fromAdapterId) }), { level: 'warning' });
    return false;
  }
  const workspaceMode = store.getWorkspaceMode(sessionId);
  const cwd = options.cwd || view?.session?.cwd || resolveSessionCwd(appCtx, sessionId);

  // The handoff is cut from the saved binding, so it must hold every row this tab has seen.
  if (!(store.messagesByPair.get(fromPair)?.length) && store.bindings[sessionId]?.hasMessages) {
    await transcripts.load(store, sessionId);
  }
  await persistBinding(sessionId, fromAdapterId);
  const prepared = await prepare(sessionId, fromAdapterId, cwd, workspaceMode, false);
  // A busy check again: the source may have started a turn while the handoff was prepared.
  if (store.busyPairs.has(fromPair)) return false;

  const keptWorktree = view?.worktree?.worktreePath;
  if (boundId && view && view.session?.status !== 'closed') {
    await closeAcpSessionSafe(boundId, { worktree: false })
      .catch((error) => store.reportError(tr('common.sourceCloseSession'), error));
  }
  store.boundSessionByPair.delete(fromPair);
  const carried = carryRowsAcrossSwitch(store.messagesByPair.get(fromPair) || [], fromAdapterId);
  store.messagesByPair.delete(fromPair);
  // Name the Agent that last answered: a picked-but-silent Agent has no conversation to point at.
  const lastSpeaker = [...carried].reverse().find((row) => row.role === 'assistant')?.adapterId || fromAdapterId;
  store.messagesByPair.set(toPair, [...carried, agentSwitchDivider(lastSpeaker, toAdapterId, keptWorktree)]);
  store.targetBySession.set(sessionId, toAdapterId);
  store.setPendingHandoff(sessionId, prepared?.handoff ?? null);
  syncTakeover();
  store.notify();
  if (workspaceMode === 'inherit') store.prewarmAgent(toAdapterId, cwd);
  // Model, mode and effort ids belong to the previous Agent's catalog; never replay them on another.
  await persistBinding(sessionId, toAdapterId, {
    acpSessionId: '',
    modelId: '',
    reasoningEffort: '',
    modeId: '',
    cwd,
    workspaceMode,
  });
  if (store.sseState !== 'open') await store.refreshState();
  return true;
}

/**
 * Takes over a native DSH conversation with an external Agent in place: its turns stay visible
 * (read once from DSH, zero inference) and the first prompt carries the bounded handoff.
 */
export async function takeOverNativeInPlace(options: {
  sessionId: string;
  toAdapterId: string;
  draft?: string;
  activateSwarm?: boolean;
}): Promise<boolean> {
  const { sessionId, toAdapterId } = options;
  // DSH over ACP is a valid takeover target only as a swarm coordinator; plain DSH stays native.
  if (!sessionId || sessionId === '__hero__' || (toAdapterId === 'dsh' && !options.activateSwarm)) return false;
  const workspaceMode = store.getWorkspaceMode(sessionId);
  const cwd = resolveSessionCwd(appCtx, sessionId);
  const prepared = await prepare(sessionId, 'dsh', cwd, workspaceMode, true);
  const rows = rowsFromHandoffTranscript(prepared?.transcript ?? [], 'dsh');
  const toPair = `${sessionId}:${toAdapterId}`;
  if (rows.length > 0) {
    store.messagesByPair.set(toPair, [...rows, agentSwitchDivider('dsh', toAdapterId)]);
  }
  if (options.draft?.trim()) store.composerDrafts.set(sessionId, options.draft);
  if (options.activateSwarm) store.setSwarmDraft(sessionId, { active: true });
  // Target first: the native composer only stages a handoff into itself while DSH is the target.
  store.targetBySession.set(sessionId, toAdapterId);
  store.setPendingHandoff(sessionId, prepared?.handoff ?? null);
  await store.setTarget(sessionId, toAdapterId, { takeover: Boolean(options.activateSwarm) });
  return true;
}

/**
 * Hands an Agent Mesh conversation back to native DSH without leaving it. The same conversation
 * returns to DSH's own view, and the external Agent's turns ride along as the native composer's
 * quote: visible and removable before sending, then shown with the message DSH receives.
 */
export async function returnToNativeInPlace(options: {
  sessionId: string;
  fromAdapterId: string;
  cwd?: string;
}): Promise<boolean> {
  const { sessionId, fromAdapterId } = options;
  if (!sessionId || sessionId === '__hero__' || fromAdapterId === 'dsh') return false;
  const fromPair = `${sessionId}:${fromAdapterId}`;
  const boundId = store.boundSessionByPair.get(fromPair) || '';
  const view = boundId ? store.sessions.find((v) => v.session?.id === boundId) : undefined;
  if (store.busyPairs.has(fromPair) || view?.session?.status === 'running') {
    store.showError(tr('chat.srcSwitchAgent'), tr('chat.agentSwitchBusy', { agent: displayAdapterName(fromAdapterId) }), { level: 'warning' });
    return false;
  }
  const workspaceMode = store.getWorkspaceMode(sessionId);
  const cwd = options.cwd || view?.session?.cwd || resolveSessionCwd(appCtx, sessionId);
  if (!(store.messagesByPair.get(fromPair)?.length) && store.bindings[sessionId]?.hasMessages) {
    await transcripts.load(store, sessionId);
  }
  // Nothing to hand back when no external Agent answered since DSH: DSH already has those turns.
  const lastSpeaker = [...(store.messagesByPair.get(fromPair) || [])].reverse()
    .find((row) => row.role === 'assistant')?.adapterId || fromAdapterId;
  if (lastSpeaker === 'dsh') {
    await store.setTarget(sessionId, 'dsh');
    return true;
  }
  await persistBinding(sessionId, fromAdapterId);
  const prepared = await prepare(sessionId, fromAdapterId, cwd, workspaceMode, false, true);
  if (store.busyPairs.has(fromPair)) {
    if (prepared?.staged) await cancelNativeHandoff(sessionId).catch((error) => store.reportError(tr('chat.srcPrepareHandoff'), error));
    return false;
  }
  // Releasing the takeover forgets this tab's rows and pending handoff, so stage it afterwards.
  await store.setTarget(sessionId, 'dsh');
  if (prepared?.staged && prepared.handoff) {
    // DSH's next turn receives it as a native context row; the composer only shows a chip.
    store.setNativeHandoff(sessionId, prepared.handoff);
  } else {
    // A host without the agents hook: fall back to quoting it into the native composer.
    store.setPendingHandoff(sessionId, prepared?.handoff ?? null);
  }
  return true;
}
