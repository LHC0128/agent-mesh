/**
 * settings sections: agent roster, active sessions, defaults and skill sync.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import { useMeshStore } from '../store.js';
import { h, React } from '../runtime.js';
import { AgentFace, AgentLogo, displayAdapterName } from '../marks.js';
import { extractCaps, localizeOption, renderSelectOptions } from '../config.js';
import { EFFORT_LABELS, MODE_LABELS, PERMISSION_POLICY_OPTIONS } from '../theme.js';
import type { AmAdapterOverridePatch, AmWorkspaceMode } from '../ui-types.js';
import { describeError, describeMerge, runSkillSync, saveSettings } from '../api.js';
import { StatusPill } from './common.js';
import { getSessionsService } from '../host.js';
import { clearBindingAcpSession, getArchivedDshSessionIds, isDshSessionOpenable, openDshSession } from '../actions.js';
import { WorktreeActions } from './conversation.js';
import type { AcpPermissionPolicy, AdapterDetailView, AgentMeshSettings } from '../contracts.js';

interface WorkspaceRowLeadingProps {
  sessionId?: string;
}


export function WorkspaceRowLeading(props: WorkspaceRowLeadingProps) {
  const [external, adapterId] = useMeshStore<[boolean, string]>((s) =>
    props.sessionId ? [s.isExternal(props.sessionId), s.targetFor(props.sessionId)] : [false, 'dsh'],
  );
  if (!props.sessionId || !external || adapterId === 'dsh') return null;
  return h(
    'span',
    { className: 'am-row-logo', title: displayAdapterName(adapterId) },
    h(AgentLogo, { adapterId, size: 14 }),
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
    parts.push('默认模型');
  }
  if (cfg.defaultReasoningEffort) {
    parts.push(localizeOption(EFFORT_LABELS, cfg.defaultReasoningEffort, cfg.defaultReasoningEffort));
  }
  if (cfg.permissionPolicy) {
    const perm = PERMISSION_POLICY_OPTIONS.find((p) => p.id === cfg.permissionPolicy);
    parts.push(perm?.label || cfg.permissionPolicy);
  }
  if (cfg.workspaceMode === 'worktree') parts.push('独立工作树');
  else if (cfg.workspaceMode === 'inherit') parts.push('当前目录');
  return parts.join(' · ');
}


interface AgentProfileCardProps {
  adapter: AdapterDetailView;
  onClose?: () => void;
}


export function AgentProfileCard(props: AgentProfileCardProps) {
  const s = useMeshStore();
  const adapter = props.adapter;
  const [localOverride, setLocalOverride] = React.useState<AmAdapterOverridePatch>({});
  const [commandDraft, setCommandDraft] = React.useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  const [saveMsg, setSaveMsg] = React.useState('');
  const caps = extractCaps(adapter, null);
  const isProbing = s.probingIds.has(adapter.id);
  const stored = s.settings?.adapters?.[adapter.id] || {};
  const current = { ...stored, ...localOverride };

  const persistPatch = async (patchObj: AmAdapterOverridePatch) => {
    setLocalOverride((prev) => ({ ...prev, ...patchObj }));
    setSaveMsg('保存中…');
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
      setSaveMsg('已自动保存');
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
      setSaveMsg(describeError(error, '保存失败'));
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

  const capBadges = [];
  if (caps.models) capBadges.push(`${caps.models.options.length} 模型`);
  if (caps.efforts) capBadges.push('支持思考强度');
  if (caps.modes) capBadges.push(`${caps.modes.options.length} 运行模式`);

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
                ? { label: '未安装 ACP 适配器' }
                : {}),
            }),
            ...capBadges.map((tag) => h('span', { key: tag, className: 'am-tag' }, tag)),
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
          isProbing ? '探测中…' : '重新探测',
        ),
        props.onClose
          ? h(
              'button',
              { type: 'button', className: 'am-btn tiny', onClick: props.onClose },
              '收起',
            )
          : null,
      ),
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
          '默认模型',
          caps.models
            ? h(
                'select',
                {
                  className: 'am-select',
                  value: current.defaultModelId || '',
                  onChange: (e) => void persistPatch({ defaultModelId: e.target.value }),
                },
                h('option', { value: '' }, '跟随 CLI 默认'),
                ...renderSelectOptions(caps.models.options),
              )
            : h('input', {
                className: 'am-input',
                value: current.defaultModelId || '',
                disabled: probed && !current.defaultModelId,
                placeholder: probed ? '该 CLI 未提供模型列表' : '探测后可选',
                onChange: (e) => setLocalOverride((prev) => ({ ...prev, defaultModelId: e.target.value })),
                onBlur: (e) => void persistPatch({ defaultModelId: e.target.value }),
              }),
        ),
        h(
          'label',
          {
            className: 'am-field',
            title: '各 CLI 原生声明的运行模式；如需自动放行工具调用请配置下方「权限策略」',
          },
          '运行模式',
          caps.modes
            ? h(
                'select',
                {
                  className: 'am-select',
                  value: current.defaultModeId || '',
                  onChange: (e) => void persistPatch({ defaultModeId: e.target.value }),
                },
                h('option', { value: '' }, '跟随 CLI 默认'),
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
                placeholder: probed ? '该 CLI 未提供模式切换' : '探测后可选',
                onChange: (e) => setLocalOverride((prev) => ({ ...prev, defaultModeId: e.target.value })),
                onBlur: (e) => void persistPatch({ defaultModeId: e.target.value }),
              }),
        ),
      ),
      caps.efforts && caps.efforts.options.length > 0
        ? h(
            'div',
            { className: 'am-field' },
            '默认思考 / 推理强度',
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
                '跟随默认',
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
        '权限策略',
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
            '跟随全局',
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
        '工作区模式',
        h(
          'div',
          { className: 'am-effort-pills' },
          ...([
            { id: '', label: '跟随全局' },
            { id: 'worktree', label: '独立工作树' },
            { id: 'inherit', label: '当前目录' },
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
        advancedOpen ? '▾ 高级设置与启动路径' : '▸ 高级设置与启动路径',
      ),
      advancedOpen
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
            h(
              'div',
              { className: 'am-field' },
              '自动发现的 CLI 启动命令',
              h(
                'div',
                { className: 'am-mono' },
                adapter.found
                  ? `${adapter.command} ${(adapter.args || []).join(' ')}`.trim()
                  : adapter.notes || '未在系统 PATH 或标准安装目录检测到该 CLI',
              ),
            ),
            h(
              'div',
              { className: 'am-field' },
              '可执行文件覆盖路径（留空自动发现）',
              h(
                'div',
                { className: 'am-adv-row' },
                h('input', {
                  className: 'am-input',
                  value: effectiveCommand,
                  placeholder: '留空自动发现',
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
                  '应用路径',
                ),
              ),
            ),
          )
        : null,
    ),
  );
}


export function AgentRoster() {
  const s = useMeshStore();
  const adapters = s.adapters;
  const [expandedId, setExpandedId] = React.useState<string | null>(
    () => adapters[0]?.id || null,
  );
  const [showMissing, setShowMissing] = React.useState(false);
  const selected =
    expandedId === ''
      ? null
      : adapters.find((a) => a.id === expandedId) || (expandedId === null ? adapters[0] : null);

  if (adapters.length === 0) {
    return h('div', { className: 'am-empty-card' }, '尚未发现任何本机 Agent CLI。');
  }

  const installedAdapters = adapters.filter((a) => a.found);
  const missingAdapters = adapters.filter((a) => !a.found);
  const visiblePrimary = installedAdapters.length > 0 ? installedAdapters : adapters;

  const toggleAdapterEnabled = async (adapter: AdapterDetailView, nextEnabled: boolean) => {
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
    } catch (error) {
      s.reportError(error, '切换智能体启用状态失败');
    }
  };

  const renderCard = (a: AdapterDetailView) => {
    const cfg = s.settings?.adapters?.[a.id] || {};
    const isEnabled = cfg.enabled !== undefined ? Boolean(cfg.enabled) : a.enabled !== false;
    const status = !a.found ? 'missing' : !isEnabled ? 'disabled' : 'ready';
    const isSelected = selected?.id === a.id;
    const caps = extractCaps(a, null);
    const capTags: string[] = [];
    if (caps.models) capTags.push(`${caps.models.options.length} 模型`);
    if (caps.efforts) capTags.push('思考强度');
    if (caps.modes) capTags.push(`${caps.modes.options.length} 模式`);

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
                  ? { label: '未安装 ACP 适配器' }
                  : {}),
              }),
            ),
          ),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'am-switch-toggle',
            'data-on': String(isEnabled),
            title: isEnabled ? '已启用（点击停用）' : '已停用（点击启用）',
            onClick: (e) => {
              e.stopPropagation();
              void toggleAdapterEnabled(a, !isEnabled);
            },
          },
          h('span', { className: 'am-switch-knob' }),
        ),
      ),
      h(
        'div',
        { className: 'am-agent-summary', title: summarizeAdapterDefaults(a, s.settings) },
        a.found
          ? summarizeAdapterDefaults(a, s.settings)
          : a.notes || '尚未在本机检测到该 CLI',
      ),
      capTags.length > 0
        ? h(
            'div',
            { className: 'am-agent-caps' },
            ...capTags.map((tag) => h('span', { key: tag, className: 'am-tag' }, tag)),
          )
        : null,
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
          isSelected ? '收起配置' : '配置',
        ),
      ),
    );
  };

  return h(
    'div',
    { className: 'am-roster' },
    h(
      'div',
      { className: 'am-agent-toolbar' },
      h(
        'span',
        { className: 'am-notice' },
        `本机已就绪 ${installedAdapters.length} 个智能体 · 点击卡片调整默认模型与权限（自动保存）`,
      ),
    ),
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
              ? `▾ 收起未安装的扩展 CLI（${missingAdapters.length}）`
              : `▸ 更多可扩展 CLI（${missingAdapters.length} 个未安装）`,
          ),
          showMissing
            ? h('div', { className: 'am-agent-grid' }, ...missingAdapters.map(renderCard))
            : null,
        )
      : null,
  );
}


export function ActiveSessionsSection() {
  const s = useMeshStore();
  const [diffText, setDiffText] = React.useState('');
  const activeSessions = s.sessions.filter((v) => v.session?.status !== 'closed');
  const listSnap = getSessionsService()?.list?.getSnapshot?.();
  const archivedIds = getArchivedDshSessionIds();

  if (activeSessions.length === 0) {
    return h('div', { className: 'am-empty-card' }, '当前没有运行中的外部 Agent 会话。');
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
            h(AgentLogo, { adapterId: v.session.adapterId, size: 18 }),
            h(
              'div',
              { className: 'am-row-text' },
              h(
                'div',
                { className: 'am-row-title' },
                displayAdapterName(v.session.adapterId),
                h(StatusPill, { status: v.session.status }),
              ),
              h(
                'div',
                { className: 'am-row-hint' },
                v.worktree ? `工作树 ${v.worktree.branch}` : v.session.cwd,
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
                  '打开',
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

export function SkillSyncSection() {
  const s = useMeshStore();
  const [scope, setScope] = React.useState<'global' | 'project'>('global');
  const [projectDir, setProjectDir] = React.useState('');
  const [prune, setPrune] = React.useState(false);
  const [statusMsg, setStatusMsg] = React.useState('');

  const scan = () => void s.refreshSkills(scope, projectDir.trim());

  React.useEffect(() => {
    if (!s.skillsReport) void s.refreshSkills('global');
  }, []);

  const runSync = async (dryRun: boolean) => {
    setStatusMsg(dryRun ? '预演中…' : '同步中…');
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
      setStatusMsg(dryRun ? `预演完成：待同步 ${count} 项` : `同步完成：新建 ${count} 项链接`);
      s.notify();
    } catch (error) {
      setStatusMsg(describeError(error, '同步失败'));
    }
  };

  const report = s.skillsReport;
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    h(
      'div',
      { className: 'am-head-row' },
      h(
        'div',
        null,
        h('div', { className: 'am-row-title' }, 'Skill 可见性'),
        h(
          'div',
          { className: 'am-row-hint' },
          report
            ? `源目录：${report.sourceDir} · ${report.skills.length} 个 Skill · 每家只走「原生读取」或「软链」其中一条，避免重复注入`
            : '每家 CLI 要么自己读 ~/.agents/skills，要么靠软链；扫描后逐家标注',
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
            title: '同步范围',
            onChange: (event) => setScope(event.target.value as 'global' | 'project'),
          },
          h('option', { value: 'global' }, '全局'),
          h('option', { value: 'project' }, '项目'),
        ),
        scope === 'project'
          ? h('input', {
              className: 'am-input',
              style: { width: '180px' },
              value: projectDir,
              placeholder: '项目目录',
              onChange: (event) => setProjectDir(event.target.value),
            })
          : null,
        h(
          'label',
          { className: 'am-check' },
          h('input', {
            type: 'checkbox',
            checked: prune,
            onChange: (event) => setPrune(event.target.checked),
          }),
          '清理悬空链接',
        ),
        h('button', { type: 'button', className: 'am-btn', onClick: scan }, '扫描'),
        h('button', { type: 'button', className: 'am-btn', onClick: () => void runSync(true) }, '预演'),
        h(
          'button',
          { type: 'button', className: 'am-btn primary', onClick: () => void runSync(false) },
          '同步软链',
        ),
      ),
    ),
    statusMsg ? h('div', { className: 'am-notice' }, statusMsg) : null,
    report && (report.issues || []).length > 0
      ? h(
          'div',
          { className: 'am-notice', style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
          h('strong', null, 'frontmatter 兼容性诊断（会让某些 CLI 直接看不见）'),
          ...(report.issues || []).map((issue, index) =>
            h('div', { key: `${issue.name}-${index}` }, `! ${issue.name}：${issue.detail || issue.code || ''}`),
          ),
        )
      : null,
    report
      ? h(
          'div',
          { className: 'am-list' },
          ...(report.targets || []).map((t) =>
            h(
              'div',
              { key: t.target.id, className: 'am-row' },
              h(
                'div',
                { className: 'am-row-text' },
                h('div', { className: 'am-row-title' }, t.target.label),
                h('div', { className: 'am-row-hint' }, t.target.targetDir),
                (t.entries || []).length > 0
                  ? h(
                      'div',
                      {
                        className: 'am-row-hint',
                        style: { display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '4px' },
                      },
                      ...(t.entries || []).map((entry) =>
                        h(
                          'span',
                          {
                            key: `${t.target.id}-${entry.name}`,
                            title: entry.reason || entry.state || '',
                            style: { whiteSpace: 'nowrap' },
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
                  ? `原生可见 ${Number(t.counts.native ?? 0)} · 重复 ${Number(t.counts.redundant ?? 0)} · 冲突 ${t.counts.conflict}`
                  : `已链 ${t.counts.linked} · 缺失 ${t.counts.missing} · 冲突 ${t.counts.conflict}`,
              ),
            ),
          ),
        )
      : null,
  );
}


export function GlobalDefaultsSection() {
  const s = useMeshStore();
  const [draft, setDraft] = React.useState<AgentMeshSettings | null>(null);
  const [saveMsg, setSaveMsg] = React.useState('');

  React.useEffect(() => {
    if (s.settings && !draft) setDraft(structuredClone(s.settings));
  }, [s.settings]);

  const settings = draft || s.settings;
  if (!settings) return null;

  const save = async () => {
    setSaveMsg('保存中…');
    try {
      const data = await saveSettings(settings);
      setDraft(structuredClone(data.settings));
      setSaveMsg('已保存');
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
      setSaveMsg(describeError(error, '保存失败'));
    }
  };

  return h(
    'div',
    null,
    h('p', { className: 'am-group-title' }, '全局默认'),
    h(
      'div',
      { className: 'am-list' },
      h(
        'div',
        { className: 'am-row' },
        h(
          'div',
          { className: 'am-row-text' },
          h('div', { className: 'am-row-title' }, '工具执行审批策略'),
          h('div', { className: 'am-row-hint' }, '外部 Agent 请求改文件或执行命令时的默认权限处理方式'),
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
          h('div', { className: 'am-row-title' }, '默认工作区模式'),
          h('div', { className: 'am-row-hint' }, '单任务可直接在当前目录执行，并行开发推荐独立工作树'),
        ),
        h(
          'select',
          {
            className: 'am-select',
            value: settings.defaultWorkspaceMode,
            onChange: (e) =>
              setDraft({ ...settings, defaultWorkspaceMode: e.target.value as AmWorkspaceMode }),
          },
          h('option', { value: 'worktree' }, '独立工作树'),
          h('option', { value: 'inherit' }, '当前目录'),
        ),
      ),
      h(
        'div',
        { className: 'am-row' },
        h(
          'div',
          { className: 'am-row-text' },
          h('div', { className: 'am-row-title' }, '默认工作目录'),
          h('div', { className: 'am-row-hint' }, '留空则自动跟随当前会话所在项目目录'),
        ),
        h('input', {
          className: 'am-input',
          placeholder: '自动跟随当前项目',
          value: settings.defaultCwd,
          onChange: (e) => setDraft({ ...settings, defaultCwd: e.target.value }),
        }),
      ),
    ),
    h(
      'div',
      { className: 'am-footer-bar', style: { marginTop: '10px' } },
      saveMsg ? h('span', { className: 'am-notice' }, saveMsg) : null,
      h('button', { type: 'button', className: 'am-btn primary', onClick: () => void save() }, '保存更改'),
    ),
  );
}
