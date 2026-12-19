/**
 * Display-only folding of the system prompt wrappers a swarm turn injects.
 *
 * The backend prefixes a member's prompt with `<swarm_protocol>`, `<swarm_charter>`,
 * `<swarm_board_delta>`, `<swarm_board_pointer>` and (in transcripts from before manual rollover was removed) `<rollover_handoff>`
 * blocks. When that raw text reaches a transcript row it floods the pane, so the UI turns each
 * closed block into one compact summary card that expands to the untouched original text.
 * Parsing never rewrites a message: every segment keeps the exact injected slice.
 */
import { h, React } from '../runtime.js';
import type { AmNode } from '../ui-types.js';
import { tr } from '../i18n/index.js';

/** Every wrapper the swarm prompt builders emit; unknown tags stay plain text. */
export const SYSTEM_WRAPPER_TAGS = [
  'swarm_protocol',
  'swarm_charter',
  'swarm_objective',
  'swarm_board_delta',
  'swarm_board_pointer',
  'protocol_supplement',
  'role_instructions',
  'review_contract',
  'rollover_handoff',
] as const;

export type AmSystemWrapperTag = (typeof SYSTEM_WRAPPER_TAGS)[number];

export interface AmSystemTextSegment {
  kind: 'text';
  text: string;
}

export interface AmSystemWrapperSegment {
  kind: 'wrapper';
  tag: AmSystemWrapperTag;
  /** Opening-tag attributes, kept verbatim for the summary line. */
  attrs: string;
  /** Inner text exactly as injected. */
  body: string;
  /** The complete `<tag ...>...</tag>` block exactly as injected. */
  raw: string;
}

export type AmSystemSegment = AmSystemTextSegment | AmSystemWrapperSegment;

/** One block pattern per call: `lastIndex` on a shared global regex would leak between messages. */
function wrapperPattern(): RegExp {
  return new RegExp(
    '<(' + SYSTEM_WRAPPER_TAGS.join('|') + ')(\\s[^>]*)?>([\\s\\S]*?)<\\/\\1>',
    'g',
  );
}

/**
 * Splits one message body into plain text and closed wrapper blocks. Text outside wrappers is
 * trimmed at the block boundary so a folded block does not leave blank lines behind; a block
 * without its closing tag stays plain text (it may still be streaming in).
 */
export function splitSystemWrappers(text: string): AmSystemSegment[] {
  const source = String(text ?? '');
  const segments: AmSystemSegment[] = [];
  const pushText = (value: string): void => {
    const trimmed = value.trim();
    if (trimmed) segments.push({ kind: 'text', text: trimmed });
  };
  let last = 0;
  for (const match of source.matchAll(wrapperPattern())) {
    const index = match.index ?? 0;
    pushText(source.slice(last, index));
    const raw = match[0];
    const tag = match[1] as AmSystemWrapperTag;
    segments.push({
      kind: 'wrapper',
      tag,
      attrs: match[2] ?? '',
      body: match[3] ?? '',
      raw,
    });
    last = index + raw.length;
  }
  pushText(source.slice(last));
  return segments;
}

export const SYSTEM_WRAPPER_LABELS: Record<AmSystemWrapperTag, string> = {
  get swarm_protocol() { return tr('swarm.wrapperProtocol'); },
  get swarm_charter() { return tr('swarm.wrapperCharter'); },
  get swarm_objective() { return tr('swarm.wrapperObjective'); },
  get swarm_board_delta() { return tr('swarm.wrapperBoardDelta'); },
  get swarm_board_pointer() { return tr('swarm.wrapperBoardPointer'); },
  get protocol_supplement() { return tr('swarm.wrapperProtocolSupplement'); },
  get role_instructions() { return tr('swarm.wrapperRoleInstructions'); },
  get review_contract() { return tr('swarm.wrapperReviewContract'); },
  get rollover_handoff() { return tr('swarm.wrapperRolloverHandoff'); },
};

export function systemWrapperLabel(tag: string): string {
  return SYSTEM_WRAPPER_LABELS[tag as AmSystemWrapperTag] || tag;
}

