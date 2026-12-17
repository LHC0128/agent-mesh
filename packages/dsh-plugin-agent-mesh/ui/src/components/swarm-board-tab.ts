/** Board tab: filters, the message list and the composer that posts back to the swarm. */
import { h } from '../runtime.js';
import { glyph } from '../host-ui.js';
import { AgentFace } from '../marks.js';
import { StatusPill } from './common.js';
import { getMarkdown } from '../markdown.js';
import { BoardAgentCapsule, POST_KIND_LABELS, SWARM_COORDINATOR } from './board.js';
import type { SwarmBoardTabProps } from '../swarm-pane-types.js';
import type { SwarmBoardMessage, SwarmSkippedWake } from '../contracts.js';
import { tr } from '../i18n/index.js';
import { parseMentionedMembers } from './editor.js';

const SKIP_WAKE_LABELS: Record<string, string> = {
  get killed() { return tr('swarm.skipKilled'); },
  get edge_paused() { return tr('swarm.skipEdgePaused'); },
  get rate_limited() { return tr('swarm.skipRateLimited'); },
  get epoch_budget() { return tr('swarm.skipEpochBudget'); },
  get pair_hard_cap() { return tr('swarm.skipPairHardCap'); },
  get text_only_hard_pause() { return tr('swarm.skipTextOnlyPause'); },
  get review_round_cap() { return tr('swarm.skipReviewRoundCap'); },
  get join_barrier() { return tr('swarm.skipJoinBarrier'); },
  get proposed() { return tr('swarm.skipProposed'); },
};

function isDeliveryFailureReason(reason: SwarmSkippedWake['reason']): boolean {
  return reason !== 'join_barrier' && reason !== 'proposed' && reason !== 'non_waking_kind';
}

function deliveryIssues(post: SwarmBoardMessage): {
  skipped: SwarmSkippedWake[];
  hasDeliveryFailure: boolean;
} {
  const skipped = (post.skippedWakes || []).filter((item) => item.reason !== 'non_waking_kind');
  const hasDeliveryFailure =
    Boolean(post.reviewUndelivered) || skipped.some((item) => isDeliveryFailureReason(item.reason));
  return { skipped, hasDeliveryFailure };
}

