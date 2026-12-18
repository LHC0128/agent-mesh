/**
 * "Conversations" view of the standalone page: read what a swarm's agents said, especially swarms
 * an external MCP client (Claude Code, Codex...) coordinates, whose coordinator side lives outside
 * the panel.
 *
 * Left: live and finished swarms (external ones first by default). Right: one chat at a time,
 * picked from a strip on top: the coordination board as a chat, or one member's whole
 * conversation (its journal plus the turn in progress). Live swarms take a message at the bottom.
 */
import { h, React } from '../runtime.js';
import { apiJson, describeError } from '../api.js';
import { tr } from '../i18n/index.js';
import { store, useMeshStore } from '../store.js';
import { AgentFace } from '../marks.js';
import { STATUS_LABELS } from '../theme.js';
import { formatAgo } from '../host-ui.js';
import { POST_KIND_LABELS } from './board.js';
import { StatusPill, shorten } from './common.js';
import { TranscriptView } from './transcript.js';
import { useMemberConversation } from './member-conversation.js';
import type { SwarmHistoryBoardPage, SwarmHistoryPage, SwarmHistoryRow } from './swarm-archive.js';
import type { AmChatMessage } from '../ui-composer-types.js';
import type { SwarmBoardMessage, SwarmDetailView, SwarmMemberRecord } from '../contracts.js';

const EXTERNAL = 'external';
const BOARD = '\u0000board';
const HISTORY_URL = '/agent-mesh/api/swarms/history?limit=50';

type Filter = 'external' | 'all';

interface ListRow {
  id: string;
  title: string;
  live: boolean;
  status: string;
  statusLabel: string;
  client: string | null;
  updatedAt: string;
}

function coordinatorOf(members: SwarmMemberRecord[]): SwarmMemberRecord | undefined {
  return members.find((member) => member.role === 'coordinator');
}

function liveRow(entry: SwarmDetailView): ListRow {
  const coordinator = coordinatorOf(entry.members);
  return {
    id: entry.swarm.id,
    title: entry.swarm.title || entry.swarm.goal || entry.swarm.id,
    live: true,
    status: entry.swarm.status,
    statusLabel: STATUS_LABELS[entry.swarm.status] || entry.swarm.status,
    client: coordinator?.adapterId === EXTERNAL ? coordinator.model || 'MCP' : null,
    updatedAt: entry.swarm.updatedAt,
  };
}

function historyRow(item: SwarmHistoryRow): ListRow {
  return {
    id: item.swarmId,
    title: item.title || item.goal || item.swarmId,
    live: false,
    status: 'done',
    statusLabel: tr('host.convHistory'),
    client: item.coordinatorAdapterId === EXTERNAL ? item.coordinatorModel || 'MCP' : null,
    updatedAt: item.updatedAt,
  };
}

/** The board read as a chat: who wrote, to whom, and what. Operator posts are the user's bubbles. */
function boardChat(board: SwarmBoardMessage[], members: SwarmMemberRecord[]): AmChatMessage[] {
  const adapterOf = (name: string | null) => members.find((member) => member.name === name)?.adapterId;
  return board.filter((post) => post.body.trim()).map((post): AmChatMessage => {
    if (post.sender === 'user') return { id: `post:${post.seq}`, role: 'user', text: post.body };
    const sender = post.sender ?? 'system';
    const to = post.mentions.length ? post.mentions.map((name) => `@${name}`).join(', ') : tr('host.convBroadcast');
    const kind = ` · ${POST_KIND_LABELS[post.kind] || post.kind}`;
    return {
      id: `post:${post.seq}`,
      role: 'assistant',
      text: post.body,
      boardSource: { label: `@${sender} → ${to}${kind} · #${post.seq}`, adapterId: adapterOf(sender) },
    };
  });
}

