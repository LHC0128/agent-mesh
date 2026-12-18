/**
 * markdown tokenizer/blocks and the copy-code control.
 *
 * Streaming text arrives one prefix at a time. Parsing the whole answer on every frame would
 * rebuild every paragraph and force React to reconcile the complete message 60 times a second,
 * which is exactly the stutter this module now avoids: completed blocks are parsed once, reused
 * by identity, and rendered by a memoized block component. Only the tail that is still being
 * written is parsed again.
 */
import type { AmInlineToken, AmMarkdownBlock } from './ui-composer-types.js';
import type { AmNode } from './ui-types.js';
import { CODE_TOOLBAR_LABELS } from './host-ui.js';
import { getHostMarkdownText, h, hostEl, hostUiComponent, memoComponent, React } from './runtime.js';
import { readStreamText, seedStreamText, subscribeStream } from './stream-reveal.js';
import { tr } from './i18n/index.js';

/** Small markdown subset with an LRU parse cache and one-click code copy. */
const MARKDOWN_CACHE_MAX = 512;

const markdownBlocksCache = new Map<string, AmMarkdownBlock[]>();

const HOST_MARKDOWN_LABELS = {
  code: {
    get copyLabel() { return tr('chat.copy'); },
    get copiedLabel() { return tr('chat.copied'); },
    toolbarLabels: CODE_TOOLBAR_LABELS,
  },
  footnotes: '',
};


function tokenizeInline(text: string): Array<string | AmInlineToken> {
  const tokens: Array<string | AmInlineToken> = [];
  const pattern = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]\n]+\]\([^)\s]+\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) tokens.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith('`')) {
      tokens.push({ t: 'code', v: token.slice(1, -1) });
    } else if (token.startsWith('**')) {
      tokens.push({ t: 'bold', v: token.slice(2, -2) });
    } else {
      const [, label, href] = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token) ?? [];
      tokens.push(label !== undefined && href !== undefined ? { t: 'link', v: label, href } : token);
    }
    last = match.index + token.length;
  }
  if (last < text.length) tokens.push(text.slice(last));
  return tokens;
}


/**
 * Parses one self-contained markdown fragment. `keyOffset` keeps block keys unique and stable
 * when a message is parsed in pieces: the first block of a fragment continues the message.
 */
