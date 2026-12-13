/**
 * markdown tokenizer/blocks and the copy-code control.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmInlineToken, AmMarkdownBlock } from './ui-composer-types.js';
import type { AmNode } from './ui-types.js';
import { h, memoComponent, React } from './runtime.js';

/** Small markdown subset with 512-entry LRU parse cache and one-click code copy. */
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


export function parseMarkdownBlocks(rawText: string): AmMarkdownBlock[] {
  const key = String(rawText || '');
  const hit = markdownBlocksCache.get(key);
  if (hit) {
    markdownBlocksCache.delete(key);
    markdownBlocksCache.set(key, hit);
    return hit;
  }
  const parsed: AmMarkdownBlock[] = [];
  const lines = key.split('\n');
  let buffer: string[] = [];
  let fence: string | null = null;
  let fenceLines: string[] = [];
  const flushParagraph = (keyPrefix: string): void => {
    if (buffer.length === 0) return;
    const paragraphs = buffer.join('\n').split(/\n{2,}/);
    for (const [pIndex, para] of paragraphs.entries()) {
      const pieces = para.split('\n');
      parsed.push({
        type: 'para',
        key: `${keyPrefix}-p${pIndex}`,
        lines: pieces.map((piece) => tokenizeInline(piece)),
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
  markdownBlocksCache.set(key, parsed);
  if (markdownBlocksCache.size > MARKDOWN_CACHE_MAX) {
    const oldest = markdownBlocksCache.keys().next();
    if (!oldest.done) markdownBlocksCache.delete(oldest.value);
  }
  return parsed;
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


const MarkdownInner = function Markdown(props: { text: string; streaming?: boolean }) {
  const parsed = parseMarkdownBlocks(props.text);
  if (parsed.length === 0 && props.streaming) {
    return h('div', { className: 'am-md' }, h('p', null, streamCaret('stream-caret')));
  }
  const blocks = parsed.map((block, index) => {
    const last = index === parsed.length - 1;
    const caret = props.streaming && last ? streamCaret('stream-caret') : null;
    if (block.type === 'code') {
      return h(
        'div',
        { key: block.key, className: 'am-code-wrap' },
        h('pre', null, h('code', null, block.code, caret)),
        h(CopyCodeButton, { code: block.code }),
      );
    }
    return h(
      'p',
      { key: block.key },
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
      caret,
    );
  });
  return h('div', { className: 'am-md' }, ...blocks);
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

