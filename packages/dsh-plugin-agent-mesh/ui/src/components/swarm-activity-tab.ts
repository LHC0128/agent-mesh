/** Activity tab: the selected member's live transcript, plan and direct-input row.
 *  A pinned historical version switches the body to a read-only transcript with its commit anchor. */
import { h, React } from '../runtime.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { StatusPill } from './common.js';
import { EFFORT_LABELS } from '../theme.js';
import { localizeOption } from '../config.js';
import { PlanBlock, TranscriptView } from './transcript.js';
import { MemberBriefCard } from './swarm-context-cards.js';
import { depthLabel } from '../swarm-shared.js';
import { shortCommit } from '../swarm-history.js';
import type { SwarmActivityTabProps } from '../swarm-pane-types.js';
import { tr } from '../i18n/index.js';
import { tagLabel } from '../host-ui.js';
import { useMemberConversation } from './member-conversation.js';

export function SwarmActivityTab(props: SwarmActivityTabProps) {
  const {
    orderedMembers,
    inspectedMember,
    inspectedFeed,
    inspectedPlan,
    postText,
    setPostText,
    pending,
    selectedVersion,
    versionView,
    versionFeed,
    onSelectVersion,
    sendPost,
    inspectMember,
    openMemberDiff,
    diffState,
  } = props;
  const versions = inspectedMember?.sessionHistory ?? [];
  const activeVersion = inspectedMember?.activeVersion ?? 1;
  const viewedVersion = versions.some((entry) => entry.version === selectedVersion)
    ? selectedVersion
    : activeVersion;
  const history = versionView;
  const readOnly = props.replaySeq != null || inspectedMember?.state === 'killed' || inspectedMember?.state === 'proposed';
  const conversation = useMemberConversation({
    swarmId: props.swarmId,
    member: inspectedMember,
    members: orderedMembers,
    board: props.board,
    feed: inspectedFeed,
  });
  const liveMessages = conversation.messages ?? inspectedFeed;

  return h(
    'div',
    { className: 'am-dock-body' },
    h(
      'div',
      { className: 'am-member-strip' },
      ...orderedMembers.map((member) =>
        h(
          'button',
          {
            key: member.name,
            type: 'button',
            className: 'am-member-pill',
            'data-active': String(inspectedMember?.name === member.name),
            onClick: () => inspectMember(member.name, 'activity'),
          },
          h(AgentFace, { adapterId: member.adapterId, size: 14 }),
          h('span', null, `@${member.name}`),
          member.depth >= 2 ? tagLabel(tr('swarm.subAgentTag')) : null,
          h(StatusPill, { status: member.state, dotOnly: true }),
        ),
      ),
    ),
    inspectedMember
      ? h(
          React.Fragment,
          null,
          h(
            'div',
            { className: 'am-tree-row', style: { flex: 'none' } },
            h(
              'div',
              { className: 'am-head-row' },
              h(
                'div',
                { className: 'am-row-title' },
                h(AgentFace, { adapterId: inspectedMember.adapterId, size: 18 }),
                `@${inspectedMember.name}`,
                tagLabel(depthLabel(inspectedMember.depth)),
                h(StatusPill, { status: inspectedMember.state }),
                history ? tagLabel(tr('swarm.readOnlyVersion', { version: history.version })) : null,
              ),
              h(
                'div',
                { className: 'am-ctrl-group', style: { flexWrap: 'nowrap' } },
                versions.length > 0
                  ? h(
                      'select',
                      {
                        className: 'am-select am-version-select',
                        style: { maxWidth: '150px' },
                        title: tr('swarm.versionSwitchTitle'),
                        value: String(viewedVersion),
                        onChange: (e) => onSelectVersion(inspectedMember.name, Number(e.target.value)),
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
                !history && inspectedMember.branch && inspectedMember.sessionId
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-btn tiny',
                        onClick: () => openMemberDiff(inspectedMember),
                      },
                      'Diff',
                    )
                  : null,
              ),
            ),
            h(
              'div',
              { className: 'am-row-hint' },
              [
                displayAdapterName(inspectedMember.adapterId),
                inspectedMember.model || null,
                inspectedMember.reasoningEffort
                  ? tr('swarm.effortChip', { effort: localizeOption(EFFORT_LABELS, inspectedMember.reasoningEffort, inspectedMember.reasoningEffort) })
                  : null,
                inspectedMember.spawnedBy ? tr('swarm.dispatchedBy', { member: inspectedMember.spawnedBy }) : null,
                inspectedMember.branch ? tr('swarm.worktreeChip', { branch: inspectedMember.branch }) : null,
              ]
                .filter(Boolean)
                .join(' · '),
            ),
          ),
          history
            ? h(
                React.Fragment,
                null,
                h(
                  'div',
                  { className: 'am-history-banner', style: { padding: '6px 8px' } },
                  tr('swarm.readOnlyReplay', { version: history.version, commit: shortCommit(history.worktreeCommit) }),
                  history.reason ? tr('swarm.replayReason', { reason: history.reason }) : '',
                  ` · ${history.createdAt}`,
                ),
                history.loading
                  ? h('div', { className: 'am-empty-card' }, tr('swarm.loadingHistory'))
                  : history.error
                    ? h('div', { className: 'am-empty-card' }, tr('swarm.historyLoadFailed', { error: history.error }))
                    : versionFeed.length > 0
                      ? h(TranscriptView, {
                          messages: versionFeed,
                          adapterId: inspectedMember.adapterId,
                          pair: `history:${history.sessionId}`,
                          className: 'am-mesh-body',
                        })
                      : h('div', { className: 'am-empty-card' }, tr('swarm.versionNoTranscript')),
              )
            : h(
                React.Fragment,
                null,
                h(MemberBriefCard, { member: inspectedMember, members: orderedMembers }),
                inspectedPlan.length > 0 ? h(PlanBlock, { entries: inspectedPlan }) : null,
                diffState.member === inspectedMember.name && diffState.text
                  ? h('pre', { className: 'am-diff-box' }, diffState.text)
                  : null,
                conversation.hasOlder
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-btn tiny',
                        'data-role': 'load-older-conversation',
                        style: { alignSelf: 'center', flex: 'none' },
                        disabled: conversation.loadingOlder,
                        onClick: conversation.loadOlder,
                      },
                      conversation.loadingOlder ? tr('swarm.loadingHistoryShort') : tr('swarm.olderConversation'),
                    )
                  : null,
                conversation.partial
                  ? h('div', { className: 'am-notice-row', 'data-severity': 'warning' }, tr('swarm.archiveIncomplete'))
                  : null,
                conversation.error
                  ? h('div', { className: 'am-notice-row', 'data-severity': 'warning' }, conversation.error)
                  : null,
                liveMessages.length > 0
                  ? h(TranscriptView, {
                      messages: liveMessages,
                      adapterId: inspectedMember.adapterId,
                      pair: inspectedMember.sessionId || inspectedMember.name,
                      ...(inspectedMember.sessionId
                        ? { streamScope: `feed:${inspectedMember.sessionId}` }
                        : {}),
                      className: 'am-mesh-body',
                    })
                  : h(
                      'div',
                      { className: 'am-empty-card' },
                      inspectedMember.sessionId
                        ? tr('swarm.noLiveOutput')
                        : tr('swarm.noActiveSession'),
                    ),
                h(
                  'div',
                  { className: 'am-ctrl-group', style: { flexWrap: 'nowrap', flex: 'none' } },
                  h('input', {
                    className: 'am-input',
                    style: { flex: '1', minWidth: '100px', height: '28px' },
                    value: postText,
                    disabled: readOnly,
                    placeholder: tr('swarm.directInstructPlaceholder', { name: inspectedMember.name }),
                    onChange: (e) => setPostText(e.target.value),
                    onKeyDown: (e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) {
                        e.preventDefault();
                        if (!readOnly && postText.trim()) void sendPost(inspectedMember.name);
                      }
                    },
                  }),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-btn tiny primary',
                      disabled: readOnly || Boolean(pending) || !postText.trim(),
                      onClick: () => void sendPost(inspectedMember.name),
                    },
                    tr('common.send'),
                  ),
                ),
              ),
        )
      : null,
  );
}
