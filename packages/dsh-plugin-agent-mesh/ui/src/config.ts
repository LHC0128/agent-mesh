/**
 * adapter capability flattening and permission-policy helpers.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmNode, AmSwarmPermission } from './ui-types.js';
import type { AmCapOption, AmCaps, AmConfigOptionEntry, AmEffortCaps, AmExtraConfigOption, AmModeCaps, AmModelCaps } from './ui-models.js';
import { h } from './runtime.js';
import type { AcpPermissionPolicy, AdapterDetailView, ManagedAcpSession } from './contracts.js';
import { tr } from './i18n/index.js';

export function localizeOption(map: Record<string, string>, id: unknown, fallback?: string | null): string {
  const key = String(id || '');
  return map[key] || map[key.toLowerCase()] || fallback || key;
}


/** The swarm only has read_only / workspace_full: unknown ACP policies must stay read-only. */
/** Host metadata is Record<string, unknown>; policy fields must be narrowed, never trusted. */
export function asPermissionPolicy(value: unknown): AcpPermissionPolicy | undefined {
  return value === 'auto_allow' || value === 'read_only' || value === 'deny_all' || value === 'ask_user'
    ? value
    : undefined;
}


export function swarmPermissionFromPolicy(policy?: AcpPermissionPolicy | null): AmSwarmPermission {
  return policy === 'auto_allow' || policy === 'ask_user' ? 'workspace_full' : 'read_only';
}


export function acpPolicyFromSwarmPermission(permission?: string | null): AcpPermissionPolicy {
  if (permission === 'read_only') return 'read_only';
  if (permission === 'workspace_full') return 'auto_allow';
  return 'ask_user';
}


/** Formats a raw or grouped JSON model ID (e.g. `["opencode-go","deepseek-v4.1-flash"]`) into a readable label. */
export function formatModelLabel(modelId: string | null | undefined, caps?: AmCaps | null): string {
  const raw = String(modelId || '').trim();
  if (!raw) return '';
  const option = caps?.models?.options.find((opt) => opt.id === raw);
  if (option?.label && !option.label.startsWith('[') && !option.label.startsWith('{')) {
    return option.label;
  }
  if (raw.startsWith('[')) {
    const tokens = raw.match(/"([^"]+)"/g);
    if (tokens && tokens.length > 0) {
      const last = tokens[tokens.length - 1].slice(1, -1).trim();
      if (last) return last;
    }
  }
  return raw;
}


/** Handles both flat ACP config options and grouped `{ group, name, options }` lists. */
function flattenConfigOptions(rawOptions: unknown): AmCapOption[] {
  if (!Array.isArray(rawOptions)) return [];
  const out: AmCapOption[] = [];
  for (const entry of rawOptions) {
    if (!entry || typeof entry !== 'object') continue;
    if (Array.isArray(entry.options)) {
      const groupLabel = entry.name || entry.group || '';
      for (const child of entry.options) {
        if (!child || typeof child !== 'object' || child.value === undefined) continue;
        out.push({
          id: String(child.value),
          label: child.name || String(child.value),
          ...(groupLabel ? { group: groupLabel } : {}),
          ...(child.description ? { description: child.description } : {}),
        });
      }
      continue;
    }
    if (entry.value === undefined) continue;
    out.push({
      id: String(entry.value),
      label: entry.name || String(entry.value),
      ...(entry.description ? { description: entry.description } : {}),
    });
  }
  return out;
}


export function renderSelectOptions(options: AmCapOption[]): AmNode[] {
  const hasGroups = options.some((opt) => opt.group);
  if (!hasGroups) {
    return options.map((opt) =>
      h('option', { key: opt.id, value: opt.id, title: opt.description || undefined }, opt.label),
    );
  }
  const groups: Array<[string, AmCapOption[]]> = [];
  const byGroup = new Map<string, AmCapOption[]>();
  for (const opt of options) {
    const key = opt.group || '';
    if (!byGroup.has(key)) {
      const bucket: AmCapOption[] = [];
      byGroup.set(key, bucket);
      groups.push([key, bucket]);
    }
    byGroup.get(key)!.push(opt);
  }
  return groups.map(([groupLabel, items]) =>
    groupLabel
      ? h(
          'optgroup',
          { key: groupLabel, label: groupLabel },
          ...items.map((opt) =>
            h('option', { key: opt.id, value: opt.id, title: opt.description || undefined }, opt.label),
          ),
        )
      : items.map((opt) =>
          h('option', { key: opt.id, value: opt.id, title: opt.description || undefined }, opt.label),
        ),
  );
}


/** The panel renders ACP config options by field name; flattenConfigOptions re-validates each entry. */
function configOptionsOf(
  caps: { configOptions?: readonly unknown[] | null } | null | undefined,
): AmConfigOptionEntry[] {
  return (caps?.configOptions || []) as AmConfigOptionEntry[];
}

