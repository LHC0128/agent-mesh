/**
 * the swarm slot popover and the composer swarm bar.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmSwarmDraft, AmSwarmDraftSlot } from '../ui-composer-types.js';
import { useMeshStore } from '../store.js';
import { extractCaps, localizeOption, renderSelectOptions } from '../config.js';
import { AgentFace, AgentLogo, displayAdapterName } from '../marks.js';
import { EFFORT_LABELS } from '../theme.js';
import { h, React } from '../runtime.js';
import type { AmDomEvent, AmSwarmPermission } from '../ui-types.js';
import { useDismissPopover } from './common.js';
import { buildSlotMetaSummary, resolveSwarmSlots } from './editor.js';
import type { AdapterDetailView, SwarmDetailView } from '../contracts.js';

interface AgentSlotPopoverProps {
  slot: AmSwarmDraftSlot;
  slotLabel?: string;
  suggestedName?: string;
  onUpdate: (patch: Partial<AmSwarmDraftSlot>) => void;
  onRemove: () => void;
  onClose: () => void;
}


export function AgentSlotPopover(props: AgentSlotPopoverProps) {
  const s = useMeshStore();
  const { slot, slotLabel, suggestedName, onUpdate, onRemove, onClose } = props;
  const adapter = s.adapters.find((a) => a.id === slot.adapterId);
  const caps = extractCaps(adapter, null);
  const isProbing = s.probingIds.has(slot.adapterId);
  const headerLabel = slotLabel || slot.name || displayAdapterName(slot.adapterId, adapter?.title);
  // What "跟随全局" actually resolves to: the per-adapter override first, then the
  // workspace-wide setting. Shown inline so an empty field never looks like "unknown".
  const globalWorkspaceMode =
    adapter?.workspaceMode || s.settings?.defaultWorkspaceMode || 'inherit';
  const workspaceModeLabel = globalWorkspaceMode === 'worktree' ? '独立工作树' : '当前目录';
  const globalEffortId = adapter?.defaultReasoningEffort || caps.efforts?.currentId || '';
  const globalEffortOption = (caps.efforts?.options || []).find((o) => o.id === globalEffortId);
  const globalEffortLabel = globalEffortId
    ? localizeOption(EFFORT_LABELS, globalEffortId, globalEffortOption?.label || globalEffortId)
    : '';
  const globalModelId = adapter?.defaultModelId || '';
  const rawModelLabel =
    (caps.models?.options || []).find((m) => m.id === globalModelId)?.label || globalModelId;
  // A grouped model config stores its selector value as JSON; never print that as a label.
  const globalModelLabel =
    rawModelLabel.startsWith('[') || rawModelLabel.startsWith('{') ? '' : rawModelLabel;

  React.useEffect(() => {
    s.ensureProbed(slot.adapterId);
  }, [slot.adapterId]);

  return h(
    'div',
    { className: 'am-slot-pop', role: 'dialog', 'aria-label': '配置协同 Agent 参数' },
    h(
      'div',
      { className: 'am-slot-pop-head' },
      h(
        'span',
        { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h(AgentFace, { adapterId: slot.adapterId, size: 18 }),
        headerLabel,
        isProbing ? h('span', { className: 'am-notice' }, '读取模型中…') : null,
      ),
      h(
        'button',
        { type: 'button', className: 'am-chip-x', title: '关闭', onClick: onClose },
        '×',
      ),
    ),
    h(
      'div',
      { className: 'am-slot-grid' },
      h(
        'label',
        { className: 'am-field' },
        '模型',
        caps.models && caps.models.options.length > 0
          ? h(
              'select',
              {
                className: 'am-select',
                value: slot.model || '',
                onChange: (e) => onUpdate({ model: e.target.value }),
              },
              h(
                'option',
                { value: '' },
                globalModelLabel ? `跟随全局模型（${globalModelLabel}）` : '跟随全局模型',
              ),
              ...renderSelectOptions(caps.models.options),
            )
          : h('input', {
              className: 'am-input',
              value: slot.model || '',
              placeholder: isProbing ? '探测中…' : '模型 ID（留空用默认）',
              onChange: (e) => onUpdate({ model: e.target.value }),
            }),
      ),
      h(
        'label',
        { className: 'am-field' },
        '成员名称（同步到胶囊与协作图）',
        h('input', {
          className: 'am-input',
          value: slot.name || '',
          placeholder: `如 ${suggestedName || `${slot.adapterId}-1`}（留空自动命名，回车完成）`,
          onChange: (e) => onUpdate({ name: e.target.value }),
          onKeyDown: (e) => {
            if (e.key === 'Enter' && !e.nativeEvent?.isComposing) {
              e.preventDefault();
              onClose();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            }
          },
        }),
      ),
      h(
        'label',
        { className: 'am-field' },
        '权限',
        h(
          'select',
          {
            className: 'am-select',
            title: '默认继承本次协同的权限上限',
            value: slot.permission || 'workspace_full',
            onChange: (e) => {
              const nextPermission = e.target.value as AmSwarmPermission;
              onUpdate(
                nextPermission === 'read_only'
                  ? { permission: nextPermission, workspaceMode: 'inherit' }
                  : { permission: nextPermission },
              );
            },
          },
          h('option', { value: 'workspace_full' }, '完全访问权限（可读写）'),
          h('option', { value: 'read_only' }, '仅只读（适合审查/调研）'),
        ),
      ),
      h(
        'label',
        { className: 'am-field' },
        '工作区',
        h(
          'select',
          {
            className: 'am-select',
            value: slot.workspaceMode || '',
            onChange: (e) => onUpdate({ workspaceMode: e.target.value }),
          },
          h('option', { value: '' }, `跟随全局（${workspaceModeLabel}）`),
          h('option', { value: 'worktree' }, '独立工作树（推荐）'),
          h('option', { value: 'inherit' }, '共享当前目录'),
        ),
      ),
    ),
    caps.efforts && caps.efforts.options.length > 0
      ? h(
          'div',
          { className: 'am-field' },
          '推理 / 思考强度',
          h(
            'div',
            { className: 'am-effort-pills' },
            h(
              'button',
              {
                type: 'button',
                className: 'am-chip-toggle',
                'data-on': String(!slot.reasoningEffort),
                title: '跟随适配器全局默认（设置 → 该智能体 → 默认思考强度）',
                onClick: () => onUpdate({ reasoningEffort: '' }),
              },
              globalEffortLabel ? `跟随全局（${globalEffortLabel}）` : '跟随全局',
            ),
            ...caps.efforts.options.map((opt) =>
              h(
                'button',
                {
                  key: opt.id,
                  type: 'button',
                  className: 'am-chip-toggle',
                  'data-on': String(slot.reasoningEffort === opt.id),
                  onClick: () => onUpdate({ reasoningEffort: opt.id }),
                },
                localizeOption(EFFORT_LABELS, opt.id, opt.label),
              ),
            ),
          ),
        )
      : null,
    h(
      'div',
      { className: 'am-row-hint' },
      '只作用于这个 Swarm 成员；当前会话自己的模型 / 权限 / 工作区由下方输入框的选择器控制，两者互不覆盖。',
    ),
    h(
      'div',
      { className: 'am-footer-bar' },
      h(
        'button',
        { type: 'button', className: 'am-btn tiny danger', onClick: onRemove },
        '移除成员',
      ),
      h(
        'button',
        { type: 'button', className: 'am-btn tiny primary', onClick: onClose },
        '完成',
      ),
    ),
  );
}


interface SwarmComposerBarProps {
  sessionId: string;
  activeSwarm: SwarmDetailView | null;
  draftState: AmSwarmDraft;
  editingSlotId: string | null;
  onEditSlot: (slotId: string | null) => void;
  onOpenDock?: () => void;
  onAddAgent: (adapter: AdapterDetailView) => void;
  onExitSwarm?: () => void;
}


export function SwarmComposerBar(props: SwarmComposerBarProps) {
  const s = useMeshStore();
  const { sessionId, activeSwarm, draftState, editingSlotId, onEditSlot, onOpenDock, onAddAgent } = props;
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [pickerIndex, setPickerIndex] = React.useState(0);
  const pickerWrapRef = React.useRef<HTMLElement | null>(null);
  useDismissPopover(pickerOpen, setPickerOpen, pickerWrapRef);
  const readyAdapters = s.adapters.filter((a) => a.found && a.enabled);
  const slots = draftState.slots || [];
  const { labelById } = resolveSwarmSlots(slots);

  React.useEffect(() => {
    if (pickerOpen) setPickerIndex(0);
  }, [pickerOpen]);

  const onPickerKeyDown = (event: AmDomEvent): void => {
    if (!pickerOpen) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setPickerOpen(true);
        setPickerIndex(0);
      }
      return;
    }
    if (readyAdapters.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setPickerIndex((prev) => (prev + 1) % readyAdapters.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setPickerIndex((prev) => (prev - 1 + readyAdapters.length) % readyAdapters.length);
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      const chosen = readyAdapters[Math.min(pickerIndex, readyAdapters.length - 1)];
      if (chosen) {
        setPickerOpen(false);
        onAddAgent(chosen);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setPickerOpen(false);
    }
  };

  const slotSummary = (slot: AmSwarmDraftSlot): string => buildSlotMetaSummary(slot, s.adapters);

  return h(
    'div',
    { className: 'am-swarm-bar' },
    h(
      'div',
      { className: 'am-swarm-bar-top' },
      h(
        'span',
        { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
        h('strong', null, activeSwarm ? '⚡ Swarm 协同进行中' : '⚡ Swarm 协同模式'),
        activeSwarm
          ? h(
              'span',
              { className: 'am-dim' },
              `${(activeSwarm.members || []).length} 成员 · 预算 ${activeSwarm.budget?.used ?? 0}/${activeSwarm.budget?.limit ?? 0}`,
            )
          : h('span', { className: 'am-dim' }, '输入 @ 选择智能体（↑↓ 回车确认，可多次 @ 同类型 Agent），点击胶囊调模型'),
      ),
      h(
        'div',
        { className: 'am-ctrl-group' },
        !activeSwarm
          ? h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                'data-on': String(draftState.permissionCeiling === 'workspace_full'),
                title: '切换本次协同成员的权限上限',
                onClick: () =>
                  s.setSwarmDraft(sessionId, {
                    permissionCeiling:
                      draftState.permissionCeiling === 'read_only'
                        ? 'workspace_full'
                        : 'read_only',
                  }),
              },
              draftState.permissionCeiling === 'read_only' ? '权限上限: 仅只读' : '权限上限: 完全访问',
            )
          : h(
              'button',
              { type: 'button', className: 'am-btn tiny', onClick: onOpenDock },
              '右侧看板',
            ),
        !activeSwarm
          ? h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                onClick: () => {
                  s.setSwarmDraft(sessionId, { active: false, slots: [] });
                  if (props.onExitSwarm) props.onExitSwarm();
                },
              },
              '退出协同',
            )
          : null,
      ),
    ),
    h(
      'div',
      { className: 'am-slot-row' },
      ...slots.map((slot) => {
        const summary = slotSummary(slot);
        const chipLabel = labelById.get(slot.id) || slot.name || displayAdapterName(slot.adapterId);
        return h(
          'span',
          {
            key: slot.id,
            className: 'am-slot-chip',
            'data-open': String(editingSlotId === slot.id),
          },
          h(
            'button',
            {
              type: 'button',
              className: 'am-slot-btn',
              title: '点击调整该 Agent 的模型、推理强度与工作区',
              onClick: () => onEditSlot(editingSlotId === slot.id ? null : slot.id),
            },
            h(AgentLogo, { adapterId: slot.adapterId, size: 14 }),
            h('span', null, chipLabel),
            summary ? h('span', { className: 'am-slot-meta' }, `· ${summary}`) : null,
            h('span', { className: 'am-switch-caret' }, '▾'),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'am-chip-x',
              title: '移除',
              onClick: () => {
                if (editingSlotId === slot.id) onEditSlot(null);
                s.removeSwarmSlot(sessionId, slot.id);
              },
            },
            '×',
          ),
        );
      }),
      h(
        'div',
        { className: 'am-switch-wrap', ref: pickerWrapRef, onKeyDown: onPickerKeyDown },
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            'aria-haspopup': 'menu',
            'aria-expanded': String(pickerOpen),
            title: '添加指定 Agent 并配置模型与推理强度（支持 ↑↓ 回车选择）',
            onClick: () => setPickerOpen((v) => !v),
          },
          '＋ @Agent',
        ),
        pickerOpen
          ? h(
              'div',
              { className: 'am-menu', 'data-open': 'up', role: 'menu' },
              ...readyAdapters.map((adapter, idx) =>
                h(
                  'button',
                  {
                    key: adapter.id,
                    type: 'button',
                    role: 'menuitem',
                    className: 'am-menu-item',
                    'data-active': String(idx === pickerIndex),
                    onMouseEnter: () => setPickerIndex(idx),
                    onClick: () => {
                      setPickerOpen(false);
                      onAddAgent(adapter);
                    },
                  },
                  h(AgentFace, { adapterId: adapter.id, size: 18 }),
                  h('span', { className: 'am-menu-label' }, displayAdapterName(adapter.id, adapter.title)),
                ),
              ),
            )
          : null,
      ),
    ),
  );
}
