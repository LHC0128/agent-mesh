/**
 * the mesh conversation pane, worktree actions, tab title and composer switch.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmMergeResult, AmSwarmStartInput } from '../ui-models.js';
import { h, React } from '../runtime.js';
import { glyph } from '../host-ui.js';
import { store, useMeshStore } from '../store.js';
import type { AmDomEvent, AmHostContext, AmMessageInput, AmNode, AmWorkspaceMode } from '../ui-types.js';
import { cancelAsk, cancelSession, closeAcpSession, describeMerge, loadSessionDiff, mergeSession, prepareHandoff, setSessionConfigOption, setSessionModel, setSessionPermissionPolicy } from '../api.js';
import { asPermissionPolicy, extractCaps, pickableCaps } from '../config.js';
import { agentApproval } from '../permission-modes.js';
import { forkConversation, interjectMessage, openRightPane, persistBinding, resolveSessionCwd, rewindConversationToMessage, sendToExternalAgent, startConversation, startNativeDshConversation, steerQueuedItem, switchConversationWithHandoff } from '../actions.js';
import { returnToNativeInPlace, switchAgentInPlace, takeOverNativeInPlace } from '../agent-switch.js';
import { appCtx, getSessionsService } from '../host.js';
import { composerBox, readComposerBar, readComposerDraft } from '../composer-draft.js';
import type { AmChatMessage, AmMessageSegment } from '../ui-composer-types.js';
import { sessionSupportsNativeFork, sessionSupportsNativeSteering } from '../session-rewind.js';
import { resolveSwarmSlots } from './editor.js';
import { formatHandoffReceipt, handoffQuoteSummary, NativeHandoffChip } from './handoff-card.js';
import { skillComposerCommands, useSkillCatalog } from '../skill-catalog-state.js';
import { AgentFace, AgentMeshNavIcon, BranchIcon, displayAdapterName, SwarmIcon } from '../marks.js';
import { SWARM_COORDINATOR } from './board.js';
import { AgentSwitch, ModelConfigSwitch, PermissionSwitch, WorktreeToggle } from './switches.js';
import { ToastStack, NoticeRows, shorten, StatusPill, UsageMeter } from './common.js';
import { sessionPill } from './runtime-phase.js';
import { ApprovalQueueRows, filterSessionApprovals } from './approval-card.js';
import { PendingQuestionCard, type PendingQuestionCarrier } from './question-card.js';
import { PlanBlock, TranscriptView } from './transcript.js';
import { MeshComposer } from './composer.js';
import { ConversationWidthHandles } from './conversation-width.js';
import { RightPaneSwarm } from './swarm.js';
import { SwarmMemberFocusView } from './swarm-focus.js';
import { BackgroundProcessesStrip, useSessionBackgroundProcesses } from './swarm-context-cards.js';
import { planFocusedSend } from '../swarm-focus-routing.js';
import { withBoardResults } from '../swarm-results.js';
import type { AcpPermissionPolicy, AdapterDetailView, SwarmDetailView } from '../contracts.js';
import { tr } from '../i18n/index.js';

import { isCleanMergeResult } from '../swarm-safety.js';

const MERGE_STRATEGIES = [
  { id: 'merge', label: 'merge' },
  { id: 'ff-only', label: 'ff-only' },
  { id: 'squash', label: 'squash' },
];


interface WorktreeActionsProps {
  sessionId: string;
  worktree?: boolean;
  onDiff: (text: string) => void;
  onMerge?: (result: AmMergeResult, dryRun: boolean) => void;
  onClosed?: () => void;
}


function isReadOnlyWorktreeStep(label: string): boolean {
  return label === tr('swarm.stepReadDiff') || label === tr('swarm.stepMergePrecheck');
}


/** The single Diff / Merge / Close control set, shared by the takeover header and the board. */
export function WorktreeActions(props: WorktreeActionsProps) {
  const [strategy, setStrategy] = React.useState('merge');
  const [commitMessage, setCommitMessage] = React.useState('');
  const [pending, setPending] = React.useState('');
  const [checked, setChecked] = React.useState('');
  const signature = JSON.stringify([props.sessionId, strategy, commitMessage]);
  const locked = React.useRef(false);
  React.useEffect(() => setChecked(''), [signature, props.worktree]);

  const run = async (label: string, action: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    setPending(label);
    try {
      await action();
      store.clearErrors(label);
    } catch (error) {
      // Only read-only steps replay from the notice; a merge or close is never re-run from there.
      store.reportError(label, error, isReadOnlyWorktreeStep(label) ? { retry: () => run(label, action) } : {});
    } finally {
      locked.current = false;
      setPending('');
    }
  };

  const actions: AmNode[] = [];
  if (props.worktree) {
    actions.push(
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          disabled: Boolean(pending),
          onClick: () =>
            void run(tr('swarm.stepReadDiff'), async () => props.onDiff(await loadSessionDiff(props.sessionId))),
        },
        'Diff',
      ),
      h(
        'select',
        {
          className: 'am-ghost-select',
          disabled: Boolean(pending),
          value: strategy,
          title: tr('chat.mergeStrategy'),
          onChange: (event) => setStrategy(event.target.value),
        },
        ...MERGE_STRATEGIES.map((item) =>
          h('option', { key: item.id, value: item.id }, item.label),
        ),
      ),
      h('input', {
          className: 'am-ghost-input',
          disabled: Boolean(pending),
        value: commitMessage,
        placeholder: tr('chat.commitMessagePlaceholder'),
        title: tr('chat.commitMessageTitle'),
        onChange: (event) => setCommitMessage(event.target.value),
      }),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          disabled: Boolean(pending),
          onClick: () =>
            void run(tr('swarm.stepMergePrecheck'), async () => {
              setChecked('');
              const result = await mergeSession(props.sessionId, { dryRun: true, strategy, commitMessage: commitMessage.trim() || undefined });
              if (isCleanMergeResult(result, true)) setChecked(signature);
              props.onMerge?.(result, true);
            }),
        },
        tr('chat.precheck'),
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny primary',
          disabled: Boolean(pending) || checked !== signature,
          onClick: () => {
            if (checked !== signature) return;
            void run(tr('chat.merge'), async () => {
              setChecked('');
              const result = await mergeSession(props.sessionId, { dryRun: false, strategy, commitMessage: commitMessage.trim() || undefined });
              props.onMerge?.(result, false);
            });
          },
        },
        tr('chat.merge'),
      ),
    );
  }
  if (props.onClosed) {
    actions.push(
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny danger',
          disabled: Boolean(pending),
          onClick: () =>
            void run(tr('common.sourceCloseSession'), async () => {
              await closeAcpSession(props.sessionId);
              props.onClosed?.();
            }),
        },
        tr('common.close'),
      ),
    );
  }
  return h('div', { className: 'am-ctrl-group' }, ...actions);
}


