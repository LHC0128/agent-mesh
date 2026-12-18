/**
 * Graph tab: goal overview, batch proposal controls, interactive work-graph topology, and
 * contextual drawers (ghost-card editor, inline quick-add child, and Diff & Safe-Merge).
 * Every member renders once on the graph; clicking a node focuses it without hiding the tree.
 */
import { h, React } from '../runtime.js';
import { displayAdapterName } from '../marks.js';
import { StatusPill } from './common.js';
import { localizeOption, renderSelectOptions } from '../config.js';
import { EFFORT_LABELS } from '../theme.js';
import { autonomyLabel } from '../swarm-shared.js';
import { getSwarmTopology } from './topology.js';
import { directedEdges } from '../swarm-signals.js';
import { canMergePreview } from '../swarm-safety.js';
import { SwarmProposalCard } from './swarm-proposal-card.js';
import { SwarmObjectiveCard } from './swarm-objective-card.js';
import { SwarmWorktreeHealthRows } from './swarm-recovered.js';
import type { SwarmGraphTabProps, SwarmQuickAddProps } from '../swarm-pane-types.js';
import { tr } from '../i18n/index.js';

function renderQuickAddDrawer(qa: SwarmQuickAddProps): unknown {
  const disabled = Boolean(qa.pending);
  const modelOptions = qa.caps.models?.options || [];
  const effortOptions = qa.caps.efforts?.options || [];
  return h(
    'div',
    { className: 'am-graph-drawer', 'data-role': 'quick-add-child' },
    h(
      'div',
      { className: 'am-graph-drawer-head' },
      h('span', { className: 'am-topo-label' }, tr('swarm.addChildHeader', { parent: qa.parent })),
      h(
        'button',
        { type: 'button', className: 'am-btn tiny', onClick: qa.onClose },
        tr('common.cancel'),
      ),
    ),
    h(
      'div',
      { className: 'am-slot-grid' },
      h(
        'label',
        { className: 'am-field' },
        tr('settings.tabAgents'),
        h(
          'select',
          {
            className: 'am-select',
            value: qa.adapterId,
            onChange: (e) => qa.setAdapterId(e.target.value),
          },
          ...qa.readyAdapters.map((adapter) =>
            h('option', { key: adapter.id, value: adapter.id }, displayAdapterName(adapter.id, adapter.title)),
          ),
        ),
      ),
      h(
        'label',
        { className: 'am-field' },
        tr('swarm.memberNameOptional'),
        h('input', {
          className: 'am-input',
          value: qa.name,
          placeholder: tr('swarm.autoNamePlaceholder'),
          onChange: (e) => qa.setName(e.target.value),
        }),
      ),
      h(
        'label',
        { className: 'am-field' },
        tr('chat.model'),
        modelOptions.length > 0
          ? h(
              'select',
              {
                className: 'am-select',
                value: qa.model,
                onChange: (e) => qa.setModel(e.target.value),
              },
              h('option', { value: '' }, tr('swarm.followDefault')),
              ...renderSelectOptions(modelOptions),
            )
          : h('input', {
              className: 'am-input',
              value: qa.model,
              placeholder: tr('swarm.followDefault'),
              onChange: (e) => qa.setModel(e.target.value),
            }),
      ),
      h(
        'label',
        { className: 'am-field' },
        tr('swarm.permissionWorkspace'),
        h(
          'div',
          { className: 'am-ctrl-group' },
          h(
            'select',
            {
              className: 'am-select',
              value: qa.permission,
              onChange: (e) => qa.setPermission(e.target.value),
            },
            h('option', { value: 'workspace_full' }, tr('swarm.readWrite')),
            h('option', { value: 'read_only' }, tr('common.policyReadOnlyShort')),
          ),
          h(
            'select',
            {
              className: 'am-select',
              value: qa.workspaceMode,
              onChange: (e) => qa.setWorkspaceMode(e.target.value),
            },
            h('option', { value: 'worktree' }, tr('chat.wsIsolatedTitle')),
            h('option', { value: 'inherit' }, tr('chat.wsInheritTitle')),
          ),
        ),
      ),
    ),
    effortOptions.length > 0
      ? h(
          'label',
          { className: 'am-field' },
          tr('swarm.reasoningTier'),
          h(
            'select',
            {
              className: 'am-select',
              value: qa.effort,
              onChange: (e) => qa.setEffort(e.target.value),
            },
            h('option', { value: '' }, tr('swarm.followDefault')),
            ...effortOptions.map((opt) =>
              h(
                'option',
                { key: opt.id, value: opt.id },
                localizeOption(EFFORT_LABELS, opt.id, opt.label),
              ),
            ),
          ),
        )
      : null,
    h('textarea', {
      className: 'am-input am-swarm-goal',
      rows: 2,
      value: qa.brief,
      placeholder: tr('swarm.childBriefPlaceholder', { parent: qa.parent }),
      onChange: (e) => qa.setBrief(e.target.value),
    }),
    h(
      'div',
      { className: 'am-ctrl-group' },
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny primary',
          'data-action': 'submit-quick-child',
          disabled: disabled || !qa.brief.trim() || !qa.adapterId,
          onClick: qa.onSubmit,
        },
        qa.pending === tr('swarm.dispatchMember') ? tr('swarm.creating') : tr('swarm.createChild'),
      ),
    ),
  );
}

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
    editingProposalName,
    onEditProposal,
    quickAdd,
    onConfirmMerge,
    onPause,
    onResume,
    onAddChild,
    onDiffMerge,
    onOpenDiff,
    onRollover,
    onRetire,
    replaySeq = null,
    onExitReplay,
    idleFoldExpanded,
    onToggleIdleFold,
    killedFoldExpanded,
    onToggleKilledFold,
  } = props;
  const [confirmingPreview, setConfirmingPreview] = React.useState<typeof diffState | null>(null);
  const mergeAllowed = canMergePreview(detail, diffState, replaySeq);
  React.useEffect(() => {
    if (!mergeAllowed) setConfirmingPreview(null);
  }, [mergeAllowed]);
  const proposedMembers = proposals.proposedMembers;
  const parkedMembers = proposals.parkedMembers;
  const focusedProposal =
    proposedMembers.find((member) => member.name === editingProposalName) ||
    proposedMembers[0] ||
    null;

  const charterText = String(swarm.charter || '').trim();
  const joinGroups = detail.joinGroups || [];
  const pausedEdges = (detail.edges || []).filter((e) => e.paused).length;
  const workingCount = orderedMembers.filter((m) => m.state === 'working').length;
  const waitingCount = orderedMembers.filter((m) => m.state === 'waiting').length;
  const activeCount = orderedMembers.filter((m) => m.state !== 'killed').length;
  const boardCount = (detail.board || []).length;
  const headSeq = swarm.boardHeadSeq || boardCount;

  const handleSelectGraphNode = (name: string) => {
    const member = orderedMembers.find((entry) => entry.name === name);
    if (member?.state === 'proposed') {
      onEditProposal?.(name);
      return;
    }
    // Keep the work graph visible while focusing the selected node in the main conversation / side inspector.
    inspectMember(name, 'graph');
  };

  return h(
    'div',
    { className: 'am-dock-body' },
    h(SwarmWorktreeHealthRows, { health: detail.worktreeHealth }),
    replaySeq !== null
      ? h(
          'div',
          { className: 'am-replay-banner', 'data-role': 'replay-banner' },
          h('span', null, tr('swarm.replayViewAt', { seq: replaySeq })),
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny',
              'data-action': 'exit-replay',
              onClick: () => onExitReplay?.(),
            },
            tr('swarm.backToLive'),
          ),
        )
      : null,
    diffState.text
      ? h(
          'div',
          { className: 'am-graph-drawer am-diff-drawer', 'data-role': 'diff-drawer' },
          h(
            'div',
            { className: 'am-graph-drawer-head' },
            h('span', { className: 'am-topo-label' }, tr('swarm.diffAndMergeTitle', { member: diffState.member })),
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                onClick: () => {
                  setConfirmingPreview(null);
                  setDiffState({ member: '', text: '' });
                },
              },
              tr('common.collapse'),
            ),
          ),
          diffState.precheckVerdict
            ? h(
                'div',
                {
                  className: 'am-notice-row',
                  'data-severity': diffState.precheckOk || diffState.merged ? 'info' : 'warning',
                },
                diffState.precheckVerdict,
              )
            : null,
          h('pre', { className: 'am-diff-box' }, diffState.text),
          mergeAllowed && diffState.sessionId && onConfirmMerge
            ? h(
                'div',
                { className: 'am-ctrl-group', 'data-role': 'merge-confirm-bar' },
                confirmingPreview !== diffState
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-btn tiny primary',
                        'data-action': 'request-merge',
                        disabled: Boolean(props.pending),
                        onClick: () => setConfirmingPreview(diffState),
                      },
                      tr('swarm.confirmMergeBack'),
                    )
                  : h(
                      React.Fragment,
                      null,
                      h('span', { className: 'am-notice' }, tr('swarm.mergeBackQuestion', { member: diffState.member })),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'am-btn tiny primary',
                          'data-action': 'execute-merge',
                          disabled: Boolean(props.pending),
                          onClick: () => {
                            setConfirmingPreview(null);
                            if (diffState.sessionId) onConfirmMerge(diffState.member, diffState.sessionId);
                          },
                        },
                        props.pending === tr('swarm.mergeWorktree') ? tr('swarm.merging') : tr('swarm.runMerge'),
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'am-btn tiny',
                          onClick: () => setConfirmingPreview(null),
                        },
                        tr('common.cancel'),
                      ),
                    ),
              )
            : null,
        )
      : null,
    h(
      'div',
      { className: 'am-topo-overview' },
      h(SwarmObjectiveCard, { key: swarm.id, swarm, s: props.s, goalExpanded, setGoalExpanded }),
      charterText
        ? h(
            'div',
            { className: 'am-topo-section' },
            h('span', { className: 'am-topo-label' }, tr('swarm.charterHeader')),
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
            ? tr('swarm.workingWaiting', { working: workingCount, waiting: waitingCount })
            : tr('swarm.activeMembers', { active: activeCount, total: orderedMembers.length }),
        ),
        h('span', { className: 'am-topo-chip' }, tr('swarm.messageSeq', { seq: headSeq })),
        ...joinGroups.map((group) =>
          h(
            'span',
            {
              key: group.id,
              className: 'am-topo-chip',
              'data-tone': 'warn',
              title: tr('swarm.joinWaitingTitle', { members: (group.pendingMembers || []).join(', ') || tr('swarm.joinWaitingNone') }),
            },
            tr('swarm.joinChip', { remaining: (group.pendingMembers || []).length }),
          ),
        ),
        pausedEdges > 0
          ? h(
              'span',
              { className: 'am-topo-chip', 'data-tone': 'danger' },
              tr('swarm.pausedEdges', { count: pausedEdges }),
            )
          : null,
        swarm.attentionReason
          ? h(
              'span',
              { className: 'am-topo-chip', 'data-tone': 'danger' },
              tr('swarm.attentionChip', { reason: swarm.attentionReason }),
            )
          : null,
        h(
          'span',
          {
            className: 'am-topo-chip',
            'data-role': 'autonomy-chip',
            'data-tone': proposals.autonomyMode === 'autonomous' ? 'ok' : 'warn',
            title: tr('swarm.autonomyChipTitle'),
          },
          tr('swarm.autonomyChip', { label: autonomyLabel(proposals.autonomyMode) }),
        ),
      ),
    ),
    proposedMembers.length > 0
      ? h(
          'div',
          { className: 'am-proposal-panel', 'data-role': 'proposals' },
          h(
            'div',
            { className: 'am-proposal-head' },
            h(
              'span',
              { className: 'am-topo-label' },
              tr('swarm.proposedCount', {
                count: proposedMembers.length,
                parked: parkedMembers.length > 0 ? tr('swarm.parkedSuffix', { count: parkedMembers.length }) : '',
              }),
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
                  onClick: () => proposals.approve(undefined, 'start'),
                },
                proposals.pending === tr('swarm.approveAndStart') ? tr('swarm.startingEllipsis') : tr('swarm.approveAndStart'),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-btn tiny',
                  disabled: Boolean(proposals.pending),
                  onClick: () => proposals.approve(undefined, 'waiting'),
                },
                tr('swarm.createParkedOnly'),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-btn tiny danger',
                  disabled: Boolean(proposals.pending),
                  onClick: () => proposals.discard(undefined),
                },
                tr('swarm.rejectWithFeedback'),
              ),
            ),
          ),
          h('input', {
            className: 'am-input',
            'data-role': 'proposal-feedback',
            value: proposals.feedback,
            placeholder: tr('swarm.rejectFeedbackPlaceholder'),
            onChange: (event) => proposals.setFeedback(event.target.value),
          }),
        )
      : null,
    h(
      'div',
      { className: 'am-swarm-card am-workgraph-card' },
      h(getSwarmTopology(), {
        id: `dock-${swarm.id}`,
        members: detail.members || [],
        edges: directedEdges(detail),
        detail,
        s: props.s ?? null,
        pending: props.pending ?? proposals.pending,
        coldResumeEnabled: Boolean(coldResumeEnabled),
        selectedName: editingProposalName || inspectedMember?.name || '',
        onSelectMember: handleSelectGraphNode,
        onInspectActivity: (name) => inspectMember(name, 'activity'),
        ...(onPause ? { onPause } : {}),
        ...(onResume ? { onResume } : {}),
        ...(onAddChild ? { onAddChild } : {}),
        ...(onDiffMerge ? { onDiffMerge } : {}),
        ...(onOpenDiff ? { onOpenDiff } : {}),
        ...(onRollover ? { onRollover } : {}),
        ...(onRetire ? { onRetire } : {}),
        onApproveProposal: (name, mode) => proposals.approve([name], mode),
        onEditProposal: (name) => onEditProposal?.(name),
        onDeleteProposal: (name) => proposals.deleteProposal(name),
        onStartParked: (name) => proposals.startParked(name),
        ...(idleFoldExpanded !== undefined ? { idleFoldExpanded } : {}),
        ...(onToggleIdleFold ? { onToggleIdleFold } : {}),
        ...(killedFoldExpanded !== undefined ? { killedFoldExpanded } : {}),
        ...(onToggleKilledFold ? { onToggleKilledFold } : {}),
      }),
      h(
        'div',
        { className: 'am-notice', style: { textAlign: 'center' } },
        tr('swarm.graphHint'),
      ),
    ),
    quickAdd?.open ? renderQuickAddDrawer(quickAdd) : null,
    focusedProposal
      ? h(
          'div',
          { className: 'am-graph-drawer', 'data-role': 'proposal-inspector' },
          h(
            'div',
            { className: 'am-graph-drawer-head' },
            h(
              'span',
              { className: 'am-topo-label' },
              tr('swarm.proposalEditHeader', { name: focusedProposal.name }),
            ),
          ),
          h(SwarmProposalCard, {
            key: focusedProposal.name,
            member: focusedProposal,
            adapters: proposals.proposalAdapters,
            pending: proposals.pending,
            onSave: proposals.updateProposal,
            onDelete: proposals.deleteProposal,
            onApprove: (name, mode) => proposals.approve([name], mode),
          }),
        )
      : null,
    parkedMembers.length > 0
      ? h(
          'div',
          { className: 'am-graph-drawer', 'data-role': 'parked-strip' },
          h('span', { className: 'am-topo-label' }, tr('swarm.approvedParkedCount', { count: parkedMembers.length })),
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
                  tr('swarm.start'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny danger',
                    disabled: Boolean(proposals.pending),
                    onClick: () => proposals.discard([member.name]),
                  },
                  tr('swarm.reject'),
                ),
              ),
            ),
          ),
        )
      : null,
  );
}
