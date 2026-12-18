import {
  findLaunchSpecViolation,
  type AcpLaunchSpec,
  type AcpPermissionPolicy,
  type AcpProbeReport,
} from '@agent-mesh/acp-core';
import {
  buildAdapterLaunchSpec,
  discoverAllAdapters,
  findAdapter,
  type AdapterQuotaSnapshot,
  type AdapterInstallView,
  type AdapterQuotaSupport,
  type AdapterQuirks,
  type DiscoveredAcpAdapter,
} from '@agent-mesh/adapters';

import type { CapabilityCache } from './capability-cache.js';
import type { AdapterCapabilitySnapshot, AgentMeshSettings } from './config-store.js';
import { injectContextLimit } from './context-limit.js';
import type { QuotaCache } from './quota-cache.js';
import { errorMessage } from '@agent-mesh/wire';

/** Adapter catalog: launch-spec resolution (custom specs + settings overrides + discovery) and
 * the detail view returned to the settings UI. Capability data is read through the cache. */

export interface AdapterDetailView {
  id: string;
  title: string;
  shortName?: string;
  tier: DiscoveredAcpAdapter['tier'];
  protocol: string;
  primary: boolean;
  found: boolean;
  enabled: boolean;
  command: string;
  args: string[];
  overriddenCommand?: string;
  defaultModelId?: string;
  defaultReasoningEffort?: string;
  defaultModeId?: string;
  permissionPolicy?: AcpPermissionPolicy;
  workspaceMode?: 'worktree' | 'inherit';
  visibleModelIds?: string[];
  defaultConfigOptions?: Record<string, string>;
  defaultContextLimit?: number;
  capabilities?: AdapterCapabilitySnapshot;
  quotaSupport: AdapterQuotaSupport;
  quota?: AdapterQuotaSnapshot;
  quirks?: AdapterQuirks;
  notes?: string;
  /** Official install route; the panel shows it while the CLI is missing. */
  install?: AdapterInstallView;
}

export function applySpecOverrides(
  base: AcpLaunchSpec,
  override: AgentMeshSettings['adapters'][string] | undefined,
): AcpLaunchSpec {
  if (!override) return base;
  const hasCustomFields =
    override.title !== undefined ||
    override.command !== undefined ||
    override.args !== undefined ||
    override.env !== undefined;
  if (!hasCustomFields) return base;
  const merged: AcpLaunchSpec = {
    ...base,
    ...(override.title ? { title: override.title } : {}),
    ...(override.command ? { command: override.command } : {}),
    ...(override.args !== undefined ? { args: [...override.args] } : {}),
    ...(override.env ? { env: { ...(base.env ?? {}), ...override.env } } : {}),
  };
  const violation = findLaunchSpecViolation(merged);
  if (violation) {
    throw new Error(`Adapter '${base.id}' violates Agent Mesh guardrails: ${violation}.`);
  }
  return merged;
}

export function resolveLaunchSpec(
  id: string,
  settings: AgentMeshSettings,
  customSpecs: Map<string, AcpLaunchSpec>,
): AcpLaunchSpec | undefined {
  const override = settings.adapters[id];
  if (override?.enabled === false) {
    return undefined;
  }
  const custom = customSpecs.get(id);
  if (custom) {
    return applyContextLimitDefault(applySpecOverrides(custom, override), override);
  }
  const found = findAdapter(id);
  if (override?.command) {
    const built = buildAdapterLaunchSpec(id, override.command);
    if (built) {
      return applyContextLimitDefault(applySpecOverrides(built, {
        ...override,
        command: undefined,
      }), override);
    }
    const spec: AcpLaunchSpec = {
      id,
      title: override.title ?? found?.title ?? id,
      tier: found?.tier ?? 'native-acp',
      command: override.command,
      args: override.args ? [...override.args] : [],
      ...(override.env ? { env: { ...override.env } } : {}),
      notes: found ? undefined : 'Configured via Agent Mesh config.json.',
    };
    const violation = findLaunchSpecViolation(spec);
    if (violation) {
      throw new Error(`Adapter '${id}' violates Agent Mesh guardrails: ${violation}.`);
    }
    return applyContextLimitDefault(spec, override);
  }
  if (found?.found && found.spec) {
    return applyContextLimitDefault(applySpecOverrides(found.spec, override), override);
  }
  return undefined;
}

function applyContextLimitDefault(
  spec: AcpLaunchSpec,
  override: AgentMeshSettings['adapters'][string] | undefined,
): AcpLaunchSpec {
  const limit = override?.defaultContextLimit;
  return limit === undefined ? spec : injectContextLimit(spec, limit);
}

