import { ApiError, describeError } from '../api.js';
import type { SwarmGoalUpdate, SwarmRecord } from '../contracts.js';
import { h, React } from '../runtime.js';
import { updateObjective } from '../swarm-objective.js';
import type { SwarmGraphTabProps } from '../swarm-pane-types.js';

type ObjectiveProps = Pick<SwarmGraphTabProps, 's' | 'swarm' | 'goalExpanded' | 'setGoalExpanded'>;
type Panel = 'history' | 'original' | null;
interface Draft {
  expectedRevision: number;
  goal: string;
  reason: string;
  locked: boolean;
}

function stamp(item: Pick<SwarmRecord['objective'], 'updatedAt' | 'updatedBy'>) {
  const date = new Date(item.updatedAt).toLocaleString('zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  return `${item.updatedBy === 'user' ? '用户' : '协调者'} · ${date}`;
}

/** Keep the draft pinned to the revision seen when editing began, not the latest SSE frame. */
export function SwarmObjectiveCard({ swarm, s, goalExpanded, setGoalExpanded }: ObjectiveProps) {
  const { objective, id } = swarm;
  const { revision, originalGoal, focus, result, locked, history } = objective;
  const goal = swarm.goal || '';
  const closed = swarm.status === 'closed';
  const editable = !closed && Boolean(s);
  const long = goal.length > 100 || goal.split('\n').length > 3;
  const [panel, setPanel] = React.useState<Panel>(null);
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [restore, setRestore] = React.useState<{ target: number; base: number } | null>(null);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState('');

  function reset(next: Panel = null) {
    setPanel(next);
    setDraft(null);
    setRestore(null);
    setError('');
  }

  async function commit(input: SwarmGoalUpdate) {
    if (!s || closed || pending || input.expectedRevision !== revision) return;
    setPending(true);
    setError('');
    try {
      await updateObjective(s, id, input);
      reset();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setRestore(null);
        await s.refreshSwarms();
        setError('版本冲突，未覆盖目标。请核对最新内容后再操作。');
      } else {
        setError(describeError(err, '未能更新协同目标'));
      }
    } finally {
      setPending(false);
    }
  }

  function button(label: string, onClick: () => void, disabled = false, primary = false) {
    return h('button', {
      type: 'button', className: primary ? 'am-btn tiny primary' : 'am-btn tiny',
      onClick, disabled: pending || disabled,
    }, label);
  }

  function version(target: number, text: string, label: string, reason?: string) {
    const confirming = restore?.target === target ? restore : null;
    const stale = Boolean(confirming && confirming.base !== revision);
    return h('div', { key: target, className: 'am-goal-version' },
      h('div', { className: 'am-goal-row' },
        h('span', { className: 'am-goal-meta' }, label),
        text === goal ? h('span', { className: 'am-topo-label' }, '与当前相同') : null,
      ),
      h('div', { className: 'am-goal-copy' }, text),
      reason ? h('div', { className: 'am-goal-meta' }, `原因：${reason}`) : null,
      editable && text !== goal
        ? h('div', { className: 'am-goal-row' },
            confirming
              ? h('span', null, stale ? '版本已变更，请重新选择' : '恢复后将创建新版本')
              : null,
            confirming ? button('取消', () => setRestore(null)) : null,
            confirming
              ? button('确认恢复', () => commit({ expectedRevision: confirming.base, restoreRevision: target }), stale, true)
              : button(target ? '恢复此版本' : '恢复原始诉求', () => setRestore({ target, base: revision })),
          )
        : null,
    );
  }

  function editor(edit: Draft) {
    const stale = edit.expectedRevision !== revision;
    const value = edit.goal.trim();
    const reason = edit.reason.trim();
    const invalid = !value || value === goal || value.length > 300 || !reason || reason.length > 300;
    return h('div', { className: 'am-goal-editor' },
      stale && !error ? h('div', { role: 'alert', className: 'am-goal-warning' },
        '编辑期间目标已更新，草稿已保留。请先核对上方最新内容。',
      ) : null,
      h('label', { className: 'am-field' }, `协同目标 · ${value.length}/300`,
        h('textarea', {
          className: 'am-input', rows: 4, value: edit.goal, disabled: pending,
          onChange: (e) => setDraft({ ...edit, goal: e.target.value }),
        }),
      ),
      h('label', { className: 'am-field' }, '变更原因（必填）',
        h('input', {
          className: 'am-input', value: edit.reason, maxLength: 300, disabled: pending,
          onChange: (e) => setDraft({ ...edit, reason: e.target.value }),
        }),
      ),
      h('label', { className: 'am-goal-row' },
        h('input', { type: 'checkbox', checked: edit.locked, disabled: pending,
          onChange: (e) => setDraft({ ...edit, locked: e.target.checked }),
        }),
        '锁定目标，协调者仍可更新工作重点',
      ),
      h('div', { className: 'am-goal-row' },
        button('取消', () => reset()),
        stale
          ? button('已核对新版，继续编辑', () => {
              setError('');
              setDraft({ ...edit, expectedRevision: revision });
            })
          : button('保存目标', () => commit({
              expectedRevision: edit.expectedRevision, goal: value, reason, locked: edit.locked,
            }), invalid, true),
      ),
    );
  }

  return h('div', { className: 'am-topo-section am-goal', 'data-role': 'swarm-objective' },
    h('div', { className: 'am-goal-row' },
      h('span', { className: 'am-topo-label' }, '协同目标 · Goal'),
      h('span', { className: 'am-topo-chip', 'data-tone': locked ? 'warn' : '' },
        closed ? '已关闭' : locked ? '已锁定' : revision ? '自动维护' : '原始诉求',
      ),
      long ? button(goalExpanded ? '收起' : '展开', () => setGoalExpanded((v) => !v)) : null,
    ),
    h('div', { className: 'am-topo-goal-text', 'data-clamped': String(long && !goalExpanded) }, goal || '未设置目标'),
    focus ? h('div', { className: 'am-goal-focus' },
      h('strong', null, closed ? '最后重点' : '当前重点'), focus,
    ) : null,
    result ? h('div', { className: 'am-goal-result' }, h('strong', null, '交付摘要'), result) : null,
    h('div', { className: 'am-goal-row' },
      h('span', { className: 'am-goal-meta', title: objective.updatedAt },
        revision ? `${stamp(objective)} · v${revision}` : closed ? '目标无更新' : '等待协调者更新',
      ),
      !draft || !editable
        ? h('div', { className: 'am-goal-row' },
            originalGoal ? button(panel === 'original' ? '收起原文' : '原始诉求',
              () => reset(panel === 'original' ? null : 'original')) : null,
            button(panel === 'history' ? '收起历史' : '历史', () => reset(panel === 'history' ? null : 'history')),
            editable ? button('编辑', () => {
              reset();
              setDraft({ expectedRevision: revision, goal, reason: '', locked: true });
            }) : null,
            editable ? button(locked ? '解锁' : '锁定', () => commit({ expectedRevision: revision, locked: !locked })) : null,
          )
        : null,
    ),
    pending ? h('span', { role: 'status' }, '正在保存…') : null,
    error ? h('div', { role: 'alert', className: 'am-goal-warning' }, error) : null,
    draft && editable ? editor(draft) : null,
    panel ? h('div', { className: 'am-goal-versions' },
      panel === 'history' && !history.length ? h('div', null, '尚无目标变更') : null,
      ...(panel === 'history' ? [...history].reverse().map((item) =>
        version(item.revision, item.goal, `v${item.revision} · ${stamp(item)}`, item.reason),
      ) : []),
      originalGoal ? version(0, originalGoal, '原始诉求 · 用户') : null,
    ) : null,
  );
}
