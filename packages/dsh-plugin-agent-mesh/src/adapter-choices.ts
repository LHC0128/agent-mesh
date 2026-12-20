import type { AdapterDetailView } from './adapter-catalog.js';
import { memberWorkspaceMode } from './swarm-slots.js';

/** Enough for a coordinator to pick; the full catalog stays in the panel. */
const MAX_CHOICES = 40;

/** What an external coordinator may pass as `model` / `reasoning_effort` for one adapter. */
export interface AdapterChoices {
  id: string;
  title: string;
  /** Used when swarm_spawn omits `model` (panel default, else the agent's own current model). */
  defaultModel: string | null;
  models: Array<{ id: string; name?: string }>;
  /** null = the agent exposes no reasoning-effort option. */
  reasoningEfforts: string[] | null;
  defaultReasoningEffort: string | null;
  /** Used when swarm_spawn omits `workspace_mode` for a writing worker in a Git project. */
  defaultWorkspaceMode: 'inherit' | 'worktree';
  /** The agent has not been probed yet: models are unknown until it ran once (panel: refresh). */
  unprobed?: true;
}

function selectEntries(option: unknown): Array<{ value: string; name?: string }> {
  const entries = (option as { options?: unknown }).options;
  if (!Array.isArray(entries)) return [];
  const values: Array<{ value: string; name?: string }> = [];
  for (const entry of entries) {
    const nested = (entry as { options?: unknown }).options;
    const leaves = Array.isArray(nested) ? nested : [entry];
    for (const leaf of leaves) {
      const { value, name } = leaf as { value?: unknown; name?: unknown };
      if (typeof value === 'string') values.push(typeof name === 'string' ? { value, name } : { value });
    }
  }
  return values;
}

/** Same precedence as the panel's picker: a `model` config option, else the ACP models state. */
function modelOption(options: readonly unknown[] | null | undefined): unknown {
  return options?.find((opt) => {
    const o = opt as { category?: unknown; id?: unknown };
    return o.category === 'model' || o.id === 'model';
  });
}

/** Same lookup the session preferences use to apply a reasoning effort. */
function effortOption(options: readonly unknown[] | null | undefined): unknown {
  return options?.find((opt) => {
    const o = opt as { category?: unknown; id?: unknown };
    return o.category === 'thought_level' || (typeof o.id === 'string' && /reason|thought|effort/i.test(o.id));
  });
}

export function adapterChoices(adapter: AdapterDetailView): AdapterChoices {
  const caps = adapter.capabilities;
  const visible = new Set(adapter.visibleModelIds ?? []);
  const modelCfg = modelOption(caps?.configOptions);
  const fromConfig = modelCfg ? selectEntries(modelCfg).map((entry) => ({ id: entry.value, name: entry.name })) : [];
  const catalog = fromConfig.length > 0
    ? fromConfig
    : (caps?.models?.availableModels ?? []).map((model) => ({ id: model.modelId, name: model.name }));
  const models = catalog
    .filter((model) => visible.size === 0 || visible.has(model.id))
    .slice(0, MAX_CHOICES)
    .map((model) => (model.name && model.name !== model.id ? { id: model.id, name: model.name } : { id: model.id }));
  const configModel = (modelCfg as { currentValue?: unknown } | undefined)?.currentValue;
  const effort = effortOption(caps?.configOptions);
  const efforts = effort ? selectEntries(effort).map((entry) => entry.value).slice(0, MAX_CHOICES) : [];
  const currentEffort = (effort as { currentValue?: unknown } | undefined)?.currentValue;
  return {
    id: adapter.id,
    title: adapter.title,
    defaultModel:
      adapter.defaultModelId ??
      (fromConfig.length > 0 && typeof configModel === 'string' ? configModel : caps?.models?.currentModelId) ??
      null,
    models,
    reasoningEfforts: efforts.length > 0 ? efforts : null,
    defaultReasoningEffort:
      adapter.defaultReasoningEffort ?? (typeof currentEffort === 'string' ? currentEffort : null),
    defaultWorkspaceMode: memberWorkspaceMode(adapter.workspaceMode),
    ...(caps ? {} : { unprobed: true as const }),
  };
}