/** Finished swarms: one board page plus the roster, read on demand; older posts page backwards. */
function useHistoryDetail(id: string | null) {
  const [state, setState] = React.useState<{ id: string; page?: SwarmHistoryBoardPage; posts: SwarmBoardMessage[]; error?: string } | null>(null);
  React.useEffect(() => {
    if (!id) return undefined;
    const controller = new AbortController();
    void apiJson<SwarmHistoryBoardPage>(`/agent-mesh/api/swarms/${encodeURIComponent(id)}/history?limit=100`, { signal: controller.signal }).then(
      (page) => { if (!controller.signal.aborted) setState({ id, page, posts: page.messages }); },
      (error) => { if (!controller.signal.aborted) setState({ id, posts: [], error: describeError(error, tr('swarm.historyLoadFailedShort')) }); },
    );
    return () => controller.abort();
  }, [id]);
  const current = state?.id === id ? state : null;
  const loadOlder = () => {
    const oldest = current?.posts[0]?.seq;
    if (!id || !current?.page || !oldest) return;
    void apiJson<SwarmHistoryBoardPage>(`/agent-mesh/api/swarms/${encodeURIComponent(id)}/history?limit=100&beforeSeq=${oldest}`).then(
      (page) => setState((prev) => (prev?.id === id && prev.page ? { ...prev, page: { ...page, snapshot: prev.page.snapshot }, posts: [...page.messages, ...prev.posts] } : prev)),
      (error) => setState((prev) => (prev?.id === id ? { ...prev, error: describeError(error, tr('swarm.historyLoadFailedShort')) } : prev)),
    );
  };
  return { current, loadOlder };
}

function SwarmList(props: { items: ListRow[]; selected: string | null; onSelect: (id: string) => void; filter: Filter; setFilter: (next: Filter) => void }) {
  const chip = (value: Filter, label: string) => h('button', {
    type: 'button', className: 'am-btn tiny', 'data-active': String(props.filter === value),
    onClick: () => props.setFilter(value),
  }, label);
  return h('aside', { className: 'am-conv-list' },
    h('div', { className: 'am-ctrl-group' }, chip('external', tr('host.convFilterExternal')), chip('all', tr('host.convFilterAll'))),
    props.items.length === 0 ? h('div', { className: 'am-dim am-conv-empty' }, tr('host.convEmpty')) : null,
    ...props.items.map((row) => h('button', {
      key: row.id, type: 'button', className: 'am-conv-row', 'data-active': String(props.selected === row.id),
      title: row.title, onClick: () => props.onSelect(row.id),
    },
    h('span', { className: 'am-conv-row-title' }, shorten(row.title, 48)),
    h('span', { className: 'am-conv-row-meta' },
      h(StatusPill, { status: row.live ? row.status : 'done', label: row.statusLabel }),
      row.client ? h('span', { className: 'am-tag' }, tr('swarm.externalSwarmTag', { client: row.client })) : null,
      h('span', { className: 'am-dim' }, formatAgo(row.updatedAt)),
    ))),
  );
}

