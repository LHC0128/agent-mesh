/**
 * Body of an expanded tool call. ACP `diff` items go to the host DiffBlock (real +/- lines with
 * context), a command's output to the host TerminalBlock and other text to the host CodeBlock.
 * When the host lacks a primitive the row keeps the plain-text summary body it always had.
 */
import type { AmNode } from '../ui-types.js';
import { h, hostEl, hostUiComponent } from '../runtime.js';
import { CODE_TOOLBAR_LABELS, diffBlockLabels, terminalBlockLabels } from '../host-ui.js';
import { tr } from '../i18n/index.js';

/** Text output beyond this is cut: the card is a preview, the agent's own log has the rest. */
const TOOL_TEXT_PREVIEW_MAX = 20_000;

interface AcpDiff { path: string; oldText: string | null; newText: string }

function asDiff(item: Record<string, unknown>): AcpDiff | null {
  if (item.type !== 'diff' || typeof item.path !== 'string' || typeof item.newText !== 'string') return null;
  return { path: item.path, oldText: typeof item.oldText === 'string' ? item.oldText : null, newText: item.newText };
}

function asText(item: Record<string, unknown>): string | null {
  if (item.type !== 'content' || !item.content || typeof item.content !== 'object') return null;
  const inner = item.content as Record<string, unknown>;
  if (inner.type !== 'text' || typeof inner.text !== 'string' || !inner.text) return null;
  return inner.text.length > TOOL_TEXT_PREVIEW_MAX ? `${inner.text.slice(0, TOOL_TEXT_PREVIEW_MAX)}\n…` : inner.text;
}

/** Host cards for the content array, or null when the host cannot render all of it. */
function hostToolCards(content: unknown): AmNode[] | null {
  if (!Array.isArray(content)) return null;
  const items = content.filter((raw): raw is Record<string, unknown> => Boolean(raw) && typeof raw === 'object');
  const diffsPresent = items.some((item) => asDiff(item));
  const textPresent = items.some((item) => asText(item) !== null);
  const DiffBlock = hostUiComponent('DiffBlock');
  const CodeBlock = hostUiComponent('CodeBlock');
  // All or nothing: a row that drew some cards and dropped the rest would hide output.
  if ((!diffsPresent && !textPresent) || (diffsPresent && !DiffBlock) || (textPresent && !CodeBlock)) return null;
  const cards: AmNode[] = [];
  let diffs: AcpDiff[] = [];
  const flushDiffs = (): void => {
    if (diffs.length && DiffBlock) {
      cards.push(hostEl(DiffBlock, { key: `diff-${cards.length}`, diffs, labels: diffBlockLabels(), className: 'am-tool-diff' }));
    }
    diffs = [];
  };
  for (const item of items) {
    const diff = asDiff(item);
    if (diff) {
      diffs.push(diff);
      continue;
    }
    flushDiffs();
    const text = asText(item);
    if (text === null || !CodeBlock) continue;
    cards.push(hostEl(CodeBlock, {
      key: `text-${cards.length}`, code: text, className: 'am-tool-code',
      copyLabel: tr('chat.copy'), copiedLabel: tr('chat.copied'), toolbarLabels: CODE_TOOLBAR_LABELS,
    }));
  }
  flushDiffs();
  return cards;
}

/**
 * An ACP `execute` call with only text output reads as a terminal: the tool title is the command
 * line the agent ran. ACP carries no exit code, so a failed call shows the host's "no exit code".
 */
function hostTerminalCard(props: ToolResultProps): AmNode | null {
  const TerminalBlock = hostUiComponent('TerminalBlock');
  if (!TerminalBlock || props.kind !== 'execute' || !Array.isArray(props.content)) return null;
  const items = props.content.filter((raw): raw is Record<string, unknown> => Boolean(raw) && typeof raw === 'object');
  if (items.some((item) => asDiff(item))) return null;
  const output = items.map(asText).filter((text): text is string => text !== null).join('\n');
  const running = props.status === 'in_progress' || props.status === 'pending';
  return hostEl(TerminalBlock, {
    command: props.title || '', output, running, className: 'am-tool-terminal',
    ...(props.status === 'failed' ? { exitCode: null } : {}),
    labels: terminalBlockLabels(),
  });
}

export interface ToolResultProps {
  content: unknown;
  fallback: string;
  /** ACP tool kind; `execute` renders as a terminal. */
  kind?: string;
  title?: string;
  status?: string;
}

/** Hook-free; called inline so the fallback `<pre>` stays part of the row's own tree. */
export function renderToolResult(props: ToolResultProps): AmNode {
  const terminal = hostTerminalCard(props);
  if (terminal) return h('div', { className: 'am-tool-rich' }, terminal);
  const cards = hostToolCards(props.content);
  return cards
    ? h('div', { className: 'am-tool-rich' }, ...cards)
    : h('pre', { className: 'am-tool-detail' }, props.fallback);
}
