/**
 * the mesh conversation pane, worktree actions, tab title and composer switch.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmMergeResult, AmSwarmStartInput } from '../ui-models.js';
import { h, React } from '../runtime.js';
import { store, useMeshStore } from '../store.js';
import type { AmDomEvent, AmHostContext, AmMessageInput, AmNode, AmWorkspaceMode } from '../ui-types.js';
import { cancelAsk, cancelSession, closeAcpSession, describeMerge, loadSessionDiff, mergeSession, setSessionConfigOption, setSessionMode, setSessionModel, setSessionPermissionPolicy } from '../api.js';
import { asPermissionPolicy, extractCaps, localizeOption } from '../config.js';
import { closeAcpSessionSafe, openRightPane, persistBinding, resolveSessionCwd, sendToExternalAgent, startConversation, steerQueuedItem } from '../actions.js';
import { appCtx } from '../host.js';
import { readComposerBar, readComposerDraft } from '../composer-draft.js';
import type { AmMessageSegment } from '../ui-composer-types.js';
import { parseMentionedMembers, resolveSwarmSlots } from './editor.js';
import { skillComposerCommands, useSkillCatalog } from '../skill-catalog-state.js';
import { AgentFace, AgentMeshNavIcon, BranchIcon, displayAdapterName } from '../marks.js';
import { EFFORT_LABELS } from '../theme.js';
import { SWARM_COORDINATOR } from './board.js';
import { AgentSwitch, ModelConfigSwitch, PermissionSwitch, WorktreeToggle } from './switches.js';
import { ErrorRow, NoticeRows, shorten, StatusPill, UsageMeter } from './common.js';
import { ApprovalQueueRows, PlanBlock, TranscriptView } from './transcript.js';
import { MeshComposer } from './composer.js';
import { RightPaneSwarm } from './swarm.js';
import { SwarmMemberFocusView } from './swarm-focus.js';
import type { AcpPermissionPolicy, AdapterDetailView } from '../contracts.js';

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


/** The single Diff / Merge / Close control set, shared by the takeover header and the board. */
export function WorktreeActions(props: WorktreeActionsProps) {
  const [strategy, setStrategy] = React.useState('merge');
  const [commitMessage, setCommitMessage] = React.useState('');
  const [pending, setPending] = React.useState('');

  const run = async (label: string, action: () => Promise<void>) => {
    if (pending) return;
    setPending(label);
    try {
      await action();
    } catch (error) {
      store.reportError(error, `${label}失败`);
    } finally {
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
            void run('读取 Diff', async () => props.onDiff(await loadSessionDiff(props.sessionId))),
        },
        'Diff',
      ),
      h(
        'select',
        {
          className: 'am-ghost-select',
          value: strategy,
          title: '合并策略',
          onChange: (event) => setStrategy(event.target.value),
        },
        ...MERGE_STRATEGIES.map((item) =>
          h('option', { key: item.id, value: item.id }, item.label),
        ),
      ),
      h('input', {
        className: 'am-ghost-input',
        value: commitMessage,
        placeholder: '提交信息（可选）',
        title: '合并提交信息',
        onChange: (event) => setCommitMessage(event.target.value),
      }),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          disabled: Boolean(pending),
          onClick: () =>
            void run('合并预检', () =>
              mergeSession(props.sessionId, {
                dryRun: true,
                strategy,
                commitMessage: commitMessage.trim() || undefined,
              }).then((result) => props.onMerge?.(result, true)),
            ),
        },
        '预检',
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny primary',
          disabled: Boolean(pending),
          onClick: () =>
            void run('合并', () =>
              mergeSession(props.sessionId, {
                dryRun: false,
                strategy,
                commitMessage: commitMessage.trim() || undefined,
              }).then((result) => props.onMerge?.(result, false)),
            ),
        },
        '合并',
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
            void run('关闭会话', async () => {
              await closeAcpSession(props.sessionId, { worktree: props.worktree });
              props.onClosed?.();
            }),
        },
        '关闭',
      ),
    );
  }
  return h('div', { className: 'am-ctrl-group' }, ...actions);
}


