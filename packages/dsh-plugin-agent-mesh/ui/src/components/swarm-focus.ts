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
import { AgentFace, BranchIcon, displayAdapterName } from '../marks.js';
import {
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
import { ErrorRow, shorten, StatusPill, UsageMeter } from './common.js';
import { memberPill } from './runtime-phase.js';
import { ModelConfigSwitch, PermissionSwitch } from './switches.js';
import { ApprovalQueueRows, PlanBlock, TranscriptView } from './transcript.js';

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
    modelLabel ? `模型 ${modelLabel}` : null,
    effortId
      ? `推理 ${localizeOption(EFFORT_LABELS, effortId, effortId)}`
      : null,
    member.branch
      ? `工作树 ${shorten(member.branch, 28)}`
      : member.workspaceMode === 'inherit'
        ? '工作区 当前目录'
        : '工作区 独立工作树',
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
  const memberSessionId = member.sessionId || '';
  const [diffText, setDiffText] = React.useState('');
  const [diffPending, setDiffPending] = React.useState(false);
  const [draft, setDraft] = React.useState('');
  const [feedback, setFeedback] = React.useState('');
  const [sendPending, setSendPending] = React.useState(false);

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
    s.swarms.find((entry) => entry.swarm.id === swarmId)?.swarm.permissionCeiling;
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
      if (s.sseState !== 'open') await s.refreshSwarms();
    } catch (error) {
      s.reportError(error, '切换模型失败');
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
      if (s.sseState !== 'open') await s.refreshSwarms();
    } catch (error) {
      s.reportError(error, '切换思考强度失败');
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
      if (s.sseState !== 'open') await s.refreshSwarms();
    } catch (error) {
      s.reportError(error, '切换运行模式失败');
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
      if (s.sseState !== 'open') await s.refreshSwarms();
    } catch (error) {
      s.reportError(error, '切换权限策略失败');
    }
  };

  const openDiff = async () => {
    if (!memberSessionId || diffPending) return;
    setDiffPending(true);
    try {
      setDiffText(await loadSessionDiff(memberSessionId));
    } catch (error) {
      s.reportError(error, '读取成员 Diff 失败');
    } finally {
      setDiffPending(false);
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
      setFeedback('未找到进行中的协同，无法发送。');
      return;
    }
    setSendPending(true);
    setFeedback('');
    try {
      await s.swarmAction(swarmId, '/send', { body: text, mentions: routePlan.mentions });
      setDraft('');
      setFeedback(routePlan.confirmation);
      if (s.sseState !== 'open') await s.refreshSwarms();
    } catch (error) {
      s.reportServerError(error, '发送协同消息失败');
      setFeedback(describeError(error, '发送协同消息失败'));
    } finally {
      setSendPending(false);
    }
  };

  const emptyText = !memberSessionId
    ? '该成员尚未建立活动会话，暂无会话轨迹。'
    : historyRequested
      ? `@${member.name} 的会话暂无已保存的输出；开始工作后会在这里实时展示工具调用与回复。`
      : `正在读取 @${member.name} 的会话轨迹…`;

  const body = history
    ? h(
        React.Fragment,
        null,
        h(
          'div',
          { className: 'am-history-banner', style: { padding: '6px 10px' } },
          `只读回看 v${history.version} · commit ${shortCommit(history.worktreeCommit)}`,
          history.reason ? ` · 原因：${history.reason}` : '',
          ` · ${history.createdAt}`,
        ),
        history.loading
          ? h('div', { className: 'am-focus-empty' }, h('div', { className: 'am-empty-card' }, '正在读取历史对话记录…'))
          : history.error
            ? h('div', { className: 'am-focus-empty' }, h('div', { className: 'am-empty-card' }, `无法读取历史记录：${history.error}`))
            : versionFeed.length > 0
              ? h(TranscriptView, {
                  messages: versionFeed,
                  adapterId: member.adapterId,
                  pair: `history:${history.sessionId}`,
                  className: 'am-mesh-body',
                })
              : h('div', { className: 'am-focus-empty' }, h('div', { className: 'am-empty-card' }, '该版本没有已保存的对话记录。')),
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
                    ? `等待你的授权（${memberApprovals.length} 项）`
                    : '等待你的授权',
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
        h('span', { className: 'am-focus-face' }, h(AgentFace, { adapterId: member.adapterId, size: 22 })),
        h(
          'div',
          { className: 'am-focus-text' },
          h(
            'div',
            { className: 'am-focus-title' },
            h('span', null, `@${member.name}`),
            h('span', { className: 'am-tag' }, depthLabel(member.depth)),
            h(StatusPill, { status: member.state }),
            memberPill(s, s.swarms.find((item) => item.swarm.id === swarmId), member),
            history ? h('span', { className: 'am-tag' }, `只读 v${history.version}`) : null,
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
                title: '切换会话版本：历史版本只读回看，不触发任何 ACP 调用',
                value: String(viewedVersion),
                onChange: (event) =>
                  s.selectMemberVersion(swarmId, member.name, Number(event.target.value)),
              },
              ...versions.map((entry) =>
                h(
                  'option',
                  { key: entry.version, value: String(entry.version) },
                  `v${entry.version}${entry.version === activeVersion ? ' · 当前' : ' · 只读'}`,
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
                title: '读取该成员工作树的 Diff（只读，不触发任何 Agent 调用）',
                onClick: () => void openDiff(),
              },
              diffPending ? '读取中…' : 'Diff',
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny primary',
            'data-role': 'member-focus-back',
            title: '回到协调者主会话',
            onClick: () => props.onBack(),
          },
          '返回协调者',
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
                    title: '消息经留言板定向送达该成员；输入 @其他成员 或 @all 可切换目标',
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
                      title: '回到协调者会话继续发送',
                      onClick: () => props.onBack(),
                    },
                    '返回协调者',
                  )
                : null,
            ),
            h('textarea', {
              className: 'am-textarea am-focus-input',
              'data-role': 'member-focus-input',
              rows: 2,
              value: draft,
              disabled: sendPending,
              placeholder: `向 @${member.name} 发送消息（Enter 发送，Shift+Enter 换行，可用 @其他成员 改路由）`,
              'aria-label': `向聚焦成员 @${member.name} 发送消息`,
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
                    ? '该成员当前无活动会话，无法调整模型'
                    : `调整 @${member.name} 的模型与推理设置`,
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
                  disabledReason: '受本次协同只读上限限制，无法放开写权限',
                  title: controlsDisabled
                    ? '该成员当前无活动会话，无法调整权限'
                    : `调整 @${member.name} 的工具执行权限`,
                  onChange: (nextPolicy: AcpPermissionPolicy | AmDomEvent) => {
                    if (typeof nextPolicy === 'string') void handlePermissionChange(nextPolicy);
                  },
                }),
              ),
              h(
                'div',
                { className: 'am-ctrl-group' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-send-circle',
                    'data-role': 'member-focus-send',
                    disabled: !canSend,
                    title: routePlan.gate === 'blocked' ? routePlan.hint : '发送（Enter）',
                    onClick: () => void submit(),
                  },
                  sendPending ? '…' : '↑',
                ),
              ),
            ),
          ),
          h(
            'div',
            { className: 'am-status-row' },
            h(UsageMeter, { usage: liveSession?.usage }),
            h(ErrorRow),
          ),
        )
      : null,
  );
}
