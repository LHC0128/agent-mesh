/**
 * Client-side state and pure display formatters for manual-refresh subscription quotas.
 * Kept separate from store.ts so store.ts remains under the UI module line budget.
 */
import { apiJson } from './api.js';
import type {
  AdapterDetailView,
  AdapterQuotaBucket,
  AdapterQuotaSnapshot,
} from './contracts.js';
import type { AmServerEvent, MeshStore } from './ui-types.js';

interface AmQuotaRefreshResponse {
  quota?: AdapterQuotaSnapshot;
  adapters?: AdapterDetailView[];
}

interface AmQuotaRefreshAllResponse {
  quotas?: Record<string, AdapterQuotaSnapshot>;
  adapters?: AdapterDetailView[];
}

const refreshingQuotaIds = new Set<string>();
let refreshingAllQuotas = false;
let boundStore: MeshStore | null = null;

/** Binds the singleton store once so manual quota actions apply snapshots and notify listeners. */
export function bindQuotaStore(target: MeshStore): void {
  boundStore = target;
}

/** Handles `quota_updated` SSE events pushed after a manual refresh completes on the server. */
export function handleQuotaSseEvent(ev: AmServerEvent, target: MeshStore): boolean {
  if (ev.type !== 'quota_updated' || !ev.adapterId || !ev.quota) return false;
  target.adapters = target.adapters.map((a) =>
    a.id === ev.adapterId ? { ...a, quota: ev.quota } : a,
  );
  target.scheduleNotify();
  return true;
}

export function isQuotaRefreshing(adapterId: string): boolean {
  return refreshingQuotaIds.has(adapterId);
}

export function isAnyQuotaRefreshing(): boolean {
  return refreshingAllQuotas || refreshingQuotaIds.size > 0;
}

export function canRefreshAdapterQuota(adapter: AdapterDetailView): boolean {
  const cfg = boundStore?.settings?.adapters?.[adapter.id];
  const isEnabled = cfg?.enabled !== undefined ? Boolean(cfg.enabled) : adapter.enabled !== false;
  return adapter.found && isEnabled && adapter.quotaSupport !== 'unsupported';
}

export async function refreshAdapterQuota(adapterId: string): Promise<AdapterQuotaSnapshot | null> {
  if (!adapterId || refreshingQuotaIds.has(adapterId) || refreshingAllQuotas) return null;
  refreshingQuotaIds.add(adapterId);
  boundStore?.notify();
  try {
    const res = await apiJson<AmQuotaRefreshResponse>(
      `/agent-mesh/api/adapters/${encodeURIComponent(adapterId)}/quota/refresh`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    );
    if (boundStore) {
      if (Array.isArray(res.adapters)) {
        boundStore.applySnapshot({ adapters: res.adapters });
      } else if (res.quota) {
        boundStore.adapters = boundStore.adapters.map((a) =>
          a.id === adapterId ? { ...a, quota: res.quota } : a,
        );
        boundStore.notify();
      }
    }
    return res.quota ?? null;
  } catch (error) {
    boundStore?.reportError(error, '刷新订阅额度失败');
    return null;
  } finally {
    refreshingQuotaIds.delete(adapterId);
    boundStore?.notify();
  }
}

export async function refreshAllAdapterQuotas(): Promise<void> {
  if (refreshingAllQuotas) return;
  refreshingAllQuotas = true;
  const targetIds = (boundStore?.adapters || [])
    .filter((adapter) => canRefreshAdapterQuota(adapter))
    .map((adapter) => adapter.id);
  for (const id of targetIds) refreshingQuotaIds.add(id);
  boundStore?.notify();
  try {
    const res = await apiJson<AmQuotaRefreshAllResponse>(
      '/agent-mesh/api/adapters/quota/refresh',
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    );
    if (boundStore && Array.isArray(res.adapters)) {
      boundStore.applySnapshot({ adapters: res.adapters });
    }
  } catch (error) {
    boundStore?.reportError(error, '批量刷新订阅额度失败');
  } finally {
    refreshingAllQuotas = false;
    for (const id of targetIds) refreshingQuotaIds.delete(id);
    boundStore?.notify();
  }
}

export function quotaTone(remainingPercent: number): 'ok' | 'warn' | 'err' {
  if (remainingPercent <= 0) return 'err';
  if (remainingPercent <= 20) return 'warn';
  return 'ok';
}

function compactWindowToken(bucket: AdapterQuotaBucket): string {
  if (bucket.window === '5h' || /5\s*小时|five\s*hour/i.test(bucket.label)) return '5h';
  if (bucket.window === 'weekly' || /周|weekly/i.test(bucket.label)) return '周';
  return bucket.label.trim() || bucket.window || '窗口';
}

function compactGroupPrefix(groupName: string): string {
  if (/gemini/i.test(groupName)) return 'Gemini';
  if (/claude/i.test(groupName) && /gpt/i.test(groupName)) return 'Claude/GPT';
  return groupName.trim();
}

export function formatCompactBucketLabel(
  groupName: string,
  bucket: AdapterQuotaBucket,
  multiGroup: boolean,
): string {
  const win = compactWindowToken(bucket);
  if (!multiGroup) {
    return win === '5h' || win === '周' ? `${win} 窗口` : win;
  }
  const prefix = compactGroupPrefix(groupName);
  return prefix ? `${prefix} · ${win}` : win;
}

export function formatQuotaResetCountdown(resetAt?: string, nowMs = Date.now()): string {
  if (!resetAt) return '';
  const targetMs = Date.parse(resetAt);
  if (!Number.isFinite(targetMs)) return '';
  const diffMs = targetMs - nowMs;
  if (diffMs <= 60_000) return '即将重置';
  const totalMins = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) {
    return hours > 0 ? `${days} 天 ${hours} 小时后重置` : `${days} 天后重置`;
  }
  if (hours > 0) {
    return mins > 0 ? `${hours} 小时 ${mins} 分后重置` : `${hours} 小时后重置`;
  }
  return `${mins} 分钟后重置`;
}

export function formatQuotaFetchedAgo(fetchedAt?: string, nowMs = Date.now()): string {
  if (!fetchedAt) return '';
  const ms = Date.parse(fetchedAt);
  if (!Number.isFinite(ms)) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 60) return '刚刚';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} 分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  return `${days} 天前`;
}
