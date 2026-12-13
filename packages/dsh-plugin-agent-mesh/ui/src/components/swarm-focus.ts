/**
 * The left main conversation while a swarm worker holds focus: that member's own session feed,
 * its focus banner and a focused composer.
 *
 * The composer routes every message through the swarm board (`/send`) with the focused member as
 * the default mention (#15). Explicit `@member` / `@all` mentions win; a killed or paused target
 * blocks the send with a way back to the coordinator. It never spawns a member or reuses the
 * coordinator's @Agent slot preferences, so a focused worker cannot be addressed by accident.
 */
import type { SwarmMemberRecord } from '../contracts.js';
import { h, React } from '../runtime.js';
import { useMeshStore } from '../store.js';
import { AgentFace, BranchIcon, displayAdapterName } from '../marks.js';
import { describeError, loadSessionDiff } from '../api.js';
import { EFFORT_LABELS } from '../theme.js';
import { localizeOption } from '../config.js';
import { depthLabel } from '../swarm-shared.js';
import { planFocusedSend } from '../swarm-focus-routing.js';
import { shorten, StatusPill } from './common.js';
import { PlanBlock, TranscriptView } from './transcript.js';

export interface SwarmMemberFocusViewProps {
  member: SwarmMemberRecord;
  /** Full roster, so explicit @member / @all mentions can be resolved before sending. */
  members?: SwarmMemberRecord[];
  /** Id of the running swarm this member belongs to; required to send. */
  swarmId?: string;
  onBack: () => void;
}

function describeMemberScope(member: SwarmMemberRecord, cwd: string): string {
  return [
    displayAdapterName(member.adapterId),
    member.model ? `模型 ${member.model}` : null,
    member.reasoningEffort
      ? `推理 ${localizeOption(EFFORT_LABELS, member.reasoningEffort, member.reasoningEffort)}`
      : null,
    member.branch
      ? `工作树 ${shorten(member.branch, 28)}`
      : member.workspaceMode === 'inherit'
        ? '工作区 当前目录'
        : '工作区 独立工作树',
    cwd ? shorten(cwd, 48) : null,
    member.permission === 'read_only' ? '只读' : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** One focused worker: banner, live transcript, plan and the focused board composer. */
export function SwarmMemberFocusView(props: SwarmMemberFocusViewProps) {
  const s = useMeshStore();
  const member = props.member;
  const memberSessionId = member.sessionId || '';
  const [diffText, setDiffText] = React.useState('');
  const [diffPending, setDiffPending] = React.useState(false);
  const [draft, setDraft] = React.useState('');
  const [feedback, setFeedback] = React.useState('');
  const [sendPending, setSendPending] = React.useState(false);

  const feed = memberSessionId ? s.sessionFeedBySessionId.get(memberSessionId) || [] : [];
  const activity = memberSessionId ? s.activityBySession.get(memberSessionId) || null : null;
  const plan = activity?.plan || [];
  const liveView = memberSessionId
    ? s.sessions.find((entry) => entry.session?.id === memberSessionId) || null
    : null;
  const cwd = liveView?.session?.cwd || member.worktreePath || s.settings?.defaultCwd || '';
  const historyRequested = memberSessionId ? s.hydratedFeedSessions.has(memberSessionId) : false;
  const canDiff = Boolean(memberSessionId && (member.branch || member.worktreePath));

  React.useEffect(() => {
    if (memberSessionId) void s.loadSessionHistory(memberSessionId);
  }, [memberSessionId]);

  // A draft written for one worker must never be sent to a different worker after a focus switch.
  React.useEffect(() => {
    setDraft('');
    setFeedback('');
  }, [member.name]);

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
  const routePlan = planFocusedSend(draft, props.members || [], member);
  const canSend = Boolean(draft.trim()) && !sendPending && routePlan.gate !== 'blocked';

  const submit = async (): Promise<void> => {
    const text = draft.trim();
    if (!text || sendPending) return;
    if (routePlan.gate === 'blocked') {
      setFeedback(routePlan.hint);
      return;
    }
    const swarmId = props.swarmId || '';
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
  const body =
    feed.length > 0
      ? h(TranscriptView, {
          messages: feed,
          adapterId: member.adapterId,
          pair: `focus:${memberSessionId || member.name}`,
          ...(memberSessionId ? { streamScope: `feed:${memberSessionId}` } : {}),
          className: 'am-mesh-body',
        })
      : h('div', { className: 'am-empty-card' }, emptyText);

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
            member.branch ? h(BranchIcon, { size: 13 }) : null,
          ),
          h('div', { className: 'am-focus-meta' }, describeMemberScope(member, cwd)),
        ),
      ),
      h(
        'div',
        { className: 'am-ctrl-group', style: { flexWrap: 'nowrap' } },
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
    plan.length > 0 ? h(PlanBlock, { entries: plan }) : null,
    diffText ? h('pre', { className: 'am-diff-box' }, diffText) : null,
    body,
    h(
      'div',
      { className: 'am-focus-composer', 'data-role': 'member-focus-composer' },
      h(
        'div',
        { className: 'am-focus-note', 'data-role': 'member-focus-routing-note' },
        `焦点在 @${member.name}：发送将经留言板定向路由到该成员。槽位偏好仅在协调者焦点生效；这里不会创建新成员，也不会直接派发。`,
      ),
      h(
        'div',
        {
          className: 'am-focus-feedback',
          'data-role': 'member-focus-feedback',
          'data-gate': routePlan.gate,
        },
        feedback || routePlan.hint,
      ),
      h(
        'div',
        { className: 'am-bar' },
        h('input', {
          className: 'am-focus-input',
          'data-role': 'member-focus-input',
          value: draft,
          disabled: sendPending,
          placeholder: `向 @${member.name} 发送消息（Enter 发送）`,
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
  );
}
