/**
 * The one interactive swarm work graph used at both scales (#5):
 *  - `variant: 'dock'` renders inside the right-pane dock;
 *  - `variant: 'full'` renders inside the full-canvas board page.
 * Both mount this component, resolve the selected swarm from the DSH conversation (never from
 * another dock's switcher), read `rightSwarmTab` / `rightInspectMember` from the shared store,
 * and compose the same graph/member/board/activity tabs. There is no second topology or card
 * implementation: selecting a node in either surface selects it in both.
 */
import { store, useMeshStore } from '../store.js';
import { h, React } from '../runtime.js';
import {
  AUTONOMY_LABELS,
  isSwarmAutonomyMode,
  SWARM_COORDINATOR,
  uiAutonomyMode,
  writeStoredAutonomyMode,
} from '../swarm-shared.js';
import { parseMentionedMembers, sortMembersTree } from './editor.js';
import { extractCaps, pickableCaps } from '../config.js';
import { apiJson, decideApproval, describeError, describeMerge, loadSessionDiff, mergeSession } from '../api.js';
import { formatAgo } from '../host-ui.js';
import { appCtx, getSessionsService, standaloneHost } from '../host.js';
import { SwarmArchive } from './swarm-archive.js';
import {
  clearBindingAcpSession,
  closeAcpSessionSafe,
  getArchivedDshSessionIds,
  isDshSessionOpenable,
  openBoardPage,
  openDshSession,
  resolveSessionCwd,
} from '../actions.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { shorten, StatusPill } from './common.js';
import { recoveryNode, sessionPill } from './runtime-phase.js';
import { STATUS_LABELS } from '../theme.js';
import type { SwarmDiffState, SwarmQuickAddProps } from '../swarm-pane-types.js';
import type { AmRightPanePatch } from '../ui-composer-types.js';
import type { AmSwarmActionResponse } from '../ui-types.js';
import type {
  MeshSessionView,
  SwarmInboxAction,
  SwarmInboxItem,
  SwarmMemberRecord,
  SwarmProposalUpdateInput,
} from '../contracts.js';
import { SwarmActivityTab } from './swarm-activity-tab.js';
import { SwarmBoardTab } from './swarm-board-tab.js';
import { SwarmPaneHeader } from './swarm-efficiency.js';
import { SwarmGraphTab } from './swarm-graph-tab.js';
import { AttentionInbox } from './attention-inbox.js';
import { scopeInboxForSwarm } from '../swarm-inbox-scope.js';
import { PairCapSelect } from './pair-cap-select.js';
import { SwarmStartForm } from './board.js';
import { SwarmRecoveredList } from './swarm-recovered.js';
import { BackgroundProcessesStrip, useSwarmBackgroundProcesses } from './swarm-context-cards.js';
import { WorkbenchSplit } from './workbench-split.js';
import { buildHistoryFeed } from '../swarm-history.js';
import { canMergePreview, isCleanMergeResult, postRecipients } from '../swarm-safety.js';
import type { RecoveredSwarmView } from '../contracts.js';
import { tr } from '../i18n/index.js';

export interface SwarmWorkbenchProps {
  /** Which surface hosts the workbench. Dock adds the 放大 affordance; full is the page itself. */
  variant: 'dock' | 'full';
  sessionId?: string | null;
}

/** Input of one dispatch from the work graph; `parent` is the "+ 子节点" prefill. */
export interface SwarmSpawnDraft {
  adapterId: string;
  brief: string;
  parent: string;
  name?: string;
  model?: string;
  reasoningEffort?: string;
  permission: string;
  workspaceMode: string;
}

/**
 * Request body of one dispatch. The parent is always sent ("+ 子节点" prefills it, a plain
 * dispatch keeps the coordinator), so the graph keeps its real spawn edges at both scales.
 */
/** Steps that only read: a failed one may be replayed from its notice. */
function isReadOnlySwarmStep(label: string): boolean {
  return label === tr('swarm.stepReadDiff') || label === tr('swarm.stepSafetyCheck');
}

async function previewDiff(member: string, sessionId: string, check: boolean): Promise<SwarmDiffState> {
  const text = await loadSessionDiff(sessionId);
  if (!check) return { member, sessionId, text };
  try {
    const result = await mergeSession(sessionId, { dryRun: true });
    const precheckOk = isCleanMergeResult(result, true);
    return { member, sessionId, text, precheckOk, precheckVerdict: describeMerge({ ...result, ok: precheckOk }, true) };
  } catch (error) {
    return { member, sessionId, text, precheckOk: false, precheckVerdict: describeError(error, tr('swarm.precheckFailed')) };
  }
}


export function buildSpawnPayload(input: SwarmSpawnDraft): Record<string, unknown> {
  return {
    adapterId: input.adapterId,
    brief: input.brief,
    spawnedBy: input.parent || SWARM_COORDINATOR,
    ...(input.name?.trim() ? { name: input.name.trim() } : {}),
    ...(input.model ? { model: input.model } : {}),
    ...(input.reasoningEffort ? { reasoningEffort: input.reasoningEffort } : {}),
    permission: input.permission,
    workspaceMode: input.workspaceMode,
  };
}

/** Narrow guard for the pause/resume HTTP envelope; an unexpected body is simply ignored. */
function memberFromResponse(value: unknown): SwarmMemberRecord | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as { name?: unknown; state?: unknown };
  if (typeof candidate.name !== 'string' || typeof candidate.state !== 'string') return null;
  return value as SwarmMemberRecord;
}

