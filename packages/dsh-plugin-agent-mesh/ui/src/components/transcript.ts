/**
 * transcript rows: plan blocks, the message timeline and the collapsible execution log.
 * Raw tool calls and thinking fold into one collapsed area per burst so answers stay readable.
 *
 * The timeline is grouped into turns (one user prompt plus everything the agent did for it),
 * which is what establishes the visual hierarchy: turns sit far apart, records inside a turn
 * stay close together. A turn owns its live status while it runs and its completion summary
 * once it stops.
 */
import type { AmPlanEntry } from '../ui-models.js';
import { h, hostEl, hostUiComponent, memoComponent, React } from '../runtime.js';
import type { HostStateDotState } from '../runtime.js';
import { useMeshStore } from '../store.js';
import type { SwarmDetailView } from '../contracts.js';
import { withBoardResults } from '../swarm-results.js';
import { glyph, shimmerText, stateDot } from '../host-ui.js';
import { renderToolResult } from './tool-result.js';
import { measuredTurnDuration, noteTurnActive, noteTurnFinished, turnStartedAt } from '../turn-timer.js';
import { readStreamText, seedStreamText, streamBacklog, subscribeStream } from '../stream-reveal.js';
import type { AmChatMessage } from '../ui-composer-types.js';
import { getMarkdown, getThoughtBlock } from '../markdown.js';
import { AgentFace, AgentLogo } from '../marks.js';
import { runningScene } from '../portrait-state.js';
import { describeToolContent } from '../prompt.js';
import type { AmNode } from '../ui-types.js';
import { renderSystemAwareMarkdown, renderSystemAwareText } from './swarm-wrappers.js';
import { SwarmWakeDivider } from './swarm-context-cards.js';
import { tr } from '../i18n/index.js';

import {
  clip, groupTranscriptItems, groupTranscriptTurns, projectActivity, projectPlan,
  summarizeTurn, toolState, turnHasOutcome,
} from '../projection/transcript.js';
import type { AmTranscriptItem, AmTurnSummary, AmTurnView } from '../projection/transcript.js';

export { groupTranscriptItems, groupTranscriptTurns };

export function PlanBlock(props: { entries?: AmPlanEntry[] }) {
  const entries = props.entries || [];
  const [open, setOpen] = React.useState<boolean>(() =>
    typeof matchMedia === 'undefined' || !matchMedia('(max-width: 560px)').matches);
  if (entries.length === 0) return null;
  const { done, total, active } = projectPlan(entries);
  const progress = tr('chat.planProgress', { done, total });
  const title = !open && active ? `${progress} · ${active}` : progress;
  const onToggle = () => setOpen((value) => !value);
  const DisclosureRow = hostUiComponent('DisclosureRow');
  return h(
    'div',
    { className: 'am-plan' },
    DisclosureRow
      ? hostEl(DisclosureRow, { className: 'am-plan-disclosure', icon: null, title, open, expandable: true, expandOnRowClick: true, onToggle })
      : h('button', { type: 'button', className: 'am-plan-head', 'aria-expanded': open, onClick: onToggle }, title, h('span', null, open ? '▾' : '▸')),
    open
      ? entries.map((entry, index) =>
          h(
            'div',
            {
              key: index,
              className: 'am-plan-item',
              'data-status': entry.status || 'pending',
            },
            h(
              'span',
              null,
              stateDot(
                entry.status === 'completed' ? 'done' : entry.status === 'in_progress' ? 'ongoing' : 'idle',
                entry.status === 'completed' ? '✓' : entry.status === 'in_progress' ? '◐' : '○',
                { appearance: 'step', size: 12 },
              ),
            ),
            h('span', null, entry.content),
          ),
        )
      : null,
  );
}


/** Short, human duration: 640ms / 8.4s / 2m 05s. */
function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}


function formatChars(count: number): string {
  if (count < 1000) return String(count);
  return `${(count / 1000).toFixed(count < 10_000 ? 1 : 0)}k`;
}


/** The live phase label: what the agent is doing right now inside this turn. */
function describeLivePhase(turn: AmTurnView): string {
  const last = turn.items[turn.items.length - 1];
  const record =
    last?.kind === 'log'
      ? last.entries[last.entries.length - 1]
      : last?.kind === 'message'
        ? last.message
        : null;
  if (!record) return tr('chat.thinking');
  if (record.role === 'assistant') {
    return record.streaming ? tr('chat.streamingReply') : tr('chat.wrappingUp');
  }
  if (record.role === 'tool') {
    if (toolState(record.status) === 'running') {
      return tr('chat.executing', { text: clip(record.text, 40) });
    }
    return tr('chat.processingResult');
  }
  if (record.role === 'thought') return tr('chat.thinking');
  return tr('chat.generatingReply');
}