export function extractCaps(
  adapter: AdapterDetailView | null | undefined,
  liveSession: ManagedAcpSession | null | undefined,
): AmCaps {
  const caps = liveSession
    ? {
        models: liveSession.models,
        modes: liveSession.modes,
        configOptions: liveSession.configOptions,
      }
    : adapter?.capabilities;

  if (!caps) return { models: null, efforts: null, modes: null };

  let models: AmModelCaps | null = null;
  const modelCfg = configOptionsOf(caps).find(
    (o) => o.category === 'model' || o.id === 'model',
  );
  const modelCfgOptions = modelCfg ? flattenConfigOptions(modelCfg.options) : [];
  if (modelCfg && modelCfgOptions.length > 0) {
    models = {
      source: 'config',
      configId: modelCfg.id,
      currentId: String(modelCfg.currentValue || ''),
      options: modelCfgOptions,
    };
  } else if (caps.models?.availableModels?.length) {
    models = {
      source: 'models',
      currentId: caps.models.currentModelId || '',
      options: caps.models.availableModels.map((m) => ({
        id: m.modelId,
        label: m.name || m.modelId,
        ...(m.description ? { description: m.description } : {}),
      })),
    };
  }

  let efforts: AmEffortCaps | null = null;
  const effortCfg = configOptionsOf(caps).find(isEffortOption);
  // Agents list levels in any order (one reports xhigh, high, low, max, medium); show them by strength.
  const effortCfgOptions = effortCfg ? sortEfforts(flattenConfigOptions(effortCfg.options)) : [];
  if (effortCfg && effortCfgOptions.length > 0) {
    efforts = {
      configId: effortCfg.id,
      label: effortCfg.name || tr('chat.effortConfigFallback'),
      currentId: String(effortCfg.currentValue || ''),
      options: effortCfgOptions,
    };
  }

  let modes: AmModeCaps | null = null;
  if (caps.modes?.availableModes?.length) {
    modes = {
      currentId: caps.modes.currentModeId || '',
      options: caps.modes.availableModes.map((m) => ({
        id: m.id,
        label: m.name || m.id,
        ...(m.description ? { description: m.description } : {}),
      })),
    };
  }

  const approvalCfg = configOptionsOf(caps).find((o) => o.category === '_permission');
  const approvalOptions = approvalCfg ? flattenConfigOptions(approvalCfg.options) : [];
  const approval: AmEffortCaps | null = approvalCfg && approvalOptions.length
    ? { configId: approvalCfg.id, label: String(approvalCfg.name || approvalCfg.id || ''), currentId: String(approvalCfg.currentValue || ''), options: approvalOptions }
    : null;

  return { models, efforts, modes, approval, extras: extraConfigOptions(configOptionsOf(caps)) };
}


const isEffortOption = (o: AmConfigOptionEntry): boolean =>
  o.category === 'thought_level' || /reason|thought|effort/i.test(String(o.id || ''));

/** Categories with a dedicated control; every other select option is an "extra" (context window, speed...). */
const DEDICATED_CATEGORIES = new Set(['model', 'thought_level', 'mode', '_permission']);

function extraConfigOptions(entries: AmConfigOptionEntry[]): AmExtraConfigOption[] {
  const extras: AmExtraConfigOption[] = [];
  for (const entry of entries) {
    if (DEDICATED_CATEGORIES.has(String(entry.category || '')) || entry.id === 'model' || isEffortOption(entry)) continue;
    if (entry.type !== undefined && entry.type !== 'select') continue;
    const options = flattenConfigOptions(entry.options);
    if (!entry.id || options.length < 2) continue;
    extras.push({
      id: String(entry.id),
      ...(entry.category ? { category: String(entry.category) } : {}),
      label: entry.name || String(entry.id),
      ...(entry.description ? { description: entry.description } : {}),
      currentId: String(entry.currentValue ?? ''),
      options,
    });
  }
  return extras;
}

/** Weakest to strongest; `default` (the agent decides) first, unknown levels keep their order at the end. */
const EFFORT_ORDER = ['default', 'off', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];

export function sortEfforts(options: AmCapOption[]): AmCapOption[] {
  const rank = (id: string) => {
    const at = EFFORT_ORDER.indexOf(id.toLowerCase());
    return at < 0 ? EFFORT_ORDER.length : at;
  };
  return options.map((option, index) => ({ option, index }))
    .sort((a, b) => rank(a.option.id) - rank(b.option.id) || a.index - b.index)
    .map(({ option }) => option);
}

/**
 * The model list a picker shows: the adapter's chosen subset (settings), never hiding the ids in
 * `keep` (the live or default model). An empty or stale subset shows every model.
 */
export function pickableCaps(caps: AmCaps, visibleModelIds: readonly string[] | undefined, keep: Array<string | undefined>): AmCaps {
  if (!caps.models || !visibleModelIds?.length) return caps;
  const shown = new Set([...visibleModelIds, ...keep.filter((id): id is string => Boolean(id))]);
  const options = caps.models.options.filter((option) => shown.has(option.id));
  if (!options.some((option) => visibleModelIds.includes(option.id))) return caps;
  return { ...caps, models: { ...caps.models, options } };
}
