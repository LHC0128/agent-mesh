/** Board tab: filters, the message list and the composer that posts back to the swarm. */
import { h, React } from '../runtime.js';
import { glyph } from '../host-ui.js';
import { AgentFace } from '../marks.js';
import { shorten, StatusPill } from './common.js';
import { getMarkdown } from '../markdown.js';
import { BoardAgentCapsule, POST_KIND_LABELS, SWARM_COORDINATOR } from './board.js';
import type { SwarmBoardTabProps } from '../swarm-pane-types.js';
import type { SwarmBoardMessage, SwarmMemberRecord, SwarmSkippedWake } from '../contracts.js';
import type { AmDomEvent } from '../ui-types.js';
import { intlLocale, tr } from '../i18n/index.js';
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

const REVIEW_ACTION_LABELS: Record<string, string> = {
  get assign() { return tr('swarm.reviewAssign'); },
  get submit() { return tr('swarm.reviewSubmit'); },
  get changes() { return tr('swarm.reviewChanges'); },
  get pass() { return tr('swarm.reviewPass'); },
};

/** Canonical kind order for the type filter (same semantic order as the dictionaries). */
const POST_KIND_ORDER = [
  'brief', 'directive', 'handoff', 'question', 'blocker', 'review_request', 'result', 'ack', 'status_update',
];

/** Longest body still shown in full when a post is not attention-worthy. */
const COLLAPSE_CHAR_THRESHOLD = 160;

const ATTENTION_KINDS = new Set<string>(['blocker', 'question', 'review_request']);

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

/** Posts the operator must see: the same set the "needs attention" filter keeps. */
function postAttention(post: SwarmBoardMessage): boolean {
  const { hasDeliveryFailure } = deliveryIssues(post);
  return post.priority === 'urgent' || ATTENTION_KINDS.has(post.kind) || hasDeliveryFailure;
}