/**
 * The prompt that opened the turn is its timer key: it stays identical across pane switches, so a
 * remounted transcript finds the clock that is already running instead of starting a new one.
 */
function turnTimerKey(turn: AmTurnView): string {
  return turn.user?.id || turn.key;
}


/** The blinking caret that makes a streaming answer read as live output, even on its last line. */
function StreamingCaret() {
  return h('span', { className: 'am-stream-caret', 'aria-hidden': 'true' });
}


/**
 * The live answer body. This is the only component that repaints per animation frame while an
 * answer streams: the store pushes the newest text into the reveal clock, and the clock notifies
 * exactly these subscribers. The rest of the conversation tree stays untouched between tokens,
 * which is what removes the render stutter that came with a store notification per chunk.
 */
function StreamingAnswer(props: {
  scope: string;
  message: AmChatMessage;
  /** The transport is still appending to this answer. */
  active: boolean;
  onGrow?: () => void;
}) {
  const [, setTick] = React.useState(0);
  // One clock per message: a turn can stream several answers around tool calls, and they must
  // never share a reveal cursor.
  const streamKey = `${props.scope}\u0000${props.message.id}`;
  React.useEffect(() => {
    const unsubscribe = subscribeStream(streamKey, () => setTick((tick) => tick + 1));
    return () => unsubscribe();
  }, [streamKey]);
  // Seeding during render keeps the first paint complete even before the clock ticks: a restored
  // transcript, a fresh mount, or a host without requestAnimationFrame must never show less text
  // than already arrived.
  seedStreamText(streamKey, props.message.text);
  const text = readStreamText(streamKey);
  // A finished turn can still have a few queued characters. The row keeps the clock until they
  // are on screen, so completion never snaps the last line forward.
  const typing = props.active || streamBacklog(streamKey) > 0;
  // Runs after the growth reached the DOM, so the pane can follow the last line without measuring
  // inside React's commit phase.
  React.useEffect(() => {
    props.onGrow?.();
  });
  const nodes = renderSystemAwareMarkdown(text, getMarkdown(), typing);
  return nodes.length === 1 ? nodes[0] : h(React.Fragment, null, ...nodes);
}


/** Three-dot typing indicator used before the first token of a turn arrives. */
function TypingDots(props: { label: string; liveMs?: number }) {
  return h(
    'span',
    { className: 'am-typing' },
    stateDot('ongoing', h(
      'span',
      { className: 'am-typing-dots', 'aria-hidden': 'true' },
      h('span'),
      h('span'),
      h('span'),
    )),
    shimmerText(props.label, true, 'am-typing-label'),
    props.liveMs && props.liveMs > 0
      ? h('span', { className: 'am-turn-status-time' }, formatDuration(props.liveMs))
      : null,
  );
}


function TurnCompletion(props: { summary: AmTurnSummary; durationMs?: number }) {
  const failed = props.summary.errored || props.summary.failed > 0;
  const parts: AmNode[] = [
    h('span', { className: 'am-turn-done-mark', 'aria-hidden': 'true' }, failed ? '!' : '✓'),
    h('span', { className: 'am-turn-done-title' }, failed ? tr('chat.runFailed') : tr('chat.runDone')),
  ];
  const append = (text: string): void => {
    parts.push(h('span', { className: 'am-turn-done-sep', 'aria-hidden': 'true' }, '·'));
    parts.push(h('span', null, text));
  };
  if (props.durationMs && props.durationMs > 0) append(tr('chat.elapsed', { duration: formatDuration(props.durationMs) }));
  if (props.summary.tools > 0) append(tr('chat.toolCount', { count: props.summary.tools }));
  if (props.summary.failed > 0) append(tr('chat.failedCount', { count: props.summary.failed }));
  if (props.summary.chars > 0) append(tr('chat.replyChars', { chars: formatChars(props.summary.chars) }));
  return h(
    'div',
    {
      className: 'am-turn-done',
      'data-state': failed ? 'failed' : 'done',
      role: 'status',
    },
    ...parts,
  );
}


