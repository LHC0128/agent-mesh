/** Pure ACP timeline projections. Never mutate or discard the original records. */
import type { AmChatMessage } from '../ui-composer-types.js';
import type { AmPlanEntry } from '../ui-models.js';

const PANEL_NOTICE_KINDS: ReadonlySet<string> = new Set(['swarm_receipt', 'panel_notice', 'handoff_receipt', 'agent_switch', 'swarm_wake']);
const LEGACY_PANEL_NOTICE_PATTERN =
  /^(?:已向 |已发送至 |已启动 Swarm |预检通过|预检未通过|已合并到 |合并失败)/;

function isPanelNotice(message: AmChatMessage): boolean {
  if (message.role !== 'tool' || message.toolCallId) return false;
  if (message.kind && PANEL_NOTICE_KINDS.has(message.kind)) return true;
  return LEGACY_PANEL_NOTICE_PATTERN.test(message.text.trim());
}

/**
 * Low-level agent activity belongs in the collapsed execution log. Agent-emitted tool calls,
 * ACP permission events, and legacy restored tool rows fold into the execution log; active
 * `ask_user` prompts render in `ApprovalQueueRows`. Only the panel's own status notices
 * (e.g. "已向 @x 派发任务", "已合并到 ...") stay directly in the timeline.
 */
function isLowLevelRecord(message: AmChatMessage): boolean {
  if (message.role === 'thought') return true;
  return message.role === 'tool' && !isPanelNotice(message);
}

export function projectPlan(entries: readonly AmPlanEntry[]) {
  const done = entries.filter((entry) => entry.status === 'completed').length;
  const active = entries.find((entry) => entry.status === 'in_progress');
  return { done, total: entries.length, active: clip(active?.content, 24) };
}

export function toolState(status?: string) {
  if (status === 'failed' || status === 'error') return 'failed';
  if (status === 'pending' || status === 'in_progress') return 'running';
  return status === 'completed' ? 'completed' : 'unknown';
}

// Counts describe ACP calls, not successful commands, files or changed lines.
type ToolKind = 'read' | 'edit' | 'execute' | 'search' | 'fetch';
function toolKind(kind?: string): ToolKind | null {
  switch (kind) {
    case 'read': case 'edit': case 'execute': case 'search': case 'fetch': return kind;
    default: return null;
  }
}

export function projectActivity(entries: readonly AmChatMessage[]) {
  let tools = 0;
  let failed = 0;
  const counts = new Map<ToolKind, number>();
  for (const record of entries) {
    if (record.role !== 'tool') continue;
    tools += 1;
    if (toolState(record.status) === 'failed') failed += 1;
    const kind = toolKind(record.kind);
    if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const groups = Array.from(counts, ([kind, count]) => ({ kind, count }))
    .sort((a, b) => b.count - a.count).slice(0, 2);
  const remaining = entries.length - groups.reduce((n, group) => n + group.count, 0);
  return { tools, failed, groups, remaining };
}

export interface AmTranscriptLogItem extends ReturnType<typeof projectActivity> {
  kind: 'log';
  key: string;
  entries: AmChatMessage[];
}

export interface AmTranscriptMessageItem {
  kind: 'message';
  key: string;
  message: AmChatMessage;
}

export type AmTranscriptItem = AmTranscriptLogItem | AmTranscriptMessageItem;


/**
 * Folds every contiguous run of low-level records (tool calls and thinking) into one collapsible
 * log item, so a turn shows its answers instead of dozens of raw tool rows.
 *
 * The key is the first record's id: while a burst is still streaming, the item keeps its identity,
 * so React keeps the user's expanded/collapsed choice instead of remounting the log.
 */
export function groupTranscriptItems(messages: AmChatMessage[]): AmTranscriptItem[] {
  const items: AmTranscriptItem[] = [];
  let burst: AmChatMessage[] = [];
  const flush = (): void => {
    const first = burst[0];
    if (first === undefined) return;
    items.push({
      kind: 'log',
      key: `log:${first.id}`,
      entries: burst,
      ...projectActivity(burst),
    });
    burst = [];
  };
  for (const message of messages) {
    if (isLowLevelRecord(message)) {
      burst.push(message);
      continue;
    }
    flush();
    items.push({ kind: 'message', key: `msg:${message.id}`, message });
  }
  flush();
  return items;
}


/** One user prompt plus every answer/record that belongs to it. */
export interface AmTurnView {
  key: string;
  items: AmTranscriptItem[];
  user?: AmChatMessage;
}


/** Rows the panel writes around an in-place Agent switch or swarm wake; they are boundaries, not agent output. */
const AGENT_SWITCH_KINDS: ReadonlySet<string> = new Set(['agent_switch', 'handoff_receipt', 'swarm_wake']);

/**
 * Groups timeline items into turns. A user message always starts a new turn, and so does an
 * in-place Agent switch or swarm wake divider; records that arrive without a preceding prompt
 * (a panel notice, a restored error) form their own leading turn, so no message is ever dropped.
 */
export function groupTranscriptTurns(items: AmTranscriptItem[]): AmTurnView[] {
  const turns: AmTurnView[] = [];
  for (const item of items) {
    const user = item.kind === 'message' && item.message.role === 'user' ? item.message : null;
    const divider = item.kind === 'message' && (item.message.kind === 'agent_switch' || item.message.kind === 'swarm_wake');
    let turn = turns[turns.length - 1];
    if (!turn || user || divider) {
      turn = { key: `turn:${item.key}`, items: [] };
      turns.push(turn);
    }
    turn.items.push(item);
    if (user) turn.user = user;
  }
  return turns;
}


export interface AmTurnSummary {
  tools: number;
  failed: number;
  chars: number;
  errored: boolean;
}


/** What the turn actually did, used by the completion row ("结果摘要"). */
export function summarizeTurn(turn: AmTurnView): AmTurnSummary {
  const summary: AmTurnSummary = { tools: 0, failed: 0, chars: 0, errored: false };
  for (const item of turn.items) {
    if (item.kind === 'log') {
      summary.tools += item.tools;
      summary.failed += item.failed;
      continue;
    }
    const message = item.message;
    if (message.role === 'assistant') {
      summary.chars += message.text.length;
    } else if (message.role === 'error') {
      summary.errored = true;
    }
  }
  return summary;
}


/** Turns that already produced something worth a completion row (a bare prompt is not a task). */
export function turnHasOutcome(turn: AmTurnView): boolean {
  return turn.items.some(
    (item) => item.kind === 'log' ||
      (item.message.role !== 'user' && item.message.kind !== 'swarm_receipt' &&
        !AGENT_SWITCH_KINDS.has(item.message.kind ?? '')),
  );
}


export function clip(value: unknown, max: number): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const chars = Array.from(text.slice(0, max * 2 + 1));
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : text;
}