interface MeshConversationProps {
  sessionId: string;
  matched?: { sessionId?: string } | null;
  inPane?: boolean;
}


export function MeshConversation(props: MeshConversationProps) {
  const s = useMeshStore();
  const sessionId = props.matched?.sessionId || props.sessionId;
  const active = s.targetFor(sessionId);      const [diffOpen, setDiffOpen] = React.useState(false);
  const [splitError, setSplitError] = React.useState('');
  const [cancelling, setCancelling] = React.useState(false);

  const pair = `${sessionId}:${active}`;
  const adapter = s.adapters.find((a) => a.id === active);
  const boundSessionId = s.boundSessionByPair.get(pair);
  const liveView = boundSessionId
    ? s.sessions.find((v) => v.session?.id === boundSessionId)
    : null;
  const liveBoundSessionId =
    boundSessionId && liveView && liveView.session?.status !== 'closed' ? boundSessionId : '';
  const activeSwarm = s.findSwarmForSession(sessionId);
  // The left pane shows the focused member's own session while a swarm worker holds focus.
  const focusedMember = activeSwarm ? s.focusedSwarmMember(sessionId) : null;
  const focusedWorker = focusedMember && focusedMember.role !== 'coordinator' ? focusedMember : null;
  const swarmDraft = s.getSwarmDraft(sessionId);
  const swarmMode = Boolean(activeSwarm || swarmDraft.active);
  const [swarmBusy, setSwarmBusy] = React.useState(false);
  const caps = extractCaps(adapter, liveView?.session);
  const isProbing = s.probingIds.has(active);
  const wsMode = s.getWorkspaceMode(sessionId);
  const busy = s.busyPairs.has(pair);
  const diffText = s.diffByPair.get(pair);
  const messages = s.messagesByPair.get(pair) || [];
  const cwd = liveView?.session?.cwd || resolveSessionCwd(appCtx, sessionId);
  const promptCaps = liveView?.session?.agentCapabilities?.promptCapabilities ?? null;
  // Catalog first (it exists before any session), live-session commands as the fallback.
  const catalog = useSkillCatalog(active, cwd || s.settings?.defaultCwd || '');
  const commands = skillComposerCommands(catalog, boundSessionId ? s.commandsBySession.get(boundSessionId) || [] : []);
  const queue = s.queueByPair.get(pair) || [];
  const plan = s.planByPair.get(pair) || [];
  const notices = s.noticesByPair.get(pair) || [];
  // Host-measured duration of the last finished turn, used when this pane was closed for its end.
  const pairStats = s.statsByPair.get(pair);

  React.useEffect(() => {
    s.ensureProbed(active);
  }, [active]);

  // Opening a conversation that has nothing in memory restores its saved transcript from disk.
  React.useEffect(() => {
    s.ensureTranscript(pair);
  }, [pair]);

  React.useEffect(() => {
    if (!liveBoundSessionId && wsMode === 'inherit' && cwd) {
      s.prewarmAgent(active, cwd);
    }
  }, [active, liveBoundSessionId, wsMode, cwd]);

  // Restoring a persisted focus (pane remount or DSH session switch) also pulls its history once.
  React.useEffect(() => {
    if (focusedWorker?.sessionId) void s.loadSessionHistory(focusedWorker.sessionId);
  }, [focusedWorker?.sessionId]);

  const currentModelId =
    s.selectedModelByPair.get(pair) || adapter?.defaultModelId || caps.models?.currentId || '';
  const currentEffortId =
    s.selectedEffortByPair.get(pair) ||
    adapter?.defaultReasoningEffort ||
    caps.efforts?.currentId ||
    '';
  const currentModeId =
    s.selectedModeByPair.get(pair) || adapter?.defaultModeId || caps.modes?.currentId || '';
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
    } catch (error) {
      s.reportError(error, '切换模型失败');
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
    } catch (error) {
      s.reportError(error, '切换思考强度失败');
    }
    if (s.sseState !== 'open') await s.refreshState();
  };

  const handleModeChange = async (nextMode: string) => {
    s.selectedModeByPair.set(pair, nextMode);
    s.notify();
    if (!liveBoundSessionId) return;
    try {
      const res = await setSessionMode(liveBoundSessionId, nextMode);
      if (res?.session) {
        s.mergeSessionView(res.session);
        s.notify();
      }
    } catch (error) {
      s.reportError(error, '切换运行模式失败');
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
      } catch (error) {
        s.reportError(error, '切换权限策略失败');
      }
    }
    await persistBinding(sessionId, active, { permissionPolicy: nextPolicy });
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
      if (!liveBoundSessionId) {
        s.setError('没有正在运行的回合可中断（可能刚结束）。');
        return;
      }
      await cancelSession(liveBoundSessionId);
    } catch (error) {
      s.reportError(error, '中断失败');
    } finally {
      setCancelling(false);
    }
  };

  const closeConversation = async () => {
    if (liveBoundSessionId) {
      try {
        await closeAcpSessionSafe(liveBoundSessionId, { worktree: Boolean(liveView?.worktree) });
      } catch (error) {
        s.reportError(error, '关闭会话失败');
      }
    }
    await s.setTarget(sessionId, 'dsh');
  };

  const relatedApprovals = s.pendingApprovals.filter(
    (a) => (liveBoundSessionId && a.sessionId === liveBoundSessionId) || a.adapterId === active,
  );

  /** A conversation with nothing in it keeps the composer alone in the resident composer's spot. */
  const blankComposer =
    messages.length === 0 && !liveBoundSessionId && !activeSwarm && !props.inPane;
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
  }, [blankComposer, sessionId, messages.length]);

  // Every hook above already ran, so swapping the whole takeover body for a member view is safe.
  if (focusedWorker) {
    return h(SwarmMemberFocusView, {
      member: focusedWorker,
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
    void startConversation({
      adapterId,
      baseSessionId: sessionId,
      workspaceMode: wsMode,
      draft: s.composerDrafts.get(sessionId) || '',
    });
  };

  const exitSwarmMode = () => {
    if (active === 'dsh' && !liveBoundSessionId && s.messageCount(sessionId) === 0) {
      void s.setTarget(sessionId, 'dsh');
    }
  };

  const openSwarmDock = (tab = 'graph', memberName: string | null = null) => {
    const targetSwarmId = activeSwarm?.swarm?.id || s.swarms[0]?.swarm?.id || null;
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
    const explicitModelId = s.selectedModelByPair.get(pair) || adapter?.defaultModelId || '';
    const explicitEffortId =
      s.selectedEffortByPair.get(pair) || adapter?.defaultReasoningEffort || '';
    const explicitModeId = s.selectedModeByPair.get(pair) || adapter?.defaultModeId || '';
    try {
      if (!activeSwarm) {
        const readyAdapterIds = s.adapters
          .filter((a) => a.found && a.enabled)
          .map((a) => a.id);
        const payload: AmSwarmStartInput = {
          goal: cleanText,
          permissionCeiling: swarmDraft.permissionCeiling || 'workspace_full',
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
        s.appendMessage(pair, userMessagePayload);
        const detail = await s.startSwarm(payload);
        if (detail?.coordinatorSessionId) {
          s.boundSessionByPair.set(pair, detail.coordinatorSessionId);
          await persistBinding(sessionId, active, {
            acpSessionId: detail.coordinatorSessionId,
            title: cleanText.slice(0, 28) || displayAdapterName(active),
            cwd: detail.swarm?.projectId || cwd || '',
            workspaceMode: wsMode,
            modelId: currentModelId,
            reasoningEffort: currentEffortId,
            modeId: currentModeId,
            permissionPolicy: currentPermissionPolicy,
          });
        }
        s.appendMessage(pair, {
          role: 'tool',
          text: `已启动 Swarm 协同（${(detail.members || []).length} 成员），可在右侧看板实时查看协作图、留言板与子 Agent 过程。`,
          status: 'completed',
        });
        s.setSwarmDraft(sessionId, { active: false, slots: [] });
        openRightPane({
          mode: 'swarm',
          dshSessionId: sessionId,
          swarmId: detail.swarm.id,
          tab: 'graph',
        });
        if (s.sseState !== 'open') await s.refreshState();
        return;
      }

      const mentionedMembers = parseMentionedMembers(cleanText, activeSwarm.members || []);
      s.appendMessage(pair, userMessagePayload);

      if (slotsPayload.length === 1 && mentionedMembers.length === 0) {
        const single = slotsPayload[0];
        const spawned = await s.spawnSwarmMember(activeSwarm.swarm.id, {
          adapterId: single.adapterId,
          brief: cleanText,
          ...(single.name ? { name: single.name } : {}),
          ...(single.model ? { model: single.model } : {}),
          ...(single.reasoningEffort ? { reasoningEffort: single.reasoningEffort } : {}),
          ...(single.permission ? { permission: single.permission } : {}),
          ...(single.workspaceMode ? { workspaceMode: single.workspaceMode } : {}),
        });
        s.appendMessage(pair, {
          role: 'tool',
          text: `已向 @${spawned?.name || displayAdapterName(single.adapterId)}（${displayAdapterName(single.adapterId)}${single.model ? ` · ${single.model}` : ''}${single.reasoningEffort ? ` · ${localizeOption(EFFORT_LABELS, single.reasoningEffort, single.reasoningEffort)}` : ''}）直接派发任务`,
          status: 'completed',
        });
        s.setSwarmDraft(sessionId, { slots: [] });
        openSwarmDock('activity', spawned?.name || null);
        return;
      }

      await s.swarmAction(activeSwarm.swarm.id, '/send', {
        body: cleanText,
        mentions: mentionedMembers.length > 0 ? mentionedMembers : [SWARM_COORDINATOR],
        ...(slotsPayload.length > 0 ? { slots: slotsPayload } : {}),
      });
      s.appendMessage(pair, {
        role: 'tool',
        text: `已发送协同指令至 ${
          mentionedMembers.length > 0
            ? mentionedMembers.map((m) => `@${m}`).join('、')
            : '@coordinator'
        }`,
        status: 'completed',
      });
      s.setSwarmDraft(sessionId, { slots: [] });
      if (s.sseState !== 'open') await s.refreshSwarms();
    } catch (error) {
      s.reportServerError(error, activeSwarm ? '发送协同指令失败' : '启动 Swarm 失败');
    } finally {
      setSwarmBusy(false);
    }
  };

  const composerControls = h(
    React.Fragment,
    null,
    h(AgentSwitch, {
      current: active,
      onPick: pickAgent,
      onEnd: () => void closeConversation(),
    }),
    h(
      'button',
      {
        type: 'button',
        className: 'am-tool-btn',
        'data-on': String(swarmMode),
        title: activeSwarm
          ? '当前会话正在进行 Swarm 协同，点击打开右侧协同看板'
          : '开启 / 关闭 Swarm 多 Agent 协同模式',
        onClick: () => {
          if (activeSwarm) {
            openSwarmDock('graph');
            return;
          }
          const nextActive = !swarmDraft.active;
          s.setSwarmDraft(sessionId, { active: nextActive });
          if (!nextActive) exitSwarmMode();
        },
      },
      activeSwarm ? '⚡ 协同中' : '⚡ 协同',
    ),
    h(ModelConfigSwitch, {
      caps,
      isProbing,
      currentModelId,
      currentEffortId,
      currentModeId,
      onModelChange: (nextModel) => void handleModelChange(nextModel),
      onEffortChange: (nextEffort) => void handleEffortChange(nextEffort),
      onModeChange: (nextMode) => void handleModeChange(nextMode),
    }),
    h(PermissionSwitch, {
      value: currentPermissionPolicy,
      onChange: (nextPolicy: AcpPermissionPolicy | AmDomEvent) => {
        if (typeof nextPolicy === 'string') void handlePermissionChange(nextPolicy);
      },
    }),
    !liveBoundSessionId
      ? h(WorktreeToggle, {
          mode: wsMode,
          onChange: (mode: string | AmDomEvent) => {
            if (mode === 'inherit' || mode === 'worktree') s.setWorkspaceMode(sessionId, mode);
          },
        })
      : null,
  );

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
            h(StatusPill, { status: activeSwarm.swarm.status }),
            h('strong', null, shorten(activeSwarm.swarm.title || activeSwarm.swarm.goal || 'Swarm 协同', 36)),
            h(
              'span',
              { className: 'am-dim' },
              `${(activeSwarm.members || []).length} 成员${
                (activeSwarm.members || []).some((m) => m.depth >= 2)
                  ? `（含 ${(activeSwarm.members || []).filter((m) => m.depth >= 2).length} 子 Agent）`
                  : ''
              } · 预算 ${activeSwarm.budget?.used ?? 0}/${activeSwarm.budget?.limit ?? 0}`,
            ),
          ),
          h(
            'div',
            { className: 'am-ctrl-group' },
            h(
              'button',
              { type: 'button', className: 'am-btn tiny', onClick: () => openSwarmDock('graph') },
              '协作图',
            ),
            h(
              'button',
              { type: 'button', className: 'am-btn tiny', onClick: () => openSwarmDock('board') },
              `看板 (${(activeSwarm.board || []).length})`,
            ),
            h(
              'button',
              { type: 'button', className: 'am-btn tiny', onClick: () => openSwarmDock('activity') },
              '子 Agent 过程',
            ),
          ),
        )
      : null,
    plan.length > 0 ? h(PlanBlock, { entries: plan }) : null,
    splitError ? h('div', { className: 'am-error-inline' }, splitError) : null,
    h(NoticeRows, { notices, onDismiss: (id) => s.dismissNotice(pair, id) }),
    messages.length > 0
      ? h(TranscriptView, {
          messages,
          adapterId: active,
          pair,
          streamScope: `chat:${pair}`,
          lastTurnMs: pairStats?.lastMs,
          busy: busy || swarmBusy,
        })
      : h(
          'div',
          { className: 'am-empty-state' },
          h('span', { className: 'am-empty-face' }, h(AgentFace, { adapterId: active, size: 40 })),
          h('div', { className: 'am-empty-title' }, `与 ${displayAdapterName(active, adapter?.title)} 对话`),
          h(
            'div',
            { className: 'am-empty-hint' },
            '上下文独立保存，可随时切换 Agent，或用 ⚡ 协同 让多个 Agent 并行处理同一目标。',
          ),
        ),
    diffOpen && diffText ? h('pre', { className: 'am-diff-box' }, diffText) : null,
    relatedApprovals.length > 0 ? h(ApprovalQueueRows, { approvals: relatedApprovals }) : null,
    h(MeshComposer, {
      sessionId,
      adapterId: active,
      adapterTitle: adapter?.title,
      pair,
      busy: busy || swarmBusy,
      stopping: cancelling,
      cwd,
      promptCaps,
      commands,
      queue,
      swarmMode,
      activeSwarm,
      swarmDraft,
      onOpenSwarmDock: () => openSwarmDock('graph'),
      onExitSwarm: exitSwarmMode,
      onSwarmSend: (text, segments) => void handleSwarmSend(text, segments),
      controls: composerControls,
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
      onQueue: (item) => s.enqueue(pair, item),
      onDequeue: (id) => s.dequeue(pair, id),
      onSteer: (id) =>
        void steerQueuedItem({ sessionKey: sessionId, adapterId: active, cwd, itemId: id }),
      onCancel: () => void cancelTurn(),
    }),
  );
}