/**
 * The turn's running state: phase label, spinner and the elapsed time ticking upward. The clock
 * lives here, not in TranscriptView: a 500 ms repaint of the whole transcript was a periodic
 * stutter for every second a turn was running.
 */
function TurnRunning(props: {
  turn: AmTurnView;
  adapterId: string;
  startedAt?: number;
  phase?: string;
  waitingApproval?: boolean;
}) {
  const [, setClock] = React.useState(0);
  React.useEffect(() => {
    if (props.startedAt === undefined) return undefined;
    const timer = globalThis.setInterval(() => setClock(Date.now()), 500);
    return () => globalThis.clearInterval(timer);
  }, [props.startedAt]);
  const liveMs = props.startedAt === undefined ? 0 : Math.max(0, Date.now() - props.startedAt);
  const waitingApproval = Boolean(props.waitingApproval);
  const phase = props.phase || (waitingApproval ? tr('chat.awaitingYourApproval') : describeLivePhase(props.turn));
  if (waitingApproval) {
    return h(
      'div',
      {
        className: 'am-turn-status',
        'data-waiting-approval': 'true',
        role: 'status',
        'aria-live': 'polite',
      },
      h('span', { className: 'am-turn-status-wait-dot', 'aria-hidden': 'true' }),
      h('span', { className: 'am-turn-status-phase' }, phase),
      liveMs > 0
        ? h('span', { className: 'am-turn-status-time' }, formatDuration(liveMs))
        : null,
    );
  }
  if (!turnHasOutcome(props.turn)) {
    return h(
      'div',
      { className: 'am-msg assistant', 'data-typing': 'true' },
      h('span', { className: 'am-msg-face' }, h(AgentFace, { adapterId: props.adapterId, scene: 'thinking', size: 32 })),
      h('div', { className: 'am-msg-body' }, h(TypingDots, { label: phase, liveMs })),
    );
  }
  return h(
    'div',
    { className: 'am-turn-status', role: 'status', 'aria-live': 'polite' },
    stateDot('ongoing', h('span', { className: 'am-typing-pulse', 'aria-hidden': 'true' })),
    shimmerText(phase, true, 'am-turn-status-phase'),
    liveMs > 0
      ? h('span', { className: 'am-turn-status-time' }, formatDuration(liveMs))
      : null,
  );
}


function sameTurnItem(a: AmTranscriptItem, b: AmTranscriptItem): boolean {
  if (a === b) return true;
  if (a.kind !== b.kind || a.key !== b.key) return false;
  if (a.kind === 'message' && b.kind === 'message') return a.message === b.message;
  if (a.kind === 'log' && b.kind === 'log') {
    if (a.failed !== b.failed || a.entries.length !== b.entries.length) return false;
    for (let i = 0; i < a.entries.length; i += 1) {
      if (a.entries[i] !== b.entries[i]) return false;
    }
    return true;
  }
  return false;
}

function sameTurn(a: AmTurnView, b: AmTurnView): boolean {
  if (a === b) return true;
  if (a.key !== b.key || a.user !== b.user || a.items.length !== b.items.length) return false;
  for (const [i, item] of a.items.entries()) {
    const other = b.items[i];
    if (!other || !sameTurnItem(item, other)) return false;
  }
  return true;
}

interface TurnBlockProps {
  turn: AmTurnView;
  adapterId: string;
  streamScope: string;
  completed: WeakMap<AmChatMessage, AmNode[]>;
  isLast: boolean;
  isActive: boolean;
  busy: boolean;
  runningKey: string;
  lastItemKey: string;
  startedAt?: number;
  phase?: string;
  waitingApproval: boolean;
  idleLabel?: string;
  lastTurnDuration?: number;
  hasRewind: boolean;
  showRewind: boolean;
  onRewind: (message: AmChatMessage) => void;
  onGrow: () => void;
}