interface MeshConversationProps {
  sessionId: string;
  matched?: { sessionId?: string; pendingQuestion?: PendingQuestionCarrier | null } | null;
  inPane?: boolean;
}


// An open swarm can sit idle between requests. Only member activity owns the live clock.
function swarmProgress(detail: SwarmDetailView) {
  const { members, swarm, board } = detail;
  if (swarm.status === 'paused') return { running: false, label: tr('chat.swarmPaused') };
  if (swarm.status === 'closed') return { running: false, label: tr('chat.swarmClosed') };
  if (swarm.status === 'needs_attention') return { running: false, label: tr('chat.swarmNeedsAttention') };
  const active = members.filter((m) => ['working', 'spawning', 'queued'].includes(m.state));
  if (active.length > 1) return { running: true, label: tr('chat.membersBusy', { count: active.length }) };
  const member = active[0];
  if (member) {
    const action = member.state === 'spawning' ? tr('common.statusSpawning') : member.state === 'queued' ? tr('common.statusQueued') : tr('common.statusWorking');
    return { running: true, label: `@${member.name} ${action}` };
  }
  const failed = members.find((m) => m.state === 'failed');
  if (failed) return { running: false, label: tr('chat.memberFailed', { member: failed.name }) };
  if (members.some((m) => m.state === 'proposed')) return { running: false, label: tr('chat.phaseAwaitingApproval') };
  const coordinator = members.find((m) => m.role === 'coordinator');
  const result = board?.[board.length - 1];
  if (coordinator && result?.kind === 'result' && result.sender !== coordinator.name &&
      result.seq > coordinator.deliveredSeq) {
    return { running: false, label: tr('chat.resultNotDelivered', { seq: result.seq }) };
  }
  return { running: false, label: tr('chat.noMemberRunning') };
}

