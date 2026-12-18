/**
 * Swarm timeline context cues:
 *  - `MemberBriefCard`: shows the coordinator/parent's initial assignment at the top of a worker
 *    view, expanded by default and clamped beyond 4 lines with an inline toggle.
 *  - `SwarmWakeDivider`: a 1-line turn boundary showing what woke the coordinator or worker,
 *    expanding on click to reveal only the human-readable body of the triggering board posts.
 */
import type { AcpBackgroundProcess, SwarmMemberRecord } from '../contracts.js';
import type { AmChatMessage } from '../ui-composer-types.js';
import { apiJson } from '../api.js';
import { formatAgo } from '../host-ui.js';
import { h, React } from '../runtime.js';
import { AgentFace } from '../marks.js';
import { renderSystemAwareText } from './swarm-wrappers.js';
import { tr } from '../i18n/index.js';

const BRIEF_CLAMP_LINES = 4;
const BRIEF_CLAMP_CHARS = 240;

function isLongBrief(text: string): boolean {
  if (text.length > BRIEF_CLAMP_CHARS) return true;
  let lines = 1;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) {
      lines += 1;
      if (lines > BRIEF_CLAMP_LINES) return true;
    }
  }
  return false;
}

export function MemberBriefCard(props: {
  member: SwarmMemberRecord;
  members?: readonly SwarmMemberRecord[];
}) {
  const brief = props.member.brief?.trim() || '';
  if (props.member.role === 'coordinator' || !brief) return null;
  const long = isLongBrief(brief);
  const [expanded, setExpanded] = React.useState(false);
  const sender = props.member.spawnedBy || 'coordinator';
  const senderMember = props.members?.find((m) => m.name === sender);
  const clamped = long && !expanded;

  return h(
    'div',
    { className: 'am-brief-card', 'data-role': 'member-brief-card', 'data-clamped': String(clamped) },
    h(
      'div',
      { className: 'am-brief-head' },
      h(
        'span',
        { className: 'am-brief-sender' },
        senderMember ? h(AgentFace, { adapterId: senderMember.adapterId, size: 15 }) : null,
        h('span', null, tr('swarm.memberBriefFrom', { sender })),
      ),
      long
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-brief-toggle',
              'aria-expanded': String(expanded),
              onClick: () => setExpanded((v) => !v),
            },
            expanded ? tr('swarm.collapseText') : tr('swarm.expandFullText'),
          )
        : null,
    ),
    h(
      'div',
      { className: 'am-brief-body', 'data-clamped': String(clamped) },
      ...renderSystemAwareText(brief),
    ),
  );
}

function wakePostSender(sender: string): string {
  if (sender === 'user') return tr('swarm.wakeSenderUser');
  if (sender === 'system') return tr('swarm.wakeSenderSystem');
  return `@${sender}`;
}

export function SwarmWakeDivider(props: { message: AmChatMessage }) {
  const posts = props.message.wake?.posts ?? [];
  const expandable = posts.length > 0;
  const [open, setOpen] = React.useState(false);

  return h(
    'div',
    {
      className: 'am-wake-divider',
      role: 'separator',
      'data-role': 'swarm-wake-divider',
      'data-open': String(open),
    },
    h(
      'div',
      { className: 'am-wake-line' },
      expandable
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-wake-pill',
              'aria-expanded': String(open),
              onClick: () => setOpen((v) => !v),
            },
            h('span', { className: 'am-wake-bolt', 'aria-hidden': 'true' }, '⚡'),
            h('span', { className: 'am-wake-label' }, props.message.text),
            h('span', { className: 'am-wake-caret', 'aria-hidden': 'true' }, open ? '▾' : '▸'),
          )
        : h(
            'span',
            { className: 'am-wake-pill static' },
            h('span', { className: 'am-wake-bolt', 'aria-hidden': 'true' }, '⚡'),
            h('span', { className: 'am-wake-label' }, props.message.text),
          ),
    ),
    open && expandable
      ? h(
          'div',
          { className: 'am-wake-body', 'data-role': 'swarm-wake-body' },
          ...posts.map((post) =>
            h(
              'div',
              { key: `${post.seq}-${post.sender}`, className: 'am-wake-post' },
              h(
                'div',
                { className: 'am-wake-post-head' },
                post.adapterId ? h(AgentFace, { adapterId: post.adapterId, size: 14 }) : null,
                h('span', { className: 'am-wake-post-sender' }, wakePostSender(post.sender)),
                h('span', { className: 'am-wake-post-seq' }, `#${post.seq}`),
              ),
              h('div', { className: 'am-wake-post-text' }, ...renderSystemAwareText(post.body)),
            ),
          ),
        )
      : null,
  );
}

export interface AmBackgroundProcessGroup {
  memberName?: string;
  role?: 'coordinator' | 'worker';
  adapterId?: string;
  processes: AcpBackgroundProcess[];
}

