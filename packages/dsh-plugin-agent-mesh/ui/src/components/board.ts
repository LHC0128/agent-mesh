/**
 * the swarm board, member cards, capsules and the start form.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import { h, React } from '../runtime.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { shorten, StatusPill } from './common.js';
import type { AmMemberSignals } from '../ui-types.js';
import { useMeshStore } from '../store.js';
import { closeAcpSessionSafe, isDshSessionOpenable, openRightPane, resolveSessionCwd } from '../actions.js';
import { STATUS_LABELS } from '../theme.js';
import { directedEdges, memberSignals } from '../swarm-signals.js';
import { AUTONOMY_LABELS, SWARM_COORDINATOR } from '../swarm-shared.js';
import { getSwarmTopology } from './topology.js';
import { appCtx } from '../host.js';
import type {
  SwarmAutonomyMode,
  SwarmBoardMessage,
  SwarmDetailView,
  SwarmMemberRecord,
} from '../contracts.js';

export { SWARM_COORDINATOR };

const BOARD_PREVIEW = 5;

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


interface SwarmBoardProps {
  posts?: SwarmBoardMessage[];
  members?: SwarmMemberRecord[];
}


export function SwarmBoard(props: SwarmBoardProps) {
  const posts = props.posts || [];
  const memberByName = new Map<string, SwarmMemberRecord>(
    (props.members || []).map((m) => [m.name, m] as const),
  );
  const [expanded, setExpanded] = React.useState(false);
  if (posts.length === 0) return h('div', { className: 'am-notice' }, '留言板暂无内容。');
  const visible = expanded ? posts : posts.slice(-BOARD_PREVIEW);
  return h(
    'div',
    { className: 'am-swarm-board' },
    h(
      'button',
      {
        type: 'button',
        className: 'am-plan-head',
        onClick: () => setExpanded((value) => !value),
      },
      h('span', null, `留言板 ${posts.length} 条 · 最新 #${posts[posts.length - 1].seq}`),
      h('span', null, expanded ? '▾' : '▸'),
    ),
    ...visible.map((post) => {
      const senderMember = post.sender ? memberByName.get(post.sender) : null;
      const mentions = post.mentions || [];
      return h(
        'div',
        {
          key: post.seq,
          className: 'am-post',
          'data-kind': post.kind || '',
          'data-urgent': String(post.priority === 'urgent'),
        },
        h(
          'div',
          { className: 'am-post-head' },
          h('span', { className: 'am-post-seq' }, `#${post.seq}`),
          h(BoardAgentCapsule, {
            name: post.sender,
            adapterId: senderMember?.adapterId || '',
          }),
          h('span', { className: 'am-arrow' }, '→'),
          ...(mentions.length > 0
            ? mentions.map((target) => {
                const targetMember = target !== 'all' ? memberByName.get(target) : null;
                return h(BoardAgentCapsule, {
                  key: target,
                  name: target,
                  adapterId: targetMember?.adapterId || '',
                });
              })
            : [h('span', { key: 'none', className: 'am-dim' }, '无')]),
          h(
            'span',
            { className: 'am-post-meta-right' },
            h(
              'span',
              { className: 'am-post-kind', 'data-kind': post.kind || '' },
              POST_KIND_LABELS[post.kind] || post.kind,
            ),
            post.priority === 'urgent'
              ? h(StatusPill, { tone: 'err', label: '紧急' })
              : null,
          ),
        ),
        h('div', { className: 'am-post-body' }, post.body),
      );
    }),
  );
}


interface SwarmMemberRowProps {
  member: SwarmMemberRecord;
  signals: AmMemberSignals;
}


export function SwarmMemberRow(props: SwarmMemberRowProps) {
  const member = props.member;
  const signals = props.signals;
  const lines: Array<[string, string]> = [];
  if (signals.doing) lines.push(['doing', `在做：${signals.doing}`]);
  if (signals.plan) lines.push(['plan', `计划：${signals.plan}`]);
  if (signals.blocked) lines.push(['blocked', signals.blocked]);
  if (signals.waitingFor) lines.push(['waiting', `等 ${signals.waitingFor}`]);
  if (member.lastError) lines.push(['blocked', `错误：${member.lastError}`]);

  return h(
    'div',
    { className: 'am-member' },
    h(
      'div',
      { className: 'am-member-head' },
      h(AgentFace, { adapterId: member.adapterId, size: 18 }),
      h(
        'div',
        { className: 'am-row-text' },
        h(
          'div',
          { className: 'am-row-title' },
          member.name,
          h(
            'span',
            { className: 'am-dim' },
            `d${member.depth} · ${displayAdapterName(member.adapterId)}${
              member.model ? ` · ${member.model}` : ''
            }`,
          ),
          h(StatusPill, { status: member.state }),
        ),
        ...lines.map(([kind, text], index) =>
          h(
            'div',
            { key: index, className: 'am-line', 'data-kind': kind, title: text },
            text,
          ),
        ),
      ),
    ),
  );
}


interface SwarmCardProps {
  detail: SwarmDetailView;
}


export function SwarmCard(props: SwarmCardProps) {
  const s = useMeshStore();
  const detail = props.detail;
  const swarm = detail.swarm;
  const [post, setPost] = React.useState('');
  const [pending, setPending] = React.useState('');
  const budget = detail.budget || { used: 0, limit: 0, remaining: 0 };
  const percent =
    budget.limit > 0 ? Math.min(100, Math.round((budget.used / budget.limit) * 100)) : 0;
  const warnings = s.swarmWarnings.get(swarm.id) || [];
  const restores = detail.pendingRestores || [];

  const run = async (label: string, action: () => Promise<void>) => {
    if (pending) return;
    setPending(label);
    try {
      await action();
    } catch (error) {
      s.reportError(error, `${label}失败`);
    } finally {
      setPending('');
    }
  };

  const send = () =>
    run('发送', async () => {
      const body = post.trim();
      if (!body) return;
      await s.swarmAction(swarm.id, '/send', { body, mentions: [SWARM_COORDINATOR] });
      setPost('');
    });
  const refill = () =>
    run('补充预算', async () => {
      const result = await s.swarmAction(swarm.id, '/refill', {});
      s.patchSwarm(swarm.id, { budget: result.budget, swarm: result.swarm || swarm });
      s.notify();
    });
  const shutdown = () =>
    run('关闭协同', async () => {
      await s.swarmAction(swarm.id, '/shutdown', {});
      s.swarms = s.swarms.filter((entry) => entry.swarm.id !== swarm.id);
      const coordId = detail.coordinatorSessionId;
      if (coordId) {
        const linkedDshId = s.findDshSessionByAcpSession(coordId);
        if (!linkedDshId || !isDshSessionOpenable(linkedDshId)) {
          await closeAcpSessionSafe(coordId, { worktree: false });
        }
      }
      s.notify();
    });

  return h(
    'div',
    { className: 'am-swarm-card' },
    h(
      'div',
      { className: 'am-swarm-head' },
      h(
        'div',
        { className: 'am-row-text' },
        h(
          'div',
          { className: 'am-row-title' },
          shorten(swarm.title || swarm.goal || swarm.id, 40),
          h(StatusPill, {
            status: swarm.status,
            title: swarm.attentionReason || STATUS_LABELS[swarm.status] || swarm.status,
          }),
        ),
        h('div', { className: 'am-row-hint', title: swarm.goal || '' }, swarm.goal || ''),
        swarm.charter
          ? h(
              'div',
              { className: 'am-row-hint', title: swarm.charter },
              `共享契约：${shorten(swarm.charter, 100)}`,
            )
          : null,
      ),
      h(
        'div',
        { className: 'am-row-actions' },
        h(
          'span',
          {
            className: 'am-meter',
            title: `唤醒预算 已用 ${budget.used} / 上限 ${budget.limit}，剩余 ${budget.remaining}`,
          },
          h(
            'span',
            { className: 'am-meter-bar' },
            h('span', { className: 'am-meter-fill', style: { width: `${percent}%` } }),
          ),
          h('span', null, `${budget.used}/${budget.limit}`),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            onClick: () =>
              openRightPane({
                mode: 'swarm',
                swarmId: swarm.id,
                tab: 'graph',
              }),
          },
          '右侧看板',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            disabled: Boolean(pending),
            onClick: () => void refill(),
          },
          '补充预算',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny danger',
            disabled: Boolean(pending),
            onClick: () => void shutdown(),
          },
          '关闭',
        ),
      ),
    ),
    ...warnings.map((message, index) =>
      h('div', { key: index, className: 'am-notice-row', 'data-severity': 'warning' }, message),
    ),
    h(
      'div',
      { className: 'am-swarm-members' },
      ...(detail.members || []).map((member) =>
        h(SwarmMemberRow, {
          key: member.name,
          member,
          signals: memberSignals(member, detail, s),
        }),
      ),
    ),
    h(getSwarmTopology(), {
      id: swarm.id,
      members: detail.members || [],
      edges: directedEdges(detail),
    }),
    h(SwarmBoard, { posts: detail.board || [], members: detail.members || [] }),
    restores.length > 0
      ? h(
          'div',
          { className: 'am-restores', title: '协同结束时把这些适配器默认值改回原值' },
          ...restores.map((item) =>
            h(
              'div',
              { key: `${item.memberName}-${item.kind}` },
              `${item.memberName} · ${item.adapterId} ${item.kind}：${
                item.previousValue ?? '?'
              } ← ${item.appliedValue}`,
            ),
          ),
        )
      : null,
    h(
      'div',
      { className: 'am-ctrl-group', style: { flexWrap: 'nowrap', width: '100%' } },
      h('input', {
        className: 'am-input',
        style: { flex: '1', minWidth: '120px' },
        value: post,
        placeholder: '向协调者追加一条留言…',
        onChange: (event) => setPost(event.target.value),
        onKeyDown: (event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing) {
            event.preventDefault();
            if (!pending && post.trim()) void send();
          }
        },
      }),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny primary',
          disabled: Boolean(pending) || !post.trim(),
          onClick: () => void send(),
        },
        '发送',
      ),
    ),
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
  const [autonomyMode, setAutonomyMode] = React.useState<SwarmAutonomyMode>('autonomous');
  const pickAutonomy = (value: string): void => {
    if (value === 'autonomous' || value === 'supervised' || value === 'manual_step') {
      setAutonomyMode(value);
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
        h('option', { value: 'supervised' }, `${AUTONOMY_LABELS.supervised}（批准后启动）`),
        h('option', { value: 'manual_step' }, `${AUTONOMY_LABELS.manual_step}（批准后停驻）`),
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


export function SwarmSection() {
  const s = useMeshStore();
  const [forceOpen, setForceOpen] = React.useState(false);
  React.useEffect(() => {
    void s.refreshSwarms();
  }, []);
  const formOpen = forceOpen || s.swarms.length === 0;

  return h(
    'div',
    { className: 'am-swarm' },
    s.swarms.length > 0
      ? h(
          'div',
          { className: 'am-footer-bar' },
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn',
              onClick: () => setForceOpen((value) => !value),
            },
            formOpen ? '收起发起表单' : '发起协同',
          ),
        )
      : null,
    formOpen ? h(SwarmStartForm) : null,
    ...s.swarms.map((detail) => h(SwarmCard, { key: detail.swarm.id, detail })),
  );
}