function attributeValue(attrs: string, name: string): string {
  const match = new RegExp('\\b' + name + '="([^"]*)"').exec(attrs);
  return match?.[1] || '';
}

/** The one-line summary shown while a wrapper is folded. */
export function summarizeSystemWrapper(tag: string, attrs: string, body: string): string {
  const label = systemWrapperLabel(tag);
  const subject =
    attributeValue(attrs, 'name') ||
    attributeValue(attrs, 'member') ||
    attributeValue(attrs, 'role');
  const range =
    tag === 'swarm_board_delta'
      ? ` #${attributeValue(attrs, 'from_seq')}-#${attributeValue(attrs, 'to_seq')}`
      : '';
  const lines = body.split('\n').filter((line) => line.trim().length > 0).length;
  return tr('swarm.wrapperSummary', { label, subject: subject ? ` · ${subject}` : '', range, lines });
}

export interface SystemWrapperCardProps {
  tag: string;
  attrs?: string;
  body: string;
  raw: string;
}

/**
 * The folded wrapper card. Collapsed by default; expanding only changes local UI state, and the
 * body always renders the original injected text untouched.
 */
export function SystemWrapperCard(props: SystemWrapperCardProps) {
  const [open, setOpen] = React.useState(false);
  const label = systemWrapperLabel(props.tag);
  return h(
    'div',
    {
      className: 'am-sys-wrap',
      'data-tag': props.tag,
      'data-open': String(open),
      'data-role': 'system-wrapper',
    },
    h(
      'div',
      { className: 'am-sys-wrap-head' },
      h(
        'button',
        {
          type: 'button',
          className: 'am-sys-wrap-toggle',
          'aria-expanded': String(open),
          title: open
            ? tr('swarm.wrapperCollapseRaw')
            : tr('swarm.wrapperExpandRaw'),
          onClick: () => setOpen((value) => !value),
        },
        h('span', { className: 'am-sys-wrap-caret' }, open ? '▾' : '▸'),
        h('span', { className: 'am-sys-wrap-title' }, tr('swarm.wrapperInjected', { label })),
        h(
          'span',
          { className: 'am-sys-wrap-meta' },
          summarizeSystemWrapper(props.tag, props.attrs || '', props.body),
        ),
        h('span', { className: 'am-sys-wrap-action' }, open ? tr('swarm.collapseRaw') : tr('swarm.expandRaw')),
      ),
    ),
    open ? h('pre', { className: 'am-sys-wrap-raw' }, props.raw) : null,
  );
}

/** Renders a message body with wrapper folding; plain text keeps the existing markdown path. */
export function renderSystemAwareMarkdown(
  text: string,
  markdown: (props: { text: string; streaming?: boolean }) => AmNode,
  streaming = false,
): AmNode[] {
  const segments = splitSystemWrappers(text);
  if (!segments.some((segment) => segment.kind === 'wrapper')) {
    return text ? [h(markdown, { text, streaming })] : [];
  }
  return segments.map((segment, index) =>
    segment.kind === 'wrapper'
      ? h(SystemWrapperCard, {
          key: `wrapper-${index}`,
          tag: segment.tag,
          attrs: segment.attrs,
          body: segment.body,
          raw: segment.raw,
        })
      : h(markdown, { key: `text-${index}`, text: segment.text, streaming }),
  );
}

/** Renders a plain user bubble body; wrapper blocks fold, other text stays literal. */
export function renderSystemAwareText(text: string): AmNode[] {
  const segments = splitSystemWrappers(text);
  if (!segments.some((segment) => segment.kind === 'wrapper')) return [text];
  return segments.map((segment, index) =>
    segment.kind === 'wrapper'
      ? h(SystemWrapperCard, {
          key: `wrapper-${index}`,
          tag: segment.tag,
          attrs: segment.attrs,
          body: segment.body,
          raw: segment.raw,
        })
      : h('span', { key: `text-${index}`, className: 'am-sys-wrap-text' }, segment.text),
  );
}