export function SwarmWorkbench(props: SwarmWorkbenchProps) {
  const s = store;
  const full = props.variant === 'full';
  // The dock carries its DSH session; the full board page falls back to the host's current one.
  const hostSessionId = String(getSessionsService()?.list?.getSnapshot?.()?.current || '');
  const snap = useMeshStore((st) => {
    const dshSessionId = props.sessionId || hostSessionId || st.splitSessionId || '';
    const detail = st.selectedSwarmForSession(dshSessionId);
    const focusMemberName = dshSessionId ? st.focusedMemberName(dshSessionId) : '';
    const rightInspectMember = st.rightInspectMember;
    const members = detail?.members || [];
    const inspectedMember = detail
      ? (members.find((m) => m.name === rightInspectMember) ||
          members.find((m) => m.name === focusMemberName) ||
          members[0] ||
          null)
      : null;
    const inspectedSid = inspectedMember?.sessionId || '';
    const tab = st.rightSwarmTab || 'graph';
    const needsActivityFeed = Boolean(detail && (full || tab === 'activity'));
    return {
      dshSessionId,
      detail,
      inbox: st.inbox,
      adapters: st.adapters,
      recovered: st.recovered,
      rightSwarmTab: tab,
      rightInspectMember,
      focusMemberName,
      swarmsCount: st.swarms.length,
      warnings: detail ? st.swarmWarnings.get(detail.swarm.id) : undefined,
      inspectedFeed: needsActivityFeed && inspectedSid ? st.sessionFeedBySessionId.get(inspectedSid) : undefined,
      inspectedActivity: needsActivityFeed && inspectedSid ? st.activityBySession.get(inspectedSid) || null : null,
      inspectedVersion: detail && inspectedMember ? st.selectedMemberVersion(detail.swarm.id, inspectedMember.name) : undefined,
      inspectedHistory: detail && inspectedMember ? st.memberHistoryView(detail.swarm.id, inspectedMember.name) : null,
      // Only subscribe to sessions/bindings when empty-state needs the running-sessions list.
      emptySessions: detail ? null : st.sessions,
      emptyBindings: detail ? null : st.bindings,
    };
  });
  const dshSessionId = snap.dshSessionId;
  const [boardFilter, setBoardFilter] = React.useState('all');
  const [boardMember, setBoardMember] = React.useState<string | null>('');
  const [boardQuery, setBoardQuery] = React.useState('');
  const [boardKind, setBoardKind] = React.useState('');
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});
  const [targets, setTargets] = React.useState<Record<string, string>>({});
  const [pending, setPending] = React.useState('');
  const [historyProject, setHistoryProject] = React.useState<string | null>(null);
  const [preview, setDiffState] = React.useState<SwarmDiffState>({ member: '', text: '' });
  const [editingProposalName, setEditingProposalName] = React.useState<string | null>(null);
  const [addOpen, setAddOpen] = React.useState(false);
  const [newAdapterId, setNewAdapterId] = React.useState('');
  const [newName, setNewName] = React.useState('');
  const [newModel, setNewModel] = React.useState('');
  const [newEffort, setNewEffort] = React.useState('');
  const [newPerm, setNewPerm] = React.useState('workspace_full');
  const [newWs, setNewWs] = React.useState('worktree');
  const [newBrief, setNewBrief] = React.useState('');
  const [newParent, setNewParent] = React.useState(SWARM_COORDINATOR);
  const [goalExpanded, setGoalExpanded] = React.useState(false);
  const [proposalFeedback, setProposalFeedback] = React.useState('');
  const [replaySeq, setReplaySeq] = React.useState<number | null>(null);
  const [idleFoldExpanded, setIdleFoldExpanded] = React.useState(false);
  const [killedFoldExpanded, setKilledFoldExpanded] = React.useState(false);
  const [linkedSleeping, setLinkedSleeping] = React.useState<Array<{
    swarmId: string;
    title: string | null;
    goal: string | null;
    memberCount: number;
    boardHeadSeq: number;
    updatedAt: string;
    displayStatus: 'sleeping' | 'interrupted' | 'closed';
  }>>([]);

  React.useEffect(() => {
    void s.refreshSwarms();
    void s.refreshInbox();
  }, []);

  // Each kept-mounted dock resolves its own session's swarm on every render. A global selection
  // from the previously visible conversation must never leak into this conversation's board.
  const detail = s.selectedSwarmForSession(dshSessionId);
  const bgProcs = useSwarmBackgroundProcesses(detail?.swarm.id ?? null);
  const hasDetail = Boolean(detail);
  React.useEffect(() => {
    if (hasDetail || !dshSessionId) {
      setLinkedSleeping((prev) => (prev.length ? [] : prev));
      return undefined;
    }
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    void apiJson<{ items?: typeof linkedSleeping }>(
      `/agent-mesh/api/swarms/history?conversationId=${encodeURIComponent(dshSessionId)}&limit=3`,
      controller ? { signal: controller.signal } : undefined,
    )
      .then((res) => {
        if (controller?.signal.aborted) return;
        const rows = (res?.items || []).filter(
          (row) => row.displayStatus === 'sleeping' || row.displayStatus === 'interrupted',
        );
        setLinkedSleeping(rows);
      })
      .catch(() => {
        if (!controller?.signal.aborted) setLinkedSleeping([]);
      });
    return () => controller?.abort();
  }, [hasDetail, dshSessionId, snap.swarmsCount]);
  // The inbox is pushed globally over SSE; scope it to the swarm selected in this workbench
  // (including a manual dropdown switch) so other swarms' pending items never appear or count.
  const inbox = scopeInboxForSwarm(s.inbox, detail);
  const updatePane = (patch: AmRightPanePatch): void => {
    s.setRightPaneState({
      ...patch,
      ...(dshSessionId ? { forSessionId: dshSessionId } : {}),
    });
  };

  React.useEffect(() => {
    setReplaySeq(null);
    setBoardKind('');
    setIdleFoldExpanded(false);
    setKilledFoldExpanded(false);
    setAddOpen(false);
    setNewBrief('');
    setNewName('');
    setNewParent(SWARM_COORDINATOR);
    setEditingProposalName(null);
    setProposalFeedback('');
  }, [detail?.swarm?.id]);

  const allBoardPosts = detail?.board || [];
  const activeDetail =
    detail && replaySeq !== null
      ? { ...detail, board: allBoardPosts.filter((post) => post.seq <= replaySeq) }
      : detail;
  const tab = s.rightSwarmTab || 'graph';
  const setTab = (nextTab: string) => updatePane({ tab: nextTab });

  const orderedMembers = detail ? sortMembersTree(detail.members || []) : [];
  const diffState = orderedMembers.some(m => m.name === preview.member && m.sessionId === preview.sessionId)
    ? preview : { member: '', text: '' };
  // The left main conversation owns the focus; the graph and roster highlight the same member.
  const focusMemberName = dshSessionId ? s.focusedMemberName(dshSessionId) : '';
  const focusMember = focusMemberName
    ? orderedMembers.find((member) => member.name === focusMemberName) || null
    : null;
  const focusDrivesHighlight = Boolean(focusMember && focusMember.role !== 'coordinator');
  const inspectedMember =
    (focusDrivesHighlight
      ? focusMember
      : orderedMembers.find((m) => m.name === s.rightInspectMember) || focusMember) ||
    orderedMembers.find((m) => m.state === 'working') ||
    orderedMembers[0] ||
    null;

  React.useEffect(() => {
    if (historyProject === null && tab === 'activity' && inspectedMember?.sessionId) {
      void s.loadSessionHistory(inspectedMember.sessionId);
    }
  }, [historyProject, tab, inspectedMember?.sessionId]);

  const readyAdapters = s.adapters.filter((a) => a.found && a.enabled);
  const effectiveAddAdapterId = newAdapterId || readyAdapters[0]?.id || '';
  const addAdapter = readyAdapters.find((a) => a.id === effectiveAddAdapterId) || null;
  const addCaps = pickableCaps(
    extractCaps(addAdapter, null),
    addAdapter?.visibleModelIds,
    [newModel, addAdapter?.defaultModelId],
  );

  React.useEffect(() => {
    if (historyProject === null && addOpen && effectiveAddAdapterId) s.ensureProbed(effectiveAddAdapterId);
  }, [historyProject, addOpen, effectiveAddAdapterId]);

  const run = async (label: string, action: () => Promise<void>) => {
    if (pending) return;
    setPending(label);
    try {
      await action();
      s.clearErrors(label);
    } catch (error) {
      // Only read-only steps replay from the notice; swarm mutations are re-issued from their own control.
      s.reportServerError(label, error, isReadOnlySwarmStep(label) ? { retry: () => run(label, action) } : {});
    } finally {
      setPending('');
    }
  };

  // The read-only startup scan only lists interrupted files; this button is the explicit mount.
  const recovered = s.recovered || [];
  const resumeRecovered = (view: RecoveredSwarmView) => {
    void run(tr('swarm.restoreToGraph'), async () => {
      await s.resumeRecoveredSwarm(view.swarmId, dshSessionId || undefined);
      if (!full && dshSessionId) s.focusSwarmMember(dshSessionId, SWARM_COORDINATOR, view.swarmId);
    });
  };

  const inspectMember = (memberName: string, nextTab = 'activity') => {
    // A graph/roster click is what switches the left main conversation to that member.
    if (dshSessionId) s.focusSwarmMember(dshSessionId, memberName, detail?.swarm.id);
    updatePane({ tab: nextTab, memberName });
    const target = orderedMembers.find((m) => m.name === memberName);
    if (target?.sessionId) void s.loadSessionHistory(target.sessionId);
  };

  const openMemberBoard = (memberName: string) => {
    setBoardMember(memberName);
    setTab('board');
  };

  const openMemberDiff = (member: SwarmMemberRecord) => {
    const memberSessionId = member.sessionId;
    if (!memberSessionId) return;
    void run(tr('swarm.stepReadDiff'), async () => {
      setDiffState(await previewDiff(member.name, memberSessionId, false));
    });
  };

  /**
   * Green-gate shortcut: one click shows the worktree diff and runs the merge precheck. The
   * destructive merge keeps its conservative default (`dryRun: true`): this button never merges.
   */
  const openMemberDiffMerge = (member: SwarmMemberRecord) => {
    const memberSessionId = member.sessionId;
    if (!memberSessionId) return;
    void run(tr('swarm.stepSafetyCheck'), async () => {
      setDiffState(await previewDiff(member.name, memberSessionId, true));
    });
  };

  /** Executes a real worktree merge only after explicit operator confirmation on a clean precheck. */
  const confirmMemberMerge = (memberName: string, memberSessionId: string) => {
    if (!detail || preview.member !== memberName || preview.sessionId !== memberSessionId ||
        !canMergePreview(detail, preview, replaySeq)) return;
    void run(tr('swarm.mergeWorktree'), async () => {
      // Consume this precheck even if the HTTP result is lost. Never retry a real merge from a notice.
      setDiffState({ ...preview, precheckOk: false, precheckVerdict: tr('swarm.precheckNotRun') });
      const result = await mergeSession(memberSessionId, { dryRun: false });
      const merged = isCleanMergeResult(result, false);
      const verdict = describeMerge({ ...result, ok: merged }, false);
      setDiffState({ ...preview, precheckOk: false, precheckVerdict: verdict, merged });
      await s.refreshSwarms();
      await s.refreshInbox();
    });
  };

  /** Member an inbox row points at; null for host-origin items and unknown swarms. */
  const inboxMember = (item: SwarmInboxItem): SwarmMemberRecord | null => {
    if (!item.swarmId || !item.memberName) return null;
    const entry = s.swarms.find((candidate) => candidate.swarm.id === item.swarmId);
    return entry?.members.find((member) => member.name === item.memberName) ?? null;
  };

  /** Same rule as a graph click: navigating from the inbox focuses that member's main chat. */
  const focusInboxMember = (memberName: string | null): void => {
    if (dshSessionId && memberName) s.focusSwarmMember(dshSessionId, memberName);
  };

  /** Applies a `/edges/release` or `/loop-policy` reply; the swarm_edges SSE frame carries the same. */
  const applyEdgesReply = async (swarmId: string, res: AmSwarmActionResponse): Promise<void> => {
    if (res.swarm) s.patchSwarm(swarmId, { swarm: res.swarm });
    if (Array.isArray(res.edges)) s.patchSwarm(swarmId, { edges: res.edges });
    s.notify();
    await s.refreshInbox();
  };

  /** One-click jump from the inbox to the node on the work graph (focusing its main conversation). */
  const locateInboxItem = (item: SwarmInboxItem): void => {
    const member = inboxMember(item);
    focusInboxMember(item.memberName);
    updatePane({
      ...(item.swarmId ? { swarmId: item.swarmId } : {}),
      memberName: item.memberName,
      tab: full && member?.sessionId ? 'activity' : 'graph',
    });
    if (member?.sessionId) void s.loadSessionHistory(member.sessionId);
  };

  /**
   * Runs one direct action of an inbox row through the existing routes. No second API surface:
   * permission -> decideApproval, proposal -> proposals/approve|discard, blocker -> board compose,
   * deliverable -> existing diff + conservative dry-run merge.
   */
  const runInboxAction = (item: SwarmInboxItem, action: SwarmInboxAction): void => {
    if (action.kind === 'locate') {
      locateInboxItem(item);
      return;
    }
    if (action.kind === 'approval' || action.kind === 'approval_cancel') {
      void run(tr('swarm.stepApprovePermission'), async () => {
        await decideApproval(
          action.approvalId,
          action.kind === 'approval'
            ? { outcome: 'selected', optionId: action.optionId }
            : { outcome: 'cancelled' },
        );
        await s.refreshInbox();
      });
      return;
    }
    if (action.kind === 'approve_proposal' || action.kind === 'discard_proposal') {
      void run(action.kind === 'approve_proposal' ? tr('swarm.stepApproveProposal') : tr('swarm.stepRejectProposal'), async () => {
        await s.swarmAction(
          action.swarmId,
          action.kind === 'approve_proposal' ? '/proposals/approve' : '/proposals/discard',
          action.kind === 'approve_proposal'
            ? { names: [action.memberName], mode: action.mode }
            : { names: [action.memberName] },
        );
        await s.refreshSwarms();
        await s.refreshInbox();
      });
      return;
    }
    if (action.kind === 'release_breaker') {
      void run(tr('swarm.stepReleaseBreaker'), async () => {
        const res = await s.swarmAction(action.swarmId, '/edges/release', { pairKey: action.pairKey });
        await applyEdgesReply(action.swarmId, res);
      });
      return;
    }
    if (action.kind === 'reply_blocker') {
      const memberName = action.memberName || SWARM_COORDINATOR;
      focusInboxMember(action.memberName);
      setBoardMember(memberName);
      setTargets(prev => ({ ...prev, [action.swarmId]: memberName }));
      updatePane({ swarmId: action.swarmId, memberName, tab: 'board' });
      return;
    }
    void run(action.kind === 'merge_dry_run' ? tr('swarm.stepMergePrecheck') : tr('swarm.stepReadDiff'), async () => {
      const next = await previewDiff(action.memberName, action.sessionId, action.kind === 'merge_dry_run');
      focusInboxMember(action.memberName);
      setDiffState(next);
      updatePane({
        swarmId: action.swarmId,
        memberName: action.memberName,
        tab: full ? 'activity' : 'graph',
      });
    });
  };

  if (historyProject !== null) {
    return h(SwarmArchive, {
      projectId: historyProject, pending, onBack: () => setHistoryProject(null),
      onResume: (id: string) => void run(tr('swarm.restoreToGraph'), async () => {
        await s.resumeRecoveredSwarm(id, dshSessionId || undefined);
        if (!full && dshSessionId) s.focusSwarmMember(dshSessionId, SWARM_COORDINATOR, id);
        setHistoryProject(null);
      }),
    });
  }
  // The standalone page has its own "start & history" view; the workbench only shows live swarms.
  const historyButton = standaloneHost ? null : h('button', {
    type: 'button', className: 'am-btn tiny', 'data-action': 'swarm-history', disabled: Boolean(pending),
    onClick: () => setHistoryProject(detail?.swarm.projectId || resolveSessionCwd(appCtx, dshSessionId)),
  }, tr('swarm.swarmHistory'));

  if (!detail) {
    const runningSessions = s.sessions.filter((v) => v.session?.status !== 'closed');
    const listSnap = getSessionsService()?.list?.getSnapshot?.();
    const archivedIds = getArchivedDshSessionIds();
    const closeRunningSession = (view: MeshSessionView, linkedDshId: string) =>
      void run(tr('common.sourceCloseSession'), async () => {
        await closeAcpSessionSafe(view.session.id, { worktree: false });
        if (linkedDshId && s.bindings[linkedDshId]?.acpSessionId === view.session.id) {
          await clearBindingAcpSession(linkedDshId, s.bindings[linkedDshId]);
        }
        if (s.sseState !== 'open') await s.refreshState();
      });

    const recoveredIds = new Set(recovered.map((r) => r.swarmId));
    const resumableLinked = linkedSleeping.filter((row) => !recoveredIds.has(row.swarmId));
    const resumeLinked = (id: string) =>
      void run(tr('swarm.restoreToGraph'), async () => {
        await s.resumeRecoveredSwarm(id, dshSessionId || undefined);
        if (!full && dshSessionId) s.focusSwarmMember(dshSessionId, SWARM_COORDINATOR, id);
      });

    return h(
      'div',
      { className: 'am-dock-body' },
      h('div', { className: 'am-ctrl-group' }, historyButton),
      resumableLinked.length > 0
        ? h(
            'div',
            { className: 'am-tree-row', 'data-role': 'conversation-sleeping-swarms', style: { gap: '8px' } },
            h('div', { className: 'am-row-title' }, tr('swarm.conversationSleepingTitle')),
            h('div', { className: 'am-row-hint', style: { whiteSpace: 'normal' } }, tr('swarm.conversationSleepingHint')),
            ...resumableLinked.map((row) =>
              h(
                'div',
                { key: row.swarmId, className: 'am-row' },
                h(
                  'div',
                  { className: 'am-row-text', title: row.swarmId },
                  h('div', { className: 'am-row-title' }, shorten(row.title || row.goal || row.swarmId, 60)),
                  h(
                    'div',
                    { className: 'am-dim' },
                    tr('swarm.archiveRowMeta', {
                      status: row.displayStatus === 'sleeping' ? tr('swarm.archiveSleeping') : tr('swarm.interruptedPill'),
                      members: row.memberCount,
                      seq: row.boardHeadSeq,
                      time: formatAgo(row.updatedAt),
                    }),
                  ),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny primary',
                    'data-action': 'resume-conversation-swarm',
                    disabled: Boolean(pending),
                    onClick: () => resumeLinked(row.swarmId),
                  },
                  pending || tr('swarm.restoreToGraph'),
                ),
              ),
            ),
          )
        : null,
      h(SwarmRecoveredList, { recovered, pending, onResume: resumeRecovered }),
      h(
        'div',
        { className: 'am-empty-card' },
        tr(standaloneHost ? 'swarm.noActiveSwarmStandalone' : 'swarm.noActiveSwarm'),
      ),
      runningSessions.length > 0
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
            h('div', { className: 'am-group-title' }, tr('swarm.runningSessions', { count: runningSessions.length })),
            ...runningSessions.map((view) => {
              const linkedDshId = s.findDshSessionByAcpSession(view.session.id);
              const canOpen = Boolean(
                linkedDshId && isDshSessionOpenable(linkedDshId, listSnap, archivedIds),
              );
              const adapterTitle = displayAdapterName(view.session.adapterId);
              const linkedTitle = canOpen
                ? String(
                    listSnap?.byId?.[linkedDshId]?.displayTitle ??
                      listSnap?.byId?.[linkedDshId]?.title ??
                      s.bindings[linkedDshId]?.title ??
                      '',
                  )
                : '';
              const locationText = view.worktree
                ? tr('swarm.worktreeChip', { branch: view.worktree.branch })
                : view.session.cwd;
              const hintParts: string[] = [];
              if (linkedTitle && linkedTitle !== adapterTitle) hintParts.push(linkedTitle);
              if (locationText) hintParts.push(locationText);
              if (!canOpen) hintParts.push(tr('swarm.backgroundSession'));

              return h(
                'div',
                {
                  key: view.session.id,
                  className: 'am-tree-row',
                  'data-clickable': canOpen ? 'true' : undefined,
                  title: canOpen ? tr('swarm.jumpToLinkedTitle') : tr('swarm.notLinkedTitle'),
                  onClick: canOpen
                    ? () =>
                        openDshSession(linkedDshId, {
                          adapterId: view.session.adapterId,
                          acpSessionId: view.session.id,
                        })
                    : undefined,
                },
                h(
                  'div',
                  { className: 'am-tree-row-head' },
                  h(
                    'div',
                    { className: 'am-row-title' },
                    h(AgentFace, { adapterId: view.session.adapterId, size: 16 }),
                    adapterTitle,
                    sessionPill(view),
                  ),
                  h(
                    'div',
                    { className: 'am-tree-row-actions' },
                    canOpen
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: 'am-btn tiny',
                            onClick: (e) => {
                              e.stopPropagation();
                              openDshSession(linkedDshId, {
                                adapterId: view.session.adapterId,
                                acpSessionId: view.session.id,
                              });
                            },
                          },
                          tr('swarm.open'),
                        )
                      : null,
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-btn tiny danger',
                        title: view.worktree ? tr('swarm.closeKeepWorktree') : tr('common.close'),
                        disabled: Boolean(pending),
                        onClick: (e) => {
                          e.stopPropagation();
                          closeRunningSession(view, linkedDshId);
                        },
                      },
                      tr('common.close'),
                    ),
                  ),
                ),
                h('div', { className: 'am-row-hint' }, hintParts.join(' · ')),
              );
            }),
          )
        : null,
    );
  }

  const swarm = detail.swarm;
  const budget = detail.budget || { used: 0, limit: 0, remaining: 0 };
  const percent = budget.limit > 0 ? Math.min(100, Math.round((budget.used / budget.limit) * 100)) : 0;
  const warnings = s.swarmWarnings.get(swarm.id) || [];
  const memberByName = new Map(orderedMembers.map((m) => [m.name, m]));
  const proposedMembers = orderedMembers.filter((member) => member.state === 'proposed');
  const parkedMembers = orderedMembers.filter(
    (member) =>
      member.state === 'waiting' && !member.sessionId && Boolean(member.brief) && !recoveryNode(detail, member),
  );
  const autonomyMode = swarm.autonomyMode || 'autonomous';
  const coldResumeEnabled = Boolean(detail.coldResume);

  const proposals = {
    autonomyMode,
    setAutonomyMode: (mode: string) => {
      if (isSwarmAutonomyMode(mode)) writeStoredAutonomyMode(mode);
      void run(tr('swarm.stepSwitchAutonomy'), async () => {
        const res = await s.swarmAction(swarm.id, '/autonomy', { mode });
        if (res.swarm) s.patchSwarm(swarm.id, { swarm: res.swarm });
        s.notify();
      });
    },
    pending,
    feedback: proposalFeedback,
    setFeedback: setProposalFeedback,
    proposedMembers,
    parkedMembers,
    proposalAdapters: s.adapters || [],
    approve: (names: string[] | undefined, mode: 'start' | 'waiting') => {
      void run(mode === 'start' ? tr('swarm.approveAndStart') : tr('swarm.createParkedOnly'), async () => {
        await s.swarmAction(swarm.id, '/proposals/approve', {
          ...(names ? { names } : {}),
          mode,
        });
        await s.refreshSwarms();
      });
    },
    discard: (names: string[] | undefined) => {
      void run(tr('swarm.stepRejectProposal'), async () => {
        const feedback = proposalFeedback.trim();
        await s.swarmAction(swarm.id, '/proposals/discard', {
          ...(names ? { names } : {}),
          ...(feedback ? { feedback } : {}),
        });
        setProposalFeedback('');
        await s.refreshSwarms();
      });
    },
    updateProposal: (memberName: string, patch: SwarmProposalUpdateInput) => {
      void run(tr('swarm.saveDraftTitle'), async () => {
        const updated = await s.updateSwarmProposal(swarm.id, memberName, patch);
        s.patchSwarmMember(swarm.id, updated);
        s.notify();
        await s.refreshSwarms();
      });
    },
    deleteProposal: (memberName: string) => {
      void run(tr('swarm.stepDeleteDraft'), async () => {
        await s.deleteSwarmProposal(swarm.id, memberName);
        await s.refreshSwarms();
      });
    },
    startParked: (memberName: string) => {
      void run(tr('swarm.stepStartMember'), async () => {
        await s.swarmAction(swarm.id, '/proposals/approve', {
          names: [memberName],
          mode: 'start',
        });
        await s.refreshSwarms();
      });
    },
  };

  /** Applies one pause/resume response to the roster without refetching the whole swarm. */
  const applyMemberState = (value: unknown): void => {
    const member = memberFromResponse(value);
    if (!member) return;
    s.patchSwarmMember(swarm.id, member);
    s.notify();
  };

  const pauseMember = (memberName: string) =>
    void run(tr('swarm.stepPauseMember'), async () => {
      const res = await s.swarmAction(
        swarm.id,
        `/members/${encodeURIComponent(memberName)}/pause`,
        {},
      );
      applyMemberState(res.member);
    });

  const resumeMember = (memberName: string) =>
    void run(tr('swarm.stepResumeMember'), async () => {
      if (!full && dshSessionId && memberName === SWARM_COORDINATOR) s.focusSwarmMember(dshSessionId, memberName, swarm.id);
      const res = await s.swarmAction(
        swarm.id,
        `/members/${encodeURIComponent(memberName)}/resume`,
        {},
      );
      applyMemberState(res.member);
    });

  const rolloverMember = (memberName: string) =>
    void run(tr('swarm.rolloverSession'), async () => {
      await s.swarmAction(swarm.id, `/members/${encodeURIComponent(memberName)}/rollover`, {});
      await s.refreshSwarms();
    });

  const retireMember = (memberName: string) =>
    void run(tr('swarm.removeMember'), async () => {
      await s.swarmAction(swarm.id, `/members/${encodeURIComponent(memberName)}/retire`, {});
      await s.refreshSwarms();
    });

  /** "+ 子节点": open the inline quick-add drawer right on the work graph. */
  const addChildNode = (memberName: string) => {
    setNewParent(memberName);
    setAddOpen(true);
    if (!full && tab !== 'graph') {
      setTab('graph');
    }
  };

  const selectedMemberVersion = inspectedMember
    ? s.selectedMemberVersion(swarm.id, inspectedMember.name)
    : 1;
  const versionView = inspectedMember
    ? s.memberHistoryView(swarm.id, inspectedMember.name)
    : null;
  const versionFeed = versionView
    ? buildHistoryFeed(versionView.events, versionView.sessionId)
    : [];

  const selectVersion = (memberName: string, version: number) => {
    s.selectMemberVersion(swarm.id, memberName, version);
    updatePane({ tab: 'activity', memberName });
  };

  // Board and direct instructions never borrow each other's text, even across swarm switches.
  const postTarget = targets[swarm.id] || SWARM_COORDINATOR;
  const setPostTarget = (name: string) => setTargets(prev => ({ ...prev, [swarm.id]: name }));
  const draftKey = JSON.stringify([swarm.id, tab === 'board' ? 'board' : 'direct',
    tab === 'board' ? postTarget : inspectedMember?.memberId]);
  const postText = drafts[draftKey] || '';
  const setPostText = (text: string) => setDrafts(prev => ({ ...prev, [draftKey]: text }));
  const sendPost = (targetOverride?: string) =>
    run(tr('swarm.stepPostMessage'), async () => {
      const body = postText.trim();
      if (!body || replaySeq !== null) return;
      const parsed = parseMentionedMembers(body, detail.members || []);
      const mentions = postRecipients(targetOverride, parsed, postTarget);
      await s.swarmAction(swarm.id, '/send', { body, mentions });
      setDrafts(prev => prev[draftKey] === postText ? { ...prev, [draftKey]: '' } : prev);
    });

  const spawnNewMember = () =>
    run(tr('swarm.dispatchMember'), async () => {
      if (!effectiveAddAdapterId || !newBrief.trim()) return;
      const res = await s.spawnSwarmMember(
        swarm.id,
        buildSpawnPayload({
          adapterId: effectiveAddAdapterId,
          brief: newBrief.trim(),
          parent: newParent,
          name: newName,
          model: newModel,
          reasoningEffort: newEffort,
          permission: newPerm,
          workspaceMode: newWs,
        }),
      );
      setNewName('');
      setNewBrief('');
      setNewParent(SWARM_COORDINATOR);
      setAddOpen(false);
      if (res?.state === 'proposed') {
        setTab('graph');
      } else if (res?.name) {
        inspectMember(res.name, full ? 'activity' : 'graph');
      }
    });

  const inspectedFeed = inspectedMember?.sessionId
    ? s.sessionFeedBySessionId.get(inspectedMember.sessionId) || []
    : [];
  const inspectedActivity = inspectedMember?.sessionId
    ? s.activityBySession.get(inspectedMember.sessionId) || null
    : null;
  const inspectedPlan = inspectedActivity?.plan || [];
  const nodeActions = {
    onPause: pauseMember,
    onResume: resumeMember,
    onAddChild: addChildNode,
    onDiffMerge: openMemberDiffMerge,
    onRollover: rolloverMember,
    onRetire: retireMember,
  };

  const quickAdd: SwarmQuickAddProps = {
    open: addOpen,
    parent: newParent || SWARM_COORDINATOR,
    adapterId: effectiveAddAdapterId,
    name: newName,
    model: newModel,
    effort: newEffort,
    permission: newPerm,
    workspaceMode: newWs,
    brief: newBrief,
    readyAdapters,
    caps: addCaps,
    pending,
    setAdapterId: setNewAdapterId,
    setName: setNewName,
    setModel: setNewModel,
    setEffort: setNewEffort,
    setPermission: setNewPerm,
    setWorkspaceMode: setNewWs,
    setBrief: setNewBrief,
    onSubmit: () => void spawnNewMember(),
    onClose: () => setAddOpen(false),
  };

  const graphView = h(SwarmGraphTab, {
    swarm,
    detail: activeDetail || detail,
    proposals,
    orderedMembers,
    inspectedMember,
    goalExpanded,
    setGoalExpanded,
    diffState,
    setDiffState,
    inspectMember,
    s: s ?? null,
    pending,
    run,
    selectedVersionOf: (memberName: string) =>
      s.selectedMemberVersion(swarm.id, memberName),
    onOpenBoard: openMemberBoard,
    onOpenDiff: openMemberDiff,
    onSelectVersion: selectVersion,
    coldResumeEnabled,
    editingProposalName,
    onEditProposal: setEditingProposalName,
    quickAdd,
    onConfirmMerge: confirmMemberMerge,
    replaySeq,
    onExitReplay: () => setReplaySeq(null),
    idleFoldExpanded,
    onToggleIdleFold: () => setIdleFoldExpanded((prev) => !prev),
    killedFoldExpanded,
    onToggleKilledFold: () => setKilledFoldExpanded((prev) => !prev),
    ...nodeActions,
  });

  const boardCount = Math.max(swarm.boardHeadSeq || 0, detail.board?.length ?? 0);
  const paneHeader = h(SwarmPaneHeader, {
    swarmId: swarm.id, full, boardCount, setTab,
    tab: tab === 'board' ? 'board' : full ? 'activity' : 'graph',
  });

  const boardView = h(SwarmBoardTab, {
    detail: activeDetail || detail,
    orderedMembers,
    memberByName,
    boardFilter,
    setBoardFilter,
    boardMember,
    setBoardMember,
    boardQuery,
    setBoardQuery,
    boardKind,
    setBoardKind,
    postText,
    setPostText,
    postTarget,
    setPostTarget,
    pending,
    sendPost,
    replaySeq,
    setReplaySeq,
    allBoardPosts,
  });

  const inspectorContent =
    tab === 'board'
      ? boardView
      : h(SwarmActivityTab, {
          swarmId: detail?.swarm.id ?? null,
          board: allBoardPosts,
          orderedMembers,
          inspectedMember,
          inspectedFeed,
          inspectedPlan,
          postText,
          setPostText,
          pending,
          replaySeq,
          selectedVersion: selectedMemberVersion,
          versionView,
          versionFeed,
          onSelectVersion: selectVersion,
          sendPost,
          inspectMember,
          openMemberDiff,
          diffState,
        });


  const managementView = h('details', { key: swarm.id, 'data-role': 'swarm-management', style: { maxWidth: '100%' } },
    h('summary', { style: { cursor: 'pointer' } }, tr('swarm.management')),
    h('div', { className: 'am-ctrl-group', style: { marginTop: '6px' } },
      h(
        'select',
        {
          className: 'am-select',
          'data-role': 'autonomy',
          value: uiAutonomyMode(autonomyMode, 'autonomous'),
          title: tr('swarm.autonomyToggleTitle'),
          onChange: (event) => proposals.setAutonomyMode(event.target.value),
        },
        h('option', { value: 'supervised' }, AUTONOMY_LABELS.supervised),
        h('option', { value: 'autonomous' }, AUTONOMY_LABELS.autonomous),
      ),
      h(
        'span',
        { className: 'am-meter', title: tr('swarm.wakeBudgetTitle', { used: budget.used, limit: budget.limit }) },
        h('span', { className: 'am-meter-bar' }, h('span', { className: 'am-meter-fill', style: { width: `${percent}%` } })),
        h('span', null, `${budget.used}/${budget.limit}`),
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          disabled: Boolean(pending),
          onClick: () =>
            void run(tr('swarm.topUpBudget'), async () => {
              const res = await s.swarmAction(swarm.id, '/refill', {});
              if (res.budget) s.patchSwarm(swarm.id, { budget: res.budget });
              if (res.swarm) s.patchSwarm(swarm.id, { swarm: res.swarm });
              s.notify();
            }),
        },
        '+20',
      ),
      h(PairCapSelect, {
        swarm,
        disabled: Boolean(pending),
        onChange: (pairHardCap) =>
          void run(tr('swarm.stepSetPairCap'), async () => {
            const res = await s.swarmAction(swarm.id, '/loop-policy', { pairHardCap });
            await applyEdgesReply(swarm.id, res);
          }),
      }),
      h('button', {
        type: 'button', className: 'am-btn tiny', 'data-action': 'hibernate-swarm',
        title: tr('swarm.hibernateTitle'),
        disabled: Boolean(pending),
        onClick: () => void run(tr('swarm.hibernateSwarm'), async () => {
          await s.swarmAction(swarm.id, '/hibernate', {});
          s.swarms = s.swarms.filter((entry) => entry.swarm.id !== swarm.id);
          setHistoryProject(swarm.projectId);
          s.notify();
        }),
      }, pending === tr('swarm.hibernateSwarm') ? tr('swarm.hibernating') : tr('swarm.hibernate')),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny danger',
          title: tr('swarm.closeSwarmTitle'),
          disabled: Boolean(pending),
          onClick: () =>
            void run(tr('swarm.closeSwarm'), async () => {
              await s.swarmAction(swarm.id, '/shutdown', {});
              s.swarms = s.swarms.filter((entry) => entry.swarm.id !== swarm.id);
              const coordId = detail.coordinatorSessionId;
              if (coordId) {
                const linkedDshId = s.findDshSessionByAcpSession(coordId);
                if (!linkedDshId || !isDshSessionOpenable(linkedDshId)) {
                  await closeAcpSessionSafe(coordId, { worktree: false });
                }
              }
              s.notify();
            }),
        },
        tr('common.close'),
      ),
    ),
  );
  const statusStrips = h(
    React.Fragment,
    null,
    h(AttentionInbox, { inbox, pending, onAction: runInboxAction }),
    h(BackgroundProcessesStrip, {
      groups: bgProcs.groups,
      showHibernateHint: true,
      refreshing: bgProcs.refreshing,
      onRefresh: bgProcs.refresh,
    }),
    h(SwarmRecoveredList, { recovered, pending, onResume: resumeRecovered }),
    ...warnings.map((msg, i) =>
      h('div', { key: i, className: 'am-notice-row', 'data-severity': 'warning' }, msg),
    ),
  );
  const headView = h(
    'div',
    { className: 'am-dock-head', 'data-variant': props.variant },
    h(
      'div',
      { className: 'am-row-text' },
      s.swarms.length > 1
        ? h(
            'select',
            {
              className: 'am-select',
              value: swarm.id,
              style: { maxWidth: '100%' },
              onChange: (e) => {
                if (!full && dshSessionId) s.focusSwarmMember(dshSessionId, SWARM_COORDINATOR, e.target.value);
                updatePane({ swarmId: e.target.value, memberName: null });
              },
            },
            ...s.swarms.map((entry) =>
              h(
                'option',
                { key: entry.swarm.id, value: entry.swarm.id },
                shorten(entry.swarm.title || entry.swarm.goal || entry.swarm.id, 30),
              ),
            ),
          )
        : h(
            'div',
            { className: 'am-row-title' },
            shorten(swarm.title || swarm.goal || swarm.id, 26),
            h(StatusPill, {
              status: swarm.status,
              title: swarm.attentionReason || STATUS_LABELS[swarm.status] || swarm.status,
            }),
          ),
    ),
    h(
      'div',
      { className: 'am-ctrl-group' },
      !full
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny',
              'data-role': 'expand',
              title: tr('swarm.openFullscreenTitle'),
              onClick: () => {
                if (!openBoardPage()) {
                  s.showError(tr('chat.srcOpenSwarmPage'), tr('swarm.noFullscreenPage'), { level: 'warning' });
                }
              },
            },
            tr('swarm.enlarge'),
          )
        : null,
      historyButton,
    ),
  );
  return h(
    React.Fragment,
    null,
    full ? null : headView,
    // Full canvas: the head, management, status strips and the graph share the left column, so the right
    // column is only the inspector (live activity / board) at full height. The dock keeps them on top.
    full ? null : managementView,
    full ? null : statusStrips,
    full
      ? h(WorkbenchSplit, {
          left: h(React.Fragment, null, headView, managementView, statusStrips, graphView),
          right: h(React.Fragment, null, paneHeader, inspectorContent),
        })
      : h(
          React.Fragment,
          null,
          paneHeader,
          tab === 'board' ? boardView : graphView,
        ),
  );
}

