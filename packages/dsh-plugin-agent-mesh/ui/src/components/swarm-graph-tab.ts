/** Graph tab: goal/charter overview, topology map and the roster with per-member scope. */
import { h } from '../runtime.js';
import { displayAdapterName } from '../marks.js';
import { shorten } from './common.js';
import { STATUS_LABELS } from '../theme.js';
import { getSwarmTopology, TOPO_STATUS_META } from './topology.js';
import { directedEdges } from '../swarm-signals.js';
import type { SwarmGraphTabProps } from '../swarm-pane-types.js';

export function SwarmGraphTab(props: SwarmGraphTabProps) {
  const {
    swarm,
    detail,
    orderedMembers,
    inspectedMember,
    goalExpanded,
    setGoalExpanded,
    diffState,
    setDiffState,
    inspectMember,
  } = props;

  const goalText = String(swarm.goal || '').trim();
  const charterText = String(swarm.charter || '').trim();
  const goalLong = goalText.length > 160 || goalText.split('\n').length > 3;
  const joinGroups = detail.joinGroups || [];
  const pausedEdges = (detail.edges || []).filter((e) => e.paused).length;
  const workingCount = orderedMembers.filter((m) => m.state === 'working').length;
  const waitingCount = orderedMembers.filter((m) => m.state === 'waiting').length;
  const activeCount = orderedMembers.filter((m) => m.state !== 'killed').length;
  const boardCount = (detail.board || []).length;
  const headSeq = swarm.boardHeadSeq || boardCount;
  return h(
    'div',
    { className: 'am-dock-body' },
    h(
      'div',
      { className: 'am-topo-overview' },
      goalText
        ? h(
            'div',
            { className: 'am-topo-section' },
            h(
              'div',
              { className: 'am-topo-section-head' },
              h('span', { className: 'am-topo-label' }, '协同目标 · Goal'),
              goalLong
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-btn tiny',
                      onClick: () => setGoalExpanded((v) => !v),
                    },
                    goalExpanded ? '收起' : '展开',
                  )
                : null,
            ),
            h(
              'div',
              {
                className: 'am-topo-goal-text',
                'data-clamped': String(goalLong && !goalExpanded),
                title: goalText,
              },
              goalText,
            ),
          )
        : null,
      charterText
        ? h(
            'div',
            { className: 'am-topo-section' },
            h('span', { className: 'am-topo-label' }, '共享契约 · Charter'),
            h('div', { className: 'am-topo-charter-text' }, charterText),
          )
        : null,
      h(
        'div',
        { className: 'am-topo-chips' },
        h(
          'span',
          {
            className: 'am-topo-chip',
            'data-tone': workingCount > 0 ? 'warn' : 'ok',
          },
          workingCount > 0
            ? `工作中 ${workingCount} · 待命 ${waitingCount}`
            : `活跃成员 ${activeCount}/${orderedMembers.length}`,
        ),
        h('span', { className: 'am-topo-chip' }, `留言 #${headSeq}`),
        ...joinGroups.map((group) =>
          h(
            'span',
            {
              key: group.id,
              className: 'am-topo-chip',
              'data-tone': 'warn',
              title: `Fork-Join 汇合中：等待 ${(group.pendingMembers || []).join(', ') || '无'}`,
            },
            `汇合 ${shorten(group.id, 16)} · 剩 ${(group.pendingMembers || []).length}`,
          ),
        ),
        pausedEdges > 0
          ? h(
              'span',
              { className: 'am-topo-chip', 'data-tone': 'danger' },
              `熔断边 ${pausedEdges}`,
            )
          : null,
        swarm.attentionReason
          ? h(
              'span',
              { className: 'am-topo-chip', 'data-tone': 'danger' },
              `需关注：${swarm.attentionReason}`,
            )
          : null,
      ),
    ),
    h(
      'div',
      { className: 'am-swarm-card', style: { padding: '14px 10px' } },
      h(getSwarmTopology(), {
        id: `dock-${swarm.id}`,
        members: detail.members || [],
        edges: directedEdges(detail),
        selectedName: inspectedMember?.name || '',
        onSelectMember: (name) => inspectMember(name, 'activity'),
      }),
      h(
        'div',
        { className: 'am-notice', style: { textAlign: 'center' } },
        '点击头像节点或下方分工条目可查看该成员实时过程',
      ),
      orderedMembers.length > 0
        ? h(
            'div',
            { className: 'am-topo-roster' },
            h('span', { className: 'am-topo-label' }, '成员分工与状态'),
            ...orderedMembers.map((member) => {
              const st = TOPO_STATUS_META[member.state] || {
                label: STATUS_LABELS[member.state] || String(member.state || ''),
                color: '#9ca3af',
              };
              const turns = Number(member.sessionTurnCount) || 0;
              const scopeText =
                member.role === 'coordinator'
                  ? '统筹目标拆解、派发与结果合流'
                  : member.scopeSummary || '已分配任务（见留言板 brief）';
              return h(
                'button',
                {
                  key: member.name,
                  type: 'button',
                  className: 'am-topo-roster-item',
                  'data-selected': String(inspectedMember?.name === member.name),
                  title: scopeText,
                  onClick: () => inspectMember(member.name, 'activity'),
                },
                h('span', {
                  className: 'am-topo-roster-dot',
                  style: { background: st.color },
                }),
                h(
                  'span',
                  { className: 'am-topo-roster-main' },
                  h(
                    'span',
                    { className: 'am-topo-roster-top' },
                    h('span', { className: 'am-topo-roster-name' }, `@${member.name}`),
                    h(
                      'span',
                      { className: 'am-topo-roster-meta' },
                      `${st.label} · ${displayAdapterName(member.adapterId)}${
                        member.model ? ` · ${member.model}` : ''
                      }${member.permission === 'read_only' ? ' · 只读' : ''}`,
                    ),
                    turns > 0
                      ? h(
                          'span',
                          {
                            className: 'am-topo-chip',
                            'data-tone': turns >= 8 ? 'warn' : undefined,
                          },
                          turns >= 8 ? `${turns} 轮·建议轮换` : `${turns} 轮`,
                        )
                      : null,
                    member.branch
                      ? h(
                          'span',
                          { className: 'am-topo-roster-meta' },
                          member.branch,
                        )
                      : null,
                  ),
                  h('span', { className: 'am-topo-roster-scope' }, scopeText),
                ),
              );
            }),
          )
        : null,
    ),
    diffState.text
      ? h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
          h(
            'div',
            { className: 'am-head-row' },
            h('span', { className: 'am-notice' }, `@${diffState.member} 工作树 Diff`),
            h(
              'button',
              { type: 'button', className: 'am-btn tiny', onClick: () => setDiffState({ member: '', text: '' }) },
              '收起',
            ),
          ),
          h('pre', { className: 'am-diff-box' }, diffState.text),
        )
      : null,
  );
}
