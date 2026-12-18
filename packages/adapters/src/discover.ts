import { findLaunchSpecViolation } from '@agent-mesh/acp-core';
import {
  antigravityAdapter,
  dshAdapter,
  qoderAdapter,
  resolveDshDesktopPatchFile,
} from './agents/index.js';
import { npmGlobalInstallArgs } from './agent-install.js';
import { createDiscoveryContext, findInPath } from './helpers.js';
import { listAdapterDefinitions, onAdapterRegistryChange } from './registry.js';
import type {
  AdapterDefinition,
  AdapterDiscoveryContext,
  AdapterInstallGuide,
  AdapterInstallView,
  DiscoveredAcpAdapter,
} from './types.js';

export { resolveDshDesktopPatchFile };
export type { DiscoveredAcpAdapter };

export function discoverAdapter(
  definition: AdapterDefinition,
  contextOverrides?: Partial<AdapterDiscoveryContext>,
): DiscoveredAcpAdapter {
  const ctx = createDiscoveryContext(contextOverrides);
  const result = definition.discover(ctx);
  if (result.spec) {
    const violation = findLaunchSpecViolation(result.spec);
    if (violation) {
      throw new Error(`Adapter '${definition.id}' produced an invalid launch spec: ${violation}.`);
    }
  }
  return {
    id: definition.id,
    title: definition.title,
    ...(definition.shortName ? { shortName: definition.shortName } : {}),
    tier: definition.tier,
    primary: definition.primary,
    found: result.found,
    ...(result.spec ? { spec: result.spec } : {}),
    searchedPaths: result.searchedPaths,
    ...(result.notes ?? definition.notes ? { notes: result.notes ?? definition.notes } : {}),
    ...(definition.quirks ? { quirks: definition.quirks } : {}),
    ...(definition.advertisesSkillCommands !== undefined
      ? { advertisesSkillCommands: definition.advertisesSkillCommands }
      : {}),
    quotaSupport: definition.quotaSupport ?? 'unsupported',
    ...(definition.install ? { install: resolveInstallView(definition.install, ctx.platform) } : {}),
  };
}

/** The install guide for one platform: Windows shows PowerShell commands, everything else POSIX shell. */
export function resolveInstallView(
  guide: AdapterInstallGuide,
  platform: NodeJS.Platform,
): AdapterInstallView {
  return {
    docsUrl: guide.docsUrl,
    commands: [...(platform === 'win32' ? guide.commands.win32 : guide.commands.posix)],
    ...(guide.npmPackages?.length
      ? { oneClickCommand: `npm ${npmGlobalInstallArgs(guide.npmPackages).join(' ')}` }
      : {}),
    ...(guide.loginCommand ? { loginCommand: guide.loginCommand } : {}),
  };
}

export function discoverDshAdapter(): DiscoveredAcpAdapter {
  return discoverAdapter(dshAdapter);
}

export function discoverQoderAdapter(): DiscoveredAcpAdapter {
  return discoverAdapter(qoderAdapter);
}

export function discoverAntigravityAdapter(): DiscoveredAcpAdapter {
  return discoverAdapter(antigravityAdapter);
}

export function discoverOptionalAdapter(
  id: 'codex' | 'claude',
  title: string,
  binNames: string[],
): DiscoveredAcpAdapter {
  const found = findInPath(binNames);
  return {
    id,
    title,
    tier: 'official-acp-adapter',
    primary: false,
    found: Boolean(found),
    searchedPaths: found ? [found] : [],
    ...(found
      ? {
          spec: {
            id,
            title,
            tier: 'official-acp-adapter',
            command: found,
            args: [],
          },
        }
      : {}),
  };
}

function scanAllAdapters(): DiscoveredAcpAdapter[] {
  const ctx = createDiscoveryContext();
  return listAdapterDefinitions().map((definition) => discoverAdapter(definition, ctx));
}

export interface DiscoverCacheStats {
  ttlMs: number;
  cached: boolean;
  ageMs: number | null;
  hits: number;
  misses: number;
  invalidations: number;
}

const DEFAULT_DISCOVER_TTL_MS = 60_000;

interface DiscoverSnapshot {
  entries: DiscoveredAcpAdapter[];
  storedAt: number;
}

let snapshot: DiscoverSnapshot | undefined;
let ttlMs = DEFAULT_DISCOVER_TTL_MS;
let hits = 0;
let misses = 0;
let invalidations = 0;

/**
 * A cached entry is shared by every caller, so it is frozen: mutating it would
 * silently corrupt later reads.
 */
function freezeAdapter(entry: DiscoveredAcpAdapter): DiscoveredAcpAdapter {
  if (entry.spec) {
    Object.freeze(entry.spec.args);
    if (entry.spec.env) {
      Object.freeze(entry.spec.env);
    }
    Object.freeze(entry.spec);
  }
  if (entry.quirks) {
    Object.freeze(entry.quirks);
  }
  if (entry.install) {
    Object.freeze(entry.install.commands);
    Object.freeze(entry.install);
  }
  Object.freeze(entry.searchedPaths);
  return Object.freeze(entry);
}

function currentSnapshot(): DiscoveredAcpAdapter[] {
  const now = Date.now();
  if (snapshot && now - snapshot.storedAt < ttlMs) {
    hits += 1;
    return snapshot.entries;
  }
  misses += 1;
  const entries = scanAllAdapters().map(freezeAdapter);
  snapshot = { entries, storedAt: now };
  return entries;
}

/**
 * Process-level memoized discovery. The scan costs thousands of `statSync` calls, so
 * it is cached for `ttlMs` (default 60s) and shared with `findAdapter`.
 */
export function discoverAllAdapters(): DiscoveredAcpAdapter[] {
  return currentSnapshot().slice();
}

/** Reads from the same cached scan as `discoverAllAdapters`; never triggers a second scan. */
export function findAdapter(id: string): DiscoveredAcpAdapter | undefined {
  return currentSnapshot().find((entry) => entry.id === id);
}

/** Drops the cached scan so the next call re-scans the machine. */
export function invalidateAdapterCache(): void {
  if (snapshot) {
    invalidations += 1;
  }
  snapshot = undefined;
}

onAdapterRegistryChange(() => {
  invalidateAdapterCache();
});

export function configureDiscoverCache(options: { ttlMs?: number }): void {
  if (options.ttlMs === undefined) return;
  if (!Number.isFinite(options.ttlMs) || options.ttlMs < 0) {
    throw new RangeError(
      `discover cache ttlMs must be a non-negative finite number, got ${options.ttlMs}`,
    );
  }
  ttlMs = options.ttlMs;
}

export function getDiscoverCacheStats(): DiscoverCacheStats {
  return {
    ttlMs,
    cached: snapshot !== undefined,
    ageMs: snapshot ? Date.now() - snapshot.storedAt : null,
    hits,
    misses,
    invalidations,
  };
}
