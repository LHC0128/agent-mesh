/**
 * In-place editor for one pending proposal (#4). A dashed ghost card expands in place into a
 * form for every mutable member field; saving PATCHes the proposal, and the trash action deletes
 * only this card through its own DELETE route. Both handlers fail through the workbench's one
 * error row, so a rejected edit never mutates the visible draft.
 */
import { h, React } from '../runtime.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { StatusPill } from './common.js';
import { EFFORT_LABELS } from '../theme.js';
import { extractCaps, localizeOption, renderSelectOptions } from '../config.js';
import type {
  AdapterDetailView,
  SwarmMemberRecord,
  SwarmPermission,
  SwarmProposalUpdateInput,
  SwarmWorkspaceMode,
} from '../contracts.js';
import type { AmCapOption } from '../ui-models.js';

export interface SwarmProposalCardProps {
  member: SwarmMemberRecord;
  /** Adapters the swarm allows; the current proposal adapter is always shown as a fallback. */
  adapters: AdapterDetailView[];
  pending: string;
  onSave: (memberName: string, patch: SwarmProposalUpdateInput) => void;
  onDelete: (memberName: string) => void;
  onApprove: (memberName: string, mode: 'start' | 'waiting') => void;
}

interface ProposalDraft {
  adapterId: string;
  model: string;
  reasoningEffort: string;
  permission: SwarmPermission;
  workspaceMode: SwarmWorkspaceMode;
  brief: string;
}

function draftOf(member: SwarmMemberRecord): ProposalDraft {
  return {
    adapterId: member.adapterId,
    model: member.model || '',
    reasoningEffort: member.reasoningEffort || '',
    permission: member.permission,
    workspaceMode: member.workspaceMode,
    brief: member.brief || member.scopeSummary || '',
  };
}

/** Keeps a stored custom value selectable even when the adapter does not advertise it. */
function withCurrent(options: AmCapOption[], current: string): AmCapOption[] {
  if (!current || options.some((option) => option.id === current)) return options;
  return [{ id: current, label: current }, ...options];
}

function adapterOptions(adapters: AdapterDetailView[], current: string): AdapterDetailView[] {
  if (!current || adapters.some((adapter) => adapter.id === current)) return adapters;
  return [
    {
      id: current,
      title: current,
      tier: 'native-acp',
      protocol: 'acp',
      primary: false,
      found: true,
      enabled: true,
      command: '',
      args: [],
      quotaSupport: 'unsupported',
    },
    ...adapters,
  ];
}

