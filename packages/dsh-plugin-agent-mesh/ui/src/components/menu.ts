/**
 * The one dropdown used by every composer switch. On DSH it is the host `Menu` (keyboard walk,
 * submenus, focus return, native material); elsewhere the panel's previous card renders from the
 * same entries. Callers own `open`/`view` state, so this is a pure render function.
 */
import { h, hostEl, hostUiComponent } from '../runtime.js';
import type { HostMenuEntry } from '../runtime.js';
import type { AmElementProps, AmNode } from '../ui-types.js';
import { tr } from '../i18n/index.js';

export interface MeshMenuOption {
  id: string;
  label: string;
  description?: string;
  icon?: AmNode;
  disabled?: boolean;
  /** Tooltip on a disabled option (and its description in the host menu). */
  disabledReason?: string;
  /** Current value shown on a submenu row. */
  value?: string;
  /** Shown under the option in the warning colour (the option stays selectable). */
  warning?: string;
  submenu?: MeshMenuEntry[];
}
export type MeshMenuEntry = MeshMenuOption | { type: 'label'; id: string; text: string };

export interface MeshMenuProps {
  open: boolean;
  close: () => void;
  trigger: AmNode;
  entries: MeshMenuEntry[];
  /** Option ids rendered as chosen; ids must be unique across submenus. */
  selectedIds: string[];
  onSelect: (id: string) => void;
  wrapRef: { current: Element | null };
  wrapProps?: AmElementProps;
  ariaLabel?: string;
  /** `agent` keeps the larger agent rows; `cfg` is the option card. */
  variant?: 'cfg' | 'agent';
  /** Fallback card only: opening direction and the submenu currently shown. */
  openDirection?: string;
  view?: string;
  setView?: (id: string | null) => void;
}

const isOption = (entry: MeshMenuEntry): entry is MeshMenuOption => !('type' in entry);

/**
 * Host menu rows are one fixed-height line, so a second line would spill over the next row.
 * Descriptions and warnings become the row's tooltip; a warning also shows a trailing mark.
 */
function hostLabel(option: MeshMenuOption): AmNode {
  const detail = option.disabled && option.disabledReason ? option.disabledReason : option.description;
  const tooltip = [option.warning, detail].filter(Boolean).join('\n');
  if (!tooltip && !option.value) return option.label;
  return h(
    'span',
    { className: 'am-hmenu-label', title: tooltip || undefined },
    h('span', { className: 'am-hmenu-title' }, option.label),
    option.value ? h('span', { className: 'am-hmenu-value' }, option.value) : null,
    option.warning ? h('span', { className: 'am-menu-warn am-hmenu-mark', 'aria-label': option.warning }, '!') : null,
  );
}

function toHostEntries(entries: MeshMenuEntry[]): HostMenuEntry[] {
  return entries.map((entry) => isOption(entry)
    ? {
        id: entry.id,
        label: hostLabel(entry),
        ...(entry.icon ? { icon: entry.icon } : {}),
        ...(entry.disabled ? { disabled: true } : {}),
        ...(entry.submenu ? { submenu: toHostEntries(entry.submenu) } : {}),
      }
    : entry);
}

function fallbackOption(option: MeshMenuOption, props: MeshMenuProps): AmNode {
  const active = props.selectedIds.includes(option.id);
  const pick = () => {
    if (option.disabled) return;
    props.close();
    props.onSelect(option.id);
  };
  if (props.variant === 'agent') {
    return h(
      'button',
      { key: option.id, type: 'button', role: 'menuitem', className: 'am-menu-item', 'data-active': String(active), onClick: pick },
      option.icon ?? null,
      h('span', { className: 'am-menu-label' }, option.label),
      active ? h('span', { className: 'am-menu-check', 'aria-hidden': true }, '✓') : null,
    );
  }
  return h(
    'button',
    {
      key: option.id, type: 'button', role: 'menuitem', className: 'am-cfg-opt',
      disabled: Boolean(option.disabled), title: option.disabled ? option.disabledReason : undefined,
      'data-active': String(active), 'data-value': option.id.slice(option.id.indexOf(':') + 1), onClick: pick,
    },
    option.icon ? h('span', { className: 'am-cfg-opt-icon' }, option.icon) : null,
    h('span', { className: 'am-cfg-opt-body' },
      h('span', { className: 'am-cfg-opt-title' }, option.label),
      option.description ? h('span', { className: 'am-cfg-opt-desc' }, option.description) : null,
      option.warning ? h('span', { className: 'am-cfg-opt-desc am-menu-warn' }, option.warning) : null,
    ),
    active ? h('span', { className: 'am-menu-check', 'aria-hidden': true }, '✓') : null,
  );
}

function fallbackRows(entries: MeshMenuEntry[], props: MeshMenuProps): AmNode[] {
  return entries.map((entry) => isOption(entry)
    ? fallbackOption(entry, props)
    : h('div', { key: entry.id, className: 'am-cfg-group' }, entry.text));
}

function fallbackCard(props: MeshMenuProps): AmNode {
  const roleProps = {
    role: 'menu', 'aria-label': props.ariaLabel,
    ...(props.openDirection ? { 'data-open': props.openDirection } : {}),
  };
  if (props.variant === 'agent') {
    return h('div', { className: 'am-menu', ...roleProps }, ...fallbackRows(props.entries, props));
  }
  const parents = props.entries.filter(isOption).filter((entry) => entry.submenu);
  // A live capability update can withdraw the submenu while the card is open.
  const current = parents.find((entry) => entry.id === props.view);
  if (current?.submenu) {
    return h(
      'div',
      { className: 'am-cfg-card', ...roleProps },
      h('div', { className: 'am-cfg-subhead' },
        h('button', { type: 'button', className: 'am-cfg-back', 'aria-label': tr('chat.menuBack'), onClick: () => props.setView?.(null) }, '‹'),
        h('span', null, current.label),
      ),
      h('div', { className: 'am-cfg-list' }, ...fallbackRows(current.submenu, props)),
    );
  }
  if (parents.length) {
    return h(
      'div',
      { className: 'am-cfg-card', ...roleProps },
      ...parents.map((entry) => h(
        'button',
        { key: entry.id, type: 'button', className: 'am-cfg-row', onClick: () => props.setView?.(entry.id) },
        h('span', null, entry.label),
        h('span', { className: 'am-cfg-val' },
          entry.warning ? h('span', { className: 'am-menu-warn', title: entry.warning, 'aria-label': entry.warning }, '!') : null,
          h('span', null, entry.value ?? ''),
          h('span', { 'aria-hidden': true }, '›'),
        ),
      )),
    );
  }
  return h('div', { className: 'am-cfg-card', ...roleProps }, ...fallbackRows(props.entries, props));
}

export function renderMeshMenu(props: MeshMenuProps): AmNode {
  const Menu = hostUiComponent('Menu');
  const wrap = { className: 'am-switch-wrap', ...props.wrapProps, ref: props.wrapRef };
  if (Menu) {
    return h('div', { ...wrap, 'data-host-menu': 'true' }, hostEl(Menu, {
      open: props.open,
      anchor: props.trigger,
      items: toHostEntries(props.entries),
      selectedIds: props.selectedIds,
      submenuBackLabel: tr('chat.menuBack'),
      side: props.openDirection === 'down' ? 'bottom' : 'top',
      align: 'start',
      onClose: props.close,
      onSelect: (id) => {
        props.close();
        props.onSelect(id);
      },
    }));
  }
  return h('div', wrap, props.trigger, props.open ? fallbackCard(props) : null);
}
