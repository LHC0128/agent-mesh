/**
 * settings sections: agent roster, active sessions, defaults and skill sync.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import { store, useMeshStore } from '../store.js';
import { h, hostCapabilities, React } from '../runtime.js';
import { AgentFace, AgentLogo, displayAdapterName } from '../marks.js';
import { extractCaps, localizeOption, pickableCaps, renderSelectOptions } from '../config.js';
import { EFFORT_LABELS, MODE_LABELS, PERMISSION_POLICY_OPTIONS } from '../theme.js';
import type { AmAdapterOverridePatch, AmWorkspaceMode } from '../ui-types.js';
import { describeError, describeMerge, runSkillSync, saveSettings } from '../api.js';
import { StatusPill } from './common.js';
import { sessionPill } from './runtime-phase.js';
import { sessionScene } from '../portrait-state.js';
import { getSessionsService } from '../host.js';
import { clearBindingAcpSession, getArchivedDshSessionIds, isDshSessionOpenable, openDshSession } from '../actions.js';
import { WorktreeActions } from './conversation.js';
import { AdapterQuotaDetails, AdapterQuotaSummary } from './quota.js';
import { AgentDiscoveryGuide, MissingAgentsHint, RediscoverButton } from './agent-discovery.js';
import {
  isAnyQuotaRefreshing,
  isQuotaRefreshing,
  refreshAdapterQuota,
  refreshAllAdapterQuotas,
} from '../quota-state.js';
import type { AcpPermissionPolicy, AdapterDetailView, AgentMeshSettings } from '../contracts.js';
import type { AmSkillSyncTargetReport } from '../ui-models.js';
import { tr } from '../i18n/index.js';
import { CheckField, tagLabel, ToggleSwitch } from '../host-ui.js';
import { ContextLimitField, ModelConfigDefaults, VisibleModelsField } from './agent-model-settings.js';
import { agentApproval, approvalConflict } from '../permission-modes.js';

interface WorkspaceRowLeadingProps {
  sessionId?: string;
}


export function WorkspaceRowLeading(props: WorkspaceRowLeadingProps) {
  const row = useMeshStore((s) => {
    if (!props.sessionId || !s.isExternal(props.sessionId)) return null;
    const adapterId = s.targetFor(props.sessionId);
    const pair = `${props.sessionId}:${adapterId}`;
    return { adapterId, scene: sessionScene(s, s.boundSessionByPair.get(pair), pair) };
  });
  if (!row) return null;
  const { adapterId, scene } = row;
  return h(
    'span',
    { className: 'am-row-logo', title: displayAdapterName(adapterId) },
    h(AgentLogo, { adapterId, scene, size: 24 }),
  );
}


function summarizeAdapterDefaults(
  adapter: AdapterDetailView,
  settings: AgentMeshSettings | null,
): string {
  const cfg = settings?.adapters?.[adapter.id] || {};
  const caps = extractCaps(adapter, null);
  const parts: string[] = [];
  if (cfg.defaultModelId) {
    const hit = caps.models?.options?.find((m) => m.id === cfg.defaultModelId);
    parts.push(hit?.label || cfg.defaultModelId);
  } else {
    parts.push(tr('chat.defaultModel'));
  }
  if (cfg.defaultReasoningEffort) {
    parts.push(localizeOption(EFFORT_LABELS, cfg.defaultReasoningEffort, cfg.defaultReasoningEffort));
  }
  if (cfg.permissionPolicy) {
    const perm = PERMISSION_POLICY_OPTIONS.find((p) => p.id === cfg.permissionPolicy);
    parts.push(perm?.label || cfg.permissionPolicy);
  }
  if (cfg.workspaceMode === 'worktree') parts.push(tr('chat.wsIsolatedTitle'));
  else if (cfg.workspaceMode === 'inherit') parts.push(tr('chat.wsInheritTitle'));
  return parts.join(' · ');
}


interface AgentProfileCardProps {
  adapter: AdapterDetailView;
  onClose?: () => void;
}


export function AgentProfileCard(props: AgentProfileCardProps) {
  const s = store;
  const adapter = props.adapter;
  useMeshStore((st) => ({
    settings: st.settings,
    isProbing: st.probingIds.has(adapter.id),
    adapters: st.adapters,
  }));
  const [localOverride, setLocalOverride] = React.useState<AmAdapterOverridePatch>({});
  const [commandDraft, setCommandDraft] = React.useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  const [modelsOpen, setModelsOpen] = React.useState(false);
  const [saveMsg, setSaveMsg] = React.useState('');
  const caps = extractCaps(adapter, null);
  const isProbing = s.probingIds.has(adapter.id);
  const stored = s.settings?.adapters?.[adapter.id] || {};
  const current = { ...stored, ...localOverride };

  const persistPatch = async (patchObj: AmAdapterOverridePatch) => {
    setLocalOverride((prev) => ({ ...prev, ...patchObj }));
    setSaveMsg(tr('swarm.saving'));
    try {
      const data = await saveSettings({
        adapters: {
          ...(s.settings?.adapters || {}),
          [adapter.id]: {
            ...(s.settings?.adapters?.[adapter.id] || {}),
            ...localOverride,
            ...patchObj,
          },
        },
      });
      setLocalOverride({});
      setSaveMsg(tr('settings.autoSaved'));
      if (data?.settings || data?.adapters) {
        s.applySnapshot({
          ...(data.settings ? { settings: data.settings } : {}),
          ...(data.adapters ? { adapters: data.adapters } : {}),
        });
      } else {
        await s.refreshState();
      }
      setTimeout(() => setSaveMsg(''), 1800);
    } catch (error) {
      setSaveMsg(describeError(error, tr('settings.saveFailed')));
    }
  };

  const isEnabled = current.enabled !== undefined ? Boolean(current.enabled) : adapter.enabled !== false;
  const probed = Boolean(adapter.capabilities);
  const status = !adapter.found
    ? 'missing'
    : !isEnabled
      ? 'disabled'
      : 'ready';
  const effectiveCommand = commandDraft !== null ? commandDraft : current.command || '';
  const effectivePolicy = current.permissionPolicy || s.settings?.defaultPermissionPolicy || 'ask_user';
  const approvalWarning = approvalConflict(effectivePolicy, agentApproval(caps, current.defaultModeId || caps.modes?.currentId));
  const defaultModelOptions = pickableCaps(
    caps,
    current.visibleModelIds,
    [current.defaultModelId, caps.models?.currentId],
  ).models?.options;

  const capBadges = [];
  if (caps.models) capBadges.push(tr('settings.modelCount', { count: caps.models.options.length }));
  if (caps.efforts) capBadges.push(tr('settings.supportsEffort'));
  if (caps.modes) capBadges.push(tr('settings.modeCount', { count: caps.modes.options.length }));

  return h(
    'div',
    { className: 'am-profile' },
    h(
      'div',
      { className: 'am-profile-head' },
      h(
        'div',
        { className: 'am-profile-id' },
        h(
          'span',
          { className: 'am-agent-avatar' },
          h(AgentFace, { adapterId: adapter.id, size: 28 }),
        ),
        h(
          'div',
          null,
          h('h3', { className: 'am-profile-name' }, displayAdapterName(adapter.id, adapter.title)),
          h(
            'div',
            { className: 'am-profile-meta' },
            h(StatusPill, {
              status,
              ...(status === 'missing' && adapter.tier === 'official-acp-adapter'
                ? { label: tr('settings.noAcpAdapter') }
                : {}),
            }),
            ...capBadges.map((tag) => tagLabel(tag, tag)),
            saveMsg ? h('span', { className: 'am-save-badge' }, saveMsg) : null,
          ),
        ),
      ),
      h(
        'div',
        { className: 'am-row-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            disabled: !adapter.found || !isEnabled || isProbing,
            onClick: () => void s.probeAdapter(adapter.id),
          },
          isProbing ? tr('swarm.probing') : tr('settings.reprobe'),
        ),
        props.onClose
          ? h(
              'button',
              { type: 'button', className: 'am-btn tiny', onClick: props.onClose },
              tr('common.collapse'),
            )
          : null,
      ),
    ),
    h(AdapterQuotaDetails, { adapter }),
    adapter.found
      ? null
      : h(
          'div',
          { className: 'am-agent-toolbar', 'data-role': 'missing-agent-next-step' },
          h(
            'span',
            { className: 'am-notice' },
            tr('settings.cliMissingNotice', { notes: adapter.notes || tr('settings.cliNotFoundOnPathDot') }),
          ),
          h(RediscoverButton, {}),
        ),
    h(
      'div',
      { className: 'am-profile-section' },
      h(
        'div',
        { className: 'am-defaults' },
        h(
          'label',
          { className: 'am-field' },
          tr('chat.defaultModel'),
          caps.models
            ? h(
                'select',
                {
                  className: 'am-select',
                  value: current.defaultModelId || '',
                  onChange: (e) => void persistPatch({ defaultModelId: e.target.value }),
                },
                h('option', { value: '' }, tr('settings.followCliDefault')),
                ...renderSelectOptions(defaultModelOptions ?? []),
              )
            : h('input', {
                className: 'am-input',
                value: current.defaultModelId || '',
                disabled: probed && !current.defaultModelId,
                placeholder: probed ? tr('settings.cliNoModelList') : tr('settings.pickAfterProbe'),
                onChange: (e) => setLocalOverride((prev) => ({ ...prev, defaultModelId: e.target.value })),
                onBlur: (e) => void persistPatch({ defaultModelId: e.target.value }),
              }),
        ),
        h(
          'label',
          {
            className: 'am-field',
            title: tr('settings.runModeTitle'),
          },
          tr('chat.runMode'),
          caps.modes
            ? h(
                'select',
                {
                  className: 'am-select',
                  value: current.defaultModeId || '',
                  onChange: (e) => void persistPatch({ defaultModeId: e.target.value }),
                },
                h('option', { value: '' }, tr('settings.followCliDefault')),
                ...caps.modes.options.map((m) =>
                  h(
                    'option',
                    { key: m.id, value: m.id, title: m.description || undefined },
                    localizeOption(MODE_LABELS, m.id, m.label),
                  ),
                ),
              )
            : h('input', {
                className: 'am-input',
                value: current.defaultModeId || '',
                disabled: probed && !current.defaultModeId,
                placeholder: probed ? tr('settings.cliNoModeSwitch') : tr('settings.pickAfterProbe'),
                onChange: (e) => setLocalOverride((prev) => ({ ...prev, defaultModeId: e.target.value })),
                onBlur: (e) => void persistPatch({ defaultModeId: e.target.value }),
              }),
        ),
      ),
      approvalWarning ? h('span', { className: 'am-field-hint am-menu-warn', 'data-role': 'approval-conflict' }, approvalWarning) : null,
      VisibleModelsField({
        caps, current, open: modelsOpen,
        onToggleOpen: () => setModelsOpen((v) => !v),
        persist: (patch) => void persistPatch(patch),
      }),
      ContextLimitField({
        adapterId: adapter.id, caps, current,
        persist: (patch) => void persistPatch(patch),
      }),
      ModelConfigDefaults({
        adapterId: adapter.id, caps, current,
        persist: (patch) => void persistPatch(patch),
      }),
      caps.efforts && caps.efforts.options.length > 0
        ? h(
            'div',
            { className: 'am-field' },
            tr('settings.defaultEffort'),
            h(
              'div',
              { className: 'am-effort-pills' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-chip-toggle',
                  'data-on': String(!current.defaultReasoningEffort),
                  onClick: () => void persistPatch({ defaultReasoningEffort: '' }),
                },
                tr('swarm.followDefault'),
              ),
              ...caps.efforts.options.map((o) =>
                h(
                  'button',
                  {
                    key: o.id,
                    type: 'button',
                    className: 'am-chip-toggle',
                    'data-on': String(current.defaultReasoningEffort === o.id),
                    onClick: () => void persistPatch({ defaultReasoningEffort: o.id }),
                  },
                  localizeOption(EFFORT_LABELS, o.id, o.label),
                ),
              ),
            ),
          )
        : null,
      h(
        'div',
        { className: 'am-field' },
        tr('settings.permissionPolicy'),
        h(
          'div',
          { className: 'am-effort-pills' },
          h(
            'button',
            {
              type: 'button',
              className: 'am-chip-toggle',
              'data-on': String(!current.permissionPolicy),
              onClick: () => void persistPatch({ permissionPolicy: '' }),
            },
            tr('swarm.followGlobal'),
          ),
          ...PERMISSION_POLICY_OPTIONS.map((p) =>
            h(
              'button',
              {
                key: p.id,
                type: 'button',
                className: 'am-chip-toggle',
                'data-on': String(current.permissionPolicy === p.id),
                onClick: () => void persistPatch({ permissionPolicy: p.id }),
              },
              p.label,
            ),
          ),
        ),
      ),
      h(
        'div',
        { className: 'am-field' },
        tr('settings.workspaceMode'),
        h(
          'div',
          { className: 'am-effort-pills' },
          ...([
            { id: '', label: tr('swarm.followGlobal') },
            { id: 'worktree', label: tr('chat.wsIsolatedTitle') },
            { id: 'inherit', label: tr('chat.wsInheritTitle') },
          ] as const).map((opt) =>
            h(
              'button',
              {
                key: opt.id || 'default',
                type: 'button',
                className: 'am-chip-toggle',
                'data-on': String((current.workspaceMode || '') === opt.id),
                onClick: () => void persistPatch({ workspaceMode: opt.id }),
              },
              opt.label,
            ),
          ),
        ),
      ),
    ),
    h(
      'div',
      { className: 'am-adv-box' },
      h(
        'button',
        {
          type: 'button',
          className: 'am-adv-toggle',
          'aria-expanded': String(advancedOpen),
          onClick: () => setAdvancedOpen((v) => !v),
        },
        advancedOpen ? tr('settings.advancedOpen') : tr('settings.advancedClosed'),
      ),
      advancedOpen
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
            h(
              'div',
              { className: 'am-field' },
              tr('settings.discoveredCommand'),
              h(
                'div',
                { className: 'am-mono' },
                adapter.found
                  ? `${adapter.command} ${(adapter.args || []).join(' ')}`.trim()
                  : adapter.notes || tr('settings.cliNotFoundOnPath'),
              ),
            ),
            h(
              'div',
              { className: 'am-field' },
              tr('settings.executableOverride'),
              h(
                'div',
                { className: 'am-adv-row' },
                h('input', {
                  className: 'am-input',
                  value: effectiveCommand,
                  placeholder: tr('settings.autoDiscoverPlaceholder'),
                  onChange: (e) => setCommandDraft(e.target.value),
                  onKeyDown: (e) => {
                    if (e.key === 'Enter' && !e.nativeEvent?.isComposing) {
                      e.preventDefault();
                      void persistPatch({ command: effectiveCommand.trim() });
                      setCommandDraft(null);
                    }
                  },
                }),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny primary',
                    disabled: commandDraft === null || commandDraft === (current.command || ''),
                    onClick: () => {
                      void persistPatch({ command: effectiveCommand.trim() });
                      setCommandDraft(null);
                    },
                  },
                  tr('settings.applyPath'),
                ),
              ),
            ),
          )
        : null,
    ),
  );
}


export function AgentRoster() {
  const s = store;
  const { adapters } = useMeshStore((st) => ({
    adapters: st.adapters,
    settings: st.settings,
    probingSize: st.probingIds.size,
  }));
  const [expandedId, setExpandedId] = React.useState<string | null>(
    () => adapters[0]?.id || null,
  );
  const [showMissing, setShowMissing] = React.useState(false);
  const selected =
    expandedId === ''
      ? null
      : adapters.find((a) => a.id === expandedId) || (expandedId === null ? adapters[0] : null);

  if (adapters.length === 0) {
    return h(AgentDiscoveryGuide, { adapters });
  }

  const installedAdapters = adapters.filter((a) => a.found);
  const missingAdapters = adapters.filter((a) => !a.found);
  const visiblePrimary = installedAdapters.length > 0 ? installedAdapters : adapters;

  const toggleAdapterEnabled = async (adapter: AdapterDetailView, nextEnabled: boolean) => {
    const source = tr('settings.toggleEnabledAria', { agent: displayAdapterName(adapter.id, adapter.title) });
    try {
      const data = await saveSettings({
        adapters: {
          ...(s.settings?.adapters || {}),
          [adapter.id]: {
            ...(s.settings?.adapters?.[adapter.id] || {}),
            enabled: nextEnabled,
          },
        },
      });
      if (data?.settings || data?.adapters) {
        s.applySnapshot({
          ...(data.settings ? { settings: data.settings } : {}),
          ...(data.adapters ? { adapters: data.adapters } : {}),
        });
      } else {
        await s.refreshState();
      }
      s.clearErrors(source);
    } catch (error) {
      s.reportError(source, error, { retry: () => toggleAdapterEnabled(adapter, nextEnabled) });
    }
  };

  const renderCard = (a: AdapterDetailView) => {
    const cfg = s.settings?.adapters?.[a.id] || {};
    const isEnabled = cfg.enabled !== undefined ? Boolean(cfg.enabled) : a.enabled !== false;
    const status = !a.found ? 'missing' : !isEnabled ? 'disabled' : 'ready';
    const isSelected = selected?.id === a.id;
    const caps = extractCaps(a, null);
    const capTags: string[] = [];
    if (caps.models) capTags.push(tr('settings.modelCount', { count: caps.models.options.length }));
    if (caps.efforts) capTags.push(tr('chat.effortConfigFallback'));
    if (caps.modes) capTags.push(tr('settings.modeCountShort', { count: caps.modes.options.length }));

    return h(
      'div',
      {
        key: a.id,
        className: 'am-agent-card',
        'data-selected': String(isSelected),
        'data-disabled': String(!a.found || !isEnabled),
        onClick: () => setExpandedId((prev) => (prev === a.id ? '' : a.id)),
      },
      h(
        'div',
        { className: 'am-agent-card-top' },
        h(
          'div',
          { className: 'am-agent-card-id' },
          h(
            'span',
            { className: 'am-agent-avatar' },
            h(AgentFace, { adapterId: a.id, size: 28 }),
          ),
          h(
            'div',
            { className: 'am-row-text' },
            h('div', { className: 'am-agent-card-title' }, displayAdapterName(a.id, a.title)),
            h(
              'div',
              { className: 'am-agent-card-sub' },
              h(StatusPill, {
                status,
                ...(status === 'missing' && a.tier === 'official-acp-adapter'
                  ? { label: tr('settings.noAcpAdapter') }
                  : {}),
              }),
            ),
          ),
        ),
        ToggleSwitch({
          checked: isEnabled,
          label: displayAdapterName(a.id, a.title),
          title: isEnabled ? tr('settings.enabledClickToDisable') : tr('settings.disabledClickToEnable'),
          onChange: (next) => void toggleAdapterEnabled(a, next),
        }),
      ),
      h(
        'div',
        { className: 'am-agent-summary', title: summarizeAdapterDefaults(a, s.settings) },
        a.found
          ? summarizeAdapterDefaults(a, s.settings)
          : a.notes || tr('settings.cliNotDetectedYet'),
      ),
      capTags.length > 0
        ? h(
            'div',
            { className: 'am-agent-caps' },
            ...capTags.map((tag) => tagLabel(tag, tag)),
          )
        : null,
      h(AdapterQuotaSummary, { adapter: a }),
      h(
        'div',
        { className: 'am-agent-card-foot' },
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            'data-on': String(isSelected),
            onClick: (e) => {
              e.stopPropagation();
              setExpandedId((prev) => (prev === a.id ? '' : a.id));
            },
          },
          isSelected ? tr('settings.collapseConfig') : tr('chat.configure'),
        ),
        a.found && isEnabled && a.quotaSupport !== 'unsupported'
          ? h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                disabled: isQuotaRefreshing(a.id) || isAnyQuotaRefreshing(),
                onClick: (e) => {
                  e.stopPropagation();
                  void refreshAdapterQuota(a.id);
                },
              },
              isQuotaRefreshing(a.id) ? tr('quota.refreshing') : tr('quota.refreshQuota'),
            )
          : null,
      ),
    );
  };

  const canRefreshAny = adapters.some((adapter) => {
    const cfg = s.settings?.adapters?.[adapter.id];
    const isEnabled = cfg?.enabled !== undefined ? Boolean(cfg.enabled) : adapter.enabled !== false;
    return adapter.found && isEnabled && adapter.quotaSupport !== 'unsupported';
  });
  const refreshingAll = isAnyQuotaRefreshing();

  return h(
    'div',
    { className: 'am-roster' },
    canRefreshAny
      ? h(
          'div',
          { className: 'am-agent-toolbar' },
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny',
              disabled: refreshingAll,
              onClick: () => void refreshAllAdapterQuotas(),
            },
            refreshingAll ? tr('settings.refreshingQuotas') : tr('settings.refreshAllQuotas'),
          ),
        )
      : null,
    installedAdapters.length === 0 ? h(AgentDiscoveryGuide, { adapters }) : null,
    h('div', { className: 'am-agent-grid' }, ...visiblePrimary.map(renderCard)),
    selected
      ? h(AgentProfileCard, {
          key: selected.id,
          adapter: selected,
          onClose: () => setExpandedId(''),
        })
      : null,
    installedAdapters.length > 0 && missingAdapters.length > 0
      ? h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
          h(
            'button',
            {
              type: 'button',
              className: 'am-agent-more-btn',
              'aria-expanded': String(showMissing),
              onClick: () => setShowMissing((v) => !v),
            },
            showMissing
              ? tr('settings.collapseMissing', { count: missingAdapters.length })
              : tr('settings.showMissing', { count: missingAdapters.length }),
          ),
          showMissing ? h(MissingAgentsHint) : null,
          showMissing
            ? h('div', { className: 'am-agent-grid' }, ...missingAdapters.map(renderCard))
            : null,
        )
      : null,
  );
}


export function ActiveSessionsSection() {
  const s = store;
  useMeshStore((st) => ({
    sessions: st.sessions,
    startup: st.startup,
    bindings: st.bindings,
    adapters: st.adapters,
  }));
  const [diffText, setDiffText] = React.useState('');
  const activeSessions = s.sessions.filter((v) => v.session?.status !== 'closed');
  const listSnap = getSessionsService()?.list?.getSnapshot?.();
  const archivedIds = getArchivedDshSessionIds();

  if (activeSessions.length === 0) {
    if (s.startup?.active || s.startup?.waiting?.length) return null;
    return h('div', { className: 'am-empty-card' }, tr('settings.noRunningSessions'));
  }

  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    h(
      'div',
      { className: 'am-list' },
      ...activeSessions.map((v) => {
        const linkedDshId = s.findDshSessionByAcpSession(v.session.id);
        const canOpen = Boolean(
          linkedDshId && isDshSessionOpenable(linkedDshId, listSnap, archivedIds),
        );
        return h(
          'div',
          { key: v.session.id, className: 'am-row' },
          h(
            'div',
            { className: 'am-row-main' },
            h(AgentLogo, { adapterId: v.session.adapterId, scene: sessionScene(s, v.session.id), size: 20 }),
            h(
              'div',
              { className: 'am-row-text' },
              h(
                'div',
                { className: 'am-row-title' },
                displayAdapterName(v.session.adapterId),
                sessionPill(v),
              ),
              h(
                'div',
                { className: 'am-row-hint' },
                v.worktree ? tr('swarm.worktreeChip', { branch: v.worktree.branch }) : v.session.cwd,
              ),
            ),
          ),
          h(
            'div',
            { className: 'am-row-actions' },
            canOpen
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny',
                    onClick: () =>
                      openDshSession(linkedDshId, {
                        adapterId: v.session.adapterId,
                        acpSessionId: v.session.id,
                      }),
                  },
                  tr('swarm.open'),
                )
              : null,
            h(WorktreeActions, {
              sessionId: v.session.id,
              worktree: Boolean(v.worktree),
              onDiff: setDiffText,
              onMerge: (result, dryRun) => {
                setDiffText(describeMerge(result, dryRun));
                void s.refreshState();
              },
              onClosed: () => {
                s.clearBoundSession(v.session.id);
                s.patchSession(v.session.id, { status: 'closed' });
                if (linkedDshId && s.bindings[linkedDshId]?.acpSessionId === v.session.id) {
                  void clearBindingAcpSession(linkedDshId, s.bindings[linkedDshId]);
                }
                void s.refreshState();
              },
            }),
          ),
        );
      }),
    ),
    diffText ? h('pre', { className: 'am-diff-box' }, diffText) : null,
  );
}


/** One glyph per link state, so a whole CLI's skill inventory fits on a line. */
const SKILL_STATE_GLYPHS: Record<string, string> = {
  linked: '✓',
  native: '○',
  redundant: '⇄',
  conflict: '✗',
  dangling: '－',
  missing: '＋',
};

