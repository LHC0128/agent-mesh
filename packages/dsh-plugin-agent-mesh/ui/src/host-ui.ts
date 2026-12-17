/**
 * Host-first UI atoms. Each helper renders the DSH primitive when the host exposes it and a
 * local fallback otherwise, so the panel looks native on DSH and still works on hosts (and in
 * tests) without the primitives package. Fallback markup is the panel's previous markup.
 */
import { h, hostEl, hostRelativeTime, hostUiComponent } from './runtime.js';
import type { HostRelativeTime, HostStateDotState, HostTerminalBlockLabels, HostUiComponents } from './runtime.js';
import type { AmNode } from './ui-types.js';
import { tr } from './i18n/index.js';

export type GlyphName = 'chevronDown' | 'chevronUp' | 'close';

const GLYPH_ICONS = {
  chevronDown: 'IconChevronDownOutlineRegular',
  chevronUp: 'IconChevronUpOutlineRegular',
  close: 'IconCloseOutlineRegular',
} as const;
const GLYPH_TEXT: Record<GlyphName, string> = { chevronDown: '▾', chevronUp: '▴', close: '×' };

/** A host product icon, or the text glyph the panel used before. */
export function glyph(name: GlyphName, size = 12): AmNode {
  const Icon = hostUiComponent(GLYPH_ICONS[name]);
  return Icon ? hostEl(Icon, { size }) : GLYPH_TEXT[name];
}

/** Host status dot/loader; `fallback` is the text glyph shown when the host has none. */
export function stateDot(
  state: HostStateDotState,
  fallback: AmNode,
  options: { appearance?: 'dot' | 'step'; size?: number; key?: string } = {},
): AmNode {
  const StateDot = hostUiComponent('StateDot');
  if (!StateDot) return fallback;
  const { key, ...rest } = options;
  return hostEl(StateDot, { state, ...rest, ...(key ? { key } : {}) });
}

/** Read-only label badge. */
export function tagLabel(text: AmNode, key?: string): AmNode {
  const Tag = hostUiComponent('Tag');
  return Tag
    ? hostEl(Tag, { tone: 'outline', ...(key ? { key } : {}) }, text)
    : h('span', { className: 'am-tag', ...(key ? { key } : {}) }, text);
}

type SwitchProps = Parameters<HostUiComponents['Switch']>[0];

const stopPropagation = (event: { stopPropagation?: () => void }): void => event?.stopPropagation?.();

/**
 * Two-state switch. The fallback keeps the knob button the settings page always had.
 * Hook-free on purpose: callers invoke it as a function so the fallback stays inline.
 */
export function ToggleSwitch(props: SwitchProps) {
  const Switch = hostUiComponent('Switch');
  // Switches sit inside clickable rows; the row must not also receive the toggle click.
  if (Switch) return h('span', { className: 'am-switch-host', onClick: stopPropagation }, hostEl(Switch, props));
  return h(
    'button',
    {
      type: 'button',
      className: 'am-switch-toggle',
      'data-on': String(props.checked),
      title: props.title,
      'aria-label': props.label,
      disabled: props.disabled,
      onClick: (event: { stopPropagation?: () => void }) => {
        stopPropagation(event);
        props.onChange(!props.checked);
      },
    },
    h('span', { className: 'am-switch-knob' }),
  );
}

/** Labelled checkbox; hook-free like ToggleSwitch. */
export function CheckField(props: SwitchProps) {
  const Checkbox = hostUiComponent('Checkbox');
  if (Checkbox) return hostEl(Checkbox, props);
  return h(
    'label',
    { className: props.className || 'am-check', title: props.title },
    h('input', {
      type: 'checkbox',
      checked: props.checked,
      disabled: props.disabled,
      onChange: (event: { target: { checked: boolean } }) => props.onChange(event.target.checked),
    }),
    props.label,
  );
}

/** Toolbar copy shared by every host code card. Getters keep the locale live. */
export const CODE_TOOLBAR_LABELS = {
  get codeLabel() { return tr('chat.code'); },
  get wrapLabel() { return tr('chat.wrapLines'); },
  get unwrapLabel() { return tr('chat.unwrapLines'); },
};

export function diffBlockLabels(): Parameters<HostUiComponents['DiffBlock']>[0]['labels'] {
  return {
    codeLabel: tr('chat.code'),
    wrapLabel: tr('chat.wrapLines'),
    unwrapLabel: tr('chat.unwrapLines'),
    copy: tr('chat.copy'),
    copied: tr('chat.copied'),
    collapse: tr('chat.foldCollapse'),
    collapseAria: tr('chat.foldCollapseAria'),
    expand: (count) => tr('chat.foldExpand', { count }),
    expandAria: (count) => tr('chat.foldExpandAria', { count }),
  };
}

export function terminalBlockLabels(): HostTerminalBlockLabels {
  return {
    commandLine: (line) => tr('chat.termCommandLine', { line }),
    signal: (signal) => tr('chat.termSignal', { signal }),
    exitCode: (code) => tr('chat.termExitCode', { code }),
    noExitCode: tr('chat.termNoExitCode'),
    running: tr('common.statusRunning'),
    failed: tr('chat.termFailed'),
    done: tr('chat.termDone'),
    copy: tr('chat.copy'),
    copied: tr('chat.copied'),
    noOutput: tr('chat.termNoOutput'),
    collapse: tr('chat.foldCollapse'),
    collapseAria: tr('chat.foldCollapseAria'),
    expand: (count) => tr('chat.foldExpand', { count }),
    expandAria: (count) => tr('chat.foldExpandAria', { count }),
  };
}

/** Live status text: the host shimmer while `active`, plain text otherwise or without the host. */
export function shimmerText(text: AmNode, active: boolean, className?: string): AmNode {
  const TextShimmer = hostUiComponent('TextShimmer');
  return TextShimmer
    ? hostEl(TextShimmer, { active, ...(className ? { className } : {}) }, text)
    : h('span', className ? { className } : null, text);
}

/** A path that clips its directory first and keeps the file name; full path on hover. */
export function pathLabel(path: string, className?: string): AmNode {
  const PathLabel = hostUiComponent('PathLabel');
  return PathLabel
    ? hostEl(PathLabel, { path, ...(className ? { className } : {}) })
    : h('span', { className: className || 'am-path', title: path }, path);
}

const localRelativeTime: HostRelativeTime = (from, now) => {
  const ms = Math.max(0, now - from);
  const day = 86_400_000;
  if (ms < 60_000) return { unit: 'now', n: 0 };
  if (ms < 3_600_000) return { unit: 'minutes', n: Math.floor(ms / 60_000) };
  if (ms < day) return { unit: 'hours', n: Math.floor(ms / 3_600_000) };
  if (ms < 30 * day) return { unit: 'days', n: Math.floor(ms / day) };
  if (ms < 365 * day) return { unit: 'months', n: Math.floor(ms / (30 * day)) };
  return { unit: 'years', n: Math.floor(ms / (365 * day)) };
};

const AGO_KEYS = {
  now: 'common.agoNow', minutes: 'common.agoMinutes', hours: 'common.agoHours',
  days: 'common.agoDays', months: 'common.agoMonths', years: 'common.agoYears',
} as const;

/** "3 分钟前" with the host's buckets (DSH session list wording), or '' for a missing time. */
export function formatAgo(value: string | number | undefined | null, now = Date.now()): string {
  const ms = typeof value === 'number' ? value : value ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(ms)) return '';
  const { unit, n } = (hostRelativeTime() ?? localRelativeTime)(ms, now);
  return tr(AGO_KEYS[unit] ?? AGO_KEYS.now, { n });
}
