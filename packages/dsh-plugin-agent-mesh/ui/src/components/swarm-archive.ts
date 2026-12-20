/** On-demand, read-only history. No live session lookup or workbench subscriptions. */
import type { SwarmSnapshot } from '@agent-mesh/swarm';
import { apiJson, describeError } from '../api.js';
import type { SwarmBoardMessage, SwarmRecord } from '../contracts.js';
import { h, React } from '../runtime.js';
import { STATUS_LABELS } from '../theme.js';
import { POST_KIND_LABELS } from './board.js';
import { shorten } from './common.js';
import { tr } from '../i18n/index.js';
import { formatAgo } from '../host-ui.js';

const STATUS = {
  get closed() { return tr('swarm.archiveClosed'); },
  get sleeping() { return tr('swarm.archiveSleeping'); },
  get interrupted() { return tr('swarm.archiveSleeping'); },
};
type ArchiveStatus = keyof typeof STATUS;
type HistoryRow = Pick<SwarmRecord, 'projectId' | 'goal' | 'title' | 'updatedAt' | 'boardHeadSeq'> & {
  swarmId: string; memberCount: number; displayStatus: ArchiveStatus;
  /** `external` when an MCP client coordinated the swarm; the model is then the client name. */
  coordinatorAdapterId?: string | null; coordinatorModel?: string | null;
};
export type { HistoryRow as SwarmHistoryRow, HistoryPage as SwarmHistoryPage, BoardPage as SwarmHistoryBoardPage };
interface HistoryPage { items: HistoryRow[]; total: number }
interface BoardPage {
  snapshot: SwarmSnapshot; messages: SwarmBoardMessage[]; hasMore: boolean; displayStatus: ArchiveStatus;
}
interface TranscriptPage {
  items: { role: string; text: string; timestamp: string }[]; nextBefore: string | null; partial: boolean;
}
interface ArchiveProps {
  /** The caller's project: offered as a filter. The list itself starts with every project. */
  projectId: string;
  pending: string;
  /** Absent where the history is a page of its own rather than a detour from the workbench. */
  onBack?: () => void;
  onResume(id: string): void;
}

const PAGE_SIZE = 10;
const ROOT = '/agent-mesh/api/swarms';
const textStyle = { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' };
const timestamp = (value: string) => value ? new Date(value).toLocaleString() : '';

function button(label: string, onClick: () => void, disabled = false) {
  return h('button', { type: 'button', className: 'am-btn tiny', disabled, onClick }, label);
}

// Only keep one page per surface. Scope results to the request URL even before effect cleanup.
function usePage<T>(url: string) {
  const [page, setPage] = React.useState<{ url: string; value?: T; error?: string } | null>(null);
  const [attempt, retry] = React.useState(0);
  React.useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const { signal } = controller;
    void apiJson<T>(url, { signal }).then(
      (value) => { if (!signal.aborted) setPage({ url, value }); },
      (error) => {
        if (!signal.aborted) setPage({ url, error: describeError(error, tr('swarm.historyLoadFailedShort')) });
      },
    );
    return () => controller.abort();
  }, [url, attempt]);
  const current = page?.url === url ? page : null;
  const notice = current?.error
    ? h('div', { role: 'alert' }, current.error, button(tr('common.retry'), () => retry(attempt + 1)))
    : h('div', { role: 'status', className: 'am-dim' }, tr('swarm.loadingHistoryShort'));
  return { data: current?.value, notice };
}

