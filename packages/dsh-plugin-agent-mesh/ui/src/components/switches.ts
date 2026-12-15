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


export function ModelConfigSwitch(props: ModelConfigSwitchProps) {
  const {
    caps,
    isProbing,
    disabled,
    title,
    currentModelId,
    currentEffortId,
    currentModeId,
    onModelChange,
    onEffortChange,
    onModeChange,
  } = props;
  const [open, setOpen] = React.useState(false);
  const [view, setView] = React.useState('root');
  const wrapRef = React.useRef<HTMLElement | null>(null);
  useDismissPopover(open, setOpen, wrapRef);

  const hasModels = Boolean(caps?.models && caps.models.options.length > 0);
  const hasEfforts = Boolean(caps?.efforts && caps.efforts.options.length > 0);
  const hasModes = Boolean(caps?.modes && caps.modes.options.length > 0);

  if (!hasModels && !hasEfforts && !hasModes) {
    return isProbing ? h('span', { className: 'am-notice' }, tr('chat.loadingModels')) : null;
  }

  const activeModelOpt = hasModels
    ? caps.models!.options.find((o) => o.id === currentModelId) || caps.models!.options[0]
    : null;
  const activeEffortOpt = hasEfforts
    ? caps.efforts!.options.find((o) => o.id === currentEffortId) || caps.efforts!.options[0]
    : null;
  const activeModeOpt = hasModes
    ? caps.modes!.options.find((o) => o.id === currentModeId) || caps.modes!.options[0]
    : null;

  const modelLabel = activeModelOpt ? activeModelOpt.label || activeModelOpt.id : tr('chat.defaultModel');
  const effortLabel = activeEffortOpt
    ? localizeOption(EFFORT_LABELS, activeEffortOpt.id, activeEffortOpt.label)
    : '';
  const modeLabel = activeModeOpt
    ? localizeOption(MODE_LABELS, activeModeOpt.id, activeModeOpt.label)
    : '';

  const toggleOpen = () => {
    if (disabled) return;
    setOpen((prev) => {
      if (!prev) setView('root');
      return !prev;
    });
  };

  const renderModelOptions = (): AmNode[] => {
    const grouped = new Map<string, AmCapOption[]>();
    const ungrouped: AmCapOption[] = [];
    for (const opt of caps.models!.options) {
      if (opt.group) {
        if (!grouped.has(opt.group)) grouped.set(opt.group, []);
        grouped.get(opt.group)!.push(opt);
      } else {
        ungrouped.push(opt);
      }
    }
    const renderItem = (opt: AmCapOption): AmNode =>
      h(
        'button',
        {
          key: opt.id,
          type: 'button',
          role: 'menuitem',
          className: 'am-cfg-opt',
          'data-active': String(opt.id === (activeModelOpt?.id || '')),
          'data-value': opt.id,
          onClick: () => {
            setOpen(false);
            setView('root');
            onModelChange(opt.id);
          },
        },
        h(
          'span',
          { className: 'am-cfg-opt-body' },
          h('span', { className: 'am-cfg-opt-title' }, opt.label || opt.id),
          opt.description ? h('span', { className: 'am-cfg-opt-desc' }, opt.description) : null,
        ),
        opt.id === (activeModelOpt?.id || '')
          ? h('span', { className: 'am-menu-check', 'aria-hidden': true }, '✓')
          : null,
      );
    const rows = ungrouped.map(renderItem);
    for (const [groupName, items] of grouped.entries()) {
      rows.push(h('div', { key: `g:${groupName}`, className: 'am-cfg-group' }, groupName));
      for (const item of items) rows.push(renderItem(item));
    }
    return rows;
  };

  return h(
    'div',
    { className: 'am-switch-wrap', 'data-role': 'model-switch', ref: wrapRef },
    h(
      'button',
      {
        type: 'button',
        className: 'am-tool-btn',
        'data-role': 'model-trigger',
        disabled: Boolean(disabled),
        title: title || tr('chat.modelSettingsTitle'),
        onClick: toggleOpen,
      },
      h(
        'span',
        { className: 'am-model-label' },
        hasModels ? shorten(modelLabel, 24) : hasModes ? modeLabel : tr('chat.configure'),
      ),
      hasEfforts && effortLabel
        ? h('span', { className: 'am-cfg-trigger-effort' }, effortLabel)
        : null,
      h('span', { className: 'am-switch-caret' }, open && !disabled ? '▾' : '⌃'),
    ),
    open && !disabled
      ? h(
          'div',
          { className: 'am-cfg-card', role: 'menu', 'aria-label': tr('chat.modelSettingsAria') },
          view === 'root'
            ? h(
                React.Fragment,
                null,
                hasModels
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-cfg-row',
                        onClick: () => setView('model'),
                      },
                      h('span', null, tr('chat.model')),
                      h(
                        'span',
                        { className: 'am-cfg-val' },
                        h('span', null, modelLabel),
                        h('span', { 'aria-hidden': true }, '›'),
                      ),
                    )
                  : null,
                hasEfforts
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-cfg-row',
                        onClick: () => setView('effort'),
                      },
                      h('span', null, tr('chat.reasoningLevel')),
                      h(
                        'span',
                        { className: 'am-cfg-val' },
                        h('span', null, effortLabel),
                        h('span', { 'aria-hidden': true }, '›'),
                      ),
                    )
                  : null,
                hasModes
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-cfg-row',
                        onClick: () => setView('mode'),
                      },
                      h('span', null, tr('chat.runMode')),
                      h(
                        'span',
                        { className: 'am-cfg-val' },
                        h('span', null, modeLabel),
                        h('span', { 'aria-hidden': true }, '›'),
                      ),
                    )
                  : null,
              )
            : null,
          view === 'model' && hasModels
            ? h(
                React.Fragment,
                null,
                h(
                  'div',
                  { className: 'am-cfg-subhead' },
                  h(
                    'button',
                    { type: 'button', className: 'am-cfg-back', onClick: () => setView('root') },
                    '‹',
                  ),
                  h('span', null, tr('chat.selectModel')),
                ),
                h('div', { className: 'am-cfg-list' }, ...renderModelOptions()),
              )
            : null,
          view === 'effort' && hasEfforts
            ? h(
                React.Fragment,
                null,
                h(
                  'div',
                  { className: 'am-cfg-subhead' },
                  h(
                    'button',
                    { type: 'button', className: 'am-cfg-back', onClick: () => setView('root') },
                    '‹',
                  ),
                  h('span', null, tr('chat.reasoningLevel')),
                ),
                h(
                  'div',
                  { className: 'am-cfg-list' },
                  ...caps.efforts!.options.map((opt) =>
                    h(
                      'button',
                      {
                        key: opt.id,
                        type: 'button',
                        role: 'menuitem',
                        className: 'am-cfg-opt',
                        'data-active': String(opt.id === (activeEffortOpt?.id || '')),
                        'data-value': opt.id,
                        onClick: () => {
                          setOpen(false);
                          setView('root');
                          onEffortChange(opt.id);
                        },
                      },
                      h(
                        'span',
                        { className: 'am-cfg-opt-body' },
                        h(
                          'span',
                          { className: 'am-cfg-opt-title' },
                          localizeOption(EFFORT_LABELS, opt.id, opt.label),
                        ),
                        opt.description
                          ? h('span', { className: 'am-cfg-opt-desc' }, opt.description)
                          : null,
                      ),
                      opt.id === (activeEffortOpt?.id || '')
                        ? h('span', { className: 'am-menu-check', 'aria-hidden': true }, '✓')
                        : null,
                    ),
                  ),
                ),
              )
            : null,
          view === 'mode' && hasModes
            ? h(
                React.Fragment,
                null,
                h(
                  'div',
                  { className: 'am-cfg-subhead' },
                  h(
                    'button',
                    { type: 'button', className: 'am-cfg-back', onClick: () => setView('root') },
                    '‹',
                  ),
                  h('span', null, tr('chat.runMode')),
                ),
                h(
                  'div',
                  { className: 'am-cfg-list' },
                  ...caps.modes!.options.map((m) =>
                    h(
                      'button',
                      {
                        key: m.id,
                        type: 'button',
                        role: 'menuitem',
                        className: 'am-cfg-opt',
                        'data-active': String(m.id === (activeModeOpt?.id || '')),
                        'data-value': m.id,
                        onClick: () => {
                          setOpen(false);
                          setView('root');
                          onModeChange(m.id);
                        },
                      },
                      h(
                        'span',
                        { className: 'am-cfg-opt-body' },
                        h(
                          'span',
                          { className: 'am-cfg-opt-title' },
                          localizeOption(MODE_LABELS, m.id, m.label),
                        ),
                        m.description
                          ? h('span', { className: 'am-cfg-opt-desc' }, m.description)
                          : null,
                      ),
                      m.id === (activeModeOpt?.id || '')
                        ? h('span', { className: 'am-menu-check', 'aria-hidden': true }, '✓')
                        : null,
                    ),
                  ),
                ),
              )
            : null,
        )
      : null,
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
      h(AgentFace, { adapterId: current, size: 28 }),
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
