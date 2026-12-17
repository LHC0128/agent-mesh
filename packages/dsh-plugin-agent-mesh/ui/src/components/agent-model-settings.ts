/**
 * Per-agent model settings on the profile card: which models the pickers offer, and defaults for
 * the agent's own model options (a context window, for one). Both are stored as adapter overrides.
 */
import { h, React } from '../runtime.js';
import type { AmCaps } from '../ui-models.js';
import type { AmAdapterOverridePatch } from '../ui-types.js';
import { tr } from '../i18n/index.js';
import { CheckField } from '../host-ui.js';

interface ModelSettingsProps {
  caps: AmCaps;
  current: AmAdapterOverridePatch;
  open: boolean;
  onToggleOpen: () => void;
  persist: (patch: AmAdapterOverridePatch) => void;
}

/** Checked = offered in pickers. Nothing stored means every model, so "all checked" saves as empty. */
export function VisibleModelsField(props: ModelSettingsProps) {
  const options = props.caps.models?.options ?? [];
  if (options.length < 2) return null;
  const all = options.map((option) => option.id);
  const stored = (props.current.visibleModelIds ?? []).filter((id) => all.includes(id));
  const visible = new Set(stored.length ? stored : all);
  const save = (next: Set<string>) => {
    const ids = all.filter((id) => next.has(id));
    if (ids.length === 0) return; // an empty picker is never what the user meant
    props.persist({ visibleModelIds: ids.length === all.length ? [] : ids });
  };
  return h(
    'div',
    { className: 'am-field', 'data-role': 'visible-models' },
    h(
      'button',
      {
        type: 'button',
        className: 'am-adv-toggle',
        'aria-expanded': String(props.open),
        onClick: props.onToggleOpen,
      },
      tr('settings.visibleModels', { shown: visible.size, total: all.length }),
    ),
    props.open
      ? h(
          'div',
          { className: 'am-model-checks' },
          h('span', { className: 'am-field-hint' }, tr('settings.visibleModelsHint')),
          ...options.map((option) =>
            h(
              'span',
              { key: option.id, className: 'am-model-check' },
              CheckField({
                checked: visible.has(option.id),
                disabled: visible.size === 1 && visible.has(option.id),
                label: option.group ? `${option.group} · ${option.label}` : option.label,
                title: option.description || option.id,
                onChange: (checked) => {
                  const next = new Set(visible);
                  if (checked) next.add(option.id); else next.delete(option.id);
                  save(next);
                },
              }),
            ),
          ),
          stored.length
            ? h(
                'button',
                { type: 'button', className: 'am-btn tiny', onClick: () => props.persist({ visibleModelIds: [] }) },
                tr('settings.visibleModelsAll'),
              )
            : null,
        )
      : null,
  );
}

/** Defaults for the agent's `model_config` options, applied to new chats. */
export function ModelConfigDefaults(
  props: Pick<ModelSettingsProps, 'caps' | 'current' | 'persist'> & { adapterId?: string },
) {
  const unified = supportsContextLimit(props.adapterId ?? '');
  const extras = (props.caps.extras ?? []).filter(
    (extra) =>
      extra.category === 'model_config' &&
      !(unified && isContextWindowConfigId(extra.id)),
  );
  if (extras.length === 0) return null;
  const saved = props.current.defaultConfigOptions ?? {};
  const choose = (configId: string, value: string) => {
    const next = { ...saved };
    if (value) next[configId] = value; else delete next[configId];
    props.persist({ defaultConfigOptions: next });
  };
  return extras.map((extra) =>
    h(
      'div',
      { key: extra.id, className: 'am-field', 'data-config-id': extra.id, title: extra.description || undefined },
      extra.label,
      h(
        'div',
        { className: 'am-effort-pills' },
        h(
          'button',
          {
            type: 'button',
            className: 'am-chip-toggle',
            'data-on': String(!saved[extra.id]),
            onClick: () => choose(extra.id, ''),
          },
          tr('settings.followCliDefault'),
        ),
        ...extra.options.map((option) =>
          h(
            'button',
            {
              key: option.id,
              type: 'button',
              className: 'am-chip-toggle',
              'data-on': String(saved[extra.id] === option.id),
              title: option.description || undefined,
              onClick: () => choose(extra.id, option.id),
            },
            option.label,
          ),
        ),
      ),
      h('span', { className: 'am-field-hint' }, tr('settings.configDefaultHint')),
    ),
  );
}