export function listDiscoveredAdapters(
  settings: AgentMeshSettings,
  customSpecs: Map<string, AcpLaunchSpec>,
): DiscoveredAcpAdapter[] {
  const builtIn = discoverAllAdapters();
  const seen = new Set<string>(builtIn.map((entry) => entry.id));
  const extras: DiscoveredAcpAdapter[] = [];
  for (const [id, spec] of customSpecs) {
    if (seen.has(id)) continue;
    seen.add(id);
    extras.push({
      id,
      title: spec.title,
      tier: spec.tier,
      primary: false,
      found: true,
      spec,
      searchedPaths: [spec.command],
      notes: spec.notes,
    });
  }
  for (const [id, override] of Object.entries(settings.adapters)) {
    if (seen.has(id) || !override.command) continue;
    seen.add(id);
    const spec: AcpLaunchSpec = {
      id,
      title: override.title ?? id,
      tier: 'native-acp',
      command: override.command,
      args: override.args ? [...override.args] : [],
      ...(override.env ? { env: { ...override.env } } : {}),
      notes: 'Configured via Agent Mesh config.json.',
    };
    const violation = findLaunchSpecViolation(spec);
    extras.push({
      id,
      title: spec.title,
      tier: spec.tier,
      primary: false,
      found: !violation,
      ...(violation ? {} : { spec }),
      searchedPaths: [spec.command],
      notes: violation
        ? `Blocked by Agent Mesh guardrails: ${violation}.`
        : spec.notes,
    });
  }
  return [...builtIn, ...extras];
}

export function buildProbeFailureReport(
  id: string,
  code: 'DISABLED' | 'GUARDRAIL_VIOLATION' | 'NOT_FOUND',
  message: string,
  cwd: string | undefined,
  settings: AgentMeshSettings,
): AcpProbeReport {
  if (code === 'DISABLED') {
    return {
      id,
      title: id,
      tier: 'native-acp',
      command: id,
      args: [],
      cwd: cwd ?? '',
      ok: false,
      durationMs: 0,
      error: { code, message },
    };
  }
  const adapter = findAdapter(id);
  const override = settings.adapters[id];
  return {
    id,
    title:
      code === 'GUARDRAIL_VIOLATION'
        ? (override?.title ?? adapter?.title ?? id)
        : (adapter?.title ?? id),
    tier: adapter?.tier ?? 'native-acp',
    command:
      code === 'GUARDRAIL_VIOLATION'
        ? (override?.command ?? adapter?.searchedPaths[0] ?? id)
        : (adapter?.searchedPaths[0] ?? id),
    args: code === 'GUARDRAIL_VIOLATION' ? (override?.args ?? []) : [],
    cwd: cwd ?? '',
    ok: false,
    durationMs: 0,
    error: { code, message },
  };
}

export function listAdapterDetails(
  options: { cloneCapabilities?: boolean } | undefined,
  settings: AgentMeshSettings,
  customSpecs: Map<string, AcpLaunchSpec>,
  capabilities: CapabilityCache,
  quotas?: QuotaCache,
): AdapterDetailView[] {
  const cloneCapabilities = options?.cloneCapabilities ?? true;
  return listDiscoveredAdapters(settings, customSpecs).map((entry) => {
    const override = settings.adapters[entry.id];
    const enabled = override?.enabled !== false;
    let effectiveSpec: AcpLaunchSpec | undefined;
    let guardrailError: string | undefined;
    try {
      effectiveSpec = resolveLaunchSpec(entry.id, settings, customSpecs);
    } catch (err) {
      guardrailError = errorMessage(err);
    }
    const found = !guardrailError && (entry.found || Boolean(override?.command));
    const cached = capabilities.getFresh(entry.id, effectiveSpec);
    const cachedQuota = quotas?.get(entry.id);
    return {
      id: entry.id,
      title: override?.title ?? entry.title,
      ...(entry.shortName ? { shortName: entry.shortName } : {}),
      tier: entry.tier,
      protocol: 'ACP v1 (JSON-RPC over stdio)',
      primary: entry.primary,
      found,
      enabled,
      command: effectiveSpec?.command ?? entry.spec?.command ?? entry.searchedPaths[0] ?? entry.id,
      args: effectiveSpec?.args ?? entry.spec?.args ?? [],
      ...(override?.command ? { overriddenCommand: override.command } : {}),
      ...(override?.defaultModelId ? { defaultModelId: override.defaultModelId } : {}),
      ...(override?.defaultReasoningEffort
        ? { defaultReasoningEffort: override.defaultReasoningEffort }
        : {}),
      ...(override?.defaultModeId ? { defaultModeId: override.defaultModeId } : {}),
      ...(override?.permissionPolicy ? { permissionPolicy: override.permissionPolicy } : {}),
      ...(override?.workspaceMode ? { workspaceMode: override.workspaceMode } : {}),
      ...(override?.visibleModelIds?.length ? { visibleModelIds: [...override.visibleModelIds] } : {}),
      ...(override?.defaultConfigOptions ? { defaultConfigOptions: { ...override.defaultConfigOptions } } : {}),
      ...(override?.defaultContextLimit !== undefined
        ? { defaultContextLimit: override.defaultContextLimit }
        : {}),
      ...(cached
        ? { capabilities: cloneCapabilities ? structuredClone(cached) : cached }
        : {}),
      quotaSupport: entry.quotaSupport ?? 'unsupported',
      ...(cachedQuota
        ? { quota: cloneCapabilities ? structuredClone(cachedQuota) : cachedQuota }
        : {}),
      ...(entry.quirks ? { quirks: entry.quirks } : {}),
      ...(entry.install ? { install: entry.install } : {}),
      notes: guardrailError ?? entry.notes,
    };
  });
}
