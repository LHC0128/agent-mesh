/**
 * Shared swarm board primitives: the pixel agent capsule, post-kind labels and the start form.
 * The interactive work graph (topology + node cards + tabs) lives in `swarm-workbench.ts` so the
 * right dock and the full-canvas page render exactly one implementation (#5).
 */
import { h, React } from '../runtime.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { store, useMeshStore } from '../store.js';
import { resolveSessionCwd } from '../actions.js';
import { AUTONOMY_LABELS, readStoredAutonomyMode, writeStoredAutonomyMode } from '../swarm-shared.js';
import { appCtx } from '../host.js';
import type { SwarmAutonomyMode } from '../contracts.js';
import { RediscoverButton } from './agent-discovery.js';
import { tr } from '../i18n/index.js';

export { SWARM_COORDINATOR } from '../swarm-shared.js';

export const POST_KIND_LABELS: Record<string, string> = {
  get brief() { return tr('swarm.postBrief'); },
  get directive() { return tr('swarm.postDirective'); },
  get handoff() { return tr('swarm.postHandoff'); },
  get question() { return tr('swarm.postQuestion'); },
  get blocker() { return tr('swarm.postBlocker'); },
  get review_request() { return tr('swarm.postReviewRequest'); },
  get result() { return tr('swarm.postResult'); },
  get ack() { return tr('swarm.postAck'); },
  get status_update() { return tr('swarm.postStatusUpdate'); },
};


interface BoardAgentCapsuleProps {
  name?: string | null;
  adapterId?: string;
  onClick?: () => void;
  key?: string;
}


/** Pixel-mascot agent capsule shared across the Swarm board and card views. */
export function BoardAgentCapsule(props: BoardAgentCapsuleProps) {
  const { name, adapterId, onClick } = props;
  const isHost = !name;
  const isAll = name === 'all';
  const label = isHost ? tr('swarm.senderYou') : `@${name}`;
  const tag = onClick ? 'button' : 'span';
  return h(
    tag,
    {
      ...(onClick ? { type: 'button', onClick } : {}),
      className: 'am-board-pill',
      'data-adapter': !isHost && !isAll ? adapterId || '' : '',
      'data-role': isHost ? 'host' : isAll ? 'all' : 'member',
      title: onClick
        ? tr('swarm.filterByMemberTitle', { label })
        : adapterId
          ? `${label} · ${displayAdapterName(adapterId)}`
          : label,
    },
    !isHost && !isAll && adapterId ? h(AgentFace, { adapterId, size: 14 }) : null,
    h('span', null, label),
  );
}