export function parseMarkdownBlocks(rawText: string, keyOffset = 0): AmMarkdownBlock[] {
  // Trailing newlines never create content; dropping them keeps a fragment that ends on a block
  // boundary from producing a stray empty paragraph (and from shifting the next fragment's keys).
  const key = String(rawText || '').replace(/\n+$/, '');
  const cacheKey = `${keyOffset}\u0000${key}`;
  const hit = markdownBlocksCache.get(cacheKey);
  if (hit) {
    markdownBlocksCache.delete(cacheKey);
    markdownBlocksCache.set(cacheKey, hit);
    return hit;
  }
  const parsed: AmMarkdownBlock[] = [];
  const lines = key.split('\n');
  let buffer: string[] = [];
  let fence: string | null = null;
  let fenceLines: string[] = [];
  const flushParagraph = (keyPrefix: string): void => {
    if (buffer.length === 0) return;
    // A blank line at the end of the buffer is the separator that closed the paragraph (or the
    // one before a fence); keeping it would render a stray line break that a full parse of the
    // same text may or may not have, depending on where the fragment boundary fell.
    while (buffer.length > 0 && buffer.at(-1) === '') buffer.pop();
    if (buffer.length === 0) return;
    const paragraphs = buffer.join('\n').split(/\n{2,}/);
    for (const [pIndex, para] of paragraphs.entries()) {
      if (para.length === 0) continue;
      const pieces = para.split('\n');
      // A blank line directly after a closed fence enters the buffer as a leading empty line; it
      // separates blocks and must not become a line break at the top of the next paragraph.
      let firstLine = 0;
      while (firstLine < pieces.length && pieces[firstLine] === '') firstLine += 1;
      if (firstLine === pieces.length) continue;
      const cleanPieces = pieces.slice(firstLine);
      const blockKey = `${keyPrefix}-p${pIndex}`;
      const only = cleanPieces.length === 1 ? cleanPieces[0] : undefined;
      if (only !== undefined) {
        if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(only)) {
          parsed.push({ type: 'hr', key: blockKey, lines: [] });
          continue;
        }
        const [, hashes, title] = /^\s*(#{1,6})\s+(.+?)\s*#*$/.exec(only) ?? [];
        if (hashes !== undefined && title !== undefined) {
          parsed.push({
            type: 'heading',
            level: Math.min(6, Math.max(1, hashes.length)) as 1 | 2 | 3 | 4 | 5 | 6,
            key: blockKey,
            lines: [tokenizeInline(title)],
          });
          continue;
        }
      }
      if (cleanPieces.every((line) => /^\s*[-*+]\s+/.test(line))) {
        parsed.push({
          type: 'list',
          ordered: false,
          key: blockKey,
          lines: cleanPieces.map((line) => tokenizeInline(line.replace(/^\s*[-*+]\s+/, ''))),
        });
        continue;
      }
      if (cleanPieces.every((line) => /^\s*\d+\.\s+/.test(line))) {
        parsed.push({
          type: 'list',
          ordered: true,
          key: blockKey,
          lines: cleanPieces.map((line) => tokenizeInline(line.replace(/^\s*\d+\.\s+/, ''))),
        });
        continue;
      }
      if (cleanPieces.every((line) => /^\s*>/.test(line))) {
        parsed.push({
          type: 'quote',
          key: blockKey,
          lines: cleanPieces.map((line) => tokenizeInline(line.replace(/^\s*>\s?/, ''))),
        });
        continue;
      }
      parsed.push({
        type: 'para',
        key: blockKey,
        lines: cleanPieces.map((piece) => tokenizeInline(piece)),
      });
    }
    buffer = [];
  };
  for (const [lineIndex, line] of lines.entries()) {
    const fenceMatch = /^\s*```(\w*)\s*$/.exec(line);
    if (fenceMatch) {
      if (fence === null) {
        flushParagraph(`b${lineIndex}`);
        fence = fenceMatch[1] || '';
        fenceLines = [];
      } else {
        parsed.push({ type: 'code', key: `code-${lineIndex}`, code: fenceLines.join('\n') });
        fence = null;
        fenceLines = [];
      }
      continue;
    }
    if (fence !== null) {
      fenceLines.push(line);
      continue;
    }
    buffer.push(line);
  }
  if (fence !== null) {
    parsed.push({ type: 'code', key: 'code-open', code: fenceLines.join('\n') });
  }
  flushParagraph('tail');
  // Position-based keys survive a fence opening (which used to renumber every earlier block and
  // remount the whole message). A completed prefix keeps its keys as the stream grows.
  parsed.forEach((block, index) => {
    block.key = `md-${keyOffset + index}`;
  });
  markdownBlocksCache.set(cacheKey, parsed);
  if (markdownBlocksCache.size > MARKDOWN_CACHE_MAX) {
    const oldest = markdownBlocksCache.keys().next();
    if (!oldest.done) markdownBlocksCache.delete(oldest.value);
  }
  return parsed;
}


/** A message parsed so far, with the prefix that can never change again. */
export interface AmMarkdownParseProgress {
  /** The text this progress was computed from. */
  text: string;
  /** Code-unit offset where finished blocks end; always a line start outside a fence. */
  safeEnd: number;
  /** Blocks parsed from `text.slice(0, safeEnd)`; object identity survives growth. */
  stable: AmMarkdownBlock[];
  /** `stable` plus the blocks of the still-changing tail. */
  blocks: AmMarkdownBlock[];
}


/**
 * The last line start at which the text can no longer change: after a blank line outside a
 * fenced code block, or after the closing fence. Everything before it is a finished block.
 */
function lastSafeEnd(text: string, from: number): number {
  let fence: string | null = null;
  let safe = from;
  let lineStart = from;
  for (;;) {
    const newline = text.indexOf('\n', lineStart);
    if (newline < 0) break;
    const line = text.slice(lineStart, newline);
    const fenceMatch = /^\s*```(\w*)\s*$/.exec(line);
    if (fenceMatch) {
      if (fence === null) {
        fence = fenceMatch[1] || '';
      } else {
        fence = null;
        safe = newline + 1;
      }
    } else if (fence === null && line.length === 0) {
      safe = newline + 1;
    }
    lineStart = newline + 1;
  }
  return safe;
}


/**
 * Incrementally parses a growing answer. `previous` is the progress from the last render; when
 * the text only grew, finished blocks keep their identity and only the tail is parsed again.
 */
