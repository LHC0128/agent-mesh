/**
 * worktree toggle and the model/permission/agent switches.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import { h, React } from '../runtime.js';
import { shorten, useDismissPopover } from './common.js';
import { AgentFace, BranchIcon, displayAdapterName, FolderIcon, ShieldIcon } from '../marks.js';
import type { AmCapOption, AmCaps } from '../ui-models.js';
import { localizeOption } from '../config.js';
import { EFFORT_LABELS, MODE_LABELS, PERMISSION_POLICY_OPTIONS } from '../theme.js';
import type { AmNode } from '../ui-types.js';
import { useMeshStore } from '../store.js';
import { sessionScene } from '../portrait-state.js';
import type { AcpPermissionPolicy } from '../contracts.js';
import { tr } from '../i18n/index.js';

/** DSH-style workspace selector: inherit current directory vs isolated Git worktree. */
export function WorktreeToggle(props: {
  mode?: string;
  onChange: (mode: string) => void;
  openDirection?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const wrapRef = React.useRef<HTMLElement | null>(null);
  const on = props.mode === 'worktree';
  useDismissPopover(open, setOpen, wrapRef);

  const options = [
    {
      id: 'inherit',
      title: tr('chat.wsInheritTitle'),
      desc: tr('chat.wsInheritDesc'),
      icon: h(FolderIcon, { size: 14 }),
    },
    {
      id: 'worktree',
      title: tr('chat.wsIsolatedTitle'),
      desc: tr('chat.wsIsolatedDesc'),
      icon: h(BranchIcon, { size: 14 }),
    },
  ];

  return h(
    'div',
    { className: 'am-switch-wrap', ref: wrapRef },
    h(
      'button',
      {
        type: 'button',
        className: 'am-tool-btn',
        'data-role': 'ws-toggle',
        'aria-label': on ? tr('chat.wsIsolatedTitle') : tr('chat.wsInheritTitle'),
        'data-on': String(on),
        title: on
          ? tr('chat.wsIsolatedHint')
          : tr('chat.wsInheritHint'),
        onClick: () => setOpen((v) => !v),
      },
      on ? h(BranchIcon, { size: 14 }) : h(FolderIcon, { size: 14 }),
      h('span', { className: 'am-ws-label' }, on ? tr('chat.wsIsolatedTitle') : tr('chat.wsInheritTitle')),
      h('span', { className: 'am-switch-caret' }, open ? '▴' : '▾'),
    ),
    open
      ? h(
          'div',
          { className: 'am-cfg-card', 'data-open': props.openDirection || 'up', role: 'menu' },
          ...options.map((opt) =>
            h(
              'button',
              {
                key: opt.id,
                type: 'button',
                role: 'menuitem',
                className: 'am-cfg-opt',
                'data-active': String((props.mode || 'inherit') === opt.id),
                'data-value': opt.id,
                onClick: () => {
                  setOpen(false);
                  props.onChange(opt.id);
                },
              },
              h('span', { className: 'am-cfg-opt-icon' }, opt.icon),
              h(
                'span',
                { className: 'am-cfg-opt-body' },
                h('span', { className: 'am-cfg-opt-title' }, opt.title),
                h('span', { className: 'am-cfg-opt-desc' }, opt.desc),
              ),
              (props.mode || 'inherit') === opt.id
                ? h('span', { className: 'am-menu-check', 'aria-hidden': true }, '✓')
                : null,
            ),
          ),
        )
      : null,
  );
}


/** DSH-style unified Model + Reasoning Effort (+ optional Mode) floating card popover. */
interface ModelConfigSwitchProps {
  caps: AmCaps;
  isProbing?: boolean;
  disabled?: boolean;
  title?: string;
  currentModelId?: string;
  currentEffortId?: string;
  currentModeId?: string;
  onModelChange: (modelId: string) => void;
  onEffortChange: (effortId: string) => void;
  onModeChange: (modeId: string) => void;
}


interface ConfigMenu {
  key: keyof AmCaps;
  title: string;
  heading: string;
  options: AmCapOption[];
  activeId?: string;
  label: string;
  describe: (option: AmCapOption) => string;
  select: (id: string) => void;
}

/** Read-only projection. No option is selected just because it came first in the list. */
function configMenus(props: ModelConfigSwitchProps): ConfigMenu[] {
  const menus: ConfigMenu[] = [];
  const add = (
    key: keyof AmCaps, title: string, currentId: string | undefined,
    select: ConfigMenu['select'], describe: ConfigMenu['describe'], heading = title,
  ) => {
    const cap = props.caps[key];
    if (!cap?.options.length) return;
    const active = cap.options.find((item) => item.id === (currentId || cap.currentId));
    menus.push({
      key, title, heading, options: cap.options, select, describe,
      activeId: active?.id,
      label: active ? describe(active) : tr('settings.unknown'),
    });
  };
  add('models', tr('chat.model'), props.currentModelId, props.onModelChange,
    (opt) => opt.label || opt.id, tr('chat.selectModel'));
  add('efforts', tr('chat.reasoningLevel'), props.currentEffortId, props.onEffortChange,
    (opt) => localizeOption(EFFORT_LABELS, opt.id, opt.label));
  add('modes', tr('chat.runMode'), props.currentModeId, props.onModeChange,
    (opt) => localizeOption(MODE_LABELS, opt.id, opt.label));
  return menus;
}

function configOptions(menu: ConfigMenu, close: () => void): AmNode[] {
  const rows: AmNode[] = [];
  const groups = new Map<string, AmCapOption[]>();
  groups.set('', []);
  for (const option of menu.options) {
    const group = option.group || '';
    const bucket = groups.get(group);
    if (bucket) bucket.push(option);
    else groups.set(group, [option]);
  }
  for (const [name, options] of groups) {
    if (name) rows.push(h('div', { key: `g:${name}`, className: 'am-cfg-group' }, name));
    for (const opt of options) {
      const active = opt.id === menu.activeId;
      rows.push(h(
        'button',
        {
          key: `${menu.key}:${name}:${opt.id}`,
          type: 'button', role: 'menuitem', className: 'am-cfg-opt',
          'data-active': String(active), 'data-value': opt.id,
          onClick: () => {
            close();
            menu.select(opt.id);
          },
        },
        h('span', { className: 'am-cfg-opt-body' },
          h('span', { className: 'am-cfg-opt-title' }, menu.describe(opt)),
          opt.description ? h('span', { className: 'am-cfg-opt-desc' }, opt.description) : null,
        ),
        active ? h('span', { className: 'am-menu-check', 'aria-hidden': true }, '✓') : null,
      ));
    }
  }
  return rows;
}

export function ModelConfigSwitch(props: ModelConfigSwitchProps) {
  const { isProbing, disabled, title } = props;
  const [open, setOpen] = React.useState(false);
  const [view, setView] = React.useState<keyof AmCaps | 'root'>('root');
  const wrapRef = React.useRef<HTMLElement | null>(null);
  useDismissPopover(open, setOpen, wrapRef);

  const menus = configMenus(props);
  if (!menus.length) {
    return isProbing ? h('span', { className: 'am-notice' }, tr('chat.loadingModels')) : null;
  }
  // A live capability update can withdraw the submenu while the popover is open.
  const current = menus.find((menu) => menu.key === view);
  const primary = menus.find((menu) => menu.key !== 'efforts');
  const effort = menus.find((menu) => menu.key === 'efforts');
  const visible = open && !disabled;
  return h(
    'div',
    { className: 'am-switch-wrap', 'data-role': 'model-switch', ref: wrapRef },
    h(
      'button',
      {
        type: 'button', className: 'am-tool-btn', 'data-role': 'model-trigger', disabled: Boolean(disabled),
        title: title || tr('chat.modelSettingsTitle'), 'aria-expanded': visible,
        onClick: () => {
          if (disabled) return;
          setView('root');
          setOpen(!open);
        },
      },
      h('span', { className: 'am-model-label' }, shorten(primary?.label ?? tr('chat.configure'), 24)),
      effort?.activeId ? h('span', { className: 'am-cfg-trigger-effort' }, effort.label) : null,
      h('span', { className: 'am-switch-caret' }, visible ? '▾' : '⌃'),
    ),
    visible ? h(
      'div',
      { className: 'am-cfg-card', role: 'menu', 'aria-label': tr('chat.modelSettingsAria') },
      current ? h(
        React.Fragment, null,
        h('div', { className: 'am-cfg-subhead' },
          h('button', { type: 'button', className: 'am-cfg-back', onClick: () => setView('root') }, '‹'),
          h('span', null, current.heading),
        ),
        h('div', { className: 'am-cfg-list' }, ...configOptions(current, () => setOpen(false))),
      ) : menus.map((menu) => h(
        'button',
        { key: menu.key, type: 'button', className: 'am-cfg-row', onClick: () => setView(menu.key) },
        h('span', null, menu.title),
        h('span', { className: 'am-cfg-val' },
          h('span', null, menu.label),
          h('span', { 'aria-hidden': true }, '›'),
        ),
      )),
    ) : null,
  );
}


/** DSH-style permission policy pill + floating card popover. */
export function PermissionSwitch(props: {
  value?: AcpPermissionPolicy;
  disabled?: boolean;
  title?: string;
  disabledPolicies?: AcpPermissionPolicy[];
  disabledReason?: string;
  onChange: (policy: AcpPermissionPolicy) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const wrapRef = React.useRef<HTMLElement | null>(null);
  useDismissPopover(open, setOpen, wrapRef);
  const current =
    PERMISSION_POLICY_OPTIONS.find((p) => p.id === props.value) ||
    PERMISSION_POLICY_OPTIONS[1];

  return h(
    'div',
    { className: 'am-switch-wrap', ref: wrapRef },
    h(
      'button',
      {
        type: 'button',
        className: 'am-tool-btn',
        'data-permission': current.id,
        disabled: Boolean(props.disabled),
        title: props.title || tr('chat.toolPermissionTitle', { label: current.label }),
        onClick: () => {
          if (!props.disabled) setOpen((v) => !v);
        },
      },
      h(ShieldIcon, { size: 14 }),
      h('span', { className: 'am-perm-label' }, current.shortLabel),
      h('span', { className: 'am-switch-caret' }, open && !props.disabled ? '▴' : '▾'),
    ),
    open && !props.disabled
      ? h(
          'div',
          { className: 'am-cfg-card', role: 'menu', 'aria-label': tr('chat.toolPermissionAria') },
          ...PERMISSION_POLICY_OPTIONS.map((p) => {
            const optDisabled = Boolean(props.disabledPolicies?.includes(p.id));
            return h(
              'button',
              {
                key: p.id,
                type: 'button',
                role: 'menuitem',
                className: 'am-cfg-opt',
                disabled: optDisabled,
                title: optDisabled ? props.disabledReason || tr('chat.cappedBySwarm') : undefined,
                'data-active': String(p.id === current.id),
                'data-value': p.id,
                onClick: () => {
                  if (optDisabled) return;
                  setOpen(false);
                  props.onChange(p.id);
                },
              },
              h(
                'span',
                { className: 'am-cfg-opt-body' },
                h('span', { className: 'am-cfg-opt-title' }, p.label),
                p.desc ? h('span', { className: 'am-cfg-opt-desc' }, p.desc) : null,
              ),
              p.id === current.id
                ? h('span', { className: 'am-menu-check', 'aria-hidden': true }, '✓')
                : null,
            );
          }),
        )
      : null,
  );
}


/** The one agent switcher: same control in the native composer and in the takeover composer. */
interface AgentSwitchProps {
  current?: string;
  sessionId?: string;
  /** `origin` is the switch root inside the composer, used to read the draft it is about to lose. */
  onPick: (adapterId: string, origin: HTMLElement | null) => void;
  onEnd?: () => void;
  openDirection?: string;
}


export function AgentSwitch(props: AgentSwitchProps) {
  const adapters = useMeshStore((s) => s.adapters);
  const [open, setOpen] = React.useState(false);
  const wrapRef = React.useRef<HTMLElement | null>(null);
  const external = adapters.filter((a) => a.found && a.enabled && a.id !== 'dsh');
  const current = props.current || 'dsh';
  const scene = useMeshStore((s) => {
    if (!props.sessionId) return undefined;
    const pair = `${props.sessionId}:${current}`;
    return sessionScene(s, s.boundSessionByPair.get(pair), pair);
  });

  React.useEffect(() => {
    if (!open) return undefined;
    const onDoc = (event: MouseEvent): void => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (external.length === 0) return null;

  const options = [
    { id: 'dsh', title: displayAdapterName('dsh') },
    ...external.map((a) => ({ id: a.id, title: displayAdapterName(a.id, a.title) })),
  ];

  return h(
    'div',
    { className: 'am-switch-wrap', ref: wrapRef },
    h(
      'button',
      {
        type: 'button',
        className: 'am-switch',
        'aria-label': displayAdapterName(current),
        title: tr('chat.switchAgentTitle', { agent: displayAdapterName(current) }),
        onClick: () => setOpen((v) => !v),
      },
      h(AgentFace, { adapterId: current, scene, size: 28 }),
      h('span', { className: 'am-switch-label' }, displayAdapterName(current)),
      h('span', { className: 'am-switch-caret' }, '▾'),
    ),
    open
      ? h(
          'div',
          { className: 'am-menu', 'data-open': props.openDirection || 'up', role: 'menu' },
          ...options.map((opt) =>
            h(
              'button',
              {
                key: opt.id,
                type: 'button',
                role: 'menuitem',
                className: 'am-menu-item',
                'data-active': String(current === opt.id),
                onClick: () => {
                  setOpen(false);
                  props.onPick(opt.id, wrapRef.current);
                },
              },
              h(AgentFace, { adapterId: opt.id, size: 32 }),
              h('span', { className: 'am-menu-label' }, opt.title),
              current === opt.id ? h('span', { className: 'am-menu-check', 'aria-hidden': true }, '✓') : null,
            ),
          ),
          props.onEnd
            ? h(
                React.Fragment,
                null,
                h('div', { className: 'am-menu-sep' }),
                h(
                  'button',
                  {
                    type: 'button',
                    role: 'menuitem',
                    className: 'am-menu-item am-menu-danger',
                    title: tr('chat.endExternalTitle'),
                    onClick: () => {
                      setOpen(false);
                      props.onEnd!();
                    },
                  },
                  h('span', { className: 'am-menu-label' }, tr('chat.endExternalSession')),
                ),
              )
            : null,
        )
      : null,
  );
}
