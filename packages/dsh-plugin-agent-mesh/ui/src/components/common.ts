/**
 * shared primitives: status pill, notice rows, usage meter, popover dismissal and text shortening.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import { sseDownText, STATUS_LABELS, STATUS_TONES } from '../theme.js';
import { h, hostEl, hostUiComponent, React } from '../runtime.js';
import { glyph } from '../host-ui.js';
import type { AmNotice } from '../ui-composer-types.js';
import type { AmPairStats, AmTokenTotals, AmUsageSnapshot } from '../ui-models.js';
import type { AmToast, MeshStore } from '../ui-types.js';
import { store, useMeshStore } from '../store.js';
import { tr } from '../i18n/index.js';

/** The only status badge in the client: one tone map, one label map. */
interface StatusPillProps {
  status?: string;
  tone?: string;
  label?: string;
  title?: string;
  dotOnly?: boolean;
}


export function StatusPill(props: StatusPillProps) {
  const tone = props.tone || STATUS_TONES[props.status || ''] || 'muted';
  const label = props.label || STATUS_LABELS[props.status || ''] || String(props.status || '');
  return h(
    'span',
    { className: `am-pill ${tone}`, title: props.title || label },
    h('span', { className: `am-dot ${tone}` }),
    props.dotOnly ? null : label,
  );
}


export function NoticeRows(props: { notices?: AmNotice[]; onDismiss: (id: string) => void }) {
  const list = props.notices || [];
  if (list.length === 0) return null;
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
    ...list.map((notice) =>
      h(
        'div',
        {
          key: notice.id,
          className: 'am-notice-row',
          'data-severity': notice.severity || 'info',
        },
        h(
          'div',
          { className: 'am-notice-body' },
          h('strong', null, notice.title),
          notice.description ? h('div', null, notice.description) : null,
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'am-chip-x',
            title: tr('common.dismiss'),
            onClick: () => props.onDismiss(notice.id),
          },
          glyph('close'),
        ),
      ),
    ),
  );
}


export function UsageMeter(props: { usage?: AmUsageSnapshot; totals?: AmTokenTotals; stats?: AmPairStats }) {
  const fmt = (value: number | string | null | undefined): string => {
    const count = Number(value) || 0;
    return count >= 1000 ? `${(count / 1000).toFixed(count >= 100000 ? 0 : 1)}k` : String(count);
  };
  const usage = props.usage;
  const totals = props.totals;
  const stats = props.stats;
  const totalText = totals
    ? tr('common.usageTotals', { total: fmt(totals.totalTokens), input: fmt(totals.inputTokens), output: fmt(totals.outputTokens) })
    : '';
  if (usage && usage.size > 0) {
    const pct = Math.min(100, Math.round((usage.used / usage.size) * 100));
    return h(
      'span',
      {
        className: 'am-meter',
        title: tr('common.contextUsageTitle', { used: usage.used, size: usage.size, cost: usage.cost ? ` · ${usage.cost.amount} ${usage.cost.currency}` : '', totalText }),
      },
      h(
        'span',
        { className: 'am-meter-bar' },
        h('span', { className: 'am-meter-fill', style: { width: `${pct}%` } }),
      ),
      h('span', null, `${fmt(usage.used)} / ${fmt(usage.size)}`),
    );
  }
  const parts = [];
  if (stats?.turns) parts.push(tr('common.statTurns', { turns: stats.turns }));
  if (stats?.sentChars) parts.push(tr('common.statSent', { chars: fmt(stats.sentChars) }));
  if (stats?.recvChars) parts.push(tr('common.statRecv', { chars: fmt(stats.recvChars) }));
  if (parts.length === 0 && !totals) return null;
  return h(
    'span',
    { className: 'am-meter', title: tr('common.usageNotReportedTitle', { totalText }) },
    h('span', null, parts.length ? tr('common.usageNotReportedWith', { parts: parts.join(' · ') }) : tr('common.usageNotReported')),
  );
}


