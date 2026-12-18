import { apiJson, describeError } from '../api.js';
import type { SwarmMetricsView } from '../contracts.js';
import { h, React } from '../runtime.js';
import type { AmNode } from '../ui-types.js';
import { intlLocale, tr } from '../i18n/index.js';

type Counts = SwarmMetricsView['runtime']['totals'];
const count = (value: number) => value.toLocaleString(intlLocale());

function usage(row: Counts): string {
  if (!row.reportedUsage) return row.zeroUsageTurns ? tr('swarm.usageUnknown') : tr('swarm.usageNotReported');
  const total = count(row.reportedUsage.totalTokens);
  return row.usageTurns < row.attempts ? tr('swarm.usageWithTurns', { total, turns: row.usageTurns, attempts: row.attempts }) : total;
}

function stat(label: string, value: string): AmNode {
  return h('div', null, h('dt', null, label), h('dd', null, value));
}

function timing(t: Counts): AmNode {
  const average = (ms: number, n: number) => n ? tr('swarm.averageMs', { ms: count(Math.round(ms / n)), n }) : tr('settings.noSamples');
  return h('details', { className: 'am-eff-note' },
    h('summary', null, tr('swarm.timingHeader')),
    h('div', null, tr('swarm.timingSession', { value: average(t.startupMs, t.startups) })),
    h('div', null, tr('swarm.timingDispatch', { value: average(t.dispatchMs, t.dispatches) })),
    h('div', null, tr('swarm.timingFirstEvent', { value: average(t.firstEventMs, t.firstEvents) })),
    h('div', null, tr('swarm.timingTool', { value: average(t.toolBusyMs, t.toolTurns) })),
    h('div', null, tr('swarm.timingNote')),
  );
}

function snapshot({ runtime, reviews }: SwarmMetricsView): AmNode {
  const { totals: t } = runtime;
  const posts = t.posts + t.foldedPosts;
  const folded = posts ? t.foldedPosts / posts : 0;
  const started = new Date(runtime.startedAt).toLocaleString(intlLocale(), { hour12: false });
  const members = [...runtime.members].sort((a, b) => b.promptChars - a.promptChars);
  return h(React.Fragment, null,
    h('div', { className: 'am-eff-note' }, tr('swarm.runSince', { started })),
    h('dl', { className: 'am-eff-stats' },
      stat(tr('swarm.statAttempts'), count(t.attempts)), stat(tr('swarm.statPromptChars'), count(t.promptChars)),
      stat(tr('swarm.statPeak'), count(t.peakPromptChars)),
    ),
    h('div', null, tr('swarm.turnOutcomes', { completed: t.completed, inFlight: t.inFlight, cancelled: t.cancelled, failed: t.failed })),
    t.failedToolCalls ? h('div', { className: 'am-eff-warning' },
      tr('swarm.toolFailures', { count: count(t.failedToolCalls) })) : null,
    timing(t),
    t.attempts ? h(React.Fragment, null,
      h('div', { className: 'am-eff-title' }, tr('swarm.memberCost'), h('span', null, tr('swarm.sortedByPromptChars'))),
      h('table', { 'aria-label': tr('swarm.memberCost') },
        h('thead', null, h('tr', null, ...[tr('swarm.roleMember'), tr('swarm.colTurns'), tr('swarm.statPromptChars'), 'Token'].map(label =>
          h('th', { key: label, scope: 'col' }, label)))),
        h('tbody', null, ...members.map(m => h('tr', { key: m.name },
          h('th', { scope: 'row' }, m.name, m.role === 'coordinator' ? h('small', null, tr('swarm.roleCoordinator')) : null),
          h('td', null, count(m.attempts)),
          h('td', null, count(m.promptChars),
            h('div', { className: 'am-eff-track', 'aria-hidden': true },
              h('div', { style: { width: `${100 * m.promptChars / (members[0]?.promptChars || 1)}%` } }))),
          h('td', null, usage(m)),
        ))),
      ),
      h('div', { className: 'am-eff-note' }, t.reportedUsage
        ? tr('swarm.tokensReported', { total: usage(t), input: count(t.reportedUsage.inputTokens), output: count(t.reportedUsage.outputTokens) })
        : t.zeroUsageTurns ? tr('swarm.noTokenStats') : tr('swarm.tokensNotReported')),
      t.zeroUsageTurns ? h('div', { className: 'am-eff-note' },
        tr('swarm.zeroUsageTurns', { count: count(t.zeroUsageTurns) })) : null,
      h('div', { className: 'am-eff-title' }, tr('swarm.boardMessages'), h('span', null, posts ? tr('swarm.foldedPercent', { percent: Math.round(folded * 100) }) : tr('swarm.noMessages'))),
      posts ? h('div', { className: 'am-eff-track', 'aria-hidden': true },
        h('div', { style: { width: `${100 * folded}%` } })) : null,
      posts ? h('div', null, tr('swarm.postsDelivered', { posts: count(t.posts), folded: count(t.foldedPosts), chars: count(t.foldedBodyChars) })) : null,
    ) : h('div', { className: 'am-eff-note' }, tr('swarm.noTurnsYet')),
    h('div', { className: 'am-eff-title' }, tr('swarm.taskReviews'), h('span', null, tr('swarm.boardHistory'))),
    !reviews.completeHistory ? h('div', { className: 'am-eff-warning' }, tr('swarm.boardHistoryIncomplete')) : null,
    reviews.assigned ? h(React.Fragment, null,
      h('dl', { className: 'am-eff-stats' },
        stat(tr('swarm.passedAssigned'), `${reviews.passed} / ${reviews.assigned}`),
        stat(tr('swarm.pendingCount'), count(reviews.pending)), stat(tr('swarm.returnedCount'), count(reviews.returned)),
      ),
      h('div', null, tr('swarm.reviewSummary', { submitted: reviews.submitted, firstPass: reviews.firstPass, afterRework: reviews.passedAfterRework })),
    ) : h('div', { className: 'am-eff-note' }, tr('swarm.noFormalReviews')),
    reviews.undelivered ? h('div', { className: 'am-eff-warning' }, tr('swarm.undeliveredHandoffs', { count: reviews.undelivered })) : null,
  );
}