const CONTEXT_LIMIT_ADAPTERS: ReadonlySet<string> = new Set([
  'minimax',
  'qoder',
  'claude',
  'codex',
]);
const CONTEXT_LIMIT_CONFIG_IDS: ReadonlySet<string> = new Set([
  'contextWindow',
  'context_window',
  'context_size',
]);
const CLAUDE_MIN_AUTO_COMPACT_WINDOW = 100_000;

/** Adapters whose native runtime has a context budget the panel exposes as one field. */
export function supportsContextLimit(adapterId: string): boolean {
  return CONTEXT_LIMIT_ADAPTERS.has(adapterId);
}

export function isContextWindowConfigId(configId: string): boolean {
  return CONTEXT_LIMIT_CONFIG_IDS.has(configId);
}

/**
 * Parses the single field's token value. Codex/Qoder/Claude accept plain tokens or K/M suffix
 * (K = 1000, M = 1000000); Claude Code rejects values below 100000.
 */
export function parseContextLimitTokens(adapterId: string, raw: string): number | undefined {
  if (!supportsContextLimit(adapterId)) return undefined;
  const match = /^([0-9][0-9,_]*)\s*([km])?$/i.exec(raw.trim());
  if (!match) return undefined;
  const digits = (match[1] ?? '').replace(/[,_]/g, '');
  if (!/^\d+$/.test(digits)) return undefined;
  const suffix = (match[2] ?? '').toLowerCase();
  const multiplier = suffix === 'k' ? 1_000 : suffix === 'm' ? 1_000_000 : 1;
  const value = Number(digits) * multiplier;
  if (!Number.isSafeInteger(value) || value <= 0) return undefined;
  if (adapterId === 'claude' && value < CLAUDE_MIN_AUTO_COMPACT_WINDOW) return undefined;
  return value;
}

function storedContextLimit(adapterId: string, current: AmAdapterOverridePatch): number | undefined {
  const value = current.defaultContextLimit;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) return undefined;
  if (adapterId === 'claude' && value < CLAUDE_MIN_AUTO_COMPACT_WINDOW) return undefined;
  return supportsContextLimit(adapterId) ? value : undefined;
}

function legacyContextLimit(adapterId: string, current: AmAdapterOverridePatch): number | undefined {
  for (const [id, value] of Object.entries(current.defaultConfigOptions ?? {})) {
    if (!isContextWindowConfigId(id)) continue;
    const parsed = parseContextLimitTokens(adapterId, value);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

function withoutContextWindowDefaults(
  defaults: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!defaults) return undefined;
  let changed = false;
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(defaults)) {
    if (isContextWindowConfigId(key)) {
      changed = true;
      continue;
    }
    next[key] = value;
  }
  return changed ? next : undefined;
}

function contextLimitHint(adapterId: string):
  | 'settings.contextLimitHintMinimax'
  | 'settings.contextLimitHintQoder'
  | 'settings.contextLimitHintClaude'
  | 'settings.contextLimitHintCodex' {
  switch (adapterId) {
    case 'minimax':
      return 'settings.contextLimitHintMinimax';
    case 'qoder':
      return 'settings.contextLimitHintQoder';
    case 'claude':
      return 'settings.contextLimitHintClaude';
    default:
      return 'settings.contextLimitHintCodex';
  }
}

interface ContextLimitFieldProps {
  adapterId: string;
  caps: AmCaps;
  current: AmAdapterOverridePatch;
  persist: (patch: AmAdapterOverridePatch) => void;
}

/**
 * One unified "上下文上限" default per Agent Profile. MiniMax exposes its native window tier as
 * an ACP select; the other supported agents take a token value applied through their native
 * launch mechanism. Unsupported adapters render nothing.
 */
