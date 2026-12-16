/**
 * Compact structured approval cards for in-place permission decisions (`ApprovalQueueRows`)
 * plus pure scoping/formatting helpers shared with conversation views.
 */
import type { PendingPermissionView } from '../contracts.js';
import type { AmPermissionResolution } from '../ui-models.js';
import type { AmDict } from '../ui-types.js';
import { decideApproval } from '../api.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { h, React } from '../runtime.js';
import { store } from '../store.js';
import { tr, type PlainMsgKey } from '../i18n/index.js';

const APPROVAL_SUMMARY_MAX_CHARS = 96;

const PERMISSION_KIND_KEYS: Readonly<Record<string, PlainMsgKey>> = {
  execute: 'chat.permKindExecute',
  edit: 'chat.permKindEdit',
  delete: 'chat.permKindDelete',
  read: 'chat.permKindRead',
  search: 'chat.permKindSearch',
  fetch: 'chat.permKindFetch',
  move: 'chat.permKindMove',
};

/** Maps ACP tool call kinds to concise labels for approval badges. */
export function permissionKindLabel(kind?: string): string {
  const key = String(kind || '').trim().toLowerCase();
  const labelKey = PERMISSION_KIND_KEYS[key];
  return labelKey ? tr(labelKey) : tr('chat.permKindFallback');
}

/**
 * Splits a raw permission title into a single-line summary and an optional full detail body
 * when the command is multiline or exceeds the compact header width.
 */
export function summarizeApprovalTitle(title: string): { summary: string; detail: string | null } {
  const raw = String(title || '').trim() || tr('chat.permissionRequest');
  const singleLine = raw.replace(/\s+/g, ' ');
  if (raw.includes('\n') || singleLine.length > APPROVAL_SUMMARY_MAX_CHARS) {
    return {
      summary: `${singleLine.slice(0, APPROVAL_SUMMARY_MAX_CHARS - 1)}…`,
      detail: raw,
    };
  }
  return { summary: singleLine, detail: null };
}

/**
 * Scopes pending approvals strictly to the active session so sibling sessions or Swarm workers
 * using the same adapter never duplicate into the current chat (those belong in AttentionInbox).
 */
export function filterSessionApprovals(
  approvals: readonly PendingPermissionView[],
  sessionId: string,
  adapterId: string,
  busy: boolean,
): PendingPermissionView[] {
  if (sessionId) {
    return approvals.filter((entry) => entry.sessionId === sessionId);
  }
  if (busy) {
    return approvals.filter((entry) => entry.sessionId === 'pending' && entry.adapterId === adapterId);
  }
  return [];
}

function ApprovalCard(props: {
  approval: PendingPermissionView;
  busy: boolean;
  onDecide: (approvalId: string, payload: AmPermissionResolution | AmDict) => void;
}) {
  const ap = props.approval;
  const [expanded, setExpanded] = React.useState(false);
  const { summary, detail } = summarizeApprovalTitle(ap.title);

  return h(
    'div',
    {
      className: 'am-approval-row',
      'data-kind': ap.kind || 'other',
      'data-expanded': String(expanded),
    },
    h(
      'div',
      { className: 'am-approval-head' },
      h(AgentFace, { adapterId: ap.adapterId, scene: 'waiting', size: 16 }),
      h('strong', { className: 'am-approval-agent' }, displayAdapterName(ap.adapterId)),
      h(
        'span',
        { className: 'am-approval-kind', 'data-kind': ap.kind || 'other' },
        permissionKindLabel(ap.kind),
      ),
      h('span', { className: 'am-approval-summary', title: ap.title }, summary),
      detail
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-approval-toggle',
              'aria-expanded': String(expanded),
              onClick: () => setExpanded((value) => !value),
            },
            expanded ? tr('chat.collapseCommand') : tr('chat.showFullContent'),
          )
        : null,
    ),
    expanded && detail ? h('pre', { className: 'am-approval-detail' }, detail) : null,
    h(
      'div',
      { className: 'am-ctrl-group am-approval-actions' },
      ...(ap.options || []).map((opt) => {
        const optKind = String(opt.kind || '');
        const toneClass = optKind.startsWith('allow')
          ? 'primary'
          : optKind.startsWith('reject')
            ? 'danger'
            : '';
        return h(
          'button',
          {
            key: opt.optionId,
            type: 'button',
            className: `am-btn tiny${toneClass ? ` ${toneClass}` : ''}`,
            disabled: props.busy,
            onClick: () => props.onDecide(ap.id, { outcome: 'selected', optionId: opt.optionId }),
          },
          opt.name || opt.optionId,
        );
      }),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny danger',
          disabled: props.busy,
          onClick: () => props.onDecide(ap.id, { outcome: 'cancelled' }),
        },
        tr('common.cancel'),
      ),
    ),
  );
}

export function ApprovalQueueRows(props: { approvals?: PendingPermissionView[] }) {
  const approvals = props.approvals || [];
  const [submittingId, setSubmittingId] = React.useState('');
  if (approvals.length === 0) return null;

  const decide = async (approvalId: string, payload: AmPermissionResolution | AmDict): Promise<void> => {
    setSubmittingId(approvalId);
    try {
      await decideApproval(approvalId, payload);
      store.clearErrors(tr('chat.submitApproval'));
    } catch (error) {
      // A different device may have answered already. Refresh, never replay a permission decision.
      store.reportError(tr('chat.submitApproval'), error, {});
      await store.refreshState();
      return;
    } finally {
      setSubmittingId((current) => (current === approvalId ? '' : current));
    }
    if (store.sseState !== 'open') await store.refreshState();
  };

  return h(
    'div',
    { className: 'am-approval-list' },
    ...approvals.map((ap) =>
      h(ApprovalCard, {
        key: ap.id,
        approval: ap,
        busy: submittingId === ap.id,
        onDecide: (id, payload) => void decide(id, payload),
      }),
    ),
  );
}