const TurnBlockInner = function TurnBlock(props: TurnBlockProps) {
  const { turn, adapterId, streamScope, completed, isLast, isActive, busy, runningKey, lastItemKey } = props;
  const answerBody = (message: AmChatMessage): AmNode[] => {
    const cached = completed.get(message);
    if (cached) return cached;
    const nodes = renderSystemAwareMarkdown(message.text, getMarkdown());
    completed.set(message, nodes);
    return nodes;
  };
  const renderItem = (item: AmTranscriptItem): AmNode => {
    if (item.kind === 'log') {
      return h(ExecutionLog, {
        key: item.key,
        activity: item,
        entries: item.entries,
        failed: item.failed,
        running: item.key === runningKey,
        streamScope,
      });
    }
    const m = item.message;
    const streamKey = `${streamScope}\u0000${m.id}`;
    if (m.role === 'user') {
      const segments = Array.isArray(m.segments) ? m.segments : [];
      const hasSegments = segments.length > 0;
      const UserMessageBubble = hostUiComponent('UserMessageBubble');
      return h(
        UserMessageBubble || 'div',
        { key: item.key, className: UserMessageBubble ? 'am-native-user user' : 'am-msg user' },
        ...(hasSegments
          ? segments.map((seg, idx) =>
              seg.type === 'agent' || seg.type === 'member'
                ? h(
                    'span',
                    {
                      key: `seg-${idx}`,
                      className: 'am-mention-pill in-msg',
                      'data-kind': seg.type === 'member' ? 'member' : 'adapter',
                      'data-adapter': seg.adapterId || '',
                      title:
                        seg.type === 'agent'
                          ? tr('chat.agentSegmentTitle', { label: seg.label, meta: seg.meta ? ` (${seg.meta})` : '' })
                          : tr('chat.memberSegmentTitle', { member: seg.memberName || seg.label }),
                    },
                    h(AgentLogo, { adapterId: seg.adapterId || 'dsh', size: 16 }),
                    h('span', null, seg.label),
                    seg.meta ? h('span', { className: 'am-mention-meta' }, `· ${seg.meta}`) : null,
                  )
                : seg.text,
            )
          : renderSystemAwareText(m.text)),
        m.attachments && m.attachments.length
          ? h(
              'div',
              { className: 'am-attach-row' },
              ...m.attachments.map((attachment, index) =>
                h(
                  'span',
                  { key: index, className: 'am-chip' },
                  attachment.preview ? h('img', { src: attachment.preview, alt: '' }) : null,
                  h('span', { className: 'am-chip-name' }, attachment.name),
                ),
              ),
            )
          : null,
        props.showRewind && m.cursorId
          ? h(
              'div',
              { className: 'am-msg-actions' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-msg-action-btn',
                  title: tr('chat.rewindTitle'),
                  onClick: () => props.onRewind(m),
                },
                tr('chat.rewindHere'),
              ),
            )
          : null,
      );
    }
    if (m.role === 'tool' && m.kind === 'agent_switch') {
      return h(
        'div',
        { key: item.key, className: 'am-agent-switch', role: 'separator', 'data-adapter': m.adapterId || '' },
        h(AgentFace, { adapterId: m.adapterId || adapterId, size: 22 }),
        h('span', null, m.text),
      );
    }
    if (m.role === 'tool' && m.kind === 'swarm_wake') {
      return h(SwarmWakeDivider, { key: item.key, message: m });
    }
    if (m.role === 'tool') {
      // Panel notices have no toolCallId, so they are not folded into the execution log.
      return h(getToolRow(), { key: item.key, message: m });
    }
    if (m.role === 'error') {
      return h('div', { key: item.key, className: 'am-msg error', role: 'alert' }, m.text);
    }
    return h(
      'div',
      {
        key: item.key,
        className: 'am-msg assistant',
        'data-streaming': m.streaming ? 'true' : 'false',
      },
      h('span', { className: 'am-msg-face' }, h(AgentFace, {
        adapterId: m.boardSource?.adapterId ?? m.adapterId ?? adapterId, size: 32,
        scene: item.key === lastItemKey && !m.boardSource ? (props.waitingApproval ? 'waiting' : busy ? runningScene(m) : 'done') : undefined,
      })),
      h(
        'div',
        { className: 'am-msg-body' },
        m.boardSource ? h('div', { className: 'am-dim' }, m.boardSource.label) : null,
        ...(m.streaming || streamBacklog(streamKey) > 0
          ? [
              h(StreamingAnswer, {
                scope: streamScope,
                message: m,
                active: Boolean(m.streaming),
                onGrow: props.onGrow,
              }),
            ]
          : answerBody(m)),
      ),
    );
  };

  const children: AmNode[] = turn.items.map(renderItem);
  if (isActive) {
    children.push(
      h(TurnRunning, {
        key: 'running',
        turn,
        adapterId,
        startedAt: props.startedAt,
        phase: props.phase,
        waitingApproval: props.waitingApproval,
      }),
    );
  } else if (isLast && props.idleLabel) {
    children.push(
      h('div', { key: 'idle', className: 'am-turn-status', role: 'status' },
        h('span', { className: 'am-turn-status-phase' }, props.idleLabel),
        props.lastTurnDuration
          ? h('span', { className: 'am-turn-status-time' }, formatDuration(props.lastTurnDuration))
          : null),
    );
  } else if (isLast && turnHasOutcome(turn)) {
    children.push(
      h(TurnCompletion, {
        key: 'done',
        summary: summarizeTurn(turn),
        durationMs: props.lastTurnDuration,
      }),
    );
  }
  return h(
    'div',
    {
      className: 'am-turn',
      'data-state': isActive ? 'running' : 'done',
    },
    ...children,
  );
};