interface SnapshotState {
  data?: SwarmMetricsView;
  updated?: string;
  error?: string;
  busy: boolean;
}

/** Mounted only while expanded. The parent keys this subtree by swarm id. */
function EfficiencyPanel({ swarmId }: { swarmId: string }): AmNode {
  const [refresh, setRefresh] = React.useState(0);
  const [state, setState] = React.useState<SnapshotState>({ busy: true });
  React.useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      try {
        const data = await apiJson<SwarmMetricsView>(
          `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/metrics`, { signal },
        );
        if (signal.aborted) return;
        if (data?.swarmId !== swarmId || !data.runtime?.totals || !Array.isArray(data.runtime.members) || !data.reviews) {
          throw new Error('Invalid metrics response');
        }
        setState({ data, updated: new Date().toLocaleTimeString(intlLocale(), { hour12: false }), busy: false });
      } catch (error) {
        if (signal.aborted) return;
        const message = describeError(error, tr('swarm.metricsLoadFailed'));
        setState(prev => ({ ...prev, busy: false, error: message }));
      }
    };
    void load();
    return () => controller.abort();
  }, [swarmId, refresh]);

  return h('section', { className: 'am-eff', 'aria-label': tr('swarm.efficiency'), 'aria-busy': state.busy },
    h('div', { className: 'am-eff-line' },
      h('span', { role: 'status' }, state.updated ? tr('swarm.lastUpdated', { time: state.updated }) : state.busy ? tr('swarm.loadingStats') : tr('swarm.efficiency')),
      h('button', { type: 'button', className: 'am-btn tiny', disabled: state.busy,
        onClick: () => {
          setState(prev => ({ ...prev, busy: true, error: undefined }));
          setRefresh(n => n + 1);
        },
      }, state.busy ? tr('swarm.loadingEllipsis') : state.error ? tr('common.retry') : tr('common.refresh')),
    ),
    state.error ? h('div', { role: 'alert', className: 'am-eff-warning' }, state.error,
      state.data ? tr('swarm.stillShowingLast') : '') : null,
    state.data ? snapshot(state.data) : null,
  );
}

interface HeaderProps {
  swarmId: string;
  full: boolean;
  boardCount: number;
  tab: string;
  setTab: (tab: string) => void;
}

export function SwarmPaneHeader({ swarmId, full, boardCount, tab, setTab }: HeaderProps): AmNode {
  const [open, setOpen] = React.useState(false);
  const tabButton = (id: string, label: string) => h('button', {
    type: 'button', className: 'am-tab', 'data-active': String(tab === id), onClick: () => setTab(id),
  }, label);
  return h(React.Fragment, null,
    h('div', { className: 'am-dock-tabs' },
      full ? tabButton('activity', tr('swarm.liveActivity')) : tabButton('graph', tr('swarm.workGraph')),
      tabButton('board', tr('swarm.boardTab', { count: boardCount })),
      h('button', { type: 'button', className: 'am-eff-toggle', 'aria-expanded': open,
        onClick: () => setOpen(value => !value),
      }, tr('swarm.efficiency')),
    ),
    open ? h(EfficiencyPanel, { key: swarmId, swarmId }) : null,
  );
}
