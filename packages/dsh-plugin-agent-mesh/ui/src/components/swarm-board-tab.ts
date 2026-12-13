/** Board tab: filters, the message list and the composer that posts back to the swarm. */
import { h } from '../runtime.js';
import { AgentFace } from '../marks.js';
import { StatusPill } from './common.js';
import { getMarkdown } from '../markdown.js';
import { BoardAgentCapsule, POST_KIND_LABELS, SWARM_COORDINATOR } from './board.js';
import type { SwarmBoardTabProps } from '../swarm-pane-types.js';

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
  } = props;
const filteredPosts = (detail.board || []).filter((post) => {
  if (boardFilter === 'attention') {
    const important =
      post.priority === 'urgent' ||
      post.kind === 'blocker' ||
      post.kind === 'question' ||
      post.kind === 'review_request';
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
        '全部',
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          'data-on': String(boardFilter === 'attention'),
          onClick: () => setBoardFilter('attention'),
        },
        '需关注',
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
                { type: 'button', className: 'am-chip-x', onClick: () => setBoardMember('') },
                '×',
              ),
            );
          })()
        : null,
      h('input', {
        className: 'am-input',
        style: { flex: '1', minWidth: '110px', height: '24px' },
        value: boardQuery,
        placeholder: '搜索留言…',
        onChange: (e) => setBoardQuery(e.target.value),
      }),
    ),
    filteredPosts.length === 0
      ? h('div', { className: 'am-empty-card' }, '没有匹配的留言。')
      : h(
          'div',
          { className: 'am-swarm-board' },
          ...filteredPosts.map((post) => {
            const senderMember = post.sender ? memberByName.get(post.sender) : null;
            return h(
              'div',
              {
                key: post.seq,
                className: 'am-post',
                'data-kind': post.kind || '',
                'data-urgent': String(post.priority === 'urgent'),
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
                  post.priority === 'urgent' ? h(StatusPill, { tone: 'err', label: '紧急' }) : null,
                ),
              ),
              h('div', { className: 'am-post-body' }, h(getMarkdown(), { text: post.body })),
            );
          }),
        ),
    h(
      'div',
      { className: 'am-ctrl-group', style: { flexWrap: 'nowrap', marginTop: 'auto', paddingTop: '6px' } },
      h(
        'select',
        {
          className: 'am-select',
          style: { width: '104px', flex: 'none', height: '28px' },
          value: postTarget,
          onChange: (e) => setPostTarget(e.target.value),
        },
        h('option', { value: SWARM_COORDINATOR }, '@coordinator'),
        h('option', { value: 'all' }, '@all'),
        ...orderedMembers
          .filter((m) => m.name !== SWARM_COORDINATOR && m.state !== 'killed')
          .map((m) => h('option', { key: m.name, value: m.name }, `@${m.name}`)),
      ),
      h('input', {
        className: 'am-input',
        style: { flex: '1', minWidth: '80px', height: '28px' },
        value: postText,
        placeholder: '发消息到看板（支持 @成员名）…',
        onChange: (e) => setPostText(e.target.value),
        onKeyDown: (e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) {
            e.preventDefault();
            if (postText.trim()) void sendPost();
          }
        },
      }),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny primary',
          disabled: Boolean(pending) || !postText.trim(),
          onClick: () => void sendPost(),
        },
        '发送',
      ),
    ),
  );
}
