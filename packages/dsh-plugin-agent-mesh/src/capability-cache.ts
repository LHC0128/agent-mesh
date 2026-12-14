import * as fsSync from 'node:fs';
import type {
  AcpLaunchSpec,
  AcpModelState,
  SessionConfigOption,
  SessionModeState,
} from '@agent-mesh/acp-core';

import {
  saveCapabilities,
  type AdapterCapabilitySnapshot,
  type AdapterFeatureFlags,
} from './config-store.js';

/** Inputs a probe or warm session can capture for one adapter. */
export interface CapabilityRecordInput {
  modes?: SessionModeState | null;
  models?: AcpModelState | null;
  configOptions?: SessionConfigOption[] | null;
  features?: AdapterFeatureFlags;
  accountTier?: string;
}

export interface CapabilityCacheDeps {
  configFile?: string | null;
  resolveLaunchSpec(adapterId: string): AcpLaunchSpec | undefined;
  knownAdapterIds(): string[];
  reportCleanupFailure(scope: string, error: unknown): void;
  onCapabilitiesUpdated(
    adapterId: string,
    capabilities: AdapterCapabilitySnapshot,
    timestamp: string,
  ): void;
}

/**
 * Capability snapshots captured from probes and warm sessions: signature de-duplication,
 * `--patch` source-stamp invalidation and persistence filtered to discovered adapters.
 * Dependencies are injected so this module never touches the service instance.
 */
export class CapabilityCache {
  private readonly cache: Map<string, AdapterCapabilitySnapshot>;
  private readonly signatures = new Map<string, string>();
  private readonly sourceStampCache = new Map<
    string,
    { value: string | undefined; checkedAt: number }
  >();

  constructor(
    initial: Record<string, AdapterCapabilitySnapshot>,
    private readonly deps: CapabilityCacheDeps,
  ) {
    this.cache = new Map(Object.entries(initial));
    for (const [id, snap] of this.cache) {
      this.signatures.set(
        id,
        JSON.stringify([
          snap.modes,
          snap.models,
          snap.configOptions,
          snap.features ?? null,
          snap.accountTier ?? null,
          snap.sourceStamp ?? null,
        ]),
      );
    }
  }

  /** Cached subscription tier name captured from ACP session metadata, if any. */
  getAccountTier(adapterId: string): string | undefined {
    return this.cache.get(adapterId)?.accountTier;
  }

  /** Cached snapshot, discarded when the adapter's `--patch` source changed since recording. */
  getFresh(adapterId: string, spec: AcpLaunchSpec | undefined): AdapterCapabilitySnapshot | undefined {
    const rawCached = this.cache.get(adapterId);
    const currentStamp = this.resolveSourceStamp(spec);
    return rawCached && (!currentStamp || rawCached.sourceStamp === currentStamp)
      ? rawCached
      : undefined;
  }

  private resolveSourceStamp(spec: AcpLaunchSpec | undefined): string | undefined {
    if (!spec?.args?.length) return undefined;
    const patchIdx = spec.args.indexOf('--patch');
    if (patchIdx < 0) return undefined;
    const patchPath = spec.args[patchIdx + 1];
    if (!patchPath) return undefined;
    const now = Date.now();
    const cached = this.sourceStampCache.get(patchPath);
    if (cached && now - cached.checkedAt < 2000) {
      return cached.value;
    }
    let value: string | undefined;
    try {
      const stat = fsSync.statSync(patchPath);
      value = `patch:${Math.floor(stat.mtimeMs)}:${stat.size}`;
    } catch {
      value = undefined;
    }
    this.sourceStampCache.set(patchPath, { value, checkedAt: now });
    return value;
  }

  async record(
    adapterId: string,
    caps: CapabilityRecordInput,
  ): Promise<void> {
    const modes = caps.modes ?? null;
    const models = caps.models ?? null;
    const configOptions = caps.configOptions ?? null;
    const existingFeatures = this.cache.get(adapterId)?.features;
    const features = caps.features
      ? { ...(existingFeatures ?? {}), ...caps.features }
      : existingFeatures;
    const existingAccountTier = this.cache.get(adapterId)?.accountTier;
    const accountTier = caps.accountTier?.trim() || existingAccountTier;
    const sourceStamp = this.resolveSourceStamp(this.deps.resolveLaunchSpec(adapterId));
    const sig = JSON.stringify([
      modes,
      models,
      configOptions,
      features ?? null,
      accountTier ?? null,
      sourceStamp ?? null,
    ]);
    if (this.signatures.get(adapterId) === sig) {
      return;
    }
    const updatedAt = new Date().toISOString();
    const snapshot: AdapterCapabilitySnapshot = {
      modes,
      models,
      configOptions,
      ...(features && Object.keys(features).length > 0 ? { features } : {}),
      ...(accountTier ? { accountTier } : {}),
      updatedAt,
      ...(sourceStamp ? { sourceStamp } : {}),
    };
    this.signatures.set(adapterId, sig);
    this.cache.set(adapterId, snapshot);
    this.deps.onCapabilitiesUpdated(adapterId, structuredClone(snapshot), updatedAt);

    const known = new Set(this.deps.knownAdapterIds());
    const persisted = Object.fromEntries(
      [...this.cache].filter(([id]) => known.has(id)),
    );
    await saveCapabilities(this.deps.configFile, persisted).catch((error) =>
      this.deps.reportCleanupFailure('persist-capabilities', error),
    );
  }
}
