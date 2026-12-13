/** Activity tab: the selected member's live transcript, plan and direct-input row. */
import { h, React } from '../runtime.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { StatusPill } from './common.js';
import { EFFORT_LABELS } from '../theme.js';
import { localizeOption } from '../config.js';
import { PlanBlock, TranscriptView } from './transcript.js';
import { depthLabel } from '../swarm-shared.js';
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
    sendPost,
    inspectMember,
    openMemberDiff,
    diffState,
  } = props;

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
              ),
              inspectedMember.branch && inspectedMember.sessionId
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
          inspectedPlan.length > 0 ? h(PlanBlock, { entries: inspectedPlan }) : null,
          diffState.member === inspectedMember.name && diffState.text
            ? h('pre', { className: 'am-diff-box' }, diffState.text)
            : null,
          inspectedFeed.length > 0
            ? h(TranscriptView, {
                messages: inspectedFeed,
                adapterId: inspectedMember.adapterId,
                pair: inspectedMember.sessionId || inspectedMember.name,
                streamScope: inspectedMember.sessionId
                  ? `feed:${inspectedMember.sessionId}`
                  : undefined,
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
        )
      : null,
  );
}
