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
import { h, memoComponent, React } from './runtime.js';

/** Small markdown subset with an LRU parse cache and one-click code copy. */
const MARKDOWN_CACHE_MAX = 512;

const markdownBlocksCache = new Map<string, AmMarkdownBlock[]>();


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
      const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token)!;
      tokens.push({ t: 'link', v: link[1], href: link[2] });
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
    while (buffer.length > 0 && buffer[buffer.length - 1] === '') buffer.pop();
    if (buffer.length === 0) return;
    const paragraphs = buffer.join('\n').split(/\n{2,}/);
    for (const [pIndex, para] of paragraphs.entries()) {
      if (para.length === 0) continue;
      const pieces = para.split('\n');
      // A blank line directly after a closed fence enters the buffer as a leading empty line; it
      // separates blocks and must not become a line break at the top of the next paragraph.
      let firstLine = 0;
      while (firstLine < pieces.length && pieces[firstLine].length === 0) firstLine += 1;
      if (firstLine === pieces.length) continue;
      parsed.push({
        type: 'para',
        key: `${keyPrefix}-p${pIndex}`,
        lines: pieces.slice(firstLine).map((piece) => tokenizeInline(piece)),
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
      navigator?.clipboard?.writeText?.(props.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard may be unavailable in headless contexts.
    }
  };
  return h(
    'button',
    { type: 'button', className: 'am-code-copy', title: '复制代码', onClick: copy },
    copied ? '已复制' : '复制',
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


const ThoughtBlockInner = function ThoughtBlock(props: { text: string; defaultOpen?: boolean }) {
  // Expanded inside the execution log (defaultOpen) so one click on the log reveals the whole record.
  const [open, setOpen] = React.useState(Boolean(props.defaultOpen));
  return h(
    'div',
    { className: 'am-think' },
    h(
      'button',
      { type: 'button', className: 'am-think-toggle', onClick: () => setOpen((v) => !v) },
      open ? '▾ 收起思考过程' : '▸ 已思考',
    ),
    open ? h('div', { className: 'am-think-body' }, props.text) : null,
  );
};

// Lazy memo: React only exists after the host factory calls setReact(), so wrapping eagerly at
// module scope would touch React before it is set. The wrapper is created on first use instead.
let thoughtMemo: typeof ThoughtBlockInner | null = null;
export function getThoughtBlock(): typeof ThoughtBlockInner {
  return (thoughtMemo ??= memoComponent(ThoughtBlockInner));
}
