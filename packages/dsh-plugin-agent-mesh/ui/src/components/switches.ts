/**
 * Worktree toggle and the model/permission/agent switches. Each is a trigger plus one
 * `renderMeshMenu` dropdown: the host Menu on DSH, the panel's own card elsewhere.
 */
import { h, React } from '../runtime.js';
import { shorten, useDismissPopover } from './common.js';
import { renderMeshMenu } from './menu.js';
import type { MeshMenuEntry } from './menu.js';
import { glyph } from '../host-ui.js';
import { AgentFace, BranchIcon, displayAdapterName, FolderIcon, ShieldIcon } from '../marks.js';
import type { AmCapOption, AmCaps } from '../ui-models.js';
import { localizeOption } from '../config.js';
import { EFFORT_LABELS, PERMISSION_POLICY_OPTIONS } from '../theme.js';
import { useMeshStore } from '../store.js';
import { sessionScene } from '../portrait-state.js';
import type { AcpPermissionPolicy } from '../contracts.js';
import type { AmNode } from '../ui-types.js';
import { approvalConflict } from '../permission-modes.js';
import type { AgentApproval } from '../permission-modes.js';
import { tr } from '../i18n/index.js';

const caret = (open: boolean): AmNode => h('span', { className: 'am-switch-caret' }, glyph(open ? 'chevronUp' : 'chevronDown', 12));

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

  const entries: MeshMenuEntry[] = [
    { id: 'inherit', label: tr('chat.wsInheritTitle'), description: tr('chat.wsInheritDesc'), icon: h(FolderIcon, { size: 14 }) },
    { id: 'worktree', label: tr('chat.wsIsolatedTitle'), description: tr('chat.wsIsolatedDesc'), icon: h(BranchIcon, { size: 14 }) },
  ];
  const trigger = h(
    'button',
    {
      type: 'button',
      className: 'am-tool-btn',
      'data-role': 'ws-toggle',
      'aria-label': on ? tr('chat.wsIsolatedTitle') : tr('chat.wsInheritTitle'),
      'data-on': String(on),
      title: on ? tr('chat.wsIsolatedHint') : tr('chat.wsInheritHint'),
      onClick: () => setOpen((v) => !v),
    },
    on ? h(BranchIcon, { size: 14 }) : h(FolderIcon, { size: 14 }),
    h('span', { className: 'am-ws-label' }, on ? tr('chat.wsIsolatedTitle') : tr('chat.wsInheritTitle')),
    caret(open),
  );
  return renderMeshMenu({
    open, close: () => setOpen(false), trigger, entries, wrapRef,
    selectedIds: [props.mode || 'inherit'],
    onSelect: props.onChange,
    openDirection: props.openDirection || 'up',
  });
}


/** DSH-style unified Model + Reasoning Effort floating card popover. */
interface ModelConfigSwitchProps {
  caps: AmCaps;
  isProbing?: boolean;
  disabled?: boolean;
  title?: string;
  currentModelId?: string;
  currentEffortId?: string;
  onModelChange: (modelId: string) => void;
  onEffortChange: (effortId: string) => void;
}


type ConfigKey = 'models' | 'efforts';

interface ConfigMenu {
  key: ConfigKey;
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
    key: ConfigKey, title: string, currentId: string | undefined,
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
  return menus;
}

/** Submenu options, grouped under host-style labels; ids are `<menu>:<option>` so they stay unique. */
function configEntries(menu: ConfigMenu): MeshMenuEntry[] {
  const groups = new Map<string, AmCapOption[]>([['', []]]);
  for (const option of menu.options) {
    const group = option.group || '';
    const bucket = groups.get(group);
    if (bucket) bucket.push(option);
    else groups.set(group, [option]);
  }
  const entries: MeshMenuEntry[] = [];
  for (const [name, options] of groups) {
    if (name) entries.push({ type: 'label', id: `${menu.key}:group:${name}`, text: name });
    for (const opt of options) {
      entries.push({
        id: `${menu.key}:${opt.id}`, label: menu.describe(opt),
        // Model blurbs are marketing copy; effort descriptions say what the level does.
        ...(opt.description && menu.key !== 'models' ? { description: opt.description } : {}),
      });
    }
  }
  return entries;
}