let turnBlockMemo: typeof TurnBlockInner | null = null;
function getTurnBlock(): typeof TurnBlockInner {
  return (turnBlockMemo ??= memoComponent(TurnBlockInner));
}


const NOOP_MESSAGES_SELECTOR = () => null;

export function TranscriptView(props: {
  messages?: AmChatMessage[];
  /** When set, subscribes directly to `store.messagesByPair.get(storePair)` so parent panes stay idle during turn updates. */
  storePair?: string;
  /** Optional active swarm whose board results merge into the subscribed transcript. */
  storeSwarm?: SwarmDetailView | null;
  adapterId: string;
  /** Session pair (dsh:adapter) scoping the timer, so two sessions never share a turn clock. */
  pair?: string;
  /** Reveal-clock scope. Chat rows use chat:<pair>; swarm member feeds use feed:<sessionId>. */
  streamScope?: string;
  /** The host-reported duration of the last turn, used when this pane did not watch it finish. */
  lastTurnMs?: number;
  busy?: boolean;
  phase?: string;
  waitingApproval?: boolean;
  idleLabel?: string;
  className?: string;
  onRewind?: (message: AmChatMessage) => void;
}) {
  const bodyRef = React.useRef<HTMLDivElement | null>(null);
  const stickyRef = React.useRef<boolean | null>(null);
  if (stickyRef.current === null) stickyRef.current = true;
  const pairRef = React.useRef<string | undefined | null>(null);
  if (pairRef.current === null) pairRef.current = props.pair ?? '';
  const scrollQueuedRef = React.useRef(false);
  const [showJump, setShowJump] = React.useState(false);
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const storePair = props.storePair;
  const subscribedHistory = useMeshStore(
    storePair ? (st) => st.messagesByPair.get(storePair) || null : NOOP_MESSAGES_SELECTOR,
  );
  const rawMessages = (props.storePair ? subscribedHistory : null) ?? props.messages ?? [];
  const messages = props.storePair && props.storeSwarm
    ? withBoardResults(rawMessages, props.storeSwarm)
    : rawMessages;

  const nextPair = props.pair ?? '';
  const pairChanged = pairRef.current !== nextPair;
  if (pairChanged) {
    pairRef.current = nextPair;
    stickyRef.current = true;
    scrollQueuedRef.current = false;
  }

  const handleScroll = () => {
    const el = bodyRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
    stickyRef.current = nearBottom;
    setShowJump((prev) => (prev === !nearBottom ? prev : !nearBottom));
  };

  /**
   * Follows the growing answer. Writing scrollTop on the transcript's own scroller is deliberate:
   * scrollIntoView also scrolls every host ancestor (the desktop conversation, the workspace),
   * which was visible as whole-window jitter. The write is coalesced to one per frame and happens
   * after React committed the new text.
   */
  const stickToBottom = () => {
    const el = bodyRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  };
  const requestStickToBottom = () => {
    if (!stickyRef.current || scrollQueuedRef.current) return;
    scrollQueuedRef.current = true;
    const paint = () => {
      scrollQueuedRef.current = false;
      if (stickyRef.current) stickToBottom();
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(paint);
    } else {
      paint();
    }
  };

  const lastMessage = messages[messages.length - 1];
  React.useEffect(() => {
    setShowJump((prev) => (prev ? false : prev));
  }, [props.pair]);

  (React.useLayoutEffect ?? React.useEffect)(() => {
    const el = bodyRef.current;
    if (!el || !stickyRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [props.pair, messages.length]);

  React.useEffect(() => {
    requestStickToBottom();
  }, [props.pair, messages.length, lastMessage?.text, props.busy]);

  React.useEffect(() => {
    const el = bodyRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      if (stickyRef.current) requestStickToBottom();
    });
    observer.observe(el);
    if (contentRef.current) observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [props.pair]);

  const prevTurnsRef = React.useRef<Map<string, AmTurnView> | null>(null);
  const group = () => {
    const items = groupTranscriptItems(messages);
    const rawTurns = groupTranscriptTurns(items);
    const prevMap = prevTurnsRef.current;
    const nextMap = new Map<string, AmTurnView>();
    const stableTurns = rawTurns.map((turn) => {
      const prev = prevMap?.get(turn.key);
      if (prev && sameTurn(prev, turn)) {
        nextMap.set(turn.key, prev);
        return prev;
      }
      nextMap.set(turn.key, turn);
      return turn;
    });
    prevTurnsRef.current = nextMap;
    return { items, turns: stableTurns };
  };
  const { items, turns } = React.useMemo ? React.useMemo(group, [messages]) : group();
  const answers = React.useRef<WeakMap<AmChatMessage, AmNode[]> | null>(null);
  const completed = answers.current ??= new WeakMap<AmChatMessage, AmNode[]>();
  const onRewindRef = React.useRef<((message: AmChatMessage) => void) | undefined>(undefined);
  onRewindRef.current = props.onRewind;
  const stableRewindRef = React.useRef<((message: AmChatMessage) => void) | null>(null);
  const stableRewind = stableRewindRef.current ??= (message: AmChatMessage) => onRewindRef.current?.(message);
  const hasRewind = Boolean(props.onRewind);
  const growRef = React.useRef<(() => void) | null>(null);
  growRef.current = requestStickToBottom;
  const stableGrowRef = React.useRef<(() => void) | null>(null);
  const stableGrow = stableGrowRef.current ??= () => growRef.current?.();
  const lastItem = items[items.length - 1];
  // Only the trailing burst is still running; older bursts are finished records.
  const runningKey = props.busy && lastItem?.kind === 'log' ? lastItem.key : '';
  const activeTurn = turns[turns.length - 1];

  // Wall-clock timing lives in the turn-timer module, not in a component ref: switching the
  // conversation away unmounts this component, and a ref-local start would reset on the way back.
  // Only a pane that watched the busy -> idle transition may record an end time; a turn that
  // finished while the user was elsewhere falls back to the host-reported last turn duration.
  const timerScope = props.pair || props.adapterId;
  const activeTurnKey = activeTurn ? turnTimerKey(activeTurn) : '';
  const observedBusyRef = React.useRef<boolean | null>(null);
  if (pairChanged) {
    observedBusyRef.current = null;
  }
  if (props.busy && activeTurn) {
    noteTurnActive(timerScope, activeTurnKey);
  } else if (observedBusyRef.current === true && activeTurn) {
    noteTurnFinished(timerScope, activeTurnKey);
  }
  observedBusyRef.current = Boolean(props.busy);
  const startedAt = props.busy && activeTurn ? turnStartedAt(timerScope, activeTurnKey) : undefined;
  const lastTurnDuration = activeTurn
    ? measuredTurnDuration(timerScope, activeTurnKey) ?? (props.busy ? undefined : props.lastTurnMs)
    : undefined;
  const streamScope = props.streamScope || `chat:${props.pair || props.adapterId}`;

  const useMemoTurn = typeof React.memo === 'function';
  const TurnBlock = useMemoTurn ? getTurnBlock() : TurnBlockInner;

  return h(
    'div',
    { className: 'am-scroll-wrap' },
    h(
      'div',
      { ref: bodyRef, className: props.className || 'am-mesh-body', onScroll: handleScroll },
      h(
        'div',
        { ref: contentRef, className: 'am-mesh-turns', style: { display: 'flex', flexDirection: 'column', gap: 'inherit', minWidth: 0 } },
        ...turns.map((turn, index) => {
          const isLast = index === turns.length - 1;
          const isActive = Boolean(props.busy) && isLast;
          const turnProps: TurnBlockProps = {
            turn,
            adapterId: props.adapterId,
            streamScope,
            completed,
            isLast,
            isActive,
            busy: isLast ? Boolean(props.busy) : false,
            runningKey: isLast ? runningKey : '',
            lastItemKey: isLast && lastItem ? lastItem.key : '',
            startedAt: isActive ? startedAt : undefined,
            phase: isActive ? props.phase : undefined,
            waitingApproval: isLast ? Boolean(props.waitingApproval) : false,
            idleLabel: isLast ? props.idleLabel : undefined,
            lastTurnDuration: isLast ? lastTurnDuration : undefined,
            hasRewind,
            showRewind: hasRewind && !props.busy && Boolean(turn.user?.cursorId),
            onRewind: stableRewind,
            onGrow: stableGrow,
          };
          return useMemoTurn
            ? h(TurnBlock, { key: turn.key, ...turnProps })
            : TurnBlockInner(turnProps);
        }),
      ),
    ),
    showJump
      ? h(
          'button',
          {
            type: 'button',
            className: 'am-scroll-bottom',
            onClick: () => {
              stickyRef.current = true;
              setShowJump(false);
              const el = bodyRef.current;
              if (!el) return;
              if (typeof el.scrollTo === 'function') {
                el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
              } else {
                el.scrollTop = el.scrollHeight;
              }
            },
          },
          tr('chat.backToBottom'),
        )
      : null,
  );
}


const TOOL_DOT: Record<ReturnType<typeof toolState>, HostStateDotState> = {
  failed: 'error', running: 'ongoing', completed: 'done', unknown: 'idle',
};
const TOOL_GLYPH: Record<ReturnType<typeof toolState>, string> = {
  failed: '✕', running: '◐', completed: '✓', unknown: '▸',
};

const ToolRowInner = function ToolRow(props: { message: AmChatMessage; detailed?: boolean }) {
  const message = props.message;
  // Inside an expanded execution log the record is already fully visible; standalone rows stay closed.
  const [open, setOpen] = React.useState(Boolean(props.detailed));
  const detail = describeToolContent(message.content);
  const state = toolState(message.status);
  const body = open && detail ? renderToolResult({ content: message.content, fallback: detail.body, kind: message.kind, title: message.text, status: message.status }) : null;
  const onToggle = () => setOpen((value) => !value);
  const DisclosureRow = hostUiComponent('DisclosureRow');
  if (DisclosureRow) {
    return h(
      'div',
      { className: 'am-tool', 'data-status': message.status || '', 'data-host': 'true' },
      hostEl(DisclosureRow, {
        icon: stateDot(TOOL_DOT[state], TOOL_GLYPH[state], { size: 12 }),
        title: detail
          ? h(React.Fragment, null, h('span', null, message.text), h('span', { className: 'am-tool-summary' }, detail.summary))
          : message.text,
        open,
        expandable: Boolean(detail),
        expandOnRowClick: true,
        running: state === 'running',
        onToggle,
      }, body),
    );
  }
  // Status glyph, not an expand caret: the detail button below owns that affordance.
  return h(
    'div',
    { className: 'am-tool', 'data-status': message.status || '' },
    h(
      'div',
      { className: 'am-tool-main' },
      h('span', null, stateDot(TOOL_DOT[state], TOOL_GLYPH[state], { size: 12 })),
      h('span', null, message.text),
      detail
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-tool-toggle',
              title: open ? tr('chat.collapseToolResult') : tr('chat.expandToolResult', { summary: detail.summary }),
              onClick: onToggle,
            },
            open ? tr('chat.collapseResult') : detail.summary,
          )
        : null,
    ),
    body,
  );
};

