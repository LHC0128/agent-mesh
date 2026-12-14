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

const QUOTA_STATUS_BADGES: Partial<Record<AdapterQuotaStatus, { tone: string; label: string }>> = {
  limited: { tone: 'err', label: '已触顶' },
  unauthenticated: { tone: 'warn', label: '未登录' },
  unavailable: { tone: 'warn', label: '不可用' },
  error: { tone: 'err', label: '查询失败' },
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
  if (credits.unlimited) return 'Credits 不限量';
  if (credits.hasCredits) {
    return credits.balance ? `Credits 余额 ${credits.balance}` : 'Credits 可用';
  }
  return credits.balance ? `无额外 Credits（余额 ${credits.balance}）` : '无额外 Credits';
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
      h('span', { className: 'am-quota-note' }, '订阅额度：官方 CLI 暂不支持只读查询'),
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
        refreshing ? '正在刷新订阅额度…' : '未刷新订阅额度，点击下方刷新',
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
                  title: `上次刷新：${formatLocalTimestamp(quota.fetchedAt)}`,
                },
                refreshing ? '刷新中…' : fetchedAgo,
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
            const tipParts = [`${group.name} · ${bucket.label}`, `剩余 ${bucket.remainingPercent}%`];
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
          quota.note || '暂无额度明细',
        ),
    rows.length > 0 && quota.credits && (quota.credits.hasCredits || quota.credits.unlimited)
      ? h('div', { className: 'am-quota-credits' }, formatCreditsLine(quota.credits))
      : null,
  );
}

export function AdapterQuotaDetails(props: { adapter: AdapterDetailView }) {
  const s = useMeshStore();
  const { adapter } = props;
  const cfg = s.settings?.adapters?.[adapter.id];
  const isEnabled = cfg?.enabled !== undefined ? Boolean(cfg.enabled) : adapter.enabled !== false;
  const refreshing = isQuotaRefreshing(adapter.id);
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
        h('span', { className: 'am-group-title', style: { margin: 0 } }, '订阅额度与套餐'),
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
            refreshing ? '刷新中…' : '刷新额度',
          )
        : null,
    ),
    quota
      ? h(
          'div',
          { className: 'am-quota-detail-meta' },
          quota.source ? h('span', null, `来源：${quota.source}`) : null,
          h(
            'span',
            null,
            `刷新时间：${formatLocalTimestamp(quota.fetchedAt)}（${formatQuotaFetchedAgo(quota.fetchedAt)}）`,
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
                        `剩余 ${bucket.remainingPercent}%（已用 ${bucket.usedPercent}%）`,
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
    creditsText ? h('div', { className: 'am-quota-credits' }, `附加额度：${creditsText}`) : null,
    unsupported
      ? h(
          'div',
          { className: 'am-quota-note' },
          adapter.id === 'minimax'
            ? 'MiniMax Code CLI 暂未提供独立只读订阅额度命令（ACP /usage 仅显示单会话用量）。'
            : adapter.id === 'dsh'
              ? 'DeepSeek Harness 宿主暂未暴露公开的订阅额度查询接口。'
              : '该智能体暂未接入官方只读订阅额度查询。',
        )
      : !quota
        ? h(
            'div',
            { className: 'am-quota-note' },
            adapter.found
              ? '尚未刷新订阅额度，点击右上角「刷新额度」即可调用官方只读命令查询（不触发模型推理）。'
              : '未在本机检测到该 CLI，无法查询订阅额度。',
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