/**
 * Full-canvas collaboration section. It is only a shell: the start form plus the *same*
 * `SwarmWorkbench` the right dock renders, so both scales compose one work graph and share the
 * selected swarm/node through the store.
 */
export function SwarmSection() {
  const hasSwarms = useMeshStore((st) => st.swarms.length > 0);
  const s = store;
  const [formOpen, setFormOpen] = React.useState(false);
  React.useEffect(() => {
    void s.refreshSwarms();
  }, []);
  // Standalone: starting a swarm and its history live in their own view.
  const showForm = !standaloneHost && (formOpen || !hasSwarms);

  return h(
    'div',
    { className: 'am-swarm' },
    hasSwarms && !standaloneHost
      ? h(
          'div',
          { className: 'am-footer-bar' },
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn',
              onClick: () => setFormOpen((value) => !value),
            },
            showForm ? tr('swarm.collapseStartForm') : tr('swarm.startSwarm'),
          ),
          h(
            'span',
            { className: 'am-notice', 'data-role': 'workbench-shared' },
            tr('swarm.workbenchHint'),
          ),
        )
      : null,
    showForm ? h(SwarmStartForm) : null,
    h(
      'div',
      { className: 'am-dock am-root am-workbench-full' },
      h(SwarmWorkbench, { variant: 'full' }),
    ),
  );
}