export function ContextLimitField(props: ContextLimitFieldProps) {
  const [draft, setDraft] = React.useState<{ adapterId: string; text: string } | null>(null);
  const [error, setError] = React.useState<{ adapterId: string; message: string } | null>(null);
  const adapterId = props.adapterId;
  if (!supportsContextLimit(adapterId)) return null;
  const stored = storedContextLimit(adapterId, props.current);
  const hintNodes = [
    h(
      'span',
      { key: 'hint', className: 'am-field-hint', 'data-role': 'context-limit-hint' },
      tr(contextLimitHint(adapterId)),
    ),
    h(
      'span',
      { key: 'scope', className: 'am-field-hint', 'data-role': 'context-limit-scope' },
      tr('settings.contextLimitHint'),
    ),
  ];

  if (adapterId === 'minimax') {
    const extra = (props.caps.extras ?? []).find(
      (option) => option.category === 'model_config' && isContextWindowConfigId(option.id),
    );
    const offered = new Set((extra?.options ?? []).map((option) => option.id));
    const saved = stored ?? legacyContextLimit(adapterId, props.current);
    const selected = saved !== undefined && offered.has(String(saved)) ? String(saved) : '';
    const choose = (value: string) => {
      const cleaned = withoutContextWindowDefaults(props.current.defaultConfigOptions);
      const patch: AmAdapterOverridePatch = {
        defaultContextLimit: value ? Number(value) : '',
      };
      if (cleaned !== undefined) patch.defaultConfigOptions = cleaned;
      props.persist(patch);
    };
    return h(
      'div',
      {
        className: 'am-field',
        'data-role': 'context-limit',
        'data-context-limit-kind': 'window',
      },
      tr('settings.contextLimit'),
      h(
        'select',
        {
          className: 'am-select',
          'aria-label': tr('settings.contextLimit'),
          value: selected,
          onChange: (e) => choose(e.target.value),
        },
        h('option', { value: '' }, tr('settings.contextLimitFollowDefault')),
        ...(extra?.options ?? []).map((option) =>
          h('option', { key: option.id, value: option.id, title: option.id }, option.label),
        ),
      ),
      ...hintNodes,
    );
  }

  const saved = stored ?? legacyContextLimit(adapterId, props.current);
  const storedText = saved !== undefined ? String(saved) : '';
  const valueText = draft?.adapterId === adapterId ? draft.text : storedText;
  const errorMessage = error?.adapterId === adapterId ? error.message : '';
  const commit = (rawValue: string) => {
    const raw = rawValue.trim();
    if (raw === storedText) {
      setDraft(null);
      setError(null);
      return;
    }
    if (raw === '') {
      const cleaned = withoutContextWindowDefaults(props.current.defaultConfigOptions);
      const patch: AmAdapterOverridePatch = { defaultContextLimit: '' };
      if (cleaned !== undefined) patch.defaultConfigOptions = cleaned;
      setDraft(null);
      setError(null);
      props.persist(patch);
      return;
    }
    const parsed = parseContextLimitTokens(adapterId, raw);
    if (parsed === undefined) {
      setError({
        adapterId,
        message: tr(
          adapterId === 'claude'
            ? 'settings.contextLimitClaudeInvalid'
            : 'settings.contextLimitInvalid',
        ),
      });
      return;
    }
    const cleaned = withoutContextWindowDefaults(props.current.defaultConfigOptions);
    const patch: AmAdapterOverridePatch = { defaultContextLimit: parsed };
    if (cleaned !== undefined) patch.defaultConfigOptions = cleaned;
    setDraft(null);
    setError(null);
    props.persist(patch);
  };
  return h(
    'div',
    {
      className: 'am-field',
      'data-role': 'context-limit',
      'data-context-limit-kind': 'threshold',
    },
    tr('settings.contextLimit'),
    h('input', {
      className: 'am-input',
      type: 'text',
      inputMode: 'numeric',
      value: valueText,
      placeholder: tr('settings.contextLimitPlaceholder'),
      'aria-label': tr('settings.contextLimit'),
      'aria-invalid': errorMessage ? true : undefined,
      onChange: (e) => {
        setDraft({ adapterId, text: e.target.value });
        if (error) setError(null);
      },
      onBlur: (e) => commit(e.target.value),
    }),
    errorMessage
      ? h('span', { className: 'am-field-hint am-menu-warn', role: 'alert' }, errorMessage)
      : null,
    ...hintNodes,
  );
}