export function parseMarkdownProgress(
  text: string,
  previous?: AmMarkdownParseProgress | null,
): AmMarkdownParseProgress {
  const raw = String(text ?? '');
  if (previous && raw.startsWith(previous.text)) {
    let safeEnd = previous.safeEnd;
    let stable = previous.stable;
    const grownTo = lastSafeEnd(raw, safeEnd);
    if (grownTo > safeEnd) {
      stable = stable.concat(parseMarkdownBlocks(raw.slice(safeEnd, grownTo), stable.length));
      safeEnd = grownTo;
    }
    const tail = parseMarkdownBlocks(raw.slice(safeEnd), stable.length);
    return { text: raw, safeEnd, stable, blocks: stable.concat(tail) };
  }
  const safeEnd = lastSafeEnd(raw, 0);
  const stable = safeEnd > 0 ? parseMarkdownBlocks(raw.slice(0, safeEnd), 0) : [];
  const tail = parseMarkdownBlocks(raw.slice(safeEnd), stable.length);
  return { text: raw, safeEnd, stable, blocks: stable.concat(tail) };
}


export function renderTokens(tokens: Array<string | AmInlineToken>, keyPrefix: string): AmNode[] {
  return tokens.map((tok, index) => {
    if (typeof tok === 'string') return tok;
    if (tok.t === 'code') return h('code', { key: `${keyPrefix}-${index}` }, tok.v);
    if (tok.t === 'bold') return h('strong', { key: `${keyPrefix}-${index}` }, tok.v);
    return h(
      'a',
      { key: `${keyPrefix}-${index}`, href: tok.href, target: '_blank', rel: 'noreferrer' },
      tok.v,
    );
  });
}


