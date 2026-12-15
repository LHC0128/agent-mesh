import { ApiError, describeError } from '../api.js';
import type { SwarmGoalUpdate, SwarmRecord } from '../contracts.js';
import { h, React } from '../runtime.js';
import { updateObjective } from '../swarm-objective.js';
import type { SwarmGraphTabProps } from '../swarm-pane-types.js';
import { intlLocale, tr } from '../i18n/index.js';

type ObjectiveProps = Pick<SwarmGraphTabProps, 's' | 'swarm' | 'goalExpanded' | 'setGoalExpanded'>;
type Panel = 'history' | 'original' | null;
interface Draft {
  expectedRevision: number;
  goal: string;
  reason: string;
  locked: boolean;
}

function stamp(item: Pick<SwarmRecord['objective'], 'updatedAt' | 'updatedBy'>) {
  const date = new Date(item.updatedAt).toLocaleString(intlLocale(), {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  return `${item.updatedBy === 'user' ? tr('swarm.actorUser') : tr('swarm.roleCoordinator')} · ${date}`;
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
        setError(tr('swarm.objectiveConflict'));
      } else {
        setError(describeError(err, tr('swarm.objectiveUpdateFailed')));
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
        text === goal ? h('span', { className: 'am-topo-label' }, tr('swarm.sameAsCurrent')) : null,
      ),
      h('div', { className: 'am-goal-copy' }, text),
      reason ? h('div', { className: 'am-goal-meta' }, tr('swarm.reasonLabel', { reason })) : null,
      editable && text !== goal
        ? h('div', { className: 'am-goal-row' },
            confirming
              ? h('span', null, stale ? tr('swarm.versionChangedPickAgain') : tr('swarm.restoreCreatesVersion'))
              : null,
            confirming ? button(tr('common.cancel'), () => setRestore(null)) : null,
            confirming
              ? button(tr('swarm.confirmRestore'), () => commit({ expectedRevision: confirming.base, restoreRevision: target }), stale, true)
              : button(target ? tr('swarm.restoreThisVersion') : tr('swarm.restoreOriginalRequest'), () => setRestore({ target, base: revision })),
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
        tr('swarm.objectiveEditedMeanwhile'),
      ) : null,
      h('label', { className: 'am-field' }, tr('swarm.objectiveCounter', { length: value.length }),
        h('textarea', {
          className: 'am-input', rows: 4, value: edit.goal, disabled: pending,
          onChange: (e) => setDraft({ ...edit, goal: e.target.value }),
        }),
      ),
      h('label', { className: 'am-field' }, tr('swarm.changeReasonRequired'),
        h('input', {
          className: 'am-input', value: edit.reason, maxLength: 300, disabled: pending,
          onChange: (e) => setDraft({ ...edit, reason: e.target.value }),
        }),
      ),
      h('label', { className: 'am-goal-row' },
        h('input', { type: 'checkbox', checked: edit.locked, disabled: pending,
          onChange: (e) => setDraft({ ...edit, locked: e.target.checked }),
        }),
        tr('swarm.lockObjectiveHint'),
      ),
      h('div', { className: 'am-goal-row' },
        button(tr('common.cancel'), () => reset()),
        stale
          ? button(tr('swarm.reviewedContinueEditing'), () => {
              setError('');
              setDraft({ ...edit, expectedRevision: revision });
            })
          : button(tr('swarm.saveObjective'), () => commit({
              expectedRevision: edit.expectedRevision, goal: value, reason, locked: edit.locked,
            }), invalid, true),
      ),
    );
  }

  return h('div', { className: 'am-topo-section am-goal', 'data-role': 'swarm-objective' },
    h('div', { className: 'am-goal-row' },
      h('span', { className: 'am-topo-label' }, tr('swarm.objectiveHeader')),
      h('span', { className: 'am-topo-chip', 'data-tone': locked ? 'warn' : '' },
        closed ? tr('common.statusClosed') : locked ? tr('swarm.objectiveLocked') : revision ? tr('swarm.objectiveAutoMaintained') : tr('swarm.originalRequest'),
      ),
      long ? button(goalExpanded ? tr('common.collapse') : tr('common.expand'), () => setGoalExpanded((v) => !v)) : null,
    ),
    h('div', { className: 'am-topo-goal-text', 'data-clamped': String(long && !goalExpanded) }, goal || tr('swarm.noObjective')),
    focus ? h('div', { className: 'am-goal-focus' },
      h('strong', null, closed ? tr('swarm.lastFocus') : tr('swarm.currentFocus')), focus,
    ) : null,
    result ? h('div', { className: 'am-goal-result' }, h('strong', null, tr('swarm.deliverySummary')), result) : null,
    h('div', { className: 'am-goal-row' },
      h('span', { className: 'am-goal-meta', title: objective.updatedAt },
        revision ? `${stamp(objective)} · v${revision}` : closed ? tr('swarm.objectiveUnchanged') : tr('swarm.waitingCoordinatorUpdate'),
      ),
      !draft || !editable
        ? h('div', { className: 'am-goal-row' },
            originalGoal ? button(panel === 'original' ? tr('swarm.collapseRaw') : tr('swarm.originalRequest'),
              () => reset(panel === 'original' ? null : 'original')) : null,
            button(panel === 'history' ? tr('swarm.collapseHistory') : tr('swarm.history'), () => reset(panel === 'history' ? null : 'history')),
            editable ? button(tr('common.edit'), () => {
              reset();
              setDraft({ expectedRevision: revision, goal, reason: '', locked: true });
            }) : null,
            editable ? button(locked ? tr('swarm.unlock') : tr('swarm.lock'), () => commit({ expectedRevision: revision, locked: !locked })) : null,
          )
        : null,
    ),
    pending ? h('span', { role: 'status' }, tr('swarm.savingEllipsis')) : null,
    error ? h('div', { role: 'alert', className: 'am-goal-warning' }, error) : null,
    draft && editable ? editor(draft) : null,
    panel ? h('div', { className: 'am-goal-versions' },
      panel === 'history' && !history.length ? h('div', null, tr('swarm.noObjectiveChanges')) : null,
      ...(panel === 'history' ? [...history].reverse().map((item) =>
        version(item.revision, item.goal, `v${item.revision} · ${stamp(item)}`, item.reason),
      ) : []),
      originalGoal ? version(0, originalGoal, tr('swarm.originalRequestByUser')) : null,
    ) : null,
  );
}
