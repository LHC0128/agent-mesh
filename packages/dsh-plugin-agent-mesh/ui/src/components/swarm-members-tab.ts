/** Members tab: the roster cards plus the form that dispatches a new member. */
import { h } from '../runtime.js';
import { displayAdapterName } from '../marks.js';
import { EFFORT_LABELS } from '../theme.js';
import { localizeOption, renderSelectOptions } from '../config.js';
import { SwarmMemberCard } from './swarm-member-card.js';
import type { SwarmMembersTabProps } from '../swarm-pane-types.js';

export function SwarmMembersTab(props: SwarmMembersTabProps) {
  const {
    s,
    swarm,
    detail,
    orderedMembers,
    inspectedMember,
    tab,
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
  } = props;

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
    ...orderedMembers.map((member) =>
      h(SwarmMemberCard, {
        key: member.name,
        s,
        swarmId: swarm.id,
        member,
        detail,
        compact: false,
        selected: inspectedMember?.name === member.name && tab === 'activity',
        pending,
        selectedVersion: s.selectedMemberVersion(swarm.id, member.name),
        run,
        onInspect: inspectMember,
        onOpenBoard: openMemberBoard,
        onOpenDiff: openMemberDiff,
        onSelectVersion: selectVersion,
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