export function CopyCodeButton(props: { code: string }) {
  const [copied, setCopied] = React.useState(false);
  const copy = () => {
    try {
      void navigator?.clipboard?.writeText?.(props.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard may be unavailable in headless contexts.
    }
  };
  return h(
    'button',
    { type: 'button', className: 'am-code-copy', title: tr('chat.copyCode'), onClick: copy },
    copied ? tr('chat.copied') : tr('chat.copy'),
  );
}


/**
 * The trailing caret is injected into the last rendered block so a streaming answer keeps its
 * cursor exactly where the next token will land, instead of dropping it on a new line.
 */
function streamCaret(key: string): AmNode {
  return h('span', { key, className: 'am-stream-caret', 'aria-hidden': 'true' });
}


/** One finished block; memoized so an already-rendered prefix costs no DOM work per frame. */
const MarkdownBlockInner = function MarkdownBlock(props: {
  block: AmMarkdownBlock;
  caret: boolean;
}) {
  const block = props.block;
  if (block.type === 'code') {
    return h(
      'div',
      { className: 'am-code-wrap' },
      h('pre', null, h('code', null, block.code, props.caret ? streamCaret('stream-caret') : null)),
      h(CopyCodeButton, { code: block.code }),
    );
  }
  if (block.type === 'hr') {
    return h('hr');
  }
  if (block.type === 'heading') {
    const tag = `h${block.level}`;
    return h(
      tag,
      null,
      ...renderTokens(block.lines[0] || [], `${block.key}-h`),
      props.caret ? streamCaret('stream-caret') : null,
    );
  }
  if (block.type === 'list') {
    const tag = block.ordered ? 'ol' : 'ul';
    const lastLine = block.lines.length - 1;
    return h(
      tag,
      null,
      ...block.lines.map((lineTokens, lineIndex) =>
        h(
          'li',
          { key: `${block.key}-${lineIndex}` },
          ...renderTokens(lineTokens, `${block.key}-${lineIndex}`),
          props.caret && lineIndex === lastLine ? streamCaret('stream-caret') : null,
        ),
      ),
    );
  }
  if (block.type === 'quote') {
    return h(
      'blockquote',
      null,
      ...block.lines.map((lineTokens, lineIndex) =>
        lineIndex === 0
          ? renderTokens(lineTokens, `${block.key}-${lineIndex}`)
          : h(
              React.Fragment,
              { key: `${block.key}-${lineIndex}` },
              h('br'),
              ...renderTokens(lineTokens, `${block.key}-${lineIndex}`),
            ),
      ),
      props.caret ? streamCaret('stream-caret') : null,
    );
  }
  return h(
    'p',
    null,
    ...block.lines.map((lineTokens, lineIndex) =>
      lineIndex === 0
        ? renderTokens(lineTokens, `${block.key}-${lineIndex}`)
        : h(
            React.Fragment,
            { key: `${block.key}-${lineIndex}` },
            h('br'),
            ...renderTokens(lineTokens, `${block.key}-${lineIndex}`),
          ),
    ),
    props.caret ? streamCaret('stream-caret') : null,
  );
};

// Lazy memo: React only exists after the host factory calls setReact(), so wrapping eagerly at
// module scope would touch React before it is set. The wrapper is created on first use instead.
let markdownBlockMemo: typeof MarkdownBlockInner | null = null;
export function getMarkdownBlock(): typeof MarkdownBlockInner {
  return (markdownBlockMemo ??= memoComponent(MarkdownBlockInner));
}


const MarkdownInner = function Markdown(props: { text: string; streaming?: boolean }) {
  const progressRef = React.useRef<AmMarkdownParseProgress | null>(null);
  const HostMarkdownText = getHostMarkdownText();
  if (HostMarkdownText) {
    if (!props.text && props.streaming) {
      return h('div', { className: 'am-md' }, h('p', null, streamCaret('stream-caret')));
    }
    // The host parser only freezes finished blocks and re-parses the tail while `streaming` is
    // set; without it every revealed frame re-parses the whole answer and re-renders its code
    // fences and math. The caret rides on that flag: a sibling span would land on the next line.
    return h(
      'div',
      { className: 'am-md-host' },
      h(HostMarkdownText, {
        text: props.text,
        streaming: Boolean(props.streaming),
        labels: HOST_MARKDOWN_LABELS,
      }),
    );
  }
  const progress = parseMarkdownProgress(props.text, progressRef.current);
  progressRef.current = progress;
  if (progress.blocks.length === 0 && props.streaming) {
    return h('div', { className: 'am-md' }, h('p', null, streamCaret('stream-caret')));
  }
  const lastIndex = progress.blocks.length - 1;
  return h(
    'div',
    { className: 'am-md' },
    ...progress.blocks.map((block, index) =>
      h(getMarkdownBlock(), {
        key: block.key,
        block,
        caret: Boolean(props.streaming) && index === lastIndex,
      }),
    ),
  );
};

// Lazy memo: React only exists after the host factory calls setReact(), so wrapping eagerly at
// module scope would touch React before it is set. The wrapper is created on first use instead.
let markdownMemo: typeof MarkdownInner | null = null;
export function getMarkdown(): typeof MarkdownInner {
  return (markdownMemo ??= memoComponent(MarkdownInner));
}


const ThoughtBlockInner = function ThoughtBlock(props: {
  text: string;
  defaultOpen?: boolean;
  streaming?: boolean;
  streamKey?: string;
}) {
  // Expanded inside the execution log (defaultOpen) so one click on the log reveals the whole record.
  const [open, setOpen] = React.useState(Boolean(props.defaultOpen));
  const [, setTick] = React.useState(0);
  const liveKey = open && props.streaming && props.streamKey ? props.streamKey : '';
  React.useEffect(() => {
    if (!liveKey) return undefined;
    const unsubscribe = subscribeStream(liveKey, () => setTick((n) => n + 1));
    return () => unsubscribe();
  }, [liveKey]);
  let displayText = props.text;
  if (open && props.streamKey) {
    seedStreamText(props.streamKey, props.text);
    const live = readStreamText(props.streamKey);
    if (live.length >= props.text.length) displayText = live;
  }
  const DisclosureRow = hostUiComponent('DisclosureRow');
  if (DisclosureRow) {
    // The native thinking row: chevron and shimmer come from the host, so the label carries no glyph.
    return hostEl(DisclosureRow, {
      className: 'am-think',
      icon: null,
      title: props.streaming ? tr('chat.thinkingLive') : tr('chat.thinkingFinished'),
      open,
      expandable: true,
      expandOnRowClick: true,
      running: Boolean(props.streaming),
      onToggle: () => setOpen((v) => !v),
    }, open ? h('div', { className: 'am-think-body' }, displayText) : null);
  }
  const label = props.streaming
    ? open
      ? tr('chat.thinkingOpen')
      : tr('chat.thinkingClosed')
    : open
      ? tr('chat.thinkingCollapse')
      : tr('chat.thinkingDone');
  return h(
    'div',
    { className: 'am-think' },
    h(
      'button',
      { type: 'button', className: 'am-think-toggle', onClick: () => setOpen((v) => !v) },
      label,
    ),
    open ? h('div', { className: 'am-think-body' }, displayText) : null,
  );
};

// Lazy memo: React only exists after the host factory calls setReact(), so wrapping eagerly at
// module scope would touch React before it is set. The wrapper is created on first use instead.
let thoughtMemo: typeof ThoughtBlockInner | null = null;
export function getThoughtBlock(): typeof ThoughtBlockInner {
  return (thoughtMemo ??= memoComponent(ThoughtBlockInner));
}
