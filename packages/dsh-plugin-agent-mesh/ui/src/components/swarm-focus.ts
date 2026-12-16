/**
 * The left main conversation while a swarm worker holds focus: that member's own session feed,
 * session version history switcher, focus header, and a DSH-native `.am-composer` input card.
 *
 * Every message routes through the swarm board (`/send`) with the focused member as the default
 * mention (#15). Explicit `@member` / `@all` mentions win; a killed or paused target blocks the
 * send with a way back to the coordinator.
 */
import type { AcpPermissionPolicy, SwarmMemberRecord } from '../contracts.js';
import { h, React } from '../runtime.js';
import { useMeshStore } from '../store.js';
import { AgentFace, BranchIcon, displayAdapterName, SendIcon, SendSpinnerIcon, StopIcon } from '../marks.js';
import {
  cancelSession,
  describeError,
  loadSessionDiff,
  setSessionConfigOption,
  setSessionMode,
  setSessionModel,
  setSessionPermissionPolicy,
} from '../api.js';
import { EFFORT_LABELS, PERMISSION_POLICY_OPTIONS } from '../theme.js';
import {
  acpPolicyFromSwarmPermission,
  asPermissionPolicy,
  extractCaps,
  formatModelLabel,
  localizeOption,
} from '../config.js';
import { depthLabel } from '../swarm-shared.js';
import { buildHistoryFeed, shortCommit } from '../swarm-history.js';
import { planFocusedSend } from '../swarm-focus-routing.js';
import type { AmDomEvent } from '../ui-types.js';
import { ToastStack, shorten, StatusPill, UsageMeter } from './common.js';
import { memberPill } from './runtime-phase.js';
import { memberScene } from '../portrait-state.js';
import { ModelConfigSwitch, PermissionSwitch } from './switches.js';
import { ApprovalQueueRows, PlanBlock, TranscriptView } from './transcript.js';
import { tr } from '../i18n/index.js';

export interface SwarmMemberFocusViewProps {
  member: SwarmMemberRecord;
  /** Full roster, so explicit @member / @all mentions can be resolved before sending. */
  members?: SwarmMemberRecord[];
  /** Id of the running swarm this member belongs to; required to send. */
  swarmId?: string;
  /** Swarm-wide permission cap; forbids widening worker writes above read_only. */
  permissionCeiling?: 'read_only' | 'workspace_full';
  onBack: () => void;
}

