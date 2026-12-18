/**
 * Subscription quota summary (compact agent card) and detailed view (profile drawer).
 */
import type { AdapterDetailView, AdapterQuotaCredits, AdapterQuotaStatus } from '../contracts.js';
import {
  formatCompactBucketLabel,
  formatQuotaFetchedAgo,
  formatQuotaResetCountdown,
  isQuotaRefreshing,
  quotaTone,
  refreshAdapterQuota,
} from '../quota-state.js';
import { h } from '../runtime.js';
import { useMeshStore } from '../store.js';
import { StatusPill } from './common.js';
import { tr } from '../i18n/index.js';

const QUOTA_STATUS_BADGES: Partial<Record<AdapterQuotaStatus, { tone: string; label: string }>> = {
  limited: { tone: 'err', get label() { return tr('quota.stateExhausted'); } },
  unauthenticated: { tone: 'warn', get label() { return tr('quota.stateNotLoggedIn'); } },
  unavailable: { tone: 'warn', get label() { return tr('quota.stateUnavailable'); } },
  error: { tone: 'err', get label() { return tr('quota.stateQueryFailed'); } },
};

function formatLocalTimestamp(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return iso;
  }
}

function formatCreditsLine(credits?: AdapterQuotaCredits): string {
  if (!credits) return '';
  if (credits.unlimited) return tr('quota.creditsUnlimited');
  if (credits.hasCredits) {
    return credits.balance ? tr('quota.creditsBalance', { balance: credits.balance }) : tr('quota.creditsAvailable');
  }
  return credits.balance ? tr('quota.creditsNoneWithBalance', { balance: credits.balance }) : tr('quota.creditsNone');
}

export function AdapterQuotaSummary(props: { adapter: AdapterDetailView }) {
  const { adapter } = props;
  if (!adapter.found) return null;

  const refreshing = isQuotaRefreshing(adapter.id);
  const quota = adapter.quota;

  if (adapter.quotaSupport === 'unsupported') {
    return h(
      'div',
      { className: 'am-quota-card', 'data-state': 'unsupported' },
      h('span', { className: 'am-quota-note' }, tr('quota.cliNoReadOnlyQuery')),
    );
  }

  if (!quota) {
    const cachedTier = adapter.capabilities?.accountTier;
    return h(
      'div',
      { className: 'am-quota-card', 'data-state': refreshing ? 'loading' : 'empty' },
      cachedTier
        ? h(
            'div',
            { className: 'am-quota-head' },
            h('span', { className: 'am-quota-plan' }, cachedTier),
          )
        : null,
      h(
        'span',
        { className: 'am-quota-note' },
        refreshing ? tr('quota.refreshingQuota') : tr('quota.quotaNotRefreshed'),
      ),
    );
  }

  const plan = quota.plan || adapter.capabilities?.accountTier;
  const badge = QUOTA_STATUS_BADGES[quota.status];
  const fetchedAgo = formatQuotaFetchedAgo(quota.fetchedAt);
  const groups = quota.groups || [];
  const multiGroup = groups.length > 1;
  const rows = groups.flatMap((group) =>
    group.buckets.map((bucket) => ({ group, bucket })),
  );
  const noteTone =
    quota.status === 'error'
      ? 'err'
      : quota.status === 'unauthenticated' || quota.status === 'unavailable'
        ? 'warn'
        : 'muted';

  return h(
    'div',
    { className: 'am-quota-card', 'data-state': quota.status },
    plan || badge || fetchedAgo
      ? h(
          'div',
          { className: 'am-quota-head' },
          h(
            'div',
            { className: 'am-quota-head-left' },
            plan ? h('span', { className: 'am-quota-plan', title: plan }, plan) : null,
            badge ? h(StatusPill, { tone: badge.tone, label: badge.label }) : null,
          ),
          fetchedAgo
            ? h(
                'span',
                {
                  className: 'am-quota-time',
                  title: tr('quota.lastRefreshed', { time: formatLocalTimestamp(quota.fetchedAt) }),
                },
                refreshing ? tr('quota.refreshing') : fetchedAgo,
              )
            : null,
        )
      : null,
    rows.length > 0
      ? h(
          'div',
          { className: 'am-quota-bars' },
          ...rows.map(({ group, bucket }) => {
            const tone = quotaTone(bucket.remainingPercent);
            const resetCountdown = formatQuotaResetCountdown(bucket.resetAt);
            const tipParts = [`${group.name} · ${bucket.label}`, tr('quota.remainingPercent', { percent: bucket.remainingPercent })];
            if (resetCountdown) tipParts.push(resetCountdown);
            return h(
              'div',
              {
                key: `${group.id}-${bucket.id}`,
                className: 'am-quota-row',
                title: tipParts.join(' · '),
              },
              h(
                'span',
                { className: 'am-quota-row-label' },
                formatCompactBucketLabel(group.name, bucket, multiGroup),
              ),
              h(
                'span',
                { className: 'am-quota-bar' },
                h('span', {
                  className: 'am-quota-bar-fill',
                  'data-tone': tone,
                  style: { width: `${bucket.remainingPercent}%` },
                }),
              ),
              h(
                'span',
                { className: 'am-quota-pct', 'data-tone': tone },
                `${bucket.remainingPercent}%`,
              ),
            );
          }),
        )
      : h(
          'div',
          { className: 'am-quota-note', 'data-tone': noteTone, title: quota.note || undefined },
          quota.note || tr('quota.noBreakdown'),
        ),
    rows.length > 0 && quota.credits && (quota.credits.hasCredits || quota.credits.unlimited)
      ? h('div', { className: 'am-quota-credits' }, formatCreditsLine(quota.credits))
      : null,
  );
}