export function MeshConversation(props: MeshConversationProps) {
  const sessionId = props.matched?.sessionId || props.sessionId;
  const s = store;
  const snap = useMeshStore((st) => {
    const active = st.targetFor(sessionId);
    const pair = `${sessionId}:${active}`;
    const adapter = st.adapters.find((a) => a.id === active);
    const activeSwarm = st.findSwarmForSession(sessionId);
    const boundSessionId = st.boundSessionByPair.get(pair) || activeSwarm?.coordinatorSessionId || '';
    const liveView = boundSessionId
      ? st.sessions.find((v) => v.session?.id === boundSessionId) || null
      : null;
    const pin = st.memberFocusBySession.get(sessionId) || null;
    const focusedGraph = pin ? st.swarms.find((entry) => entry.swarm.id === pin.swarmId) || null : null;
    const focusedWorker = focusedGraph ? st.focusedSwarmMember(sessionId) : null;
    const rawHistory = st.messagesByPair.get(pair);
    const hasHistory = Boolean(rawHistory && rawHistory.length > 0);
    const hasBoardResult = Boolean(
      !hasHistory &&
      activeSwarm &&
      activeSwarm.coordinatorSessionId === boundSessionId &&
      withBoardResults([], activeSwarm).length > 0,
    );
    const hasRewindableCursor = Boolean(rawHistory?.some((m) => m.role === 'user' && Boolean(m.cursorId)));
    return {
      active,
      pair,
      adapter,
      activeSwarm,
      boundSessionId,
      liveView,
      pin,
      focusedGraph,
      focusedWorker,
      swarmDraftRaw: st.swarmDraftBySession.get(sessionId) || null,
      pendingHandoff: st.pendingHandoffBySession.get(sessionId) || null,
      isProbing: st.probingIds.has(active),
      wsMode: st.getWorkspaceMode(sessionId),
      busy: st.busyPairs.has(pair),
      diffText: st.diffByPair.get(pair),
      hasMessages: hasHistory || hasBoardResult,
      hasRewindableCursor,
      sessionCommands: boundSessionId ? st.commandsBySession.get(boundSessionId) : undefined,
      queue: st.queueByPair.get(pair),
      plan: st.planByPair.get(pair),
      notices: st.noticesByPair.get(pair),
      pairStats: st.statsByPair.get(pair),
      usage: st.usageByPair.get(pair),
      totals: st.tokenTotalsByPair.get(pair),
      bindingUpdatedAt: st.bindings[sessionId]?.updatedAt,
      defaultCwd: st.settings?.defaultCwd,
      interactiveWarmMode: st.settings?.interactiveWarmMode,
      defaultPermissionPolicy: st.settings?.defaultPermissionPolicy,
      selectedModel: st.selectedModelByPair.get(pair),
      selectedEffort: st.selectedEffortByPair.get(pair),
      selectedMode: st.selectedModeByPair.get(pair),
      selectedPermission: st.selectedPermissionByPair.get(pair),
      pendingApprovals: st.pendingApprovals,
    };
  });
  const pendingQuestion = props.matched?.pendingQuestion || null;
  const active = snap.active;
  const [diffOpen, setDiffOpen] = React.useState(false);
  const [splitError, setSplitError] = React.useState('');
  const [cancelling, setCancelling] = React.useState(false);
  const [seedDraft, setSeedDraft] = React.useState<{ seq: number; text: string } | null>(null);

  const pair = snap.pair;
  const adapter = snap.adapter;
  const activeSwarm = snap.activeSwarm;
  const boundSessionId = snap.boundSessionId;
  const liveView = snap.liveView;
  const liveBoundSessionId =
    boundSessionId && liveView && liveView.session?.status !== 'closed' ? boundSessionId : '';
  const bgProcs = useSessionBackgroundProcesses(liveBoundSessionId || null);
  // The left pane shows the focused member's own session while a swarm worker holds focus.
  const focusedGraph = snap.focusedGraph;
  const focusedWorker = snap.focusedWorker;
  const swarmDraft = snap.swarmDraftRaw || s.getSwarmDraft(sessionId);
  const swarmMode = Boolean(activeSwarm || swarmDraft.active);
  const pendingHandoff = snap.pendingHandoff;
  const [swarmBusy, setSwarmBusy] = React.useState(false);
  const progress = activeSwarm && activeSwarm.coordinatorSessionId === boundSessionId
    ? swarmProgress(activeSwarm) : undefined;
  const live = liveBoundSessionId ? liveView : null;
  const caps = extractCaps(adapter, live?.session);
  const isProbing = snap.isProbing;
  const wsMode = snap.wsMode;
  const busy = snap.busy;
  const sessionRunning = liveView?.session?.status === 'running';
  const swarmRunning = Boolean(progress?.running);
  const activeRunning = activeSwarm && progress ? swarmRunning : sessionRunning;
  const composerBusy = busy || swarmBusy || activeRunning;
  const diffText = snap.diffText;
  const hasMessages = snap.hasMessages;
  const cwd = liveView?.session?.cwd || resolveSessionCwd(appCtx, sessionId);
  const promptCaps = live?.session?.agentCapabilities?.promptCapabilities ?? null;
  const supportsNativeSteering = sessionSupportsNativeSteering(live, adapter);
  const supportsFork = sessionSupportsNativeFork(live, adapter);
  const hasRewindableCursor = snap.hasRewindableCursor;
  // Catalog first (it exists before any session), live-session commands as the fallback.
  const catalog = useSkillCatalog(active, cwd || snap.defaultCwd || '');
  const commands = skillComposerCommands(catalog, snap.sessionCommands || []);
  const queue = snap.queue || [];
  const plan = snap.plan || [];
  const notices = snap.notices || [];
  // Host-measured duration of the last finished turn, used when this pane was closed for its end.
  const pairStats = snap.pairStats;

  React.useEffect(() => {
    setSplitError('');
  }, [sessionId]);

  React.useEffect(() => {
    s.ensureProbed(active);
  }, [active]);

  // Opening a conversation that has nothing in memory restores its saved transcript from disk.
  React.useEffect(() => {
    s.ensureTranscript(pair);
  }, [pair, s.bindings[sessionId]?.updatedAt]);

  React.useEffect(() => {
    if (!liveBoundSessionId && wsMode === 'inherit' && cwd) {
      s.prewarmAgent(active, cwd);
    }
  }, [active, liveBoundSessionId, wsMode, cwd, s.settings?.interactiveWarmMode]);

  // Restoring a persisted focus (pane remount or DSH session switch) also pulls its history once.
  React.useEffect(() => {
    if (focusedWorker?.sessionId) void s.loadSessionHistory(focusedWorker.sessionId);
  }, [focusedWorker?.sessionId]);

  // Probe values are hints for display, never user intent: restoring a binding must not
  // turn an observed CLI default into a future session/set_config_option request.
  const explicitModelId = s.selectedModelByPair.get(pair) || adapter?.defaultModelId || '';
  const explicitEffortId = s.selectedEffortByPair.get(pair) || adapter?.defaultReasoningEffort || '';
  const explicitModeId = s.selectedModeByPair.get(pair) || adapter?.defaultModeId || '';
  const currentPermissionPolicy: AcpPermissionPolicy =
    s.selectedPermissionByPair.get(pair) ||
    asPermissionPolicy(liveView?.session?.metadata?.permissionPolicy) ||
    adapter?.permissionPolicy ||
    s.settings?.defaultPermissionPolicy ||
    'ask_user';

  const handleModelChange = async (nextModel: string) => {
    s.selectedModelByPair.set(pair, nextModel);
    s.notify();
    if (!liveBoundSessionId) return;
    try {
      const res = await setSessionModel(liveBoundSessionId, nextModel);
      if (res?.session) {
        s.mergeSessionView(res.session);
        s.notify();
      }
      s.clearErrors(tr('swarm.stepSwitchModel'));
    } catch (error) {
      s.reportError(tr('swarm.stepSwitchModel'), error, { retry: () => handleModelChange(nextModel) });
    }
    if (s.sseState !== 'open') await s.refreshState();
  };

  const handleEffortChange = async (nextEffort: string) => {
    s.selectedEffortByPair.set(pair, nextEffort);
    s.notify();
    if (!liveBoundSessionId || !caps.efforts?.configId) return;
    try {
      const res = await setSessionConfigOption(liveBoundSessionId, caps.efforts.configId, nextEffort);
      if (res?.session) {
        s.mergeSessionView(res.session);
        s.notify();
      }
      s.clearErrors(tr('swarm.stepSwitchEffort'));
    } catch (error) {
      s.reportError(tr('swarm.stepSwitchEffort'), error, { retry: () => handleEffortChange(nextEffort) });
    }
    if (s.sseState !== 'open') await s.refreshState();
  };

  const handlePermissionChange = async (nextPolicy: AcpPermissionPolicy) => {
    s.selectedPermissionByPair.set(pair, nextPolicy);
    s.notify();
    if (liveBoundSessionId) {
      try {
        const res = await setSessionPermissionPolicy(liveBoundSessionId, nextPolicy);
        if (res?.session) {
          s.mergeSessionView(res.session);
          s.notify();
        }
        s.clearErrors(tr('swarm.stepSwitchPolicy'));
      } catch (error) {
        s.reportError(tr('swarm.stepSwitchPolicy'), error, { retry: () => handlePermissionChange(nextPolicy) });
      }
    }
    await persistBinding(sessionId, active, { permissionPolicy: nextPolicy, metadataOnly: Boolean(activeSwarm) });
    if (s.sseState !== 'open') await s.refreshState();
  };

  const cancelTurn = async () => {
    if (cancelling) return;
    setCancelling(true);
    try {
      // The turn's own request is the only handle that exists before its session id is known
      // (a conversation's first turn), so it is asked first and the session is the fallback.
      const stopped = await cancelAsk(pair);
      if (stopped?.cancelled) return;
      const sessionIds = new Set<string>();
      if (activeSwarm) {
        for (const member of activeSwarm.members || []) {
          if (
            member.sessionId &&
            (member.state === 'working' ||
              s.sessions.some(
                (v) => v.session?.id === member.sessionId && v.session.status === 'running',
              ))
          ) {
            sessionIds.add(member.sessionId);
          }
        }
      }
      if (liveBoundSessionId && (sessionIds.size === 0 || sessionRunning)) {
        sessionIds.add(liveBoundSessionId);
      }
      if (sessionIds.size === 0) {
        s.showError(tr('chat.srcInterruptTurn'), tr('chat.noTurnToInterrupt'), { level: 'info' });
        return;
      }
      const results = await Promise.allSettled(
        Array.from(sessionIds, (id) => cancelSession(id)),
      );
      const firstRejected = results.find(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      );
      if (firstRejected && results.every((r) => r.status === 'rejected')) {
        throw firstRejected.reason;
      }
    } catch (error) {
      s.reportError(tr('chat.srcInterruptTurn'), error, { fallback: tr('swarm.interruptFailed') });
    } finally {
      setCancelling(false);
    }
  };

  /** `/new`: a fresh conversation with the same Agent. This one, its session and worktree stay as they are. */
  const openNewConversation = () => {
    if (active === 'dsh') {
      void startNativeDshConversation({ baseSessionId: sessionId, cwd });
      return;
    }
    void startConversation({ adapterId: active, baseSessionId: sessionId, cwd, workspaceMode: wsMode });
  };

  const handleRewindMessage = async (message: AmChatMessage) => {
    if (!message.cursorId) return;
    const restoredText = await rewindConversationToMessage({
      sessionKey: sessionId,
      adapterId: active,
      messageId: message.id,
      cursorId: message.cursorId,
    });
    if (restoredText !== null) {
      setSeedDraft((prev) => ({ seq: (prev?.seq ?? 0) + 1, text: restoredText }));
    }
  };

  const relatedApprovals = filterSessionApprovals(
    s.pendingApprovals,
    liveBoundSessionId,
    active,
    composerBusy,
  );

  /** A conversation with nothing in it keeps the composer alone in the resident composer's spot. */
  const blankComposer =
    !hasMessages && !liveBoundSessionId && !activeSwarm && !props.inPane && !pendingQuestion;
  const blankRef = React.useRef<HTMLDivElement | null>(null);
  // The resident hero card is a measured band: pin this card's top edge to it and give the
  // height difference back as bottom padding, so choosing an Agent moves neither the logo,
  // the workspace row, nor the card itself.
  (React.useLayoutEffect ?? React.useEffect)(() => {
    const wrap = blankRef.current;
    if (!wrap || typeof window === 'undefined') return undefined;
    wrap.style.removeProperty('margin-top');
    wrap.style.removeProperty('padding-bottom');
    if (!blankComposer) return undefined;
    const content = wrap.closest('[data-conversation-content]');
    const anchor = store.heroAnchors.get(sessionId);
    const card = wrap.querySelector('.am-composer') as HTMLElement | null;
    if (content?.getAttribute('data-content-phase') !== 'hero' || !anchor || !card) return undefined;
    const stack = wrap.previousElementSibling?.firstElementChild as HTMLElement | null;
    const stackStyle = stack ? window.getComputedStyle(stack) : null;
    const gap = Number.parseFloat(stackStyle?.rowGap || '') || 8;
    const pad = Number.parseFloat(stackStyle?.paddingBottom || '') || 32;
    const place = (): void => {
      const height = card.getBoundingClientRect().height;
      wrap.style.marginTop = `${Math.round(gap - pad)}px`;
      wrap.style.paddingBottom = `${Math.round(Math.max(0, anchor.height - height) + pad)}px`;
    };
    place();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(place);
    observer.observe(card);
    return () => observer.disconnect();
  }, [blankComposer, sessionId, hasMessages]);

  // Every hook above already ran, so swapping the whole takeover body for a member view is safe.
  if (focusedGraph && focusedWorker) {
    return h(SwarmMemberFocusView, {
      key: `${focusedGraph.swarm.id}:${focusedWorker.name}`,
      member: focusedWorker,
      members: focusedGraph.members,
      swarmId: focusedGraph.swarm.id,
      permissionCeiling: focusedGraph.swarm.permissionCeiling,
      onBack: () => {
        // Pure view state: no ACP call, no binding write, the coordinator session is untouched.
        s.clearSwarmFocus(sessionId);
        s.setRightPaneState({ memberName: null });
      },
    });
  }

  const pickAgent = (adapterId: string) => {
    if (adapterId === active) return;
    const keepSwarmTakeover = Boolean(swarmMode);
    const blank = s.messageCount(sessionId) === 0;
    if (blank) {
      void s.setTarget(sessionId, adapterId, { takeover: keepSwarmTakeover });
      return;
    }
    // Back to native DSH: the same conversation returns to DSH's own view and the earlier turns
    // ride along as a native quote. A running swarm owns its coordinator, so it alone still hands
    // off into a new conversation.
    if (adapterId === 'dsh' && !swarmDraft.active && !activeSwarm) {
      // The typed draft stays in composerDrafts; the native composer picks it up with the quote.
      void returnToNativeInPlace({ sessionId, fromAdapterId: active, cwd });
      return;
    }
    if (activeSwarm) {
      void switchConversationWithHandoff({
        sourceSessionId: sessionId,
        sourceAdapterId: active,
        targetAdapterId: adapterId,
        cwd,
        workspaceMode: wsMode,
        draft: s.composerDrafts.get(sessionId) || '',
        activateSwarm: !activeSwarm && swarmDraft.active,
      });
      return;
    }
    void switchAgentInPlace({ sessionId, fromAdapterId: active, toAdapterId: adapterId, cwd });
  };

  const exitSwarmMode = () => {
    if (active === 'dsh' && !liveBoundSessionId && s.messageCount(sessionId) === 0) {
      void s.setTarget(sessionId, 'dsh');
    }
  };

  const openSwarmDock = (tab = 'graph', memberName: string | null = null) => {
    // A conversation without a linked swarm opens its own empty board instead of another chat's.
    const targetSwarmId = s.selectedSwarmForSession(sessionId)?.swarm.id || null;
    setSplitError(
      openRightPane({
        mode: 'swarm',
        dshSessionId: sessionId,
        swarmId: targetSwarmId,
        tab,
        memberName,
      }),
    );
  };

  const handleSwarmSend = async (text: string, segments: AmMessageSegment[] = []) => {
    const cleanText = String(text || '').trim();
    if (!cleanText || swarmBusy) return;
    setSwarmBusy(true);
    const { slotsPayload } = resolveSwarmSlots(swarmDraft.slots || []);
    const userMessagePayload: AmMessageInput = {
      role: 'user',
      text: cleanText,
      ...(Array.isArray(segments) && segments.length > 0 ? { segments } : {}),
    };
    try {
      if (!activeSwarm) {
        const readyAdapterIds = s.adapters
          .filter((a) => a.found && a.enabled)
          .map((a) => a.id);
        const startHandoff = !liveBoundSessionId ? s.pendingHandoffBySession.get(sessionId) || null : null;
        const payload: AmSwarmStartInput = {
          conversationId: sessionId,
          goal: cleanText,
          ...(startHandoff ? { coordinatorHandoff: startHandoff.promptBlock } : {}),
          permissionCeiling: swarmDraft.permissionCeiling || 'workspace_full',
          autonomyMode: swarmDraft.autonomyMode || 'supervised',
          allowedAdapters: readyAdapterIds,
          ...(slotsPayload.length > 0 ? { slots: slotsPayload } : {}),
          ...(liveBoundSessionId
            ? { coordinatorSessionId: liveBoundSessionId }
            : {
                coordinatorAdapterId: active,
                cwd: cwd || undefined,
                ...(explicitModelId ? { coordinatorModelId: explicitModelId } : {}),
                ...(explicitEffortId ? { coordinatorReasoningEffort: explicitEffortId } : {}),
                ...(explicitModeId ? { coordinatorModeId: explicitModeId } : {}),
                coordinatorPermissionPolicy: currentPermissionPolicy || undefined,
              }),
        };
        if (startHandoff) {
          s.clearPendingHandoff(sessionId);
          s.appendMessage(pair, {
            role: 'tool',
            text: formatHandoffReceipt(startHandoff),
            kind: 'handoff_receipt',
          });
        }
        s.appendMessage(pair, userMessagePayload);
        await persistBinding(sessionId, active, {
          title: cleanText.slice(0, 28) || displayAdapterName(active),
          cwd: cwd || '',
          workspaceMode: wsMode,
          modelId: explicitModelId,
          reasoningEffort: explicitEffortId,
          modeId: explicitModeId,
          permissionPolicy: currentPermissionPolicy,
        });
        let detail: SwarmDetailView;
        try {
          detail = await s.startSwarm(payload);
        } catch (error) {
          if (startHandoff) s.setPendingHandoff(sessionId, startHandoff);
          throw error;
        }
        s.clearErrors(tr('chat.srcStartSwarm'));
        if (detail?.coordinatorSessionId) {
          s.boundSessionByPair.set(pair, detail.coordinatorSessionId);
        }
        s.appendMessage(pair, {
          role: 'tool',
          text: tr('chat.swarmStarted', { count: (detail.members || []).length }),
          kind: 'swarm_receipt',
        });
        s.setSwarmDraft(sessionId, { active: false, slots: [] });
        setSplitError(
          openRightPane({
            mode: 'swarm',
            dshSessionId: sessionId,
            swarmId: detail.swarm.id,
            tab: 'graph',
          }),
        );
        if (s.sseState !== 'open') await s.refreshState();
        return;
      }

      // #15: one board `/send` for every operator message. The focus decides the recipient;
      // text in the body is only a reference, and a single @Agent chip only travels as `slots`.
      const focusMember = s.focusedSwarmMember(sessionId);
      const focusIsCoordinator =
        !focusMember ||
        focusMember.role === 'coordinator' ||
        focusMember.name === SWARM_COORDINATOR;
      const plan = planFocusedSend(activeSwarm.members || [], focusMember);
      if (plan.gate === 'blocked') {
        s.showError(tr('chat.sendSwarmInstruction'), plan.hint, { level: 'warning' });
        return;
      }
      s.appendMessage(pair, userMessagePayload);
      await s.swarmAction(activeSwarm.swarm.id, '/send', {
        body: cleanText,
        fromConversation: true,
        mentions: plan.mentions,
        ...(focusIsCoordinator && slotsPayload.length > 0 ? { slots: slotsPayload } : {}),
      });
      s.clearErrors(tr('chat.sendSwarmInstruction'));
      s.appendMessage(pair, { role: 'tool', text: plan.confirmation, kind: 'swarm_receipt' });
      s.setSwarmDraft(sessionId, { slots: [] });
      if (s.sseState !== 'open') await s.refreshSwarms();
    } catch (error) {
      s.reportServerError(activeSwarm ? tr('chat.sendSwarmInstruction') : tr('chat.srcStartSwarm'), error);
    } finally {
      setSwarmBusy(false);
    }
  };

  const composerControls = h(
    React.Fragment,
    null,
    h(PermissionSwitch, {
      value: currentPermissionPolicy,
      agentApproval: agentApproval(caps, live ? caps.modes?.currentId : explicitModeId),
      onChange: (nextPolicy: AcpPermissionPolicy | AmDomEvent) => {
        if (typeof nextPolicy === 'string') void handlePermissionChange(nextPolicy);
      },
    }),
    h(AgentSwitch, {
      current: active,
      sessionId,
      onPick: pickAgent,
    }),
    liveBoundSessionId ? sessionPill(liveView) : null,
    h(
      'button',
      {
        type: 'button',
        className: 'am-tool-btn am-swarm-toggle',
        'aria-label': activeSwarm ? tr('chat.swarmOn') : tr('swarm.purposeSwarmLabel'),
        'data-on': String(swarmMode),
        title: activeSwarm
          ? tr('chat.swarmToggleActiveTitle')
          : tr('chat.swarmToggleTitle'),
        onClick: () => {
          if (activeSwarm) {
            openSwarmDock('graph');
            return;
          }
          const nextActive = !swarmDraft.active;
          s.setSwarmDraft(sessionId, { active: nextActive });
          if (!nextActive) {
            exitSwarmMode();
            return;
          }
          if (!liveBoundSessionId && hasMessages && !pendingHandoff) {
            const targetSessionId = sessionId;
            const targetAdapter = active;
            void prepareHandoff({
              sourceSessionId: targetSessionId,
              sourceAdapterId: targetAdapter,
              cwd: cwd || undefined,
              workspaceMode: 'inherit',
            })
              .then((handoff) => {
                if (
                  handoff &&
                  s.getSwarmDraft(targetSessionId).active &&
                  !s.pendingHandoffBySession.has(targetSessionId)
                ) {
                  s.setPendingHandoff(targetSessionId, handoff);
                }
              })
              .catch((error) => s.reportError(tr('chat.srcPrepareHandoff'), error));
          }
        },
      },
      h('span', { className: 'am-swarm-toggle-icon', 'aria-hidden': true }, h(SwarmIcon, {})),
      h('span', { className: 'am-swarm-toggle-label' }, activeSwarm ? tr('chat.swarmOn') : tr('swarm.purposeSwarmLabel')),
    ),
    !liveBoundSessionId
      ? h(WorktreeToggle, {
          mode: wsMode,
          onChange: (mode: string | AmDomEvent) => {
            if (mode === 'inherit' || mode === 'worktree') s.setWorkspaceMode(sessionId, mode);
          },
        })
      : null,
  );
  const composerTrailing = h(ModelConfigSwitch, {
    key: pair,
    caps: pickableCaps(caps, adapter?.visibleModelIds, [caps.models?.currentId, explicitModelId]),
    isProbing,
    currentModelId: live ? caps.models?.currentId : explicitModelId,
    currentEffortId: live ? caps.efforts?.currentId : explicitEffortId,
    onModelChange: (nextModel) => void handleModelChange(nextModel),
    onEffortChange: (nextEffort) => void handleEffortChange(nextEffort),
  });

  return h(
    'div',
    {
      className: `am-mesh am-root${props.inPane ? ' am-mesh-pane' : ''}${blankComposer ? ' am-mesh-blank' : ''}`,
      ref: blankRef,
    },
    liveView?.worktree && liveBoundSessionId
      ? h(
          'div',
          { className: 'am-mesh-head' },
          h(
            'span',
            { className: 'am-mesh-id' },
            h(BranchIcon, { size: 14 }),
            h('span', null, liveView.worktree.branch),
          ),
          h(
            'div',
            { className: 'am-ctrl-group' },
            h(WorktreeActions, {
              sessionId: liveBoundSessionId,
              worktree: true,
              onDiff: (text) => {
                s.diffByPair.set(pair, text);
                setDiffOpen(true);
                s.notify();
              },
              onMerge: (result, dryRun) =>
                s.appendMessage(pair, {
                  role: 'tool',
                  text: describeMerge(result, dryRun),
                  kind: 'panel_notice',
                }),
            }),
          ),
        )
      : null,
    activeSwarm && !props.inPane
      ? h(
          'div',
          { className: 'am-swarm-strip' },
          h(
            'div',
            { className: 'am-swarm-strip-main' },
            h(StatusPill, {
              status: activeSwarm.swarm.status === 'active' && progress && !progress.running
                ? 'waiting' : activeSwarm.swarm.status,
            }),
            h('strong', null, shorten(activeSwarm.swarm.title || activeSwarm.swarm.goal || tr('chat.swarmFallbackTitle'), 36)),
            h(
              'span',
              { className: 'am-dim' },
              tr('swarm.swarmBarMeta', {
                count: (activeSwarm.members || []).length,
                subAgents: (activeSwarm.members || []).some((m) => m.depth >= 2)
                  ? tr('swarm.subAgentsSuffix', { count: (activeSwarm.members || []).filter((m) => m.depth >= 2).length })
                  : '',
                used: activeSwarm.budget?.used ?? 0,
                limit: activeSwarm.budget?.limit ?? 0,
              }),
            ),
          ),
          h(
            'div',
            { className: 'am-ctrl-group' },
            h(
              'button',
              { type: 'button', className: 'am-btn tiny', onClick: () => openSwarmDock('graph') },
              tr('chat.collaborationGraph'),
            ),
            h(
              'button',
              { type: 'button', className: 'am-btn tiny', onClick: () => openSwarmDock('board') },
              tr('chat.boardCount', {
                count: Math.max(activeSwarm.swarm.boardHeadSeq || 0, (activeSwarm.board || []).length),
              }),
            ),
            h(
              'button',
              { type: 'button', className: 'am-btn tiny', onClick: () => openSwarmDock('activity') },
              tr('chat.subAgentActivity'),
            ),
          ),
        )
      : null,
    plan.length > 0 ? h(PlanBlock, { entries: plan }) : null,
    splitError
      ? h(
          'div',
          { className: 'am-error-inline', role: 'alert' },
          splitError,
          h(
            'button',
            { type: 'button', className: 'am-chip-x', title: tr('common.close'), 'aria-label': tr('common.close'), onClick: () => setSplitError('') },
            glyph('close'),
          ),
        )
      : null,
    h(NoticeRows, { notices, onDismiss: (id) => s.dismissNotice(pair, id) }),
    hasMessages
      ? h(TranscriptView, {
          messages: activeSwarm && progress ? withBoardResults(s.messagesByPair.get(pair) || [], activeSwarm) : (s.messagesByPair.get(pair) || []),
          storePair: pair,
          storeSwarm: activeSwarm && progress ? activeSwarm : null,
          adapterId: active,
          pair,
          streamScope: `chat:${pair}`,
          lastTurnMs: progress ? undefined : pairStats?.lastMs,
          busy: composerBusy || relatedApprovals.length > 0,
          waitingApproval: relatedApprovals.length > 0,
          phase:
            relatedApprovals.length > 0
              ? relatedApprovals.length > 1
                ? tr('swarm.awaitingApprovalCount', { count: relatedApprovals.length })
                : tr('chat.awaitingYourApproval')
              : swarmBusy
                ? tr('chat.submittingSwarm')
                : progress?.running
                  ? progress.label
                  : busy && !liveBoundSessionId ? tr('chat.connectingSession') : undefined,
          idleLabel: progress?.running ? undefined : progress?.label,
          onRewind: (m) => void handleRewindMessage(m),
        })
      : h(
          'div',
          { className: 'am-empty-state' },
          h('span', { className: 'am-empty-face' }, h(AgentFace, { adapterId: active, size: 64 })),
          h('div', { className: 'am-empty-title' }, tr('chat.chatWith', { agent: displayAdapterName(active, adapter?.title) })),
          h(
            'div',
            { className: 'am-empty-hint' },
            tr('chat.heroHint'),
          ),
        ),
    diffOpen && diffText ? h('pre', { className: 'am-diff-box' }, diffText) : null,
    relatedApprovals.length > 0 ? h(ApprovalQueueRows, { approvals: relatedApprovals }) : null,
    pendingQuestion
      ? h(PendingQuestionCard, { key: pendingQuestion.key || sessionId, question: pendingQuestion })
      : null,
    bgProcs.processes.length > 0
      ? h(BackgroundProcessesStrip, {
          groups: [{
            memberName: activeSwarm ? 'coordinator' : undefined,
            role: activeSwarm ? 'coordinator' : undefined,
            adapterId: active,
            processes: bgProcs.processes,
          }],
          showHibernateHint: Boolean(activeSwarm),
          refreshing: bgProcs.refreshing,
          onRefresh: bgProcs.refresh,
        })
      : null,
    h(MeshComposer, {
      sessionId,
      adapterId: active,
      adapterTitle: adapter?.title,
      pair,
      busy: busy || swarmBusy || (!activeSwarm && sessionRunning),
      canStop: composerBusy,
      sending: swarmBusy,
      stopping: cancelling,
      cwd,
      promptCaps,
      commands,
      queue,
      swarmMode,
      activeSwarm,
      swarmDraft,
      handoff: pendingHandoff,
      reuseLiveSwarmContext: Boolean(liveBoundSessionId && hasMessages && !activeSwarm),
      supportsNativeSteering,
      supportsFork,
      hasRewindableCursor,
      hasBoundSession: Boolean(liveBoundSessionId),
      hasWorktree: Boolean(liveView?.worktree && liveBoundSessionId),
      seedDraft,
      onOpenSwarmDock: () => openSwarmDock('graph'),
      onExitSwarm: exitSwarmMode,
      onDismissHandoff: () => s.clearPendingHandoff(sessionId),
      onSwarmSend: (text, segments) => void handleSwarmSend(text, segments),
      controls: composerControls,
      trailingControls: composerTrailing,
      meter: h(UsageMeter, {
        usage: s.usageByPair.get(pair),
        totals: s.tokenTotalsByPair.get(pair),
        stats: s.statsByPair.get(pair),
      }),
      onSend: (text, content, attachments) =>
        void sendToExternalAgent({
          sessionKey: sessionId,
          adapterId: active,
          prompt: text,
          content,
          attachments,
          cwd,
        }),
      onInterject: (text, content, attachments) =>
        void interjectMessage({
          sessionKey: sessionId,
          adapterId: active,
          prompt: text,
          content,
          attachments,
          cwd,
        }),
      onFork: () => void forkConversation({ sessionKey: sessionId, adapterId: active, cwd }),
      onRewindLatest: () => {
        const current = s.messagesByPair.get(pair) || [];
        for (let i = current.length - 1; i >= 0; i -= 1) {
          if (current[i].role === 'user' && current[i].cursorId) {
            void handleRewindMessage(current[i]);
            break;
          }
        }
      },
      onNewSession: openNewConversation,
      onShowDiff: () => {
        if (!liveBoundSessionId) return;
        void loadSessionDiff(liveBoundSessionId)
          .then((text) => {
            s.diffByPair.set(pair, text);
            s.clearErrors(tr('swarm.stepReadDiff'));
            setDiffOpen(true);
            s.notify();
          })
          .catch((error) => s.reportError(tr('swarm.stepReadDiff'), error));
      },
      onQueue: (item) => s.enqueue(pair, item),
      onDequeue: (id) => s.dequeue(pair, id),
      onSteer: (id) =>
        void steerQueuedItem({ sessionKey: sessionId, adapterId: active, cwd, itemId: id }),
      onCancel: () => void cancelTurn(),
    }),
    hasMessages && !props.inPane ? h(ConversationWidthHandles) : null,
  );
}