function skillStateGlyph(state: string | undefined): string {
  if (!state) return '·';
  return SKILL_STATE_GLYPHS[state] ?? '·';
}

const SKILL_ENTRY_RANK: Record<string, number> = {
  conflict: 0,
  missing: 1,
  dangling: 2,
  redundant: 3,
  linked: 4,
  native: 5,
};

function targetHealthTone(t: AmSkillSyncTargetReport): 'ok' | 'warn' | 'err' {
  if (t.counts.conflict > 0) return 'err';
  if (
    t.counts.missing > 0 ||
    Number(t.counts.dangling ?? 0) > 0 ||
    Number(t.counts.redundant ?? 0) > 0
  ) {
    return 'warn';
  }
  return 'ok';
}

function targetShortSummary(t: AmSkillSyncTargetReport): string {
  const parts: string[] = [];
  if (t.target.native) {
    parts.push(tr('settings.syncNative', { count: Number(t.counts.native ?? 0) }));
    if (Number(t.counts.redundant ?? 0) > 0) parts.push(tr('settings.syncRedundant', { count: Number(t.counts.redundant ?? 0) }));
    if (t.counts.conflict > 0) parts.push(tr('settings.syncConflict', { count: t.counts.conflict }));
  } else {
    parts.push(tr('settings.syncLinked', { count: t.counts.linked }));
    if (t.counts.missing > 0) parts.push(tr('settings.syncMissing', { count: t.counts.missing }));
    if (t.counts.conflict > 0) parts.push(tr('settings.syncConflict', { count: t.counts.conflict }));
    if (Number(t.counts.dangling ?? 0) > 0) parts.push(tr('settings.syncDangling', { count: Number(t.counts.dangling ?? 0) }));
  }
  return `${t.target.label} · ${parts.join(' / ')}`;
}

