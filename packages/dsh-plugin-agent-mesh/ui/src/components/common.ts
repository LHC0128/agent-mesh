/**
 * shared primitives: status pill, notice rows, usage meter, popover dismissal and text shortening.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import { STATUS_LABELS, STATUS_TONES } from '../theme.js';
import { h, React } from '../runtime.js';
import type { AmNotice } from '../ui-composer-types.js';
import type { AmPairStats, AmTokenTotals, AmUsageSnapshot } from '../ui-models.js';
import { store, useMeshStore } from '../store.js';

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
            title: '忽略',
            onClick: () => props.onDismiss(notice.id),
          },
          '×',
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
    ? ` · 累计 ${fmt(totals.totalTokens)} tokens（入 ${fmt(totals.inputTokens)} / 出 ${fmt(totals.outputTokens)}）`
    : '';
  if (usage && usage.size > 0) {
    const pct = Math.min(100, Math.round((usage.used / usage.size) * 100));
    return h(
      'span',
      {
        className: 'am-meter',
        title: `上下文 ${usage.used} / ${usage.size} tokens${usage.cost ? ` · ${usage.cost.amount} ${usage.cost.currency}` : ''}${totalText}`,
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
  if (stats?.turns) parts.push(`${stats.turns} 轮`);
  if (stats?.sentChars) parts.push(`发 ${fmt(stats.sentChars)} 字`);
  if (stats?.recvChars) parts.push(`收 ${fmt(stats.recvChars)} 字`);
  if (parts.length === 0 && !totals) return null;
  return h(
    'span',
    { className: 'am-meter', title: `该 Agent 未上报上下文用量${totalText}` },
    h('span', null, parts.length ? `用量未上报 · ${parts.join(' · ')}` : '用量未上报'),
  );
}


export function useDismissPopover(
  open: boolean,
  setOpen: (next: boolean) => void,
  wrapRef: { current: Element | null },
): void {
  React.useEffect(() => {
    if (!open) return undefined;
    const onDoc = (event: MouseEvent): void => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
}

export const shorten = (value: unknown, max: number): string => {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};


/** The one place a failed request becomes visible. */
export function ErrorRow() {
  const lastError = useMeshStore((s) => s.lastError);
  if (!lastError) return null;
  return h(
    'div',
    { className: 'am-error-inline', role: 'alert' },
    lastError,
    h(
      'button',
      { type: 'button', className: 'am-chip-x', title: '关闭', onClick: () => store.setError('') },
      '×',
    ),
  );
}