/** Light markdown stripping so collapsed cards read as plain text. */
function plainPostText(text: string): string {
  return text
    .replace(/```[^\n]*/g, ' ')
    .replace(/`([^`\n]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s{0,3}(?:[-*+]|\d{1,3}[.)])\s+/gm, '')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface BoardPostSummary {
  title: string;
  excerpt: string;
}

/** First meaningful line becomes the collapsed title; the remainder becomes a clamped excerpt. */
export function boardPostSummary(body: string): BoardPostSummary {
  const plain = plainPostText(body);
  if (!plain) return { title: '', excerpt: '' };
  const firstLine = body.split('\n').map((line) => line.trim()).find(Boolean) ?? '';
  const firstPlain = plainPostText(firstLine);
  const titleSource = !firstPlain || /^[-=*_`#>~\s]+$/.test(firstPlain) ? plain : firstPlain;
  const rest = plain.startsWith(titleSource) ? plain.slice(titleSource.length).trim() : '';
  return { title: shorten(titleSource, 60), excerpt: shorten(rest, 150) };
}

function postTime(createdAt: string): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** Scrolls the board to the post being replied to and flashes it briefly. */
function scrollToBoardPost(seq: number, event?: AmDomEvent): void {
  const root = event?.currentTarget?.closest?.('.am-swarm-board');
  const target = root?.querySelector<HTMLElement>(`[data-post-seq="${seq}"]`) ?? null;
  if (!target) return;
  // Write the board's own scroller instead of scrollIntoView, which also scrolls host ancestors.
  const scroller = target.closest<HTMLElement>('.am-dock-body');
  if (scroller) {
    const offset = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    const top = offset - (scroller.clientHeight - target.offsetHeight) / 2;
    scroller.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }
  target.classList.add('am-post-hit');
  setTimeout(() => target.classList.remove('am-post-hit'), 1200);
}

interface BoardPostCardProps {
  post: SwarmBoardMessage;
  senderMember: SwarmMemberRecord | null;
  memberByName: Map<string, SwarmMemberRecord>;
  setBoardMember: (next: string | null) => void;
}

/**
 * One board post. Reference-heavy kinds (brief/directive/status/ack…) start collapsed to a
 * summary; attention posts (question/blocker/urgent/undelivered/review request) start expanded.
 * Either way the operator can flip the full markdown body in one click.
 */
export function BoardPostCard({ post, senderMember, memberByName, setBoardMember }: BoardPostCardProps) {
  const { skipped, hasDeliveryFailure } = deliveryIssues(post);
  const charCount = post.body.trim().length;
  const collapsible = charCount > COLLAPSE_CHAR_THRESHOLD;
  const [expanded, setExpanded] = React.useState<boolean>(() => !collapsible || postAttention(post));
  const collapsed = collapsible && !expanded;
  const summary = collapsed ? boardPostSummary(post.body) : null;
  const replyToSeq = typeof post.replyToSeq === 'number' ? post.replyToSeq : null;
  const review = post.review;
  const time = post.createdAt ? postTime(post.createdAt) : '';
  return h(
    'div',
    {
      className: 'am-post',
      'data-seq': post.seq,
      'data-post-seq': String(post.seq),
      'data-kind': post.kind || '',
      'data-urgent': String(post.priority === 'urgent'),
      'data-undelivered': String(hasDeliveryFailure),
      'data-collapsed': String(collapsed),
    },
    h(
      'div',
      { className: 'am-post-head' },
      h('span', { className: 'am-post-seq' }, `#${post.seq}`),
      replyToSeq !== null
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-post-reply',
              title: tr('swarm.jumpToPost', { seq: replyToSeq }),
              onClick: (event) => scrollToBoardPost(replyToSeq, event),
            },
            `↳ #${replyToSeq}`,
          )
        : null,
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
        review
          ? h(
              'span',
              {
                className: 'am-post-review',
                'data-action': review.action,
                title: tr('swarm.reviewDetail', { taskSeq: review.taskSeq, reviewer: review.reviewer }),
              },
              REVIEW_ACTION_LABELS[review.action] || review.action,
            )
          : null,
        post.priority === 'urgent' ? h(StatusPill, { tone: 'err', label: tr('swarm.urgent') }) : null,
        time ? h('span', { className: 'am-post-time', title: post.createdAt }, time) : null,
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
    collapsed && summary
      ? h(
          'div',
          { className: 'am-post-summary' },
          summary.title ? h('div', { className: 'am-post-summary-title' }, summary.title) : null,
          summary.excerpt ? h('div', { className: 'am-post-summary-text' }, summary.excerpt) : null,
        )
      : h('div', { className: 'am-post-body' }, h(getMarkdown(), { text: post.body })),
    collapsible
      ? h(
          'button',
          {
            type: 'button',
            className: 'am-post-toggle',
            'aria-expanded': String(expanded),
            onClick: () => setExpanded((prev) => !prev),
          },
          expanded ? tr('swarm.postCollapse') : tr('swarm.postExpand', { count: charCount }),
        )
      : null,
  );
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
    boardKind = '',
    setBoardKind,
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

  const [scrubberOpen, setScrubberOpen] = React.useState(false);

  const timelinePosts = allBoardPosts ?? detail.board ?? [];
  const parsed = parseMentionedMembers(postText, orderedMembers);
  const targets = parsed.length ? parsed : [postTarget];
  const invalid = targets.some(name => name !== 'all' && name !== SWARM_COORDINATOR &&
    (!memberByName.has(name) || ['killed', 'proposed'].includes(memberByName.get(name)?.state || '')));
  const canSend = replaySeq === null && !invalid && !pending && Boolean(postText.trim());
  const minSeq = timelinePosts[0]?.seq ?? 0;
  const maxSeq = timelinePosts[timelinePosts.length - 1]?.seq ?? 0;
  const showTimeline = Boolean(setReplaySeq && timelinePosts.length >= 2 && maxSeq > minSeq);
  const scrubbing = replaySeq !== null;
  const timelineVisible = showTimeline && (scrubbing || scrubberOpen);

  const loadedCount = (detail.board || []).length;
  const totalBoardCount = Math.max(detail.swarm.boardHeadSeq || 0, loadedCount);
  const boardTruncated = replaySeq === null && loadedCount > 0 && totalBoardCount > loadedCount;

  const scopedPosts = (detail.board || []).filter((post) => {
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
  const allCount = scopedPosts.length;
  const attentionCount = scopedPosts.filter(postAttention).length;
  const filteredPosts = scopedPosts.filter((post) => {
    if (boardFilter === 'attention' && !postAttention(post)) return false;
    if (boardKind && post.kind !== boardKind) return false;
    return true;
  });
  const kindOptions = POST_KIND_ORDER.filter(
    (kind) => kind === boardKind || timelinePosts.some((post) => post.kind === kind),
  );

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
        h('span', { className: 'am-toolbar-count' }, String(allCount)),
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
        h('span', { className: 'am-toolbar-count' }, String(attentionCount)),
      ),
      h(
        'select',
        {
          className: 'am-select',
          style: { width: '92px', flex: 'none', height: '24px' },
          'data-role': 'kind-filter',
          value: boardKind,
          'aria-label': tr('swarm.kindFilterAria'),
          title: tr('swarm.kindFilterAria'),
          onChange: (e) => setBoardKind?.(e.target.value),
        },
        h('option', { value: '' }, tr('swarm.filterAllKinds')),
        ...kindOptions.map((kind) =>
          h('option', { key: kind, value: kind }, POST_KIND_LABELS[kind] || kind),
        ),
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
      showTimeline
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny',
              'data-role': 'replay-toggle',
              'data-on': String(timelineVisible),
              'aria-expanded': String(timelineVisible),
              onClick: () => {
                if (timelineVisible) {
                  setScrubberOpen(false);
                  if (scrubbing) setReplaySeq?.(null);
                } else {
                  setScrubberOpen(true);
                }
              },
            },
            tr('swarm.replayToggle'),
          )
        : null,
    ),
    timelineVisible
      ? h(
          'div',
          { className: 'am-timeline-bar', 'data-role': 'timeline-scrubber' },
          h(
            'span',
            { className: 'am-timeline-label' },
            scrubbing ? tr('swarm.replayPosition', { seq: replaySeq, max: maxSeq }) : tr('swarm.replayLive'),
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
          scrubbing
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'am-btn tiny',
                  'data-action': 'exit-replay',
                  onClick: () => {
                    setScrubberOpen(false);
                    setReplaySeq?.(null);
                  },
                },
                tr('swarm.backToLive'),
              )
            : null,
        )
      : null,
    boardTruncated
      ? h(
          'div',
          { className: 'am-notice', 'data-role': 'board-truncated-notice', role: 'status' },
          tr('swarm.boardTruncatedNotice', { shown: loadedCount, total: totalBoardCount }),
        )
      : null,
    filteredPosts.length === 0
      ? h('div', { className: 'am-empty-card' }, tr('swarm.noMatchingPosts'))
      : h(
          'div',
          { className: 'am-swarm-board' },
          ...filteredPosts.map((post) => {
            const senderMember = post.sender ? memberByName.get(post.sender) || null : null;
            return h(BoardPostCard, {
              key: post.seq,
              post,
              senderMember,
              memberByName,
              setBoardMember,
            });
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