function isAbnormalSkillState(state: string | undefined): boolean {
  return state === 'conflict' || state === 'missing' || state === 'dangling';
}

export function SkillSyncSection() {
  const s = store;
  useMeshStore((st) => ({
    skillsReport: st.skillsReport,
    adapters: st.adapters,
    settings: st.settings,
  }));
  const [scope, setScope] = React.useState<'global' | 'project'>('global');
  const [projectDir, setProjectDir] = React.useState('');
  const [prune, setPrune] = React.useState(false);
  const [statusMsg, setStatusMsg] = React.useState('');
  const [detailsOpen, setDetailsOpen] = React.useState(false);

  const scan = () => void s.refreshSkills(scope, projectDir.trim());

  React.useEffect(() => {
    if (!s.skillsReport) void s.refreshSkills('global');
  }, []);

  const runSync = async (dryRun: boolean) => {
    setStatusMsg(dryRun ? tr('settings.previewing') : tr('settings.syncing'));
    try {
      const data = await runSkillSync({
        scope,
        projectDir: projectDir.trim() || undefined,
        dryRun,
        prune,
      });
      s.skillsReport = data.inspectionAfter;
      const count = (data.actions || []).filter(
        (a) => a.action === 'linked' || a.action === 'would_link',
      ).length;
      setStatusMsg(dryRun ? tr('settings.previewDone', { count }) : tr('settings.syncDone', { count }));
      s.notify();
    } catch (error) {
      setStatusMsg(describeError(error, tr('settings.syncFailed')));
    }
  };

  const report = s.skillsReport;
  const abnormalAlerts: Array<{ targetLabel: string; name: string; state: string; reason: string }> = [];
  for (const t of report?.targets || []) {
    for (const entry of t.entries || []) {
      if (isAbnormalSkillState(entry.state)) {
        abnormalAlerts.push({
          targetLabel: t.target.label,
          name: entry.name || tr('settings.unknown'),
          state: entry.state || '',
          reason: entry.reason || '',
        });
      }
    }
  }

  return h(
    'div',
    { className: 'am-skill-sync-card', 'data-role': 'skill-sync-section' },
    h(
      'div',
      { className: 'am-head-row' },
      h(
        'div',
        null,
        h('div', { className: 'am-row-title' }, tr('settings.skillVisibility')),
        h(
          'div',
          { className: 'am-row-hint' },
          report
            ? tr('settings.skillSourceSummary', { dir: report.sourceDir, count: report.skills.length })
            : tr('settings.skillSourceHint'),
        ),
      ),
      h(
        'div',
        { className: 'am-row-actions' },
        h(
          'select',
          {
            className: 'am-select',
            value: scope,
            title: tr('settings.syncScope'),
            onChange: (event) => setScope(event.target.value as 'global' | 'project'),
          },
          h('option', { value: 'global' }, tr('skills.scopeGlobal')),
          h('option', { value: 'project' }, tr('skills.scopeProject')),
        ),
        scope === 'project'
          ? h('input', {
              className: 'am-input',
              style: { width: '180px' },
              value: projectDir,
              placeholder: tr('settings.projectDirPlaceholder'),
              onChange: (event) => setProjectDir(event.target.value),
            })
          : null,
        CheckField({ checked: prune, onChange: setPrune, label: tr('settings.cleanDangling') }),
        h('button', { type: 'button', className: 'am-btn', onClick: scan }, tr('settings.scan')),
        h('button', { type: 'button', className: 'am-btn', onClick: () => void runSync(true) }, tr('settings.preview')),
        h(
          'button',
          { type: 'button', className: 'am-btn primary', onClick: () => void runSync(false) },
          tr('settings.syncLinks'),
        ),
      ),
    ),
    statusMsg ? h('div', { className: 'am-notice' }, statusMsg) : null,
    report && (report.issues || []).length > 0
      ? h(
          'div',
          { className: 'am-notice', style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
          h('strong', null, tr('settings.frontmatterDiagnostics')),
          ...(report.issues || []).map((issue, index) =>
            h('div', { key: `${issue.name}-${index}` }, tr('settings.frontmatterIssue', { name: issue.name, detail: issue.detail || issue.code || '' })),
          ),
        )
      : null,
    report
      ? h(
          'div',
          { className: 'am-skill-sync-strip' },
          ...(report.targets || []).map((t) =>
            h(
              'span',
              {
                key: t.target.id,
                className: 'am-skill-sync-pill',
                'data-tone': targetHealthTone(t),
                title: t.target.targetDir,
              },
              targetShortSummary(t),
            ),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny',
              style: { marginLeft: 'auto' },
              'data-role': 'skill-sync-details-toggle',
              'aria-expanded': String(detailsOpen),
              onClick: () => setDetailsOpen((v) => !v),
            },
            detailsOpen
              ? tr('settings.collapseDetails')
              : abnormalAlerts.length > 0
                ? tr('settings.expandDetailsCount', { count: abnormalAlerts.length })
                : tr('settings.expandDetails'),
          ),
        )
      : null,
    report && !detailsOpen && abnormalAlerts.length > 0
      ? h(
          'div',
          { className: 'am-skill-sync-alerts', 'data-role': 'skill-sync-alerts' },
          ...abnormalAlerts.map((alert, index) =>
            h(
              'div',
              { key: `${alert.targetLabel}-${alert.name}-${index}` },
              `${skillStateGlyph(alert.state)} ${alert.targetLabel} / ${alert.name}${alert.reason ? tr('settings.alertReason', { reason: alert.reason }) : ''}`,
            ),
          ),
        )
      : null,
    report && detailsOpen
      ? h(
          'div',
          { className: 'am-list', 'data-role': 'skill-sync-details' },
          ...(report.targets || []).map((t) => {
            const sortedEntries = (t.entries || []).slice().sort((a, b) => {
              const rankDiff =
                (SKILL_ENTRY_RANK[a.state || ''] ?? 9) - (SKILL_ENTRY_RANK[b.state || ''] ?? 9);
              if (rankDiff !== 0) return rankDiff;
              return String(a.name || '').localeCompare(String(b.name || ''));
            });
            return h(
              'div',
              { key: t.target.id, className: 'am-row' },
              h(
                'div',
                { className: 'am-row-text' },
                h('div', { className: 'am-row-title' }, t.target.label),
                h('div', { className: 'am-row-hint' }, t.target.targetDir),
                sortedEntries.length > 0
                  ? h(
                      'div',
                      {
                        className: 'am-row-hint',
                        style: { display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '4px', whiteSpace: 'normal' },
                      },
                      ...sortedEntries.map((entry) =>
                        h(
                          'span',
                          {
                            key: `${t.target.id}-${entry.name}`,
                            className: 'am-skill-sync-entry',
                            'data-state': entry.state || '',
                            title: entry.reason || entry.state || '',
                          },
                          `${skillStateGlyph(entry.state)} ${entry.name}`,
                        ),
                      ),
                    )
                  : null,
              ),
              h(
                'span',
                { className: 'am-notice', style: { whiteSpace: 'nowrap', flex: 'none' } },
                t.target.native
                  ? tr('settings.nativeSummary', { native: Number(t.counts.native ?? 0), redundant: Number(t.counts.redundant ?? 0), conflict: t.counts.conflict })
                  : tr('settings.linkSummary', { linked: t.counts.linked, missing: t.counts.missing, conflict: t.counts.conflict }),
              ),
            );
          }),
        )
      : null,
  );
}