export function AdapterQuotaDetails(props: { adapter: AdapterDetailView }) {
  const { adapter } = props;
  const { cfg, refreshing } = useMeshStore((st) => ({
    cfg: st.settings?.adapters?.[adapter.id],
    refreshing: isQuotaRefreshing(adapter.id),
  }));
  const isEnabled = cfg?.enabled !== undefined ? Boolean(cfg.enabled) : adapter.enabled !== false;
  const quota = adapter.quota;
  const unsupported = adapter.quotaSupport === 'unsupported';
  const canRefresh = adapter.found && isEnabled && !unsupported;
  const plan = quota?.plan || adapter.capabilities?.accountTier;
  const badge = quota ? QUOTA_STATUS_BADGES[quota.status] : undefined;
  const creditsText = formatCreditsLine(quota?.credits);

  return h(
    'div',
    { className: 'am-quota-detail' },
    h(
      'div',
      { className: 'am-quota-detail-head' },
      h(
        'div',
        { className: 'am-quota-detail-title' },
        h('span', { className: 'am-group-title', style: { margin: 0 } }, tr('quota.quotaAndPlan')),
        plan ? h('span', { className: 'am-quota-plan' }, plan) : null,
        badge ? h(StatusPill, { tone: badge.tone, label: badge.label }) : null,
      ),
      !unsupported
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny',
              disabled: !canRefresh || refreshing,
              onClick: () => void refreshAdapterQuota(adapter.id),
            },
            refreshing ? tr('quota.refreshing') : tr('quota.refreshQuota'),
          )
        : null,
    ),
    quota
      ? h(
          'div',
          { className: 'am-quota-detail-meta' },
          quota.source ? h('span', null, tr('quota.source', { source: quota.source })) : null,
          h(
            'span',
            null,
            tr('quota.refreshedAt', { time: formatLocalTimestamp(quota.fetchedAt), ago: formatQuotaFetchedAgo(quota.fetchedAt) }),
          ),
        )
      : null,
    quota && quota.groups.length > 0
      ? h(
          'div',
          { className: 'am-quota-groups' },
          ...quota.groups.map((group) =>
            h(
              'div',
              { key: group.id, className: 'am-quota-group' },
              h(
                'div',
                { className: 'am-quota-group-head' },
                h('strong', null, group.name),
                group.description
                  ? h('span', { className: 'am-quota-group-desc' }, group.description)
                  : null,
              ),
              h(
                'div',
                { className: 'am-quota-group-rows' },
                ...group.buckets.map((bucket) => {
                  const tone = quotaTone(bucket.remainingPercent);
                  const countdown = formatQuotaResetCountdown(bucket.resetAt);
                  const resetLocal = formatLocalTimestamp(bucket.resetAt);
                  return h(
                    'div',
                    { key: bucket.id, className: 'am-quota-detail-row' },
                    h(
                      'div',
                      { className: 'am-quota-detail-row-top' },
                      h('span', null, bucket.label),
                      h(
                        'span',
                        { className: 'am-quota-pct', 'data-tone': tone },
                        tr('quota.remainingUsed', { remaining: bucket.remainingPercent, used: bucket.usedPercent }),
                      ),
                    ),
                    h(
                      'div',
                      { className: 'am-quota-bar wide' },
                      h('span', {
                        className: 'am-quota-bar-fill',
                        'data-tone': tone,
                        style: { width: `${bucket.remainingPercent}%` },
                      }),
                    ),
                    countdown
                      ? h(
                          'div',
                          { className: 'am-quota-reset' },
                          resetLocal ? `${countdown} · ${resetLocal}` : countdown,
                        )
                      : null,
                  );
                }),
              ),
            ),
          ),
        )
      : null,
    creditsText ? h('div', { className: 'am-quota-credits' }, tr('quota.extraCredits', { credits: creditsText })) : null,
    unsupported
      ? h(
          'div',
          { className: 'am-quota-note' },
          adapter.id === 'minimax'
            ? tr('quota.minimaxNoQuota')
            : adapter.id === 'dsh'
              ? tr('quota.dshNoQuota')
              : tr('quota.agentNoQuota'),
        )
      : !quota
        ? h(
            'div',
            { className: 'am-quota-note' },
            adapter.found
              ? tr('quota.quotaHintRefresh')
              : tr('quota.cliMissingNoQuota'),
          )
        : quota.note
          ? h(
              'div',
              {
                className: 'am-quota-note',
                'data-tone':
                  quota.status === 'error'
                    ? 'err'
                    : quota.status === 'unauthenticated' || quota.status === 'unavailable'
                      ? 'warn'
                      : 'muted',
              },
              quota.note,
            )
          : null,
  );
}
