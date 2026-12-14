/**
 * Shared swarm board primitives: the pixel agent capsule, post-kind labels and the start form.
 * The interactive work graph (topology + node cards + tabs) lives in `swarm-workbench.ts` so the
 * right dock and the full-canvas page render exactly one implementation (#5).
 */
import { h, React } from '../runtime.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { useMeshStore } from '../store.js';
import { resolveSessionCwd } from '../actions.js';
import { AUTONOMY_LABELS, readStoredAutonomyMode, writeStoredAutonomyMode } from '../swarm-shared.js';
import { appCtx } from '../host.js';
import type { SwarmAutonomyMode } from '../contracts.js';

export { SWARM_COORDINATOR } from '../swarm-shared.js';

export const POST_KIND_LABELS: Record<string, string> = {
  brief: '任务书',
  directive: '指令',
  handoff: '交接',
  question: '提问',
  blocker: '阻塞',
  review_request: '请求评审',
  result: '结果',
  ack: '确认',
  status_update: '进展',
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
  const label = isHost ? '你' : `@${name}`;
  const tag = onClick ? 'button' : 'span';
  return h(
    tag,
    {
      ...(onClick ? { type: 'button', onClick } : {}),
      className: 'am-board-pill',
      'data-adapter': !isHost && !isAll ? adapterId || '' : '',
      'data-role': isHost ? 'host' : isAll ? 'all' : 'member',
      title: onClick
        ? `点击筛选 ${label} 的相关留言`
        : adapterId
          ? `${label} · ${displayAdapterName(adapterId)}`
          : label,
    },
    !isHost && !isAll && adapterId ? h(AgentFace, { adapterId, size: 14 }) : null,
    h('span', null, label),
  );
}


export function SwarmStartForm() {
  const s = useMeshStore();
  const sessions = s.sessions.filter((view) => view.session?.status !== 'closed');
  const current = appCtx?.get?.('sessions')?.list?.getSnapshot?.()?.current;
  const preferred = s.coordinatorDefault(current);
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
  const adapters = s.adapters.filter((adapter) => adapter.found && adapter.enabled);
  const defaultAdapterOption = adapters[0] ? `adapter:${adapters[0].id}` : '';
  const coordinatorChoice =
    picked || preferred || sessions[0]?.session?.id || defaultAdapterOption;
  const allowed = adapters
    .map((adapter) => adapter.id)
    .filter((id) => !excluded.includes(id));
  const goal = draftGoal ?? s.lastUserPrompt(current);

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
      s.reportServerError(error, '发起协同失败');
    } finally {
      setPending(false);
    }
  };

  if (sessions.length === 0 && adapters.length === 0) {
    return h(
      'div',
      { className: 'am-empty-card' },
      '尚未检测到可用的 Agent CLI，请先在「智能体」中检查配置。',
    );
  }

  return h(
    'div',
    { className: 'am-swarm-start' },
    h(
      'label',
      { className: 'am-field' },
      '协调者',
      h(
        'select',
        {
          className: 'am-select',
          value: coordinatorChoice,
          title: '统筹这次协同的会话或新建 Agent',
          onChange: (event) => setPicked(event.target.value),
        },
        ...sessions.map((view) =>
          h(
            'option',
            { key: view.session.id, value: view.session.id },
            `${displayAdapterName(view.session.adapterId)} · ${view.session.id.slice(0, 8)}${
              view.session.id === preferred ? ' · 当前会话' : ''
            }`,
          ),
        ),
        ...adapters.map((adapter) =>
          h(
            'option',
            { key: `adapter:${adapter.id}`, value: `adapter:${adapter.id}` },
            `新建 · ${displayAdapterName(adapter.id, adapter.title)}`,
          ),
        ),
      ),
    ),
    h(
      'label',
      { className: 'am-field' },
      '自主度',
      h(
        'select',
        {
          className: 'am-select',
          'data-role': 'autonomy',
          value: autonomyMode,
          title: '决定成员派发是直接开工，还是先落成需要你审查的灰色提案',
          onChange: (event) => pickAutonomy(event.target.value),
        },
        h('option', { value: 'autonomous' }, `${AUTONOMY_LABELS.autonomous}（直接开工）`),
        h('option', { value: 'supervised' }, `${AUTONOMY_LABELS.supervised}（先审提案）`),
      ),
    ),
    h(
      'div',
      { className: 'am-field' },
      '允许参与',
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
      '目标',
      h('textarea', {
        className: 'am-input am-swarm-goal',
        rows: 3,
        value: goal,
        placeholder: '这次协同要完成什么',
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
          title: '默认允许成员在各自工作区内读写文件与执行命令',
          onClick: () => void submit(),
        },
        pending ? '发起中…' : '发起协同',
      ),
    ),
  );
}