// Lazy memo: React only exists after the host factory calls setReact(), so wrapping eagerly at
// module scope would touch React before it is set. The wrapper is created on first use instead.
let toolRowMemo: typeof ToolRowInner | null = null;
export function getToolRow(): typeof ToolRowInner {
  return (toolRowMemo ??= memoComponent(ToolRowInner));
}


export interface AmExecutionLogProps {
  entries: AmChatMessage[];
  activity?: ReturnType<typeof projectActivity>;
  failed: number;
  running?: boolean;
  streamScope?: string;
}

const ACTIVITY_LABELS = {
  read: 'chat.logRead', edit: 'chat.logEdit', execute: 'chat.logExecute',
  search: 'chat.logSearch', fetch: 'chat.logFetch',
} as const;

function activityTitle({ groups, remaining }: ReturnType<typeof projectActivity>): string {
  if (!groups.length) return tr('chat.execLog');
  const parts = groups.map(({ kind, count }) => tr(ACTIVITY_LABELS[kind], { count }));
  if (remaining) parts.push(`+${remaining}`);
  return parts.join(' · ');
}

/**
 * The one collapsible area for raw agent activity. Execution logs default to collapsed both while
 * running and after completion—keeping the header visible with the record count, failure badge,
 * and live "运行中" indicator—and expand only on explicit user toggle while preserving live
 * streaming and auto-scroll inside the expanded body.
 *
 * Toggling is local component state: it never calls the store or the ACP session, so expanding and
 * collapsing cannot change what the agent is doing. The header keeps a failure badge so an
 * important error stays visible even while the log is collapsed.
 */
