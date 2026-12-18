/**
 * the swarm slot popover and the composer swarm bar.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmSwarmDraft, AmSwarmDraftSlot } from '../ui-composer-types.js';
import { store, useMeshStore } from '../store.js';
import { extractCaps, localizeOption, pickableCaps, renderSelectOptions } from '../config.js';
import { AgentFace, AgentLogo, displayAdapterName } from '../marks.js';
import { EFFORT_LABELS } from '../theme.js';
import { h, hostUiComponent, React } from '../runtime.js';
import { glyph } from '../host-ui.js';
import { renderMeshMenu } from './menu.js';
import type { AmDomEvent, AmSwarmPermission } from '../ui-types.js';
import { useDismissPopover } from './common.js';
import { buildSlotMetaSummary, resolveSwarmSlots } from './editor.js';
import { AUTONOMY_SHORT_LABELS, uiAutonomyMode } from '../swarm-shared.js';
import type { AdapterDetailView, SwarmDetailView } from '../contracts.js';
import { tr } from '../i18n/index.js';

interface AgentSlotPopoverProps {
  slot: AmSwarmDraftSlot;
  slotLabel?: string;
  suggestedName?: string;
  onUpdate: (patch: Partial<AmSwarmDraftSlot>) => void;
  onRemove: () => void;
  onClose: () => void;
}


export function AgentSlotPopover(props: AgentSlotPopoverProps) {
  const { slot, slotLabel, suggestedName, onUpdate, onRemove, onClose } = props;
  const { adapter, isProbing, defaultWorkspaceMode } = useMeshStore((st) => ({
    adapter: st.adapters.find((a) => a.id === slot.adapterId),
    isProbing: st.probingIds.has(slot.adapterId),
    defaultWorkspaceMode: st.settings?.defaultWorkspaceMode,
  }));
  const caps = extractCaps(adapter, null);
  const headerLabel = slotLabel || slot.name || displayAdapterName(slot.adapterId, adapter?.title);
  // What "跟随全局" actually resolves to: the per-adapter override first, then the
  // workspace-wide setting. Shown inline so an empty field never looks like "unknown".
  const globalWorkspaceMode =
    adapter?.workspaceMode || defaultWorkspaceMode || 'inherit';
  const workspaceModeLabel = globalWorkspaceMode === 'worktree' ? tr('chat.wsIsolatedTitle') : tr('chat.wsInheritTitle');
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
    store.ensureProbed(slot.adapterId);
  }, [slot.adapterId]);

  return h(
    'div',
    { className: 'am-slot-pop', role: 'dialog', 'aria-label': tr('swarm.slotConfigAria') },
    h(
      'div',
      { className: 'am-slot-pop-head' },
      h(
        'span',
        { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h(AgentFace, { adapterId: slot.adapterId, size: 18 }),
        headerLabel,
        isProbing ? h('span', { className: 'am-notice' }, tr('chat.loadingModels')) : null,
      ),
      h(
        'button',
        { type: 'button', className: 'am-chip-x', title: tr('common.close'), 'aria-label': tr('common.close'), onClick: onClose },
        glyph('close'),
      ),
    ),
    h(
      'div',
      { className: 'am-slot-grid' },
      h(
        'label',
        { className: 'am-field' },
        tr('chat.model'),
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
                globalModelLabel ? tr('swarm.followGlobalModelWith', { label: globalModelLabel }) : tr('swarm.followGlobalModel'),
              ),
              ...renderSelectOptions(pickableCaps(caps, adapter?.visibleModelIds, [slot.model, globalModelId]).models?.options ?? []),
            )
          : h('input', {
              className: 'am-input',
              value: slot.model || '',
              placeholder: isProbing ? tr('swarm.probing') : tr('swarm.modelIdPlaceholder'),
              onChange: (e) => onUpdate({ model: e.target.value }),
            }),
      ),
      h(
        'label',
        { className: 'am-field' },
        tr('swarm.memberNameLabel'),
        h('input', {
          className: 'am-input',
          value: slot.name || '',
          placeholder: tr('swarm.memberNameInputPlaceholder', { example: suggestedName || `${slot.adapterId}-1` }),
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
        tr('swarm.permission'),
        h(
          'select',
          {
            className: 'am-select',
            title: tr('swarm.slotPermissionTitle'),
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
          h('option', { value: 'workspace_full' }, tr('swarm.fullAccessReadWrite')),
          h('option', { value: 'read_only' }, tr('swarm.readOnlyReview')),
        ),
      ),
      h(
        'label',
        { className: 'am-field' },
        tr('swarm.workspace'),
        h(
          'select',
          {
            className: 'am-select',
            value: slot.workspaceMode || '',
            onChange: (e) => onUpdate({ workspaceMode: e.target.value }),
          },
          h('option', { value: '' }, tr('swarm.followGlobalWith', { label: workspaceModeLabel })),
          h('option', { value: 'worktree' }, tr('swarm.isolatedRecommended')),
          h('option', { value: 'inherit' }, tr('swarm.sharedCurrentDir')),
        ),
      ),
    ),
    caps.efforts && caps.efforts.options.length > 0
      ? h(
          'div',
          { className: 'am-field' },
          tr('swarm.reasoningThinkingEffort'),
          h(
            'div',
            { className: 'am-effort-pills' },
            h(
              'button',
              {
                type: 'button',
                className: 'am-chip-toggle',
                'data-on': String(!slot.reasoningEffort),
                title: tr('swarm.effortFollowAdapterTitle'),
                onClick: () => onUpdate({ reasoningEffort: '' }),
              },
              globalEffortLabel ? tr('swarm.followGlobalWith', { label: globalEffortLabel }) : tr('swarm.followGlobal'),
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
      tr('swarm.slotScopeHint'),
    ),
    h(
      'div',
      { className: 'am-footer-bar' },
      h(
        'button',
        { type: 'button', className: 'am-btn tiny danger', onClick: onRemove },
        tr('swarm.removeMember'),
      ),
      h(
        'button',
        { type: 'button', className: 'am-btn tiny primary', onClick: onClose },
        tr('chat.runDone'),
      ),
    ),
  );
}


interface SwarmComposerBarProps {
  sessionId: string;
  activeSwarm: SwarmDetailView | null;
  draftState: AmSwarmDraft;
  reuseLiveContext?: boolean;
  editingSlotId: string | null;
  onEditSlot: (slotId: string | null) => void;
  onOpenDock?: () => void;
  onAddAgent: (adapter: AdapterDetailView) => void;
  onExitSwarm?: () => void;
}


export function SwarmComposerBar(props: SwarmComposerBarProps) {
  const adapters = useMeshStore((st) => st.adapters);
  const s = store;
  const { sessionId, activeSwarm, draftState, editingSlotId, onEditSlot, onOpenDock, onAddAgent } = props;
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [pickerIndex, setPickerIndex] = React.useState(0);
  const pickerWrapRef = React.useRef<HTMLElement | null>(null);
  useDismissPopover(pickerOpen, setPickerOpen, pickerWrapRef);
  const readyAdapters = adapters.filter((a) => a.found && a.enabled);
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
  const currentMode = uiAutonomyMode(draftState.autonomyMode, 'supervised');
  const nextMode = currentMode === 'supervised' ? 'autonomous' : 'supervised';

  return h(
    'div',
    { className: 'am-swarm-bar' },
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
              title: tr('swarm.slotChipTitle'),
              onClick: () => onEditSlot(editingSlotId === slot.id ? null : slot.id),
            },
            h(AgentLogo, { adapterId: slot.adapterId, size: 14 }),
            h('span', null, chipLabel),
            summary ? h('span', { className: 'am-slot-meta' }, `· ${summary}`) : null,
            h('span', { className: 'am-switch-caret' }, glyph('chevronDown')),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'am-chip-x',
              title: tr('swarm.remove'),
              onClick: () => {
                if (editingSlotId === slot.id) onEditSlot(null);
                s.removeSwarmSlot(sessionId, slot.id);
              },
            },
            glyph('close'),
          ),
        );
      }),
      // The host Menu walks the list with the keyboard itself; the fallback keeps its own handler.
      hostUiComponent('Menu')
        ? renderMeshMenu({
            open: pickerOpen,
            close: () => setPickerOpen(false),
            trigger: h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          'aria-haspopup': 'menu',
          'aria-expanded': String(pickerOpen),
          title: tr('swarm.addAgentTitle'),
          onClick: () => setPickerOpen((v) => !v),
        },
        tr('swarm.addAgentButton'),
      ),
            wrapRef: pickerWrapRef,
            variant: 'agent',
            selectedIds: [],
            entries: readyAdapters.map((adapter) => ({
              id: adapter.id,
              label: displayAdapterName(adapter.id, adapter.title),
              icon: h(AgentFace, { adapterId: adapter.id, size: 18 }),
            })),
            onSelect: (id) => {
              const chosen = readyAdapters.find((adapter) => adapter.id === id);
              if (chosen) onAddAgent(chosen);
            },
          })
        : h(
        'div',
        { className: 'am-switch-wrap', ref: pickerWrapRef, onKeyDown: onPickerKeyDown },
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            'aria-haspopup': 'menu',
            'aria-expanded': String(pickerOpen),
            title: tr('swarm.addAgentTitle'),
            onClick: () => setPickerOpen((v) => !v),
          },
          tr('swarm.addAgentButton'),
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
    h(
      'div',
      { className: 'am-ctrl-group am-swarm-bar-right' },
      !activeSwarm
        ? h(
            React.Fragment,
            null,
            props.reuseLiveContext
              ? h('span', { className: 'am-swarm-reuse-hint' }, tr('chat.swarmReuseContextHint'))
              : null,
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny am-autonomy-toggle',
                'data-role': 'draft-autonomy',
                'data-mode': currentMode,
                'data-on': String(currentMode === 'supervised'),
                title:
                  currentMode === 'supervised'
                    ? tr('swarm.autonomySupervisedToggleTitle')
                    : tr('swarm.autonomyAutoToggleTitle'),
                onClick: () => s.setSwarmDraft(sessionId, { autonomyMode: nextMode }),
              },
              h('span', { className: 'am-autonomy-dot', 'data-mode': currentMode }),
              h('span', null, AUTONOMY_SHORT_LABELS[currentMode]),
            ),
          )
        : h(
            React.Fragment,
            null,
            h(
              'span',
              { className: 'am-dim am-swarm-bar-count', style: { fontSize: 'var(--am-text-xs)' } },
              tr('swarm.swarmChipMeta', { count: (activeSwarm.members || []).length, used: activeSwarm.budget?.used ?? 0, limit: activeSwarm.budget?.limit ?? 0 }),
            ),
            h(
              'button',
              { type: 'button', className: 'am-btn tiny', onClick: onOpenDock },
              tr('swarm.rightWorkGraph'),
            ),
          ),
    ),
  );
}
