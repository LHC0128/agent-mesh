/**
 * The left main conversation while a swarm worker holds focus: that member's own session feed,
 * its focus banner and a read-only composer stand-in.
 *
 * The panel intentionally does not route a message here: sending while a worker is focused belongs
 * to the follow-up routing ticket (#15). Until then the input is disabled with an explicit note,
 * so a message can never silently fall back to the coordinator.
 */
import type { SwarmMemberRecord } from '../contracts.js';
import { h, React } from '../runtime.js';
import { useMeshStore } from '../store.js';
import { AgentFace, BranchIcon, displayAdapterName } from '../marks.js';
import { loadSessionDiff } from '../api.js';
import { EFFORT_LABELS } from '../theme.js';
import { localizeOption } from '../config.js';
import { depthLabel } from '../swarm-shared.js';
import { shorten, StatusPill } from './common.js';
import { PlanBlock, TranscriptView } from './transcript.js';

export interface SwarmMemberFocusViewProps {
  member: SwarmMemberRecord;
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

/** One focused worker: banner, live transcript, plan and the disabled composer placeholder. */
export function SwarmMemberFocusView(props: SwarmMemberFocusViewProps) {
  const s = useMeshStore();
  const member = props.member;
  const memberSessionId = member.sessionId || '';
  const [diffText, setDiffText] = React.useState('');
  const [diffPending, setDiffPending] = React.useState(false);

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
        { className: 'am-focus-note' },
        `当前聚焦 @${member.name}：只读查看该成员的会话轨迹。发言路由将由后续票接入，请先「返回协调者」再发送消息。`,
      ),
      h(
        'div',
        { className: 'am-bar' },
        h('input', {
          className: 'am-focus-input',
          value: '',
          disabled: true,
          placeholder: `@${member.name} 的发言路由尚未接入`,
          'aria-label': '发言路由尚未接入，发送已禁用',
        }),
        h('button', { type: 'button', className: 'am-send-circle', disabled: true, title: '请先返回协调者' }, '↑'),
      ),
    ),
  );
}