export function RightPaneTabTitle() {
  const swarmCount = useMeshStore((s) => s.swarms.length);
  return h(
    'span',
    { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
    h(AgentMeshNavIcon, { size: 15 }),
    h('span', null, swarmCount > 0 ? `协同看板 (${swarmCount})` : '协同看板'),
  );
}


interface RightPaneConversationProps {
  ctx?: AmHostContext;
  sessionId?: string | null;
}


export function RightPaneConversation(props: RightPaneConversationProps) {
  const sessionId = props.sessionId || store.splitSessionId;
  return h(
    'div',
    { className: 'am-dock am-root' },
    h(ErrorRow),
    h(RightPaneSwarm, { sessionId }),
  );
}


interface ComposerAgentSwitchProps {
  sessionId?: string;
  useSession?: <T>(selector: (snapshot: { blank?: boolean; [key: string]: unknown }) => T) => T;
}


/** Native composer tool row: the only agent switcher while DSH owns the conversation. */
export function ComposerAgentSwitch(props: ComposerAgentSwitchProps) {
  const sessionId = props.sessionId;
  const rootRef = React.useRef<HTMLElement | null>(null);
  const [adapters, currentTarget, wsMode] = useMeshStore<[AdapterDetailView[], string, AmWorkspaceMode]>(
    (s) => [
      s.adapters,
      sessionId ? s.targetFor(sessionId) : 'dsh',
      sessionId ? s.getWorkspaceMode(sessionId) : 'inherit',
    ],
  );
  const blank = props.useSession ? props.useSession((snapshot) => snapshot.blank) : true;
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
    void startConversation({
      adapterId,
      baseSessionId: sessionId,
      workspaceMode: wsMode,
      draft,
    });
  };

  const startQuickSwarm = async () => {
    const ready = adapters.filter((a) => a.found && a.enabled);
    const preferred =
      ready.find((a) => a.id === currentTarget) ||
      ready.find((a) => a.id === 'dsh') ||
      ready[0];
    if (!preferred) {
      store.setError('未检测到可用的 Agent CLI，请先在设置中检查「智能体」配置。');
      return;
    }
    if (blank && store.messageCount(sessionId) === 0) {
      const draft = readComposerDraft(rootRef.current);
      if (draft.trim()) store.composerDrafts.set(sessionId, draft);
      store.setSwarmDraft(sessionId, { active: true });
      await store.setTarget(sessionId, preferred.id, { takeover: true });
      return;
    }
    const createdId = await startConversation({
      adapterId: preferred.id,
      baseSessionId: sessionId,
      workspaceMode: 'inherit',
    });
    if (createdId) {
      store.setSwarmDraft(createdId, { active: true });
    }
  };

  return h(
    'span',
    { className: 'am-inline-tools', ref: rootRef },
    h(AgentSwitch, {
      current: currentTarget,
      onPick: pickAgent,
      openDirection: 'up',
    }),
    h(
      'button',
      {
        type: 'button',
        className: 'am-tool-btn',
        title: '一键进入 Swarm 多 Agent 协同模式，可 @ 不同 Agent 并指定模型与推理强度',
        onClick: () => void startQuickSwarm(),
      },
      '⚡ 协同',
    ),
    h(WorktreeToggle, {
      mode: wsMode,
      onChange: (mode: string | AmDomEvent) => {
        if (mode === 'inherit' || mode === 'worktree') store.setWorkspaceMode(sessionId, mode);
      },
    }),
  );
}