export function SwarmStartForm() {
  const s = store;
  const current = appCtx?.get?.('sessions')?.list?.getSnapshot?.()?.current;
  const snap = useMeshStore((st) => ({
    sessions: st.sessions,
    adapters: st.adapters,
    preferred: st.coordinatorDefault(current),
    lastPrompt: st.lastUserPrompt(current),
  }));
  const sessions = snap.sessions.filter((view) => view.session?.status !== 'closed');
  const preferred = snap.preferred;
  const [picked, setPicked] = React.useState('');
  const [excluded, setExcluded] = React.useState<string[]>([]);
  const [draftGoal, setDraftGoal] = React.useState<string | null>(null);
  const [autonomyMode, setAutonomyMode] = React.useState<SwarmAutonomyMode>(() =>
    readStoredAutonomyMode('autonomous'),
  );
  const pickAutonomy = (value: string): void => {
    if (value === 'autonomous' || value === 'supervised' || value === 'manual_step') {
      setAutonomyMode(value);
      writeStoredAutonomyMode(value);
    }
  };
  const [pending, setPending] = React.useState(false);
  const adapters = snap.adapters.filter((adapter) => adapter.found && adapter.enabled);
  const defaultAdapterOption = adapters[0] ? `adapter:${adapters[0].id}` : '';
  const coordinatorChoice =
    picked || preferred || sessions[0]?.session?.id || defaultAdapterOption;
  const allowed = adapters
    .map((adapter) => adapter.id)
    .filter((id) => !excluded.includes(id));
  const goal = draftGoal ?? snap.lastPrompt;

  const submit = async () => {
    if (!coordinatorChoice || !goal.trim() || allowed.length === 0 || pending) return;
    setPending(true);
    try {
      const isNewAdapter = coordinatorChoice.startsWith('adapter:');
      const payload = isNewAdapter
        ? {
            coordinatorAdapterId: coordinatorChoice.slice('adapter:'.length),
            ...(resolveSessionCwd(appCtx, current)
              ? { cwd: resolveSessionCwd(appCtx, current) }
              : {}),
            goal: goal.trim(),
            allowedAdapters: allowed,
            autonomyMode,
          }
        : {
            coordinatorSessionId: coordinatorChoice,
            goal: goal.trim(),
            allowedAdapters: allowed,
            autonomyMode,
          };
      await s.startSwarm(payload);
      setDraftGoal('');
    } catch (error) {
      s.reportServerError(tr('swarm.startSwarm'), error);
    } finally {
      setPending(false);
    }
  };

  if (sessions.length === 0 && adapters.length === 0) {
    return h(
      'div',
      { className: 'am-empty-card' },
      h('div', null, tr('swarm.noAgentForSwarm')),
      h('div', { style: { marginTop: '10px' } }, h(RediscoverButton, {})),
    );
  }

  return h(
    'div',
    { className: 'am-swarm-start' },
    h(
      'label',
      { className: 'am-field' },
      tr('swarm.roleCoordinator'),
      h(
        'select',
        {
          className: 'am-select',
          value: coordinatorChoice,
          title: tr('swarm.coordinatorPickerTitle'),
          onChange: (event) => setPicked(event.target.value),
        },
        ...sessions.map((view) =>
          h(
            'option',
            { key: view.session.id, value: view.session.id },
            `${displayAdapterName(view.session.adapterId)} · ${view.session.id.slice(0, 8)}${
              view.session.id === preferred ? tr('swarm.currentSessionSuffix') : ''
            }`,
          ),
        ),
        ...adapters.map((adapter) =>
          h(
            'option',
            { key: `adapter:${adapter.id}`, value: `adapter:${adapter.id}` },
            tr('swarm.newAgentOption', { agent: displayAdapterName(adapter.id, adapter.title) }),
          ),
        ),
      ),
    ),
    h(
      'label',
      { className: 'am-field' },
      tr('swarm.autonomy'),
      h(
        'select',
        {
          className: 'am-select',
          'data-role': 'autonomy',
          value: autonomyMode,
          title: tr('swarm.autonomyTitle'),
          onChange: (event) => pickAutonomy(event.target.value),
        },
        h('option', { value: 'autonomous' }, tr('swarm.autonomyAutoOption', { label: AUTONOMY_LABELS.autonomous })),
        h('option', { value: 'supervised' }, tr('swarm.autonomySupervisedOption', { label: AUTONOMY_LABELS.supervised })),
      ),
    ),
    h(
      'div',
      { className: 'am-field' },
      tr('swarm.allowedAgents'),
      h(
        'div',
        { className: 'am-ctrl-group' },
        ...adapters.map((adapter) =>
          h(
            'button',
            {
              key: adapter.id,
              type: 'button',
              className: 'am-chip-toggle',
              'data-on': String(!excluded.includes(adapter.id)),
              title: `${displayAdapterName(adapter.id)} · ${adapter.command || ''}`,
              onClick: () =>
                setExcluded((prev) =>
                  prev.includes(adapter.id)
                    ? prev.filter((id) => id !== adapter.id)
                    : [...prev, adapter.id],
                ),
            },
            displayAdapterName(adapter.id),
          ),
        ),
      ),
    ),
    h(
      'label',
      { className: 'am-field' },
      tr('swarm.objective'),
      h('textarea', {
        className: 'am-input am-swarm-goal',
        rows: 3,
        value: goal,
        placeholder: tr('swarm.objectivePlaceholder'),
        onChange: (event) => setDraftGoal(event.target.value),
      }),
    ),
    h(
      'div',
      { className: 'am-footer-bar' },
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn primary',
          disabled: !coordinatorChoice || !goal.trim() || allowed.length === 0 || Boolean(pending),
          title: tr('swarm.startSwarmTitle'),
          onClick: () => void submit(),
        },
        pending ? tr('swarm.starting') : tr('swarm.startSwarm'),
      ),
    ),
  );
}
