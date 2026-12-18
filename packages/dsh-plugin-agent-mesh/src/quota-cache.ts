import type { AcpDiagnosticListener } from '@agent-mesh/acp-core';
import {
  getAdapterQuotaSupport,
  type AdapterQuotaFetcher,
  type AdapterQuotaSnapshot,
  type DiscoveredAcpAdapter,
} from '@agent-mesh/adapters';
import { normalizeQuotaSnapshot, saveQuotas, type AgentMeshSettings } from './config-store.js';

export interface QuotaCacheDeps {
  configFile?: string | null;
  isDisposed(): boolean;
  getSettings(): AgentMeshSettings;
  knownAdapterIds(): string[];
  listDiscoveredAdapters(): DiscoveredAcpAdapter[];
  getCachedAccountTier(adapterId: string): string | undefined;
  fetchQuota: AdapterQuotaFetcher;
  reportCleanupFailure(scope: string, error: unknown): void;
  onQuotaUpdated(adapterId: string, quota: AdapterQuotaSnapshot, timestamp: string): void;
  onDiagnostic?: AcpDiagnosticListener;
}

/**
 * Manual-refresh subscription quota cache: deduplicates concurrent refreshes per adapter,
 * forwards native CLI overrides only for native-CLI adapters, and persists PII-free snapshots.
 */
export class QuotaCache {
  private readonly cache: Map<string, AdapterQuotaSnapshot>;
  private readonly inFlight = new Map<string, Promise<AdapterQuotaSnapshot>>();

  constructor(
    initial: Record<string, AdapterQuotaSnapshot>,
    private readonly deps: QuotaCacheDeps,
  ) {
    this.cache = new Map(Object.entries(initial));
  }

  get(adapterId: string): AdapterQuotaSnapshot | undefined {
    return this.cache.get(adapterId);
  }

  async refresh(
    adapterId: string,
    options: { cwd?: string } = {},
  ): Promise<AdapterQuotaSnapshot> {
    if (this.deps.isDisposed()) {
      throw new Error('AgentMeshService has been disposed.');
    }
    const existing = this.inFlight.get(adapterId);
    if (existing) return existing;

    const promise = (async () => {
      const settings = this.deps.getSettings();
      if (settings.adapters[adapterId]?.enabled === false) {
        return {
          adapterId,
          support: getAdapterQuotaSupport(adapterId),
          status: 'unavailable' as const,
          note: '该智能体已在设置中停用。',
          groups: [],
          fetchedAt: new Date().toISOString(),
        };
      }

      // Forward command overrides for adapters whose quota query runs on their ACP binary
      // (`antigravity`, `qoder`, `claude`); `codex` queries native `codex app-server`, not `codex-acp`.
      const commandOverride =
        adapterId === 'antigravity' || adapterId === 'qoder' || adapterId === 'claude'
          ? settings.adapters[adapterId]?.command
          : undefined;

      const rawSnapshot = await this.deps.fetchQuota(adapterId, {
        ...(options.cwd ? { cwd: options.cwd } : {}),
        ...(commandOverride ? { commandOverride } : {}),
        cachedPlan: this.deps.getCachedAccountTier(adapterId),
        onDiagnostic: this.deps.onDiagnostic,
      });
      const snapshot =
        normalizeQuotaSnapshot(adapterId, rawSnapshot) ?? {
          adapterId,
          support: getAdapterQuotaSupport(adapterId),
          status: 'error' as const,
          note: '额度返回格式无效。',
          groups: [],
          fetchedAt: new Date().toISOString(),
        };

      if (this.deps.isDisposed()) {
        return snapshot;
      }

      this.cache.set(adapterId, snapshot);
      this.deps.onQuotaUpdated(adapterId, structuredClone(snapshot), snapshot.fetchedAt);

      const known = new Set(this.deps.knownAdapterIds());
      const persisted = Object.fromEntries([...this.cache].filter(([id]) => known.has(id)));
      await saveQuotas(this.deps.configFile, persisted).catch((error) =>
        this.deps.reportCleanupFailure('persist-quotas', error),
      );
      return snapshot;
    })().finally(() => {
      if (this.inFlight.get(adapterId) === promise) {
        this.inFlight.delete(adapterId);
      }
    });

    this.inFlight.set(adapterId, promise);
    return promise;
  }

  async refreshAll(
    options: { cwd?: string; adapterIds?: string[] } = {},
  ): Promise<Record<string, AdapterQuotaSnapshot>> {
    if (this.deps.isDisposed()) {
      throw new Error('AgentMeshService has been disposed.');
    }
    const settings = this.deps.getSettings();
    const targetIds = options.adapterIds
      ? [...new Set(options.adapterIds.map((id) => id.trim()).filter(Boolean))]
      : this.deps
          .listDiscoveredAdapters()
          .filter(
            (entry) =>
              entry.found &&
              settings.adapters[entry.id]?.enabled !== false &&
              (entry.quotaSupport ?? 'unsupported') !== 'unsupported',
          )
          .map((entry) => entry.id);

    const results = await Promise.all(
      targetIds.map(async (id) => [id, await this.refresh(id, { cwd: options.cwd })] as const),
    );
    return Object.fromEntries(results);
  }
}