export function ModelConfigSwitch(props: ModelConfigSwitchProps) {
  const { isProbing, disabled, title } = props;
  const [open, setOpen] = React.useState(false);
  const [view, setView] = React.useState<ConfigKey | 'root'>('root');
  const wrapRef = React.useRef<HTMLElement | null>(null);
  useDismissPopover(open, setOpen, wrapRef);

  const menus = configMenus(props);
  if (!menus.length) {
    return isProbing ? h('span', { className: 'am-notice' }, tr('chat.loadingModels')) : null;
  }
  const primary = menus.find((menu) => menu.key !== 'efforts');
  const effort = menus.find((menu) => menu.key === 'efforts');
  const visible = open && !disabled;
  const trigger = h(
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
    caret(visible),
  );
  return renderMeshMenu({
    open: visible,
    close: () => setOpen(false),
    trigger,
    wrapRef,
    wrapProps: { 'data-role': 'model-switch' },
    ariaLabel: tr('chat.modelSettingsAria'),
    entries: menus.map((menu) => ({
      id: menu.key, label: menu.heading, value: menu.label, submenu: configEntries(menu),
    })),
    selectedIds: menus.flatMap((menu) => (menu.activeId ? [`${menu.key}:${menu.activeId}`] : [])),
    view: view === 'root' ? undefined : view,
    setView: (id) => setView((id as ConfigKey | null) ?? 'root'),
    onSelect: (id) => {
      const split = id.indexOf(':');
      menus.find((menu) => menu.key === id.slice(0, split))?.select(id.slice(split + 1));
    },
  });
}


/** DSH-style permission policy pill + floating card popover. */
export function PermissionSwitch(props: {
  value?: AcpPermissionPolicy;
  disabled?: boolean;
  title?: string;
  disabledPolicies?: AcpPermissionPolicy[];
  disabledReason?: string;
  /** The agent's own approval setting; a policy it bypasses is flagged instead of silently ignored. */
  agentApproval?: AgentApproval;
  onChange: (policy: AcpPermissionPolicy) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const wrapRef = React.useRef<HTMLElement | null>(null);
  useDismissPopover(open, setOpen, wrapRef);
  const current =
    PERMISSION_POLICY_OPTIONS.find((p) => p.id === props.value) ||
    PERMISSION_POLICY_OPTIONS.find((p) => p.id === 'ask_user') ||
    PERMISSION_POLICY_OPTIONS[0];
  if (!current) throw new Error('agent-mesh: PERMISSION_POLICY_OPTIONS is empty');
  const visible = open && !props.disabled;
  const conflictOf = (policy: AcpPermissionPolicy) => (props.agentApproval ? approvalConflict(policy, props.agentApproval) : null);
  const conflict = conflictOf(current.id);
  const trigger = h(
    'button',
    {
      type: 'button',
      className: 'am-tool-btn',
      'data-permission': current.id,
      ...(conflict ? { 'data-conflict': 'true' } : {}),
      disabled: Boolean(props.disabled),
      title: conflict || props.title || tr('chat.toolPermissionTitle', { label: current.label }),
      onClick: () => {
        if (!props.disabled) setOpen((v) => !v);
      },
    },
    h(ShieldIcon, { size: 14 }),
    h('span', { className: 'am-perm-label' }, current.shortLabel),
    conflict ? h('span', { className: 'am-menu-warn', 'aria-hidden': true }, '!') : null,
    caret(visible),
  );
  return renderMeshMenu({
    open: visible,
    close: () => setOpen(false),
    trigger,
    wrapRef,
    ariaLabel: tr('chat.toolPermissionAria'),
    selectedIds: [current.id],
    entries: PERMISSION_POLICY_OPTIONS.map((p) => {
      const optDisabled = Boolean(props.disabledPolicies?.includes(p.id));
      const warning = conflictOf(p.id);
      return {
        id: p.id, label: p.label,
        ...(warning ? { warning } : {}),
        ...(optDisabled ? { disabled: true, disabledReason: props.disabledReason || tr('chat.cappedBySwarm') } : {}),
      };
    }),
    onSelect: (id) => {
      const policy = PERMISSION_POLICY_OPTIONS.find((p) => p.id === id);
      if (policy && !props.disabledPolicies?.includes(policy.id)) props.onChange(policy.id);
    },
  });
}


/** The one agent switcher: same control in the native composer and in the takeover composer. */
interface AgentSwitchProps {
  current?: string;
  sessionId?: string;
  /** `origin` is the switch root inside the composer, used to read the draft it is about to lose. */
  onPick: (adapterId: string, origin: HTMLElement | null) => void;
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

  useDismissPopover(open, setOpen, wrapRef);

  if (external.length === 0) return null;

  const options = [
    { id: 'dsh', title: displayAdapterName('dsh') },
    ...external.map((a) => ({ id: a.id, title: displayAdapterName(a.id, a.title) })),
  ];
  const trigger = h(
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
    caret(open),
  );
  return renderMeshMenu({
    open, close: () => setOpen(false), trigger, wrapRef,
    variant: 'agent',
    openDirection: props.openDirection || 'up',
    selectedIds: [current],
    entries: options.map((opt) => ({ id: opt.id, label: opt.title, icon: h(AgentFace, { adapterId: opt.id, size: 32 }) })),
    onSelect: (id) => props.onPick(id, wrapRef.current),
  });
}