function describeMemberScope(
  member: SwarmMemberRecord,
  cwd: string,
  modelLabel: string,
  effortId: string,
  permissionPolicy: AcpPermissionPolicy,
): string {
  const permOption = PERMISSION_POLICY_OPTIONS.find((opt) => opt.id === permissionPolicy);
  return [
    displayAdapterName(member.adapterId),
    modelLabel ? tr('swarm.focusModel', { model: modelLabel }) : null,
    effortId
      ? tr('swarm.focusEffort', { effort: localizeOption(EFFORT_LABELS, effortId, effortId) })
      : null,
    member.branch
      ? tr('swarm.worktreeChip', { branch: shorten(member.branch, 28) })
      : member.workspaceMode === 'inherit'
        ? tr('swarm.focusWsInherit')
        : tr('swarm.focusWsIsolated'),
    cwd ? shorten(cwd, 48) : null,
    permissionPolicy !== 'auto_allow' ? permOption?.shortLabel || permissionPolicy : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** One focused worker: header with version switcher, live/archived transcript, and DSH-native composer. */
export function SwarmMemberFocusView(props: SwarmMemberFocusViewProps) {
  const s = useMeshStore();
  const member = props.member;
  const swarmId = props.swarmId || '';
  const detail = s.swarms.find((item) => item.swarm.id === swarmId);
  const memberSessionId = member.sessionId || '';
  const [diffText, setDiffText] = React.useState('');
  const [diffPending, setDiffPending] = React.useState(false);
  const [draft, setDraft] = React.useState('');
  const [feedback, setFeedback] = React.useState('');
  const [sendPending, setSendPending] = React.useState(false);
  const [cancelling, setCancelling] = React.useState(false);

  const versions = member.sessionHistory ?? [];
  const activeVersion = member.activeVersion ?? 1;
  const selectedVersion = swarmId ? s.selectedMemberVersion(swarmId, member.name) : activeVersion;
  const viewedVersion = versions.some((entry) => entry.version === selectedVersion)
    ? selectedVersion
    : activeVersion;
  const history = swarmId ? s.memberHistoryView(swarmId, member.name) : null;
  const versionFeed = history ? buildHistoryFeed(history.events, history.sessionId) : [];

  const feed = memberSessionId ? s.sessionFeedBySessionId.get(memberSessionId) || [] : [];
  const activity = memberSessionId ? s.activityBySession.get(memberSessionId) || null : null;
  const plan = activity?.plan || [];
  const liveView = memberSessionId
    ? s.sessions.find((entry) => entry.session?.id === memberSessionId) || null
    : null;
  const liveSession = liveView?.session && liveView.session.status !== 'closed' ? liveView.session : null;
  const liveSessionId = liveSession ? liveSession.id : '';
  const adapter = s.adapters.find((entry) => entry.id === member.adapterId);
  const caps = extractCaps(adapter, liveSession);
  const isProbing = s.probingIds.has(member.adapterId);
  const effectiveCeiling =
    props.permissionCeiling ||
    detail?.swarm.permissionCeiling;
  const controlsDisabled = !liveSessionId || member.state === 'killed';
  const disabledPolicies: AcpPermissionPolicy[] | undefined =
    effectiveCeiling === 'read_only' ? ['auto_allow', 'ask_user'] : undefined;
  const currentModelId = caps.models?.currentId || member.model || adapter?.defaultModelId || '';
  const currentEffortId =
    caps.efforts?.currentId || member.reasoningEffort || adapter?.defaultReasoningEffort || '';
  const currentModeId = caps.modes?.currentId || adapter?.defaultModeId || '';
  const currentPermissionPolicy =
    asPermissionPolicy(liveSession?.metadata?.permissionPolicy) ||
    acpPolicyFromSwarmPermission(member.permission);
  const memberApprovals = memberSessionId
    ? s.pendingApprovals.filter((entry) => entry.sessionId === memberSessionId)
    : [];
  const cwd = liveView?.session?.cwd || member.worktreePath || s.settings?.defaultCwd || '';
  const historyRequested = memberSessionId ? s.hydratedFeedSessions.has(memberSessionId) : false;
  const canDiff = Boolean(!history && memberSessionId && (member.branch || member.worktreePath));

  React.useEffect(() => {
    s.ensureProbed(member.adapterId);
  }, [member.adapterId]);

  React.useEffect(() => {
    if (memberSessionId) void s.loadSessionHistory(memberSessionId);
  }, [memberSessionId]);

  // A draft written for one worker must never be sent to a different worker after a focus switch.
  React.useEffect(() => {
    setDraft('');
    setFeedback('');
  }, [member.name]);

  const handleModelChange = async (nextModel: string): Promise<void> => {
    if (!liveSessionId) return;
    try {
      const res = await setSessionModel(liveSessionId, nextModel);
      if (res?.session) {
        s.mergeSessionView(res.session);
        s.notify();
      }
      s.clearErrors(tr('swarm.stepSwitchModel'));
      if (s.sseState !== 'open') await s.refreshSwarms();
    } catch (error) {
      s.reportError(tr('swarm.stepSwitchModel'), error, { retry: () => handleModelChange(nextModel) });
    }
  };

  const handleEffortChange = async (nextEffort: string): Promise<void> => {
    if (!liveSessionId || !caps.efforts?.configId) return;
    try {
      const res = await setSessionConfigOption(liveSessionId, caps.efforts.configId, nextEffort);
      if (res?.session) {
        s.mergeSessionView(res.session);
        s.notify();
      }
      s.clearErrors(tr('swarm.stepSwitchEffort'));
      if (s.sseState !== 'open') await s.refreshSwarms();
    } catch (error) {
      s.reportError(tr('swarm.stepSwitchEffort'), error, { retry: () => handleEffortChange(nextEffort) });
    }
  };

  const handleModeChange = async (nextMode: string): Promise<void> => {
    if (!liveSessionId) return;
    try {
      const res = await setSessionMode(liveSessionId, nextMode);
      if (res?.session) {
        s.mergeSessionView(res.session);
        s.notify();
      }
      s.clearErrors(tr('swarm.stepSwitchMode'));
      if (s.sseState !== 'open') await s.refreshSwarms();
    } catch (error) {
      s.reportError(tr('swarm.stepSwitchMode'), error, { retry: () => handleModeChange(nextMode) });
    }
  };

  const handlePermissionChange = async (nextPolicy: AcpPermissionPolicy): Promise<void> => {
    if (!liveSessionId) return;
    try {
      const res = await setSessionPermissionPolicy(liveSessionId, nextPolicy);
      if (res?.session) {
        s.mergeSessionView(res.session);
        s.notify();
      }
      s.clearErrors(tr('swarm.stepSwitchPolicy'));
      if (s.sseState !== 'open') await s.refreshSwarms();
    } catch (error) {
      s.reportError(tr('swarm.stepSwitchPolicy'), error, { retry: () => handlePermissionChange(nextPolicy) });
    }
  };

  const openDiff = async () => {
    if (!memberSessionId || diffPending) return;
    setDiffPending(true);
    try {
      setDiffText(await loadSessionDiff(memberSessionId));
      s.clearErrors(tr('swarm.stepReadMemberDiff'));
    } catch (error) {
      s.reportError(tr('swarm.stepReadMemberDiff'), error, { retry: openDiff });
    } finally {
      setDiffPending(false);
    }
  };

  const memberRunning =
    member.state === 'working' ||
    member.state === 'spawning' ||
    liveSession?.status === 'running';

  const cancelMemberTurn = async (): Promise<void> => {
    if (cancelling || !liveSessionId) return;
    setCancelling(true);
    try {
      await cancelSession(liveSessionId);
    } catch (error) {
      s.reportError(tr('swarm.stepInterruptMember'), error, { fallback: tr('swarm.interruptFailed') });
    } finally {
      setCancelling(false);
    }
  };

  // Re-planned on every keystroke: an explicit @member can make an otherwise parked target usable.
  const effectiveMembers = props.members && props.members.length > 0 ? props.members : [member];
  const routePlan = planFocusedSend(draft, effectiveMembers, member);
  const canSend = Boolean(draft.trim()) && !sendPending && routePlan.gate !== 'blocked';

  const submit = async (): Promise<void> => {
    const text = draft.trim();
    if (!text || sendPending) return;
    if (routePlan.gate === 'blocked') {
      setFeedback(routePlan.hint);
      return;
    }
    if (!swarmId) {
      setFeedback(tr('swarm.noSwarmToSend'));
      return;
    }
    setSendPending(true);
    setFeedback('');
    try {
      await s.swarmAction(swarmId, '/send', { body: text, mentions: routePlan.mentions });
      setDraft('');
      setFeedback(routePlan.confirmation);
      s.clearErrors(tr('swarm.stepSendSwarmMessage'));
      if (s.sseState !== 'open') await s.refreshSwarms();
    } catch (error) {
      s.reportServerError(tr('swarm.stepSendSwarmMessage'), error);
      setFeedback(describeError(error, tr('swarm.sendSwarmMessageFailed')));
    } finally {
      setSendPending(false);
    }
  };

  const emptyText = !memberSessionId
    ? tr('swarm.noMemberSessionTrace')
    : historyRequested
      ? tr('swarm.memberNoSavedOutput', { member: member.name })
      : tr('swarm.loadingMemberTrace', { member: member.name });

  const body = history
    ? h(
        React.Fragment,
        null,
        h(
          'div',
          { className: 'am-history-banner', style: { padding: '6px 10px' } },
          tr('swarm.readOnlyReplay', { version: history.version, commit: shortCommit(history.worktreeCommit) }),
          history.reason ? tr('swarm.replayReason', { reason: history.reason }) : '',
          ` · ${history.createdAt}`,
        ),
        history.loading
          ? h('div', { className: 'am-focus-empty' }, h('div', { className: 'am-empty-card' }, tr('swarm.loadingHistory')))
          : history.error
            ? h('div', { className: 'am-focus-empty' }, h('div', { className: 'am-empty-card' }, tr('swarm.historyLoadFailed', { error: history.error })))
            : versionFeed.length > 0
              ? h(TranscriptView, {
                  messages: versionFeed,
                  adapterId: member.adapterId,
                  pair: `history:${history.sessionId}`,
                  className: 'am-mesh-body',
                })
              : h('div', { className: 'am-focus-empty' }, h('div', { className: 'am-empty-card' }, tr('swarm.versionNoTranscript'))),
      )
    : feed.length > 0
      ? h(TranscriptView, {
          messages: feed,
          adapterId: member.adapterId,
          pair: `focus:${memberSessionId || member.name}`,
          ...(memberSessionId ? { streamScope: `feed:${memberSessionId}` } : {}),
          busy:
            member.state === 'working' ||
            member.state === 'queued' ||
            member.state === 'spawning' ||
            memberApprovals.length > 0,
          waitingApproval: memberApprovals.length > 0,
          ...(memberApprovals.length > 0
            ? {
                phase:
                  memberApprovals.length > 1
                    ? tr('swarm.awaitingApprovalCount', { count: memberApprovals.length })
                    : tr('chat.awaitingYourApproval'),
              }
            : {}),
          className: 'am-mesh-body',
        })
      : h('div', { className: 'am-focus-empty' }, h('div', { className: 'am-empty-card' }, emptyText));

  const routeTargetLabel =
    routePlan.mentions.length > 0
      ? routePlan.mentions.map((name) => `@${name}`).join(' ')
      : `@${member.name}`;
  const statusHint = feedback || routePlan.hint;
  const modelLabel = formatModelLabel(currentModelId || member.model, caps);

  return h(
    'div',
    { className: 'am-mesh am-root am-mesh-focus', 'data-focus-member': member.name },
    h(
      'div',
      {
        className: 'am-focus-bar',
        'data-role': 'member-focus-bar',
        'data-member': member.name,
        'data-adapter': member.adapterId,
        'data-state': member.state,
      },
      h(
        'div',
        { className: 'am-focus-main' },
        h('span', { className: 'am-focus-face' }, h(AgentFace, { adapterId: member.adapterId, scene: memberScene(s, detail, member), size: 22 })),
        h(
          'div',
          { className: 'am-focus-text' },
          h(
            'div',
            { className: 'am-focus-title' },
            h('span', null, `@${member.name}`),
            h('span', { className: 'am-tag' }, depthLabel(member.depth)),
            h(StatusPill, { status: member.state }),
            memberPill(s, detail, member),
            history ? h('span', { className: 'am-tag' }, tr('swarm.readOnlyVersion', { version: history.version })) : null,
            member.branch ? h(BranchIcon, { size: 13 }) : null,
          ),
          h(
            'div',
            { className: 'am-focus-meta' },
            describeMemberScope(
              member,
              cwd,
              modelLabel,
              currentEffortId || member.reasoningEffort || '',
              currentPermissionPolicy,
            ),
          ),
        ),
      ),
      h(
        'div',
        { className: 'am-ctrl-group', style: { flexWrap: 'nowrap' } },
        versions.length > 0 && swarmId
          ? h(
              'select',
              {
                className: 'am-select am-version-select',
                style: { maxWidth: '132px', height: '24px' },
                title: tr('swarm.versionSwitchTitle'),
                value: String(viewedVersion),
                onChange: (event) =>
                  s.selectMemberVersion(swarmId, member.name, Number(event.target.value)),
              },
              ...versions.map((entry) =>
                h(
                  'option',
                  { key: entry.version, value: String(entry.version) },
                  `v${entry.version}${entry.version === activeVersion ? tr('swarm.versionCurrentSuffix') : tr('swarm.versionReadOnlySuffix')}`,
                ),
              ),
            )
          : null,
        canDiff
          ? h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                'data-role': 'member-focus-diff',
                disabled: diffPending,
                title: tr('swarm.memberDiffReadTitle'),
                onClick: () => void openDiff(),
              },
              diffPending ? tr('swarm.loadingEllipsis') : 'Diff',
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny primary',
            'data-role': 'member-focus-back',
            title: tr('swarm.backToCoordinatorTitle'),
            onClick: () => props.onBack(),
          },
          tr('swarm.backToCoordinator'),
        ),
      ),
    ),
    !history && plan.length > 0 ? h(PlanBlock, { entries: plan }) : null,
    !history && diffText ? h('pre', { className: 'am-diff-box' }, diffText) : null,
    body,
    !history && memberApprovals.length > 0
      ? h(ApprovalQueueRows, { approvals: memberApprovals })
      : null,
    !history
      ? h(
          React.Fragment,
          null,
          h(
            'div',
            {
              className: 'am-composer am-focus-composer',
              'data-role': 'member-focus-composer',
            },
            h(
              'div',
              { className: 'am-focus-composer-bar' },
              h(
                'div',
                { className: 'am-focus-composer-route' },
                h(
                  'span',
                  {
                    className: 'am-focus-route-pill',
                    'data-role': 'member-focus-route',
                    'data-gate': routePlan.gate,
                    title: tr('swarm.focusRouteTitle'),
                  },
                  h(AgentFace, { adapterId: member.adapterId, size: 14 }),
                  h('span', null, `→ ${routeTargetLabel}`),
                ),
                h(
                  'span',
                  {
                    className: 'am-focus-feedback',
                    'data-role': 'member-focus-feedback',
                    'data-gate': routePlan.gate,
                  },
                  statusHint,
                ),
              ),
              routePlan.gate === 'blocked'
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-btn tiny primary',
                      'data-role': 'member-focus-return',
                      title: tr('swarm.backToCoordinatorSendTitle'),
                      onClick: () => props.onBack(),
                    },
                    tr('swarm.backToCoordinator'),
                  )
                : null,
            ),
            h('textarea', {
              className: 'am-textarea am-focus-input',
              'data-role': 'member-focus-input',
              rows: 2,
              value: draft,
              disabled: sendPending,
              placeholder: tr('swarm.focusPlaceholder', { member: member.name }),
              'aria-label': tr('swarm.focusInputAria', { member: member.name }),
              onChange: (event) => {
                setDraft(event.target.value);
                setFeedback('');
              },
              onKeyDown: (event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing) {
                  event.preventDefault();
                  void submit();
                }
              },
            }),
            h(
              'div',
              { className: 'am-bar' },
              h(
                'div',
                { className: 'am-ctrl-group am-focus-bar-left' },
                h(ModelConfigSwitch, {
                  caps,
                  isProbing,
                  disabled: controlsDisabled,
                  title: controlsDisabled
                    ? tr('swarm.noSessionNoModel')
                    : tr('swarm.adjustMemberModel', { member: member.name }),
                  currentModelId,
                  currentEffortId,
                  currentModeId,
                  onModelChange: (nextModel) => void handleModelChange(nextModel),
                  onEffortChange: (nextEffort) => void handleEffortChange(nextEffort),
                  onModeChange: (nextMode) => void handleModeChange(nextMode),
                }),
                h(PermissionSwitch, {
                  value: currentPermissionPolicy,
                  disabled: controlsDisabled,
                  disabledPolicies,
                  disabledReason: tr('swarm.readOnlyCeiling'),
                  title: controlsDisabled
                    ? tr('swarm.noSessionNoPolicy')
                    : tr('swarm.adjustMemberPolicy', { member: member.name }),
                  onChange: (nextPolicy: AcpPermissionPolicy | AmDomEvent) => {
                    if (typeof nextPolicy === 'string') void handlePermissionChange(nextPolicy);
                  },
                }),
              ),
              h(
                'div',
                { className: 'am-ctrl-group' },
                memberRunning && liveSessionId && !sendPending
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-send-circle',
                        'data-role': 'member-focus-stop',
                        'data-action': 'stop',
                        ...(cancelling ? { 'data-sending': 'true', 'aria-busy': 'true' } : {}),
                        'aria-label': cancelling ? tr('chat.interrupting') : tr('chat.stop'),
                        title: cancelling ? tr('chat.interrupting') : tr('swarm.stopMemberTurn', { member: member.name }),
                        disabled: cancelling,
                        onClick: () => void cancelMemberTurn(),
                      },
                      cancelling ? h(SendSpinnerIcon) : h(StopIcon),
                    )
                  : null,
                !memberRunning || !liveSessionId || sendPending || Boolean(draft.trim())
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-send-circle',
                        'data-role': 'member-focus-send',
                        'data-action': sendPending ? 'sending' : 'send',
                        ...(sendPending ? { 'data-sending': 'true', 'aria-busy': 'true' } : {}),
                        'aria-label': sendPending ? tr('chat.sending') : tr('common.send'),
                        disabled: !canSend,
                        title: routePlan.gate === 'blocked' ? routePlan.hint : tr('swarm.sendEnter'),
                        onClick: () => void submit(),
                      },
                      sendPending ? h(SendSpinnerIcon) : h(SendIcon),
                    )
                  : null,
              ),
            ),
          ),
          h(
            'div',
            { className: 'am-status-row' },
            h(UsageMeter, { usage: liveSession?.usage }),
            h(ToastStack),
          ),
        )
      : null,
  );
}