export function useSwarmBackgroundProcesses(swarmId: string | null) {
  const [groups, setGroups] = React.useState<AmBackgroundProcessGroup[]>([]);
  const [refreshing, setRefreshing] = React.useState(false);
  const fetchOnce = (force: boolean, signal?: AbortSignal) => {
    if (!swarmId) return;
    if (force) setRefreshing(true);
    void apiJson<{ members?: AmBackgroundProcessGroup[] }>(
      `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/processes${force ? '?refresh=1' : ''}`,
      signal ? { signal } : undefined,
    )
      .then((res) => {
        if (signal?.aborted) return;
        setGroups(Array.isArray(res?.members) ? res.members : []);
      })
      .catch(() => {})
      .finally(() => {
        if (force && !signal?.aborted) setRefreshing(false);
      });
  };

  React.useEffect(() => {
    if (!swarmId) {
      setGroups((prev) => (prev.length ? [] : prev));
      return undefined;
    }
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    fetchOnce(false, controller?.signal);
    const timer = globalThis.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchOnce(false, controller?.signal);
    }, 8000);
    return () => {
      globalThis.clearInterval(timer);
      controller?.abort();
    };
  }, [swarmId]);

  return { groups, refreshing, refresh: () => fetchOnce(true) };
}

export function useSessionBackgroundProcesses(sessionId: string | null) {
  const [processes, setProcesses] = React.useState<AcpBackgroundProcess[]>([]);
  const [refreshing, setRefreshing] = React.useState(false);
  const fetchOnce = (force: boolean, signal?: AbortSignal) => {
    if (!sessionId) return;
    if (force) setRefreshing(true);
    void apiJson<{ processes?: AcpBackgroundProcess[] }>(
      `/agent-mesh/api/sessions/${encodeURIComponent(sessionId)}/processes${force ? '?refresh=1' : ''}`,
      signal ? { signal } : undefined,
    )
      .then((res) => {
        if (signal?.aborted) return;
        setProcesses(Array.isArray(res?.processes) ? res.processes : []);
      })
      .catch(() => {})
      .finally(() => {
        if (force && !signal?.aborted) setRefreshing(false);
      });
  };

  React.useEffect(() => {
    if (!sessionId) {
      setProcesses((prev) => (prev.length ? [] : prev));
      return undefined;
    }
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    fetchOnce(false, controller?.signal);
    const timer = globalThis.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchOnce(false, controller?.signal);
    }, 10000);
    return () => {
      globalThis.clearInterval(timer);
      controller?.abort();
    };
  }, [sessionId]);

  return { processes, refreshing, refresh: () => fetchOnce(true) };
}

export function BackgroundProcessesStrip(props: {
  groups: readonly AmBackgroundProcessGroup[];
  showHibernateHint?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const activeGroups = props.groups.filter((g) => g.processes.length > 0);
  const total = activeGroups.reduce((sum, g) => sum + g.processes.length, 0);
  const [open, setOpen] = React.useState(true);
  if (total === 0) return null;

  return h(
    'div',
    { className: 'am-bg-procs', 'data-role': 'background-processes-strip', 'data-open': String(open) },
    h(
      'div',
      { className: 'am-bg-procs-head' },
      h(
        'button',
        {
          type: 'button',
          className: 'am-bg-procs-toggle',
          'aria-expanded': String(open),
          onClick: () => setOpen((v) => !v),
        },
        h('span', { className: 'am-bg-procs-dot', 'aria-hidden': 'true' }),
        h('span', { className: 'am-bg-procs-title' }, tr('swarm.bgProcessesTitle', { count: total })),
        props.showHibernateHint
          ? h('span', { className: 'am-bg-procs-badge' }, tr('swarm.bgHibernatePaused'))
          : null,
        h('span', { className: 'am-wake-caret', 'aria-hidden': 'true' }, open ? '▾' : '▸'),
      ),
      props.onRefresh
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny',
              disabled: Boolean(props.refreshing),
              onClick: props.onRefresh,
            },
            tr('swarm.bgRefresh'),
          )
        : null,
    ),
    open
      ? h(
          'div',
          { className: 'am-bg-procs-list' },
          ...activeGroups.flatMap((group) =>
            group.processes.map((proc) =>
              h(
                'div',
                { key: `${group.memberName || 'session'}-${proc.pid}`, className: 'am-bg-proc-row', title: proc.commandLine },
                group.memberName
                  ? h(
                      'span',
                      { className: 'am-bg-proc-owner' },
                      group.adapterId ? h(AgentFace, { adapterId: group.adapterId, size: 14 }) : null,
                      h(
                        'span',
                        null,
                        group.role === 'coordinator'
                          ? `@${group.memberName} (${tr('swarm.bgRoleCoordinator')})`
                          : `@${group.memberName}`,
                      ),
                    )
                  : null,
                h('span', { className: 'am-bg-proc-name' }, proc.name || 'process'),
                h('span', { className: 'am-bg-proc-pid' }, tr('swarm.bgPidLabel', { pid: proc.pid })),
                proc.startedAt ? h('span', { className: 'am-bg-proc-age' }, formatAgo(proc.startedAt)) : null,
                h('span', { className: 'am-bg-proc-cmd' }, proc.commandLine),
              ),
            ),
          ),
        )
      : null,
  );
}