export function GlobalDefaultsSection() {
  const s = store;
  useMeshStore((st) => st.settings);
  const [draft, setDraft] = React.useState<AgentMeshSettings | null>(null);
  const [saveMsg, setSaveMsg] = React.useState('');
  const [limitText, setLimitText] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (s.settings && !draft) setDraft(structuredClone(s.settings));
  }, [s.settings]);

  const settings = draft || s.settings;
  if (!settings) return null;

  const save = async () => {
    setSaveMsg(tr('swarm.saving'));
    try {
      const data = await saveSettings(settings);
      setDraft(structuredClone(data.settings));
      setSaveMsg(tr('settings.saved'));
      if (data?.settings || data?.adapters) {
        s.applySnapshot({
          ...(data.settings ? { settings: data.settings } : {}),
          ...(data.adapters ? { adapters: data.adapters } : {}),
        });
      } else {
        await s.refreshState();
      }
      setTimeout(() => setSaveMsg(''), 2000);
    } catch (error) {
      setSaveMsg(describeError(error, tr('settings.saveFailed')));
    }
  };

  return h(
    'div',
    null,
    h('p', { className: 'am-group-title' }, tr('settings.tabDefaults')),
    h(
      'div',
      { className: 'am-list' },
      h(
        'div',
        { className: 'am-row' },
        h(
          'div',
          { className: 'am-row-text' },
          h('div', { className: 'am-row-title' }, tr('settings.approvalPolicy')),
          h('div', { className: 'am-row-hint' }, tr('settings.approvalPolicyDesc')),
        ),
        h(
          'select',
          {
            className: 'am-select',
            value: settings.defaultPermissionPolicy,
            onChange: (e) =>
              setDraft({
                ...settings,
                defaultPermissionPolicy: e.target.value as AcpPermissionPolicy,
              }),
          },
          ...PERMISSION_POLICY_OPTIONS.map((p) =>
            h('option', { key: p.id, value: p.id }, p.label),
          ),
        ),
      ),
      h(
        'div',
        { className: 'am-row' },
        h(
          'div',
          { className: 'am-row-text' },
          h('div', { className: 'am-row-title' }, tr('settings.defaultWorkspaceMode')),
          h('div', { className: 'am-row-hint' }, tr('settings.defaultWorkspaceModeDesc')),
        ),
        h(
          'select',
          {
            className: 'am-select',
            value: settings.defaultWorkspaceMode,
            onChange: (e) =>
              setDraft({ ...settings, defaultWorkspaceMode: e.target.value as AmWorkspaceMode }),
          },
          h('option', { value: 'worktree' }, tr('chat.wsIsolatedTitle')),
          h('option', { value: 'inherit' }, tr('chat.wsInheritTitle')),
        ),
      ),
      h('div', { className: 'am-row' },
        h('div', { className: 'am-row-text' },
          h('div', { className: 'am-row-title' }, tr('settings.chatPrewarm')),
          h('div', { className: 'am-row-hint', style: { whiteSpace: 'normal' } },
            tr('settings.chatPrewarmDesc')),
        ),
        h('select', { className: 'am-select', 'aria-label': tr('settings.chatPrewarm'),
          value: settings.interactiveWarmMode ?? 'balanced',
          onChange: (e) => {
            const mode = e.target.value;
            if (mode === 'economy' || mode === 'balanced' || mode === 'responsive') {
              setDraft({ ...settings, interactiveWarmMode: mode });
            }
          },
        }, h('option', { value: 'economy' }, tr('settings.prewarmEconomyOption')),
        h('option', { value: 'balanced' }, tr('settings.prewarmBalancedOption')),
        h('option', { value: 'responsive' }, tr('settings.prewarmResponsiveOption'))),
      ),
      h(
        'div',
        { className: 'am-row' },
        h(
          'div',
          { className: 'am-row-text' },
          h('div', { className: 'am-row-title' }, tr('settings.maxActiveWorkers')),
          h('div', { className: 'am-row-hint', style: { whiteSpace: 'normal' } },
            tr('settings.maxActiveWorkersDesc')),
        ),
        h('input', {
          className: 'am-input',
          style: { width: '88px' },
          type: 'number',
          min: 1,
          step: 1,
          'aria-label': tr('settings.maxActiveWorkers'),
          value: limitText ?? String(settings.maxActiveWorkers),
          onChange: (e) => {
            const raw = e.target.value;
            setLimitText(raw);
            const parsed = Number(raw);
            if (Number.isSafeInteger(parsed) && parsed >= 1) {
              setDraft({ ...settings, maxActiveWorkers: parsed });
            }
          },
          onBlur: () => setLimitText(null),
        }),
      ),
      h(
        'div',
        { className: 'am-row' },
        h(
          'div',
          { className: 'am-row-text' },
          h('div', { className: 'am-row-title' }, tr('skills.defaultWorkDir')),
          h('div', { className: 'am-row-hint' }, tr('settings.defaultWorkDirDesc')),
        ),
        h('input', {
          className: 'am-input',
          placeholder: tr('settings.followProjectPlaceholder'),
          value: settings.defaultCwd,
          onChange: (e) => setDraft({ ...settings, defaultCwd: e.target.value }),
        }),
      ),
    ),
    h('details', { className: 'am-row-hint', 'data-role': 'host-capabilities' },
      h('summary', null, tr('settings.hostComponents')),
      ...Object.entries(hostCapabilities()).map(([name, available]) =>
        h('div', { key: name }, name, ' · ', tr(available ? 'settings.nativeComponent' : 'settings.localComponent'))),
    ),
    h(
      'div',
      { className: 'am-footer-bar', style: { marginTop: '10px' } },
      saveMsg ? h('span', { className: 'am-notice' }, saveMsg) : null,
      h('button', { type: 'button', className: 'am-btn primary', onClick: () => void save() }, tr('settings.saveSettings')),
    ),
  );
}