export function SwarmProposalCard(props: SwarmProposalCardProps) {
  const { member, adapters, pending } = props;
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState<ProposalDraft>(() => draftOf(member));
  const adapter = adapters.find((entry) => entry.id === draft.adapterId) || null;
  const caps = extractCaps(adapter, null);
  const modelOptions = withCurrent(caps.models?.options || [], draft.model);
  const effortOptions = withCurrent(caps.efforts?.options || [], draft.reasoningEffort);
  const update = (patch: Partial<ProposalDraft>) => setDraft((prev) => ({ ...prev, ...patch }));

  const openEditor = () => {
    // Refresh the draft from the authoritative record whenever the drawer opens, so an external
    // SSE update cannot leave a stale form behind.
    if (!editing) setDraft(draftOf(member));
    setEditing((value) => !value);
  };

  const save = () => {
    if (!draft.brief.trim()) return;
    const patch: SwarmProposalUpdateInput = {
      adapterId: draft.adapterId,
      model: draft.model.trim() || null,
      reasoningEffort: draft.reasoningEffort.trim() || null,
      permission: draft.permission,
      workspaceMode: draft.workspaceMode,
      brief: draft.brief.trim(),
    };
    props.onSave(member.name, patch);
  };

  const disabled = Boolean(pending);
  return h(
    'div',
    {
      key: member.name,
      className: 'am-proposal-card',
      'data-proposed': 'true',
      'data-editing': String(editing),
      'data-role': 'proposal-card',
    },
    h(
      'div',
      {
        className: 'am-proposal-card-head',
        role: 'button',
        tabIndex: 0,
        'data-role': 'proposal-edit-toggle',
        title: editing ? '收起内联编辑' : '点击灰卡展开内联编辑',
        onClick: openEditor,
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openEditor();
          }
        },
      },
      h(
        'div',
        { className: 'am-row-title', style: { flexWrap: 'wrap' } },
        h(AgentFace, { adapterId: member.adapterId, size: 16 }),
        `@${member.name}`,
        h(StatusPill, { status: 'proposed' }),
        h(
          'span',
          { className: 'am-dim' },
          [
            displayAdapterName(member.adapterId),
            member.model,
            member.reasoningEffort ? `推理:${localizeOption(EFFORT_LABELS, member.reasoningEffort, member.reasoningEffort)}` : null,
            member.permission === 'read_only' ? '只读' : null,
            member.workspaceMode === 'worktree' ? '独立工作树' : null,
          ]
            .filter(Boolean)
            .join(' · '),
        ),
      ),
      h(
        'div',
        { className: 'am-proposal-brief' },
        member.brief || member.scopeSummary || '（无任务说明）',
      ),
      h(
        'div',
        { className: 'am-dim', 'data-role': 'proposal-edit-hint' },
        editing ? '▲ 收起内联编辑' : '▾ 点击展开内联编辑（适配器 / 模型 / 思考档位 / 权限 / 工作区 / 任务简报）',
      ),
    ),
    h(
      'div',
      { className: 'am-ctrl-group' },
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny primary',
          'data-action': 'approve-proposal',
          disabled,
          onClick: () => props.onApprove(member.name, 'start'),
        },
        '批准启动',
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          'data-action': 'park-proposal',
          disabled,
          onClick: () => props.onApprove(member.name, 'waiting'),
        },
        '停驻',
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          'data-action': 'edit-proposal',
          disabled,
          onClick: openEditor,
        },
        editing ? '收起' : '就地编辑',
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny danger',
          'data-action': 'delete-proposal',
          disabled,
          title: '只删除这一张待审灰卡，不影响同批其他提案',
          onClick: () => props.onDelete(member.name),
        },
        '删除',
      ),
    ),
    editing
      ? h(
          'div',
          { className: 'am-proposal-editor', 'data-role': 'proposal-editor' },
          h(
            'div',
            { className: 'am-slot-grid' },
            h(
              'label',
              { className: 'am-field' },
              '适配器',
              h(
                'select',
                {
                  className: 'am-select',
                  'data-field': 'adapterId',
                  value: draft.adapterId,
                  onChange: (event) => update({ adapterId: event.target.value }),
                },
                ...adapterOptions(adapters, draft.adapterId).map((entry) =>
                  h('option', { key: entry.id, value: entry.id }, displayAdapterName(entry.id, entry.title)),
                ),
              ),
            ),
            h(
              'label',
              { className: 'am-field' },
              '模型',
              modelOptions.length > 0
                ? h(
                    'select',
                    {
                      className: 'am-select',
                      'data-field': 'model',
                      value: draft.model,
                      onChange: (event) => update({ model: event.target.value }),
                    },
                    h('option', { value: '' }, '跟随默认模型'),
                    ...renderSelectOptions(modelOptions),
                  )
                : h('input', {
                    className: 'am-input',
                    'data-field': 'model',
                    value: draft.model,
                    placeholder: '留空跟随默认模型',
                    onChange: (event) => update({ model: event.target.value }),
                  }),
            ),
            h(
              'label',
              { className: 'am-field' },
              '思考档位',
              effortOptions.length > 0
                ? h(
                    'select',
                    {
                      className: 'am-select',
                      'data-field': 'reasoningEffort',
                      value: draft.reasoningEffort,
                      onChange: (event) => update({ reasoningEffort: event.target.value }),
                    },
                    h('option', { value: '' }, '跟随默认'),
                    ...effortOptions.map((option) =>
                      h(
                        'option',
                        { key: option.id, value: option.id },
                        localizeOption(EFFORT_LABELS, option.id, option.label),
                      ),
                    ),
                  )
                : h('input', {
                    className: 'am-input',
                    'data-field': 'reasoningEffort',
                    value: draft.reasoningEffort,
                    placeholder: '如 high（留空跟随默认）',
                    onChange: (event) => update({ reasoningEffort: event.target.value }),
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
                  'data-field': 'permission',
                  value: draft.permission,
                  onChange: (event) => update({ permission: event.target.value as SwarmPermission }),
                },
                h('option', { value: 'workspace_full' }, '完全访问权限'),
                h('option', { value: 'read_only' }, '仅只读'),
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
                  'data-field': 'workspaceMode',
                  value: draft.workspaceMode,
                  onChange: (event) => update({ workspaceMode: event.target.value as SwarmWorkspaceMode }),
                },
                h('option', { value: 'worktree' }, '独立工作树'),
                h('option', { value: 'inherit' }, '当前目录'),
              ),
            ),
          ),
          h(
            'label',
            { className: 'am-field' },
            '任务简报',
            h('textarea', {
              className: 'am-input am-swarm-goal',
              'data-field': 'brief',
              rows: 3,
              value: draft.brief,
              placeholder: '该成员负责的具体任务与完成标准…',
              onChange: (event) => update({ brief: event.target.value }),
            }),
          ),
          h(
            'div',
            { className: 'am-footer-bar' },
            h(
              'span',
              { className: 'am-dim' },
              '保存后立即持久化；批准启动时按这里的配置创建会话与工作树。',
            ),
            h(
              'div',
              { className: 'am-ctrl-group' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-btn tiny',
                  'data-action': 'collapse-proposal',
                  onClick: () => setEditing(false),
                },
                '取消',
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-btn tiny primary',
                  'data-action': 'save-proposal',
                  disabled: disabled || !draft.brief.trim(),
                  onClick: save,
                },
                pending === '保存草案修改' ? '保存中…' : '保存修改',
              ),
            ),
          ),
        )
      : null,
  );
}
