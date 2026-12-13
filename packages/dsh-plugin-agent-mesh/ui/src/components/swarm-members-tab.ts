/** Members tab: the roster cards plus the form that dispatches a new member. */
import { h } from '../runtime.js';
import { displayAdapterName } from '../marks.js';
import { EFFORT_LABELS } from '../theme.js';
import { localizeOption, renderSelectOptions } from '../config.js';
import { SwarmMemberCard } from './swarm-member-card.js';
import { StatusPill } from './common.js';
import { depthLabel } from '../swarm-shared.js';
import type { SwarmMembersTabProps } from '../swarm-pane-types.js';

export function SwarmMembersTab(props: SwarmMembersTabProps) {
  const {
    s,
    swarm,
    detail,
    orderedMembers,
    inspectedMember,
    coldResumeEnabled,
    pending,
    selectVersion,
    run,
    inspectMember,
    openMemberBoard,
    openMemberDiff,
    addOpen,
    setAddOpen,
    setNewAdapterId,
    newName,
    setNewName,
    newModel,
    setNewModel,
    newEffort,
    setNewEffort,
    newPerm,
    setNewPerm,
    newWs,
    setNewWs,
    newBrief,
    setNewBrief,
    readyAdapters,
    effectiveAddAdapterId,
    addCaps,
    spawnNewMember,
    diffState,
    setDiffState,
    proposals,
    onPause,
    onResume,
    onAddChild,
    onDiffMerge,
    newParent,
    setNewParent,
  } = props;
  // "+ 子节点" is only reachable for a member below the depth ceiling; the spawn form lists the
  // same set so an operator can pick the parent by hand.
  const parentCandidates = orderedMembers.filter(
    (member) =>
      Number(member.depth) < 2 && member.state !== 'proposed' && member.state !== 'killed',
  );
  const effectiveParent = newParent || 'coordinator';
  const proposedMembers = proposals.proposedMembers;
  const parkedMembers = proposals.parkedMembers;
  const proposalNames = new Set(
    [...proposedMembers, ...parkedMembers].map((member) => member.name),
  );

  return h(
    'div',
    { className: 'am-dock-body' },
    h(
      'div',
      { className: 'am-head-row' },
      h('span', { className: 'am-notice' }, `共 ${orderedMembers.length} 个成员（含分发的子 Agent）`),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny primary',
          onClick: () => setAddOpen((v) => !v),
        },
        addOpen ? '收起表单' : '＋ 派发新成员',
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
                      disabled: Boolean(pending),
                      onClick: () => proposals.approve(undefined, 'start'),
                    },
                    '批准并启动',
                  )
                : null,
              proposedMembers.length > 0
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-btn tiny',
                      disabled: Boolean(pending),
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
                      disabled: Boolean(pending),
                      onClick: () => proposals.discard(undefined),
                    },
                    '驳回并反馈',
                  )
                : null,
            ),
          ),
          ...proposedMembers.map((member) =>
            h(
              'div',
              { key: member.name, className: 'am-proposal-card', 'data-proposed': 'true' },
              h(
                'div',
                { className: 'am-row-title', style: { flexWrap: 'wrap' } },
                `@${member.name}`,
                h(StatusPill, { status: 'proposed' }),
                h('span', { className: 'am-dim' }, displayAdapterName(member.adapterId)),
              ),
              h(
                'div',
                { className: 'am-proposal-brief' },
                member.brief || member.scopeSummary || '（无任务说明）',
              ),
              h(
                'div',
                { className: 'am-ctrl-group' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny primary',
                    disabled: Boolean(pending),
                    onClick: () => proposals.approve([member.name], 'start'),
                  },
                  '批准启动',
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny',
                    disabled: Boolean(pending),
                    onClick: () => proposals.approve([member.name], 'waiting'),
                  },
                  '停驻',
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny danger',
                    disabled: Boolean(pending),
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
              h('div', { className: 'am-proposal-brief' }, member.brief || ''),
              h(
                'div',
                { className: 'am-ctrl-group' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny primary',
                    disabled: Boolean(pending),
                    onClick: () => proposals.startParked(member.name),
                  },
                  '启动',
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny danger',
                    disabled: Boolean(pending),
                    onClick: () => proposals.discard([member.name]),
                  },
                  '驳回',
                ),
              ),
            ),
          ),
        )
      : null,
    addOpen
      ? h(
          'div',
          { className: 'am-swarm-start', style: { padding: '10px', gap: '8px' } },
          h(
            'div',
            { className: 'am-slot-grid' },
            h(
              'label',
              { className: 'am-field' },
              'Agent',
              h(
                'select',
                {
                  className: 'am-select',
                  value: effectiveAddAdapterId,
                  onChange: (e) => {
                    setNewAdapterId(e.target.value);
                    setNewModel('');
                    setNewEffort('');
                  },
                },
                ...readyAdapters.map((a) =>
                  h('option', { key: a.id, value: a.id }, displayAdapterName(a.id, a.title)),
                ),
              ),
            ),
            h(
              'label',
              { className: 'am-field' },
              '成员名（可选）',
              h('input', {
                className: 'am-input',
                value: newName,
                placeholder: '如 frontend / reviewer',
                onChange: (e) => setNewName(e.target.value),
              }),
            ),
            h(
              'label',
              { className: 'am-field' },
              '模型',
              addCaps.models && addCaps.models.options.length > 0
                ? h(
                    'select',
                    {
                      className: 'am-select',
                      value: newModel,
                      onChange: (e) => setNewModel(e.target.value),
                    },
                    h('option', { value: '' }, '跟随默认模型'),
                    ...renderSelectOptions(addCaps.models.options),
                  )
                : h('input', {
                    className: 'am-input',
                    value: newModel,
                    placeholder: '留空用默认',
                    onChange: (e) => setNewModel(e.target.value),
                  }),
            ),
            h(
              'label',
              { className: 'am-field' },
              '推理强度',
              addCaps.efforts && addCaps.efforts.options.length > 0
                ? h(
                    'select',
                    {
                      className: 'am-select',
                      value: newEffort,
                      onChange: (e) => setNewEffort(e.target.value),
                    },
                    h('option', { value: '' }, '跟随默认'),
                    ...addCaps.efforts.options.map((o) =>
                      h('option', { key: o.id, value: o.id }, localizeOption(EFFORT_LABELS, o.id, o.label)),
                    ),
                  )
                : h('input', {
                    className: 'am-input',
                    value: newEffort,
                    disabled: true,
                    placeholder: '该 CLI 未提供',
                  }),
            ),
            h(
              'label',
              { className: 'am-field' },
              '权限',
              h(
                'select',
                {
                  className: 'am-select',
                  value: newPerm,
                  onChange: (e) => setNewPerm(e.target.value),
                },
                h('option', { value: 'workspace_full' }, '完全访问权限'),
                h('option', { value: 'read_only' }, '仅只读'),
              ),
            ),
            h(
              'label',
              { className: 'am-field' },
              '工作区',
              h(
                'select',
                {
                  className: 'am-select',
                  value: newWs,
                  onChange: (e) => setNewWs(e.target.value),
                },
                h('option', { value: 'worktree' }, '独立工作树'),
                h('option', { value: 'inherit' }, '当前目录'),
              ),
            ),
            h(
              'label',
              { className: 'am-field' },
              '上级节点',
              h(
                'select',
                {
                  className: 'am-select',
                  'data-role': 'spawn-parent',
                  value: effectiveParent,
                  title: '新成员挂在该节点下（depth < 2 才能继续分发子节点）',
                  onChange: (e) => setNewParent?.(e.target.value),
                },
                ...(parentCandidates.some((member) => member.name === 'coordinator')
                  ? [
                      h(
                        'option',
                        { key: 'coordinator', value: 'coordinator' },
                        '@coordinator · 协调者',
                      ),
                    ]
                  : []),
                ...parentCandidates
                  .filter((member) => member.name !== 'coordinator')
                  .map((member) =>
                    h(
                      'option',
                      { key: member.name, value: member.name },
                      `@${member.name} · ${depthLabel(member.depth)}`,
                    ),
                  ),
              ),
            ),
          ),
          h(
            'label',
            { className: 'am-field' },
            '任务说明',
            h('textarea', {
              className: 'am-input am-swarm-goal',
              rows: 2,
              value: newBrief,
              placeholder: '交代该成员负责的具体任务与完成标准…',
              onChange: (e) => setNewBrief(e.target.value),
            }),
          ),
          h(
            'div',
            { className: 'am-footer-bar' },
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny primary',
                disabled: Boolean(pending) || !effectiveAddAdapterId || !newBrief.trim(),
                onClick: () => void spawnNewMember(),
              },
              pending === '派发成员' ? '派发中…' : '立即派发',
            ),
          ),
        )
      : null,
    ...orderedMembers
      .filter((member) => !proposalNames.has(member.name))
      .map((member) =>
      h(SwarmMemberCard, {
        key: member.name,
        s,
        swarmId: swarm.id,
        member,
        detail,
        compact: false,
        // Focus owns the highlight: the roster marks the same member the left pane shows.
        selected: inspectedMember?.name === member.name,
        pending,
        coldResumeEnabled,
        selectedVersion: s.selectedMemberVersion(swarm.id, member.name),
        run,
        onInspect: inspectMember,
        onOpenBoard: openMemberBoard,
        onOpenDiff: openMemberDiff,
        onSelectVersion: selectVersion,
        ...(onPause ? { onPause } : {}),
        ...(onResume ? { onResume } : {}),
        ...(onAddChild ? { onAddChild } : {}),
        ...(onDiffMerge ? { onDiffMerge } : {}),
      }),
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