export function RightPaneTabTitle() {
  const swarmCount = useMeshStore((s) => s.swarms.length);
  return h(
    'span',
    { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
    h(AgentMeshNavIcon, { size: 15 }),
    h('span', null, swarmCount > 0 ? tr('chat.swarmBoardCount', { count: swarmCount }) : tr('swarm.boardTitle')),
  );
}


interface RightPaneConversationProps {
  ctx?: AmHostContext;
  sessionId?: string | null;
}


export function RightPaneConversation(props: RightPaneConversationProps) {
  // Leave an absent pane scope empty: the workbench follows the host's current conversation.
  const sessionId = props.sessionId || null;
  return h(
    'div',
    { className: 'am-dock am-root' },
    h(ToastStack),
    h(RightPaneSwarm, { sessionId }),
  );
}


interface ComposerAgentSwitchProps {
  sessionId?: string;
  useSession?: <T>(selector: (snapshot: { blank?: boolean; [key: string]: unknown }) => T) => T;
  inputActions?: {
    insertQuote?: (
      text: string,
      summary?: { label?: string; title?: string; detail?: string; body?: string },
    ) => boolean;
    setDraft?: (text: string) => void;
  };
}


/** Native composer tool row: the only agent switcher while DSH owns the conversation. */
export function ComposerAgentSwitch(props: ComposerAgentSwitchProps) {
  const sessionId = props.sessionId;
  const rootRef = React.useRef<HTMLElement | null>(null);
  const [adapters, currentTarget, wsMode, pendingHandoff, external] = useMeshStore<
    [AdapterDetailView[], string, AmWorkspaceMode, import('../contracts.js').HandoffBundle | null, boolean]
  >(
    (s) => [
      s.adapters,
      sessionId ? s.targetFor(sessionId) : 'dsh',
      sessionId ? s.getWorkspaceMode(sessionId) : 'inherit',
      sessionId ? s.pendingHandoffBySession.get(sessionId) || null : null,
      sessionId ? s.isExternal(sessionId) : false,
    ],
  );
  const sessionBlank = props.useSession ? props.useSession((snapshot) => snapshot.blank) : undefined;
  const sessionRunning = props.useSession ? Boolean(props.useSession((snapshot) => snapshot.running)) : false;
  const hostBlank = sessionId
    ? getSessionsService()?.list?.getSnapshot?.()?.byId?.[sessionId]?.blank
    : undefined;
  const blank =
    typeof sessionBlank === 'boolean'
      ? sessionBlank
      : typeof hostBlank === 'boolean'
        ? hostBlank
        : true;
  const [compact, setCompact] = React.useState(false);
  (React.useLayoutEffect ?? React.useEffect)(() => {
    // Measure the card, not the buttons whose width changes when labels disappear.
    const card = composerBox(rootRef.current);
    if (!card) return;
    const sync = () => setCompact(card.getBoundingClientRect().width <= 760);
    sync();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(sync);
    observer.observe(card);
    return () => observer.disconnect();
  }, [sessionId]);
  React.useEffect(() => {
    // A handoff staged for an Agent Mesh takeover belongs to that Agent's first prompt, not here.
    if (!sessionId || !pendingHandoff || !props.inputActions || external) return;
    const stagedDraft = store.composerDrafts.get(sessionId) || '';
    if (typeof props.inputActions.insertQuote === 'function') {
      if (stagedDraft.trim() && typeof props.inputActions.setDraft === 'function') {
        props.inputActions.setDraft(stagedDraft);
        store.composerDrafts.delete(sessionId);
      }
      const inserted = props.inputActions.insertQuote(
        pendingHandoff.promptBlock,
        handoffQuoteSummary(pendingHandoff),
      );
      if (inserted) {
        store.clearPendingHandoff(sessionId);
      }
      return;
    }
    if (typeof props.inputActions.setDraft === 'function') {
      const next = stagedDraft.trim()
        ? `${pendingHandoff.promptBlock}\n\n${stagedDraft}`
        : pendingHandoff.promptBlock;
      props.inputActions.setDraft(next);
      store.composerDrafts.delete(sessionId);
      store.clearPendingHandoff(sessionId);
    }
  }, [sessionId, pendingHandoff, props.inputActions, external]);
  if (!sessionId) return null;

  const pickAgent = (adapterId: string, origin?: HTMLElement | null) => {
    if (adapterId === 'dsh') {
      void store.setTarget(sessionId, 'dsh');
      return;
    }
    // The host hides the resident composer as this one mounts: read its text while it is visible.
    const draft = readComposerDraft(origin || rootRef.current);
    if (draft.trim()) store.composerDrafts.set(sessionId, draft);
    const bar = readComposerBar(origin || rootRef.current);
    if (bar) store.heroAnchors.set(sessionId, bar);
    if (blank && store.messageCount(sessionId) === 0) {
      void store.setTarget(sessionId, adapterId);
      return;
    }
    void takeOverNativeInPlace({ sessionId, toAdapterId: adapterId, draft });
  };

  const startQuickSwarm = async () => {
    const ready = adapters.filter((a) => a.found && a.enabled);
    const preferred =
      ready.find((a) => a.id === currentTarget) ||
      ready.find((a) => a.id === 'dsh') ||
      ready[0];
    if (!preferred) {
      store.showError(tr('chat.srcEnterSwarm'), tr('chat.noAgentCheckSettings'), { level: 'warning' });
      return;
    }
    const draft = readComposerDraft(rootRef.current);
    if (blank && store.messageCount(sessionId) === 0) {
      if (draft.trim()) store.composerDrafts.set(sessionId, draft);
      store.setSwarmDraft(sessionId, { active: true });
      await store.setTarget(sessionId, preferred.id, { takeover: true });
      return;
    }
    await takeOverNativeInPlace({ sessionId, toAdapterId: preferred.id, draft, activateSwarm: true });
  };

  return h(
    'span',
    { className: 'am-inline-tools', ref: rootRef, 'data-compact': compact },
    h(AgentSwitch, {
      current: currentTarget,
      sessionId,
      onPick: pickAgent,
      openDirection: 'up',
    }),
    h(NativeHandoffChip, { sessionId, running: sessionRunning }),
    h(
      'button',
      {
        type: 'button',
        className: 'am-tool-btn',
        title: tr('chat.enterSwarmTitle'),
        'aria-label': tr('swarm.purposeSwarmLabel'),
        onClick: () => void startQuickSwarm(),
      },
      h(SwarmIcon, {}),
      compact ? null : tr('chat.swarmButton'),
    ),
    h(WorktreeToggle, {
      mode: wsMode,
      onChange: (mode: string | AmDomEvent) => {
        if (mode === 'inherit' || mode === 'worktree') store.setWorkspaceMode(sessionId, mode);
      },
    }),
  );
}