export function useDismissPopover(
  open: boolean,
  setOpen: (next: boolean) => void,
  wrapRef: { current: Element | null },
): void {
  React.useEffect(() => {
    if (!open) return undefined;
    // The host Menu owns outside-click and Escape dismissal, including its portaled submenu
    // cards. A local pointerdown listener would close the menu before a submenu click fires.
    const wrap = wrapRef.current;
    if (wrap && typeof wrap.getAttribute === 'function' && wrap.getAttribute('data-host-menu') === 'true') {
      return undefined;
    }
    // pointerdown covers mouse, pen and touch alike (mousedown misses some touch dismissals).
    const onDoc = (event: PointerEvent): void => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
}

export const shorten = (value: unknown, max: number): string => {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};


const clock = (at: number): string => {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};


/**
 * Realtime link indicator: hidden while connected or still connecting, visible only while the
 * EventSource is down. It is state, not a notice, so it cannot be dismissed and needs no clear.
 */
export function ConnectionIndicator() {
  const sseState = useMeshStore((s) => s.sseState);
  const issue = useMeshStore((s) => s.sseIssue);
  const retrying = useMeshStore((s) => s.es !== null);
  if (sseState !== 'error') return null;
  const detail = issue ? tr(`common.${issue}`) : null;
  const Host = hostUiComponent('ConnectionIndicator');
  if (Host) {
    // Native reconnect pill: the browser is still retrying, or the link was closed and needs a click.
    return h('span', { className: 'am-conn', role: 'status' }, hostEl(Host, {
      state: retrying ? 'connecting' : 'disconnected',
      disconnectedLabel: detail ?? tr('common.sseDownRetry'),
      connectingLabel: tr('common.sseReconnecting'),
      recoveredLabel: tr('common.sseRecovered'),
      reconnectActionLabel: tr('common.sseReconnectAction'),
      restartActionLabel: tr('common.sseRestartAction'),
      onReconnect: () => store.reconnectSse(),
    }));
  }
  return h(
    'span',
    { className: 'am-conn', role: 'status' },
    h(StatusPill, { tone: 'warn', label: detail ?? tr('common.sseDownShort'), title: detail ?? sseDownText() }),
  );
}


function ToastItem(props: { toast: AmToast }) {
  const toast = props.toast;
  return h(
    'div',
    {
      className: 'am-toast am-error-inline',
      'data-level': toast.level,
      role: toast.level === 'error' ? 'alert' : 'status',
    },
    h('span', { className: 'am-toast-source' }, toast.source),
    h('span', { className: 'am-toast-msg' }, toast.message),
    toast.count > 1
      ? h('span', { className: 'am-toast-count', title: tr('common.toastCount', { count: toast.count }) }, `×${toast.count}`)
      : null,
    h('time', { className: 'am-toast-time', dateTime: new Date(toast.at).toISOString() }, clock(toast.at)),
    toast.retry
      ? h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            title: tr('common.retryTitle', { source: toast.source }),
            'aria-label': tr('common.retryAria', { source: toast.source }),
            onClick: () => void store.retryToast(toast.id),
          },
          tr('common.retry'),
        )
      : null,
    h(
      'button',
      {
        type: 'button',
        className: 'am-chip-x',
        title: tr('common.close'),
        'aria-label': tr('common.closeToastAria', { source: toast.source }),
        onClick: () => store.dismissToast(toast.id),
      },
      glyph('close'),
    ),
  );
}


/** The one place failed operations become visible: the connection indicator, then the queue. */
export function ToastStack() {
  const [toasts, sseState] = useMeshStore<[AmToast[], MeshStore['sseState']]>((s) => [s.toasts, s.sseState]);
  if (toasts.length === 0 && sseState !== 'error') return null;
  return h(
    'div',
    { className: 'am-toasts', 'aria-label': tr('common.toastRegionAria') },
    h(ConnectionIndicator),
    ...toasts.map((toast) => h(ToastItem, { key: toast.id, toast })),
  );
}
