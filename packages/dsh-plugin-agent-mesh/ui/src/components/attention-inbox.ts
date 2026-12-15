/**
 * Unified attention inbox (#6): one human triage surface for every pending interruption —
 * ACP permission approvals, supervised proposals, open question/blocker posts addressed to the
 * coordinator, and passed-gate deliverables. The bar sits at the top of the shared workbench, so
 * the dock and the full-canvas page render the same source. The drawer is pure render: the
 * workbench owns every HTTP call behind the single onAction callback.
 */
import { h, React } from '../runtime.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { shorten } from './common.js';
import type {
  SwarmInboxAction,
  SwarmInboxCounts,
  SwarmInboxItem,
  SwarmInboxKind,
  SwarmInboxView,
} from '../contracts.js';
import { tr } from '../i18n/index.js';

const KIND_ORDER: readonly SwarmInboxKind[] = [
  'permission',
  'blocker',
  'proposal',
  'deliverable',
];

export const INBOX_KIND_LABELS: Readonly<Record<SwarmInboxKind, string>> = {
  get permission() { return tr('swarm.inboxKindPermission'); },
  get blocker() { return tr('swarm.inboxKindBlocker'); },
  get proposal() { return tr('swarm.inboxKindProposal'); },
  get deliverable() { return tr('swarm.inboxKindDeliverable'); },
};

const KIND_TONES: Readonly<Record<SwarmInboxKind, string>> = {
  permission: 'err',
  blocker: 'warn',
  proposal: 'warn',
  deliverable: 'ok',
};

export interface AttentionInboxProps {
  /** Latest projection from GET /api/inbox or a swarm_inbox SSE frame. */
  inbox: SwarmInboxView | null;
  /** In-flight workbench action label; disables the direct action buttons meanwhile. */
  pending?: string;
  onAction: (item: SwarmInboxItem, action: SwarmInboxAction) => void;
}

function actionTone(action: SwarmInboxAction): string {
  if (action.kind === 'approval') return action.tone;
  if (action.kind === 'approval_cancel') return 'deny';
  return 'other';
}

function actionClass(action: SwarmInboxAction): string {
  const tone = actionTone(action);
  if (tone === 'allow') return 'am-btn tiny primary';
  if (tone === 'deny') return 'am-btn tiny danger';
  return 'am-btn tiny';
}

function countOf(counts: SwarmInboxCounts | undefined, kind: SwarmInboxKind): number {
  return counts ? counts[kind] : 0;
}

function itemTime(createdAt: string): string {
  return shorten(String(createdAt || '').replace('T', ' ').replace(/\.[0-9]+Z$/, ''), 19);
}

function renderInboxItem(item: SwarmInboxItem, props: AttentionInboxProps): unknown {
  const vendor = item.adapterId ? displayAdapterName(item.adapterId) : tr('swarm.inboxHost');
  const requestedBy = item.requestedBy || item.memberName;
  return h(
    'div',
    { key: item.id, className: 'am-inbox-item', 'data-kind': item.kind, 'data-id': item.id },
    h(
      'div',
      { className: 'am-inbox-item-head' },
      item.memberName
        ? h(AgentFace, { adapterId: item.adapterId || '', size: 16 })
        : h('span', { className: 'am-inbox-host-dot' }),
      h(
        'span',
        { className: 'am-inbox-subject' },
        item.memberName ? '@' + item.memberName : tr('swarm.inboxHost'),
      ),
      h('span', { className: 'am-inbox-vendor' }, vendor),
      h(
        'span',
        { className: 'am-inbox-kind', 'data-kind': item.kind, 'data-tone': KIND_TONES[item.kind] },
        INBOX_KIND_LABELS[item.kind],
      ),
      requestedBy && requestedBy !== item.memberName
        ? h('span', { className: 'am-inbox-requester' }, tr('swarm.inboxRequestedBy') + requestedBy)
        : null,
      h('span', { className: 'am-inbox-time' }, itemTime(item.createdAt)),
    ),
    h('div', { className: 'am-inbox-item-title' }, item.title),
    h('div', { className: 'am-inbox-item-summary', title: item.summary }, item.summary),
    h(
      'div',
      { className: 'am-inbox-actions' },
      ...item.actions.map((action, index) =>
        h(
          'button',
          {
            key: item.id + ':' + action.kind + ':' + String(index),
            type: 'button',
            className: actionClass(action),
            'data-action': action.kind,
            'data-tone': actionTone(action),
            disabled: Boolean(props.pending),
            title: action.label,
            onClick: () => props.onAction(item, action),
          },
          action.label,
        ),
      ),
    ),
  );
}

/**
 * Top-of-workbench triage bar plus its drawer. The drawer stays mounted and collapses through
 * data-open, so an operator never loses the list (or a focused action) by toggling it.
 */
export function AttentionInbox(props: AttentionInboxProps) {
  // Auto-open when actionable items exist so human decisions surface immediately; stays quiet when empty.
  const [manualOpen, setManualOpen] = React.useState<boolean | null>(null);
  const inbox = props.inbox;
  const counts = inbox?.counts;
  const total = counts ? counts.total : 0;
  const open = manualOpen !== null ? manualOpen : total > 0;
  return h(
    'div',
    {
      className: 'am-inbox',
      'data-role': 'attention-inbox',
      'data-open': String(open),
      'data-empty': String(total === 0),
    },
    h(
      'div',
      { className: 'am-inbox-bar' },
      h(
        'button',
        {
          type: 'button',
          className: 'am-inbox-toggle',
          'data-role': 'inbox-toggle',
          'aria-expanded': String(open),
          title: open ? tr('swarm.inboxCollapseDrawer') : tr('swarm.inboxExpandDrawer'),
          onClick: () => setManualOpen(!open),
        },
        h(
          'span',
          { className: 'am-inbox-badge', 'data-empty': String(total === 0) },
          String(total),
        ),
        h('span', { className: 'am-inbox-title' }, total > 0 ? tr('swarm.inboxNeedsYou') : tr('swarm.inboxTitle')),
        ...KIND_ORDER.map((kind) =>
          h(
            'span',
            {
              key: kind,
              className: 'am-inbox-chip',
              'data-kind': kind,
              'data-count': String(countOf(counts, kind)),
              'data-empty': String(countOf(counts, kind) === 0),
            },
            INBOX_KIND_LABELS[kind] + ' ' + String(countOf(counts, kind)),
          ),
        ),
      ),
      h('span', { className: 'am-inbox-hint' }, open ? tr('common.collapse') : total > 0 ? tr('swarm.inboxExpand') : tr('common.statusIdle')),
    ),
    h(
      'div',
      { className: 'am-inbox-drawer', 'data-role': 'inbox-drawer' },
      total === 0
        ? h(
            'div',
            { className: 'am-inbox-empty' },
            tr('swarm.inboxEmpty'),
          )
        : null,
      ...(inbox ? inbox.items.map((item) => renderInboxItem(item, props)) : []),
    ),
  );
}