export function SwarmBoardTab(props: SwarmBoardTabProps) {
  const {
    detail,
    orderedMembers,
    memberByName,
    boardFilter,
    setBoardFilter,
    boardMember,
    setBoardMember,
    boardQuery,
    setBoardQuery,
    postText,
    setPostText,
    postTarget,
    setPostTarget,
    pending,
    sendPost,
    replaySeq = null,
    setReplaySeq,
    allBoardPosts,
  } = props;

  const timelinePosts = allBoardPosts ?? detail.board ?? [];
  const parsed = parseMentionedMembers(postText, orderedMembers);
  const targets = parsed.length ? parsed : [postTarget];
  const invalid = targets.some(name => name !== 'all' && name !== SWARM_COORDINATOR &&
    (!memberByName.has(name) || ['killed', 'proposed'].includes(memberByName.get(name)?.state || '')));
  const canSend = replaySeq === null && !invalid && !pending && Boolean(postText.trim());
  const minSeq = timelinePosts[0]?.seq ?? 0;
  const maxSeq = timelinePosts[timelinePosts.length - 1]?.seq ?? 0;
  const showTimeline = Boolean(setReplaySeq && timelinePosts.length >= 2 && maxSeq > minSeq);

  const filteredPosts = (detail.board || []).filter((post) => {
    if (boardFilter === 'attention') {
      const { hasDeliveryFailure } = deliveryIssues(post);
      const important =
        post.priority === 'urgent' ||
        post.kind === 'blocker' ||
        post.kind === 'question' ||
        post.kind === 'review_request' ||
        hasDeliveryFailure;
      if (!important) return false;
    }
    if (boardMember) {
      const hit =
        post.sender === boardMember ||
        (post.mentions || []).includes(boardMember) ||
        (post.mentions || []).includes('all');
      if (!hit) return false;
    }
    if (boardQuery.trim()) {
      const q = boardQuery.trim().toLowerCase();
      const hay = `#${post.seq} ${post.sender || ''} ${(post.mentions || []).join(' ')} ${post.kind} ${post.body}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return h(
    'div',
    { className: 'am-dock-body' },
    h(
      'div',
      { className: 'am-board-toolbar' },
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          'data-on': String(boardFilter === 'all'),
          onClick: () => setBoardFilter('all'),
        },
        tr('swarm.filterAll'),
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          'data-on': String(boardFilter === 'attention'),
          onClick: () => setBoardFilter('attention'),
        },
        tr('swarm.filterAttention'),
      ),
      boardMember
        ? (() => {
            const filterMember = memberByName.get(boardMember);
            return h(
              'span',
              {
                className: 'am-board-pill',
                'data-adapter': filterMember?.adapterId || '',
              },
              filterMember?.adapterId
                ? h(AgentFace, { adapterId: filterMember.adapterId, size: 14 })
                : null,
              h('span', null, `@${boardMember}`),
              h(
                'button',
                { type: 'button', className: 'am-chip-x', 'aria-label': tr('common.close'), onClick: () => setBoardMember('') },
                glyph('close'),
              ),
            );
          })()
        : null,
      h('input', {
        className: 'am-input',
        style: { flex: '1', minWidth: '110px', height: '24px' },
        value: boardQuery,
        placeholder: tr('swarm.searchPostsPlaceholder'),
        onChange: (e) => setBoardQuery(e.target.value),
      }),
    ),
    showTimeline
      ? h(
          'div',
          { className: 'am-timeline-bar', 'data-role': 'timeline-scrubber' },
          h(
            'span',
            { className: 'am-timeline-label' },
            replaySeq === null ? tr('swarm.replayLive') : tr('swarm.replayPosition', { seq: replaySeq, max: maxSeq }),
          ),
          h('input', {
            type: 'range',
            className: 'am-timeline-range',
            min: minSeq,
            max: maxSeq,
            step: 1,
            value: replaySeq ?? maxSeq,
            'aria-label': tr('swarm.replayAria'),
            onChange: (e) => {
              const next = Number(e.target.value);
              if (!Number.isFinite(next)) return;
              setReplaySeq?.(next >= maxSeq ? null : next);
            },
          }),
          replaySeq !== null
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'am-btn tiny',
                  'data-action': 'exit-replay',
                  onClick: () => setReplaySeq?.(null),
                },
                tr('swarm.backToLive'),
              )
            : null,
        )
      : null,
    filteredPosts.length === 0
      ? h('div', { className: 'am-empty-card' }, tr('swarm.noMatchingPosts'))
      : h(
          'div',
          { className: 'am-swarm-board' },
          ...filteredPosts.map((post) => {
            const senderMember = post.sender ? memberByName.get(post.sender) : null;
            const { skipped, hasDeliveryFailure } = deliveryIssues(post);
            return h(
              'div',
              {
                key: post.seq,
                className: 'am-post',
                'data-kind': post.kind || '',
                'data-urgent': String(post.priority === 'urgent'),
                'data-undelivered': String(hasDeliveryFailure),
              },
              h(
                'div',
                { className: 'am-post-head' },
                h('span', { className: 'am-post-seq' }, `#${post.seq}`),
                h(BoardAgentCapsule, {
                  name: post.sender,
                  adapterId: senderMember?.adapterId || '',
                  onClick: post.sender ? () => setBoardMember(post.sender) : undefined,
                }),
                h('span', { className: 'am-arrow' }, '→'),
                ...(post.mentions || []).map((target) => {
                  const targetMember = target !== 'all' ? memberByName.get(target) : null;
                  return h(BoardAgentCapsule, {
                    key: target,
                    name: target,
                    adapterId: targetMember?.adapterId || '',
                    onClick: target !== 'all' ? () => setBoardMember(target) : undefined,
                  });
                }),
                h(
                  'span',
                  { className: 'am-post-meta-right' },
                  h(
                    'span',
                    { className: 'am-post-kind', 'data-kind': post.kind || '' },
                    POST_KIND_LABELS[post.kind] || post.kind,
                  ),
                  post.priority === 'urgent' ? h(StatusPill, { tone: 'err', label: tr('swarm.urgent') }) : null,
                ),
              ),
              post.reviewUndelivered || skipped.length > 0
                ? h(
                    'div',
                    { className: 'am-post-delivery' },
                    post.reviewUndelivered
                      ? h(
                          'span',
                          { className: 'am-delivery-pill', 'data-tone': 'err' },
                          tr('swarm.reviewUndelivered'),
                        )
                      : null,
                    ...skipped.map((item) => {
                      const failed = isDeliveryFailureReason(item.reason);
                      const reasonLabel = SKIP_WAKE_LABELS[item.reason] || item.reason;
                      return h(
                        'span',
                        {
                          key: `${item.memberName}:${item.reason}`,
                          className: 'am-delivery-pill',
                          'data-tone': failed ? 'err' : 'warn',
                        },
                        `${failed ? tr('swarm.undelivered') : tr('swarm.deferred')} @${item.memberName} · ${reasonLabel}`,
                      );
                    }),
                  )
                : null,
              h('div', { className: 'am-post-body' }, h(getMarkdown(), { text: post.body })),
            );
          }),
        ),
    replaySeq !== null || invalid || parsed.length ? h('div', { className: 'am-notice', role: 'status' },
      replaySeq !== null ? tr('swarm.replayReadOnly') : invalid ? tr('swarm.targetUnavailable') :
        tr('swarm.mentionRouting', { names: parsed.map(name => '@' + name).join(', ') })) : null,
    h(
      'div',
      { className: 'am-ctrl-group', style: { flexWrap: 'wrap', marginTop: 'auto', paddingTop: '6px' } },
      h(
        'select',
        {
          className: 'am-select',
          style: { width: '104px', flex: 'none', height: '28px' },
          value: postTarget,
          disabled: replaySeq !== null,
          onChange: (e) => setPostTarget(e.target.value),
        },
        h('option', { value: SWARM_COORDINATOR }, '@coordinator'),
        h('option', { value: 'all' }, '@all'),
        ...orderedMembers
          .filter((m) => m.name !== SWARM_COORDINATOR && m.state !== 'killed' && m.state !== 'proposed')
          .map((m) => h('option', { key: m.name, value: m.name }, `@${m.name}`)),
      ),
      h('input', {
        className: 'am-input',
        style: { flex: '1', minWidth: '80px', height: '28px' },
        value: postText,
        disabled: replaySeq !== null,
        placeholder: tr('swarm.boardComposerPlaceholder'),
        onChange: (e) => setPostText(e.target.value),
        onKeyDown: (e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) {
            e.preventDefault();
            if (canSend) void sendPost();
          }
        },
      }),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny primary',
          disabled: !canSend,
          onClick: () => void sendPost(),
        },
        tr('common.send'),
      ),
    ),
  );
}
