/** Members tab: the roster cards plus the form that dispatches a new member. */
import { h } from '../runtime.js';
import { displayAdapterName } from '../marks.js';
import { EFFORT_LABELS } from '../theme.js';
import { localizeOption, renderSelectOptions } from '../config.js';
import { SwarmMemberCard } from './swarm-member-card.js';
import { SwarmProposalCard } from './swarm-proposal-card.js';
import { StatusPill } from './common.js';
import { depthLabel } from '../swarm-shared.js';
import type { SwarmMembersTabProps } from '../swarm-pane-types.js';
import { tr } from '../i18n/index.js';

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
      h('span', { className: 'am-notice' }, tr('swarm.memberTotal', { count: orderedMembers.length })),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny primary',
          onClick: () => setAddOpen((v) => !v),
        },
        addOpen ? tr('swarm.collapseForm') : tr('swarm.dispatchNewMember'),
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
              tr('swarm.proposedParkedSummary', { proposed: proposedMembers.length, parked: parkedMembers.length }),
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
                    tr('swarm.approveAndStart'),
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
                    tr('swarm.createParkedOnly'),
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
                    tr('swarm.rejectWithFeedback'),
                  )
                : null,
            ),
          ),
          ...proposedMembers.map((member) =>
            h(SwarmProposalCard, {
              key: member.name,
              member,
              adapters: proposals.proposalAdapters,
              pending: proposals.pending,
              onSave: proposals.updateProposal,
              onDelete: proposals.deleteProposal,
              onApprove: (name, mode) => proposals.approve([name], mode),
            }),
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
                h('span', { className: 'am-dim' }, tr('swarm.approvedParked')),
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
                  tr('swarm.start'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny danger',
                    disabled: Boolean(pending),
                    onClick: () => proposals.discard([member.name]),
                  },
                  tr('swarm.reject'),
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
              tr('swarm.memberNameOptional'),
              h('input', {
                className: 'am-input',
                value: newName,
                placeholder: tr('swarm.memberNamePlaceholder'),
                onChange: (e) => setNewName(e.target.value),
              }),
            ),
            h(
              'label',
              { className: 'am-field' },
              tr('chat.model'),
              addCaps.models && addCaps.models.options.length > 0
                ? h(
                    'select',
                    {
                      className: 'am-select',
                      value: newModel,
                      onChange: (e) => setNewModel(e.target.value),
                    },
                    h('option', { value: '' }, tr('swarm.followDefaultModel')),
                    ...renderSelectOptions(addCaps.models.options),
                  )
                : h('input', {
                    className: 'am-input',
                    value: newModel,
                    placeholder: tr('swarm.leaveEmptyDefault'),
                    onChange: (e) => setNewModel(e.target.value),
                  }),
            ),
            h(
              'label',
              { className: 'am-field' },
              tr('swarm.reasoningEffort'),
              addCaps.efforts && addCaps.efforts.options.length > 0
                ? h(
                    'select',
                    {
                      className: 'am-select',
                      value: newEffort,
                      onChange: (e) => setNewEffort(e.target.value),
                    },
                    h('option', { value: '' }, tr('swarm.followDefault')),
                    ...addCaps.efforts.options.map((o) =>
                      h('option', { key: o.id, value: o.id }, localizeOption(EFFORT_LABELS, o.id, o.label)),
                    ),
                  )
                : h('input', {
                    className: 'am-input',
                    value: newEffort,
                    disabled: true,
                    placeholder: tr('swarm.cliNotProvided'),
                  }),
            ),
            h(
              'label',
              { className: 'am-field' },
              tr('swarm.permission'),
              h(
                'select',
                {
                  className: 'am-select',
                  value: newPerm,
                  onChange: (e) => setNewPerm(e.target.value),
                },
                h('option', { value: 'workspace_full' }, tr('common.modeFullAccess')),
                h('option', { value: 'read_only' }, tr('common.policyReadOnlyShort')),
              ),
            ),
            h(
              'label',
              { className: 'am-field' },
              tr('swarm.workspace'),
              h(
                'select',
                {
                  className: 'am-select',
                  value: newWs,
                  onChange: (e) => setNewWs(e.target.value),
                },
                h('option', { value: 'worktree' }, tr('chat.wsIsolatedTitle')),
                h('option', { value: 'inherit' }, tr('chat.wsInheritTitle')),
              ),
            ),
            h(
              'label',
              { className: 'am-field' },
              tr('swarm.parentNode'),
              h(
                'select',
                {
                  className: 'am-select',
                  'data-role': 'spawn-parent',
                  value: effectiveParent,
                  title: tr('swarm.parentNodeTitle'),
                  onChange: (e) => setNewParent?.(e.target.value),
                },
                ...(parentCandidates.some((member) => member.name === 'coordinator')
                  ? [
                      h(
                        'option',
                        { key: 'coordinator', value: 'coordinator' },
                        tr('swarm.coordinatorOption'),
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
            tr('swarm.taskDescription'),
            h('textarea', {
              className: 'am-input am-swarm-goal',
              rows: 2,
              value: newBrief,
              placeholder: tr('swarm.taskDescriptionPlaceholder'),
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
                title:
                  proposals.autonomyMode === 'autonomous'
                    ? tr('swarm.dispatchNowHint')
                    : tr('swarm.dispatchSupervisedHint'),
                onClick: () => void spawnNewMember(),
              },
              pending === tr('swarm.dispatchMember')
                ? tr('swarm.dispatching')
                : proposals.autonomyMode === 'autonomous'
                  ? tr('swarm.dispatchNow')
                  : tr('swarm.submitDraft'),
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
            h('span', { className: 'am-notice' }, tr('swarm.worktreeDiffTitle', { member: diffState.member })),
            h(
              'button',
              { type: 'button', className: 'am-btn tiny', onClick: () => setDiffState({ member: '', text: '' }) },
              tr('common.collapse'),
            ),
          ),
          h('pre', { className: 'am-diff-box' }, diffState.text),
        )
      : null,
  );
}