export function ExecutionLog(props: AmExecutionLogProps) {
  const [open, setOpen] = React.useState(false);
  const running = Boolean(props.running);
  const count = props.entries.length;
  const failed = props.failed;
  const activity = props.activity ?? projectActivity(props.entries);
  const total = tr('chat.execLogCount', { count });
  const lastEntry = props.entries[count - 1];
  const bodyRef = React.useRef<HTMLDivElement | null>(null);
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const stickyRef = React.useRef<boolean | null>(null);
  if (stickyRef.current === null) stickyRef.current = true;

  const handleBodyScroll = (): void => {
    const el = bodyRef.current;
    if (!el) return;
    stickyRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
  };

  React.useEffect(() => {
    const el = bodyRef.current;
    if (!el || !open || !running || !stickyRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [open, running, count, lastEntry?.text, lastEntry?.status]);

  const alert = failed > 0
    ? h(
        'span',
        {
          className: 'am-exec-log-alert',
          role: 'alert',
          title: tr('chat.execLogFailedTitle', { failed }),
        },
        tr('chat.execLogFailed', { failed }),
      )
    : null;
  const body = open
    ? h(
        'div',
        { ref: bodyRef, className: 'am-exec-log-body', onScroll: handleBodyScroll },
        ...props.entries.map((entry, index) =>
          renderLogRecord(entry, index, running && index === count - 1, props.streamScope),
        ),
      )
    : null;
  const rootProps = { className: 'am-exec-log', 'data-open': String(open), 'data-failed': String(failed > 0) };
  const DisclosureRow = hostUiComponent('DisclosureRow');
  if (DisclosureRow) {
    // Native process row: the header shimmers while the burst runs, the error badge stays visible.
    return h('div', { ...rootProps, 'data-host': 'true' }, hostEl(DisclosureRow, {
      icon: running ? stateDot('ongoing', null, { size: 12 }) : null,
      title: h(
        React.Fragment, null,
        h('span', { className: 'am-exec-log-title' }, activityTitle(activity)),
        activity.groups.length ? null : h('span', { className: 'am-exec-log-meta' }, total),
      ),
      open,
      expandable: true,
      expandOnRowClick: true,
      running,
      headerAccessory: alert,
      onToggle: () => setOpen((prev) => !prev),
    }, body));
  }
  return h(
    'div',
    rootProps,
    h(
      'button',
      {
        type: 'button',
        className: 'am-exec-log-head',
        'aria-expanded': String(open),
        title: `${open ? tr('chat.collapseExecLog') : tr('chat.expandExecLog')} ${total}`,
        onClick: () => setOpen((prev) => !prev),
      },
      h('span', { className: 'am-exec-log-caret' }, hostUiComponent('IconChevronDownOutlineRegular') ? glyph(open ? 'chevronUp' : 'chevronDown', 12) : open ? '▾' : '▸'),
      shimmerText(activityTitle(activity), running, 'am-exec-log-title'),
      activity.groups.length ? null : h('span', { className: 'am-exec-log-meta' }, total),
      alert,
      running
        ? h(
            'span',
            { className: 'am-exec-log-running' },
            h('span', { className: 'am-typing-pulse' }),
            tr('common.statusRunning'),
          )
        : null,
    ),
    body,
  );
}


/** Expanded records reuse the existing tool row and thought block; both open their body by default. */
function renderLogRecord(entry: AmChatMessage, index: number, liveTail: boolean, streamScope?: string): AmNode {
  const key = entry.id || `record-${index}`;
  if (entry.role === 'thought') {
    return h(getThoughtBlock(), {
      key,
      text: entry.text,
      defaultOpen: true,
      streaming: liveTail && Boolean(entry.streaming),
      streamKey: streamScope && entry.id ? `${streamScope}\u0000${entry.id}` : undefined,
    });
  }
  return h(getToolRow(), { key, message: entry, detailed: true });
}


export { ApprovalQueueRows } from './approval-card.js';