function ConversationPane(props: { swarmId: string; live: SwarmDetailView | null }) {
  const { swarmId, live } = props;
  const history = useHistoryDetail(live ? null : swarmId);
  const [target, setTarget] = React.useState<string>(BOARD);
  const [text, setText] = React.useState('');
  const [sending, setSending] = React.useState(false);
  React.useEffect(() => setTarget(BOARD), [swarmId]);

  const members = live?.members ?? history.current?.page?.snapshot.members ?? [];
  const board = live?.board ?? history.current?.posts ?? [];
  const member = target === BOARD ? null : members.find((entry) => entry.name === target) ?? null;
  const feed = useMeshStore((st) => (member?.sessionId ? st.sessionFeedBySessionId.get(member.sessionId) : undefined)) ?? [];
  React.useEffect(() => {
    if (live && member?.sessionId) void store.loadSessionHistory(member.sessionId);
  }, [live ? member?.sessionId : null]);
  const conversation = useMemberConversation({ swarmId, member, members, board, feed: live ? feed : [] });

  if (!live && !history.current) return h('div', { className: 'am-dim am-conv-placeholder' }, tr('host.convLoading'));
  if (!live && history.current?.error && !history.current.page) {
    return h('div', { className: 'am-notice-row', 'data-severity': 'warning' }, history.current.error);
  }

  const messages = member ? conversation.messages ?? feed : boardChat(board, members);
  const send = () => {
    const body = text.trim();
    if (!live || !body || sending) return;
    setSending(true);
    void store.swarmAction(swarmId, '/send', { body, mentions: member ? [member.name] : [] }).then(
      () => setText(''),
      (error: unknown) => store.reportServerError(tr('host.convSend'), error, {}),
    ).finally(() => setSending(false));
  };
  const pill = (key: string, label: string, adapterId?: string, state?: string) => h('button', {
    key, type: 'button', className: 'am-member-pill', 'data-active': String(target === key), onClick: () => setTarget(key),
  },
  adapterId ? h(AgentFace, { adapterId, size: 14 }) : null,
  h('span', null, label),
  state ? h(StatusPill, { status: state, dotOnly: true }) : null);

  return h('section', { className: 'am-conv-pane' },
    h('div', { className: 'am-member-strip' },
      pill(BOARD, tr('host.convBoardTab')),
      ...members.filter((entry) => entry.adapterId !== EXTERNAL).map((entry) => pill(entry.name, `@${entry.name}`, entry.adapterId, entry.state))),
    !live && history.current?.page?.hasMore && !member
      ? h('button', { type: 'button', className: 'am-btn tiny am-conv-older', onClick: history.loadOlder }, tr('host.convOlderPosts'))
      : null,
    member && conversation.hasOlder
      ? h('button', { type: 'button', className: 'am-btn tiny am-conv-older', disabled: conversation.loadingOlder, onClick: conversation.loadOlder },
          conversation.loadingOlder ? tr('swarm.loadingHistoryShort') : tr('swarm.olderConversation'))
      : null,
    member && conversation.partial ? h('div', { className: 'am-notice-row', 'data-severity': 'warning' }, tr('swarm.archiveIncomplete')) : null,
    member && conversation.error ? h('div', { className: 'am-notice-row', 'data-severity': 'warning' }, conversation.error) : null,
    messages.length
      ? h(TranscriptView, {
          key: `${swarmId}:${target}`,
          messages,
          adapterId: member?.adapterId ?? coordinatorOf(members)?.adapterId ?? EXTERNAL,
          pair: `conv:${swarmId}:${target}`,
          ...(live && member?.sessionId ? { streamScope: `feed:${member.sessionId}` } : {}),
          className: 'am-mesh-body am-conv-body',
        })
      : h('div', { className: 'am-empty-card' }, member ? tr('swarm.versionNoSavedConversation') : tr('host.convNoPosts')),
    live
      ? h('form', { className: 'am-ctrl-group am-conv-composer', onSubmit: (event: { preventDefault(): void }) => { event.preventDefault(); send(); } },
          h('input', {
            className: 'am-input', value: text, disabled: sending,
            placeholder: member ? tr('swarm.directInstructPlaceholder', { name: member.name }) : tr('host.convBoardPlaceholder'),
            onChange: (event: { target: { value: string } }) => setText(event.target.value),
          }),
          h('button', { type: 'submit', className: 'am-btn tiny primary', disabled: sending || !text.trim() }, tr('host.convSend')))
      : h('div', { className: 'am-dim am-conv-readonly' }, tr('host.convReadOnly')),
  );
}

export function SwarmConversations() {
  const swarms = useMeshStore((st) => st.swarms);
  // Null until the operator picks: external swarms first when there are any, otherwise all of them.
  const [picked, setFilter] = React.useState<Filter | null>(null);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [historyRows, setHistoryRows] = React.useState<SwarmHistoryRow[]>([]);
  React.useEffect(() => {
    void store.refreshSwarms();
  }, []);
  React.useEffect(() => {
    const controller = new AbortController();
    void apiJson<SwarmHistoryPage>(HISTORY_URL, { signal: controller.signal }).then(
      (page) => { if (!controller.signal.aborted) setHistoryRows(page.items); },
      (error) => { if (!controller.signal.aborted) console.warn('[agent-mesh] swarm history unavailable:', error); },
    );
    return () => controller.abort();
  }, [swarms.length]);

  const liveIds = new Set(swarms.map((entry) => entry.swarm.id));
  const all = [
    ...swarms.map(liveRow),
    ...historyRows.filter((item) => !liveIds.has(item.swarmId)).map(historyRow),
  ];
  const filter: Filter = picked ?? (all.some((row) => row.client) ? 'external' : 'all');
  const rows = filter === 'external' ? all.filter((row) => row.client) : all;
  const current = selected && all.some((row) => row.id === selected) ? selected : rows[0]?.id ?? null;
  const live = swarms.find((entry) => entry.swarm.id === current) ?? null;

  return h('div', { className: 'am-conv am-root' },
    h(SwarmList, { items: rows, selected: current, onSelect: setSelected, filter, setFilter }),
    current
      ? h(ConversationPane, { key: current, swarmId: current, live })
      : h('div', { className: 'am-dim am-conv-placeholder' }, tr('host.convPick')),
  );
}
