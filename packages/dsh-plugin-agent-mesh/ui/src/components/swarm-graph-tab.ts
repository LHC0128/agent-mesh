/** Graph tab: goal/charter overview, auto-layered topology, roster index and the in-place node cards. */
import { h } from '../runtime.js';
import { displayAdapterName } from '../marks.js';
import { shorten, StatusPill } from './common.js';
import { STATUS_LABELS } from '../theme.js';
import { autonomyLabel } from '../swarm-shared.js';
import { getSwarmTopology, TOPO_STATUS_META } from './topology.js';
import { directedEdges } from '../swarm-signals.js';
import { SwarmMemberCard } from './swarm-member-card.js';
import { SwarmColdResumeNotice, SwarmWorktreeHealthRows } from './swarm-recovered.js';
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
    proposals,
    coldResumeEnabled,
    onPause,
    onResume,
    onAddChild,
    onDiffMerge,
  } = props;
  // The pane always injects the direct actions; isolated renders (tests / read-only contexts)
  // degrade to non-interactive cards instead of crashing.
  const runAction = props.run ?? (async () => {});
  const versionOf = props.selectedVersionOf ?? (() => 1);
  const openBoard = props.onOpenBoard ?? (() => {});
  const openDiff = props.onOpenDiff ?? (() => {});
  const pickVersion = props.onSelectVersion ?? (() => {});
  const activeNodes = orderedMembers.filter((member) => member.state !== 'proposed');
  const proposedMembers = proposals.proposedMembers;
  const parkedMembers = proposals.parkedMembers;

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
    h(SwarmColdResumeNotice, { coldResume: detail.coldResume }),
    h(SwarmWorktreeHealthRows, { health: detail.worktreeHealth }),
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
        h(
          'span',
          {
            className: 'am-topo-chip',
            'data-role': 'autonomy-chip',
            'data-tone': proposals.autonomyMode === 'autonomous' ? 'ok' : 'warn',
            title: '自主度：决定 swarm_spawn 是直接开工，还是先落成待审提案',
          },
          `自主度：${autonomyLabel(proposals.autonomyMode)}`,
        ),
      ),
      proposedMembers.length + parkedMembers.length > 0
        ? h(
            'div',
            { className: 'am-proposal-panel', 'data-role': 'proposals' },
            h(
              'div',
              { className: 'am-proposal-head' },
              h(
                'span',
                { className: 'am-topo-label' },
                `待审提案 ${proposedMembers.length} · 已停驻 ${parkedMembers.length}`,
              ),
              h(
                'div',
                { className: 'am-ctrl-group' },
                proposedMembers.length > 0
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-btn tiny primary',
                        disabled: Boolean(proposals.pending),
                        onClick: () => proposals.approve(undefined, 'start'),
                      },
                      proposals.pending === '批准并启动' ? '启动中…' : '批准并启动',
                    )
                  : null,
                proposedMembers.length > 0
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-btn tiny',
                        disabled: Boolean(proposals.pending),
                        onClick: () => proposals.approve(undefined, 'waiting'),
                      },
                      '仅创建停驻',
                    )
                  : null,
                proposedMembers.length > 0
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-btn tiny danger',
                        disabled: Boolean(proposals.pending),
                        onClick: () => proposals.discard(undefined),
                      },
                      '驳回并反馈',
                    )
                  : null,
              ),
            ),
            proposedMembers.length > 0
              ? h('input', {
                  className: 'am-input',
                  'data-role': 'proposal-feedback',
                  value: proposals.feedback,
                  placeholder: '驳回修改意见（可选，将回投给发起者重新规划）',
                  onChange: (event) => proposals.setFeedback(event.target.value),
                })
              : null,
            ...proposedMembers.map((member) =>
              h(
                'div',
                {
                  key: member.name,
                  className: 'am-proposal-card',
                  'data-proposed': 'true',
                },
                h(
                  'div',
                  { className: 'am-row-title', style: { flexWrap: 'wrap' } },
                  `@${member.name}`,
                  h(StatusPill, { status: 'proposed' }),
                  h(
                    'span',
                    { className: 'am-dim' },
                    [
                      displayAdapterName(member.adapterId),
                      member.model,
                      member.joinGroup ? `汇合 ${member.joinGroup}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  ),
                ),
                h(
                  'div',
                  { className: 'am-proposal-brief' },
                  shorten(member.brief || member.scopeSummary || '（无任务说明）', 240),
                ),
                h(
                  'div',
                  { className: 'am-ctrl-group' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-btn tiny primary',
                      disabled: Boolean(proposals.pending),
                      onClick: () => proposals.approve([member.name], 'start'),
                    },
                    '批准启动',
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-btn tiny',
                      disabled: Boolean(proposals.pending),
                      onClick: () => proposals.approve([member.name], 'waiting'),
                    },
                    '停驻',
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-btn tiny danger',
                      disabled: Boolean(proposals.pending),
                      onClick: () => proposals.discard([member.name]),
                    },
                    '驳回',
                  ),
                ),
              ),
            ),
            ...parkedMembers.map((member) =>
              h(
                'div',
                { key: member.name, className: 'am-proposal-card', 'data-parked': 'true' },
                h(
                  'div',
                  { className: 'am-row-title' },
                  `@${member.name}`,
                  h(StatusPill, { status: 'waiting' }),
                  h('span', { className: 'am-dim' }, '已批准 · 停驻中（无会话）'),
                ),
                h(
                  'div',
                  { className: 'am-proposal-brief' },
                  shorten(member.brief || '', 240),
                ),
                h(
                  'div',
                  { className: 'am-ctrl-group' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-btn tiny primary',
                      disabled: Boolean(proposals.pending),
                      onClick: () => proposals.startParked(member.name),
                    },
                    '启动',
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-btn tiny danger',
                      disabled: Boolean(proposals.pending),
                      onClick: () => proposals.discard([member.name]),
                    },
                    '驳回',
                  ),
                ),
              ),
            ),
          )
        : null,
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
              const health = detail.worktreeHealth?.[member.name];
              const canContinue =
                coldResumeEnabled && member.state === 'waiting' && !member.sessionId;
              const scopeText =
                member.role === 'coordinator'
                  ? '统筹目标拆解、派发与结果合流'
                  : member.scopeSummary || '已分配任务（见留言板 brief）';
              return h(
                'div',
                {
                  key: member.name,
                  role: 'button',
                  className: 'am-topo-roster-item',
                  'data-selected': String(inspectedMember?.name === member.name),
                  'data-proposed': String(member.state === 'proposed'),
                  ...(health && health.state !== 'ok' ? { 'data-health': health.state } : {}),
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
                    health && health.state !== 'ok'
                      ? h(
                          'span',
                          { className: 'am-topo-chip', 'data-tone': 'danger' },
                          `工作树${health.state === 'missing' ? '缺失' : '无效'}`,
                        )
                      : null,
                  ),
                  h('span', { className: 'am-topo-roster-scope' }, scopeText),
                  canContinue
                    ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'am-btn tiny primary',
                          'data-action': 'resume-cold-member',
                          title:
                            health && health.state !== 'ok'
                              ? health.message || '工作树异常，继续会被拒绝并给出诊断'
                              : '为该成员创建新 ACP 会话并衔接留言板游标',
                          onClick: (event) => {
                            event.stopPropagation();
                            onResume?.(member.name);
                          },
                        },
                        '继续',
                      )
                    : null,
                ),
              );
            }),
          )
        : null,
      activeNodes.length > 0
        ? h(
            'div',
            { className: 'am-node-cards', 'data-role': 'active-nodes' },
            h('span', { className: 'am-topo-label' }, '活跃节点 · 就地直操作'),
            ...activeNodes.map((member) =>
              h(SwarmMemberCard, {
                key: member.name,
                s: props.s ?? null,
                swarmId: swarm.id,
                member,
                detail,
                compact: true,
                selected: inspectedMember?.name === member.name,
                pending: props.pending ?? '',
                selectedVersion: versionOf(member.name),
                run: runAction,
                onInspect: inspectMember,
                onOpenBoard: openBoard,
                onOpenDiff: openDiff,
                onSelectVersion: pickVersion,
                coldResumeEnabled: Boolean(coldResumeEnabled),
                ...(onPause ? { onPause } : {}),
                ...(onResume ? { onResume } : {}),
                ...(onAddChild ? { onAddChild } : {}),
                ...(onDiffMerge ? { onDiffMerge } : {}),
              }),
            ),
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