export function SwarmArchive(props: ArchiveProps) {
  const [projectId, setProject] = React.useState('');
  const [draft, setDraft] = React.useState('');
  const [query, setQuery] = React.useState('');
  const [offset, setOffset] = React.useState(0);
  const [selected, select] = React.useState('');
  const params = new URLSearchParams({ offset: String(offset), limit: String(PAGE_SIZE) });
  if (projectId) params.set('projectId', projectId);
  if (query) params.set('q', query);
  const { data, notice } = usePage<HistoryPage>(`${ROOT}/history?${params}`);
  const switchProject = (id: string) => { setProject(id); setOffset(0); };
  if (selected) {
    return h(ArchiveDetail, { ...props, key: selected, swarmId: selected, onBack: () => select('') });
  }
  return h(React.Fragment, null,
    h('div', { className: 'am-dock-head' },
      h('strong', null, tr('swarm.swarmHistory')),
      props.onBack ? button(tr('swarm.backToWorkbench'), props.onBack) : null,
    ),
    h('form', { className: 'am-ctrl-group', onSubmit: (event) => {
      event.preventDefault(); setOffset(0); setQuery(draft.trim());
    } },
      h('input', { className: 'am-input', type: 'search', value: draft, placeholder: tr('swarm.searchHistoryPlaceholder'),
        'aria-label': tr('swarm.searchHistoryAria'), onChange: (event) => setDraft(event.target.value) }),
      h('button', { type: 'submit', className: 'am-btn tiny' }, tr('swarm.search')),
      projectId ? button(tr('swarm.allProjects'), () => switchProject('')) : null,
      props.projectId && projectId !== props.projectId ? button(tr('swarm.currentProject'), () => switchProject(props.projectId)) : null,
    ),
    h('div', { className: 'am-row-hint', title: projectId }, projectId || tr('swarm.allProjects')),
    !data ? notice : h('div', { className: 'am-dock-body', key: params.toString() },
      h('div', { className: 'am-ctrl-group' },
        button(tr('swarm.prevPage'), () => setOffset(offset - PAGE_SIZE), !offset),
        tr('swarm.pageInfo', { page: 1 + offset / PAGE_SIZE, total: data.total }),
        button(tr('swarm.nextPage'), () => setOffset(offset + PAGE_SIZE), offset + PAGE_SIZE >= data.total),
      ),
      !data.items.length
        ? h('div', { className: 'am-ctrl-group' },
            h('span', { className: 'am-dim' }, tr('swarm.noMatchingHistory')),
            projectId ? button(tr('swarm.allProjects'), () => switchProject('')) : null,
          )
        : null,
      ...data.items.map((item) => h('div', { key: item.swarmId, className: 'am-row' },
        h('div', { className: 'am-row-text', title: item.swarmId },
          h('div', { className: 'am-row-title' }, shorten(item.title || item.goal || item.swarmId, 60),
            item.coordinatorAdapterId === 'external'
              ? h('span', { className: 'am-tag', 'data-role': 'external-swarm' }, tr('swarm.externalSwarmTag', { client: item.coordinatorModel || 'MCP' }))
              : null),
          h('div', { className: 'am-dim', title: timestamp(item.updatedAt) }, tr('swarm.archiveRowMeta', { status: STATUS[item.displayStatus], members: item.memberCount, seq: item.boardHeadSeq, time: formatAgo(item.updatedAt) })),
          !projectId ? h('button', { type: 'button', className: 'am-btn tiny', title: item.projectId,
            style: { maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' },
            onClick: () => switchProject(item.projectId) }, tr('swarm.filterProject', { project: item.projectId })) : null,
        ),
        h('div', { className: 'am-ctrl-group' },
          item.displayStatus === 'sleeping' || item.displayStatus === 'interrupted'
            ? h('button', {
                type: 'button', className: 'am-btn tiny primary', 'data-action': 'resume-history-row',
                disabled: Boolean(props.pending), title: tr('swarm.openSwarmTitle'),
                onClick: () => props.onResume(item.swarmId),
              }, props.pending || tr('swarm.openSwarm'))
            : null,
          button(tr('swarm.viewRecord'), () => select(item.swarmId)),
        ),
      )),
    ),
  );
}

function ArchiveDetail(props: ArchiveProps & { swarmId: string }) {
  const [pages, setPages] = React.useState<number[]>([]);
  const [name, setName] = React.useState('');
  const [version, setVersion] = React.useState(0);
  const base = `${ROOT}/${encodeURIComponent(props.swarmId)}/history`;
  const before = pages.at(-1);
  const { data, notice } = usePage<BoardPage>(`${base}?limit=30${before ? `&beforeSeq=${before}` : ''}`);
  const header = h('div', { className: 'am-dock-head' },
    button(tr('swarm.backToHistoryList'), () => props.onBack?.(), Boolean(props.pending)),
    h('span', { className: 'am-dim' }, tr('swarm.archiveReadOnly')),
    data && (data.displayStatus === 'sleeping' || data.displayStatus === 'interrupted')
      ? h('button', { type: 'button', className: 'am-btn tiny primary', 'data-action': 'resume-history',
          disabled: Boolean(props.pending), title: tr('swarm.openSwarmTitle'),
          onClick: () => props.onResume(props.swarmId) }, props.pending || tr('swarm.openSwarm'))
      : null,
  );
  if (!data) return h(React.Fragment, null, header, notice);
  const { swarm, members } = data.snapshot;
  const member = members.find((m) => m.name === name);
  const versions = new Set((member?.sessionHistory || []).map((item) => item.version));
  if (member?.activeVersion) versions.add(member.activeVersion);
  if (!versions.size) versions.add(1);
  const choices = [...versions].sort((a, b) => b - a);
  const selected = version || member?.activeVersion || choices[0] || 1;
  const oldest = Math.min(...data.messages.map((post) => post.seq));
  return h(React.Fragment, null, header,
    h('div', { className: 'am-row-title', title: swarm.projectId },
      STATUS[data.displayStatus], ' · ', shorten(swarm.title || swarm.goal || swarm.id, 50)),
    h('div', { className: 'am-ctrl-group' },
      h('select', { className: 'am-select', 'aria-label': tr('swarm.archiveTabsAria'), value: name,
        onChange: (event) => { setName(event.target.value); setVersion(0); } },
        h('option', { value: '' }, tr('swarm.archiveBoardTab', { count: members.length })),
        ...members.map((m) => h('option', { key: m.name, value: m.name }, tr('swarm.archiveMemberTab', { name: m.name, adapter: m.adapterId }))),
      ),
      member ? h('select', { className: 'am-select', 'aria-label': tr('swarm.conversationVersionsAria'), value: selected,
        onChange: (event) => setVersion(Number(event.target.value)) },
        ...choices.map((v) => h('option', { key: v, value: v }, `v${v}`)),
      ) : null,
    ),
    member ? h(ArchiveTranscript, { key: `${name}:${selected}`, base, name, version: selected })
      : h('div', { className: 'am-dock-body', key: before || 'latest' },
          swarm.goal ? h('div', { style: textStyle }, tr('swarm.goalLine', { goal: swarm.goal })) : null,
          swarm.objective?.focus ? h('div', { style: textStyle }, tr('swarm.currentFocusLine', { focus: swarm.objective.focus })) : null,
          swarm.objective?.result ? h('div', { style: textStyle }, tr('swarm.resultLine', { result: swarm.objective.result })) : null,
          h('details', null, h('summary', null, tr('swarm.memberProgress', { count: members.length })),
            ...members.map((m) => h('div', { key: m.name, style: textStyle },
              `@${m.name} · ${STATUS_LABELS[m.state] || m.state} · ${m.lastSummary || m.scopeSummary || tr('swarm.noProgressSummary')}`,
            )),
          ),
          h('div', { className: 'am-ctrl-group' },
            button(tr('swarm.olderPosts'), () => setPages([...pages, oldest]), !data.hasMore || !Number.isFinite(oldest)),
            button(tr('swarm.newerPosts'), () => setPages(pages.slice(0, -1)), !pages.length),
          ),
          !data.messages.length ? h('div', { className: 'am-dim' }, tr('swarm.noPosts')) : null,
          ...data.messages.map((post) => h('div', { key: post.seq },
            h('div', { className: 'am-dim' }, `#${post.seq} · ${post.sender || tr('swarm.actorUser')} · ${POST_KIND_LABELS[post.kind] || post.kind} · ${timestamp(post.createdAt)}`),
            h('div', { style: textStyle }, post.body),
          )),
        ),
  );
}

function ArchiveTranscript({ base, name, version }: { base: string; name: string; version: number }) {
  const [pages, setPages] = React.useState<string[]>([]);
  const params = new URLSearchParams({ member: name, version: String(version), limit: '30' });
  const before = pages.at(-1);
  if (before) params.set('before', before);
  const { data, notice } = usePage<TranscriptPage>(`${base}/transcript?${params}`);
  if (!data) return notice;
  const next = data.nextBefore;
  return h('div', { className: 'am-dock-body', key: before || 'latest' },
    data.partial ? h('div', { className: 'am-notice-row', 'data-severity': 'warning' }, tr('swarm.archiveIncomplete')) : null,
    h('div', { className: 'am-ctrl-group' },
      button(tr('swarm.olderConversation'), () => { if (next) setPages([...pages, next]); }, !next),
      button(tr('swarm.newerConversation'), () => setPages(pages.slice(0, -1)), !pages.length),
    ),
    !data.items.length ? h('div', { className: 'am-dim' }, tr('swarm.versionNoSavedConversation')) : null,
    ...data.items.map((item, i) => h('div', { key: i },
      h('div', { className: 'am-dim' }, `${item.role} · ${timestamp(item.timestamp)}`),
      h('div', { style: textStyle }, item.text),
    )),
  );
}
