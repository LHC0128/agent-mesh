/** Activity tab: the selected member's live transcript, plan and direct-input row.
 *  A pinned historical version switches the body to a read-only transcript with its commit anchor. */
import { h, React } from '../runtime.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { StatusPill } from './common.js';
import { EFFORT_LABELS } from '../theme.js';
import { localizeOption } from '../config.js';
import { PlanBlock, TranscriptView } from './transcript.js';
import { depthLabel } from '../swarm-shared.js';
import { shortCommit } from '../swarm-history.js';
import type { SwarmActivityTabProps } from '../swarm-pane-types.js';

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
          member.depth >= 2 ? h('span', { className: 'am-tag' }, '子') : null,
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
                h('span', { className: 'am-tag' }, depthLabel(inspectedMember.depth)),
                h(StatusPill, { status: inspectedMember.state }),
                history ? h('span', { className: 'am-tag' }, `只读 v${history.version}`) : null,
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
                        title: '切换会话版本：历史版本只读回看，不触发任何 ACP 调用',
                        value: String(viewedVersion),
                        onChange: (e) => onSelectVersion(inspectedMember.name, Number(e.target.value)),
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
                  ? `推理:${localizeOption(EFFORT_LABELS, inspectedMember.reasoningEffort, inspectedMember.reasoningEffort)}`
                  : null,
                inspectedMember.spawnedBy ? `由 @${inspectedMember.spawnedBy} 分发` : null,
                inspectedMember.branch ? `工作树 ${inspectedMember.branch}` : null,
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
                  `只读回看 v${history.version} · commit ${shortCommit(history.worktreeCommit)}`,
                  history.reason ? ` · 原因：${history.reason}` : '',
                  ` · ${history.createdAt}`,
                ),
                history.loading
                  ? h('div', { className: 'am-empty-card' }, '正在读取历史对话记录…')
                  : history.error
                    ? h('div', { className: 'am-empty-card' }, `无法读取历史记录：${history.error}`)
                    : versionFeed.length > 0
                      ? h(TranscriptView, {
                          messages: versionFeed,
                          adapterId: inspectedMember.adapterId,
                          pair: `history:${history.sessionId}`,
                          className: 'am-mesh-body',
                        })
                      : h('div', { className: 'am-empty-card' }, '该版本没有已保存的对话记录。'),
              )
            : h(
                React.Fragment,
                null,
                inspectedPlan.length > 0 ? h(PlanBlock, { entries: inspectedPlan }) : null,
                diffState.member === inspectedMember.name && diffState.text
                  ? h('pre', { className: 'am-diff-box' }, diffState.text)
                  : null,
                inspectedFeed.length > 0
                  ? h(TranscriptView, {
                      messages: inspectedFeed,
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
                        ? '暂无实时输出记录，成员开始工作后会在这里实时流式展示工具调用与回复。'
                        : '该成员尚未建立活动会话。',
                    ),
                h(
                  'div',
                  { className: 'am-ctrl-group', style: { flexWrap: 'nowrap', flex: 'none' } },
                  h('input', {
                    className: 'am-input',
                    style: { flex: '1', minWidth: '100px', height: '28px' },
                    value: postText,
                    placeholder: `直接 @${inspectedMember.name} 追加指令…`,
                    onChange: (e) => setPostText(e.target.value),
                    onKeyDown: (e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) {
                        e.preventDefault();
                        if (postText.trim()) void sendPost(inspectedMember.name);
                      }
                    },
                  }),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-btn tiny primary',
                      disabled: Boolean(pending) || !postText.trim(),
                      onClick: () => void sendPost(inspectedMember.name),
                    },
                    '发送',
                  ),
                ),
              ),
        )
      : null,
  );
}
