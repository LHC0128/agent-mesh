import type { StartupSnapshot } from '../contracts.js';
import { h, React } from '../runtime.js';
import { useMeshStore } from '../store.js';
import { displayAdapterName } from '../marks.js';
import { StatusPill } from './common.js';
import { tr } from '../i18n/index.js';
import { tagLabel } from '../host-ui.js';

type Trace = StartupSnapshot['running'][number];
const stageNames: Record<Trace['stage'], string> = {
  get queued() { return tr('settings.phaseQueued'); },
  get starting() { return tr('settings.phaseStarting'); },
  get connect() { return tr('settings.phaseConnect'); },
  get initialize() { return tr('settings.phaseInitialize'); },
  get 'session/new'() { return tr('settings.phaseSessionNew'); },
  get 'session/load'() { return tr('settings.phaseSessionLoad'); },
  get 'session/resume'() { return tr('settings.phaseSessionResume'); },
};
const sources = {
  get interactive() { return tr('settings.purposeInteractive'); },
  get swarm() { return tr('settings.purposeSwarm'); },
  get warm() { return tr('settings.purposeWarm'); },
};
const outcomes = {
  get succeeded() { return tr('settings.outcomeSucceeded'); },
  get failed() { return tr('settings.outcomeFailed'); },
  get cancelled() { return tr('settings.outcomeCancelled'); },
};

const elapsed = (ms: number) => ms < 1000 ? `${ms} ms` : tr('settings.seconds', { value: (ms / 1000).toFixed(1) });

function row(job: Trace, label: string, tone: string, tick: number, hint?: string) {
  return h('div', { key: job.id, className: 'am-row' },
    h('div', { className: 'am-row-text' },
      h('div', { className: 'am-row-title', style: { flexWrap: 'wrap', overflowWrap: 'anywhere' } },
        displayAdapterName(job.adapter),
        tagLabel(sources[job.priority]),
        job.memberName ? `@${job.memberName}` : null,
        h(StatusPill, { tone, label }),
        h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, elapsed(job.elapsedMs + tick)),
      ),
      hint ? h('div', { className: 'am-row-hint', style: { whiteSpace: 'normal' } }, hint) : null,
    ),
  );
}

function warmSummary(warm: StartupSnapshot['interactiveWarm'], tick: number, connected: boolean) {
  const mode = { economy: tr('settings.warmEconomy'), balanced: tr('settings.warmBalanced'), responsive: tr('settings.warmResponsive') }[warm.mode];
  const total = warm.hits + warm.misses;
  const rate = total ? tr('settings.hitRate', { percent: Math.round(100 * warm.hits / total), hits: warm.hits, total }) : tr('settings.noSamples');
  return h('details', { style: { marginBottom: '8px' } },
    h('summary', { style: { cursor: 'pointer' } },
      tr('settings.warmSummary', { mode, idle: warm.idle.length, warming: warm.warming, rate }),
      connected ? null : tr('settings.lastStateSuffix')),
    h('p', { className: 'am-sub' },
      tr('settings.warmLimitHint', { limit: warm.limit })),
    ...warm.idle.map((entry, i) => h('div', { key: i, className: 'am-row' },
      h('div', { className: 'am-row-text' },
        h('div', { className: 'am-row-title' }, `${displayAdapterName(entry.adapter)} · ${i + 1}`),
        h('div', { className: 'am-row-hint', style: { whiteSpace: 'normal' } },
          tr('settings.warmIdleEntry', { idle: elapsed(entry.idleMs + tick), remaining: elapsed(Math.max(0, entry.retentionMs - entry.idleMs - tick)) })),
      ),
    )),
  );
}

export function StartupActivity() {
  const { startup: stats, startupReceivedAt, sseState } = useMeshStore((s) => ({
    startup: s.startup,
    startupReceivedAt: s.startupReceivedAt,
    sseState: s.sseState,
  }));
  const [now, setNow] = React.useState(Date.now());
  const live = Boolean(stats?.running?.length || stats?.waiting?.length);
  const ticking = live || Boolean(stats?.interactiveWarm?.idle.length);
  const connected = sseState === 'open';
  React.useEffect(() => {
    if (!ticking || !connected) return;
    const timer = globalThis.setInterval(() => setNow(Date.now()), 1000);
    return () => globalThis.clearInterval(timer);
  }, [ticking, connected]);
  if (!stats || (!stats.interactiveWarm && !live && !stats.recent?.length)) return null;
  const tick = connected ? Math.max(0, now - (startupReceivedAt ?? now)) : 0;
  const latest = stats.recent[0];
  return h('section', { 'aria-label': tr('settings.startupAria') },
    stats.interactiveWarm ? warmSummary(stats.interactiveWarm, tick, connected) : null,
    live ? h('div', { className: 'am-list', style: { maxHeight: '40vh', overflowY: 'auto' } },
      h('div', { className: 'am-row-title', role: 'status' },
        tr('settings.startupSummary', { active: stats.active, queued: stats.waiting.length + stats.omitted }),
        connected ? null : tr('settings.disconnectedLastState')),
      ...stats.running.map((job) => row(job, stageNames[job.stage], 'warn', tick)),
      ...stats.waiting.map((job) => row(job, tr('common.statusQueued'), 'warn', tick, job.blockedBy === 'adapter_limit'
        ? tr('settings.adapterSlotsFull', { max: stats.maxPerAdapter })
        : tr('settings.globalSlotsFull', { max: stats.maxConcurrent }))),
      stats.omitted ? h('div', { className: 'am-sub' }, tr('settings.moreQueued', { count: stats.omitted })) : null,
    ) : null,
    latest ? h('details', null,
      h('summary', { style: { cursor: 'pointer' } }, tr('settings.recentStarts', { count: stats.recent.length, agent: displayAdapterName(latest.adapter), outcome: outcomes[latest.outcome] })),
      h('div', { className: 'am-list' }, ...stats.recent.map((job) => row(job, outcomes[job.outcome],
        job.outcome === 'failed' ? 'err' : job.outcome === 'succeeded' ? 'ok' : 'muted', 0,
        Object.entries(job.stageMs).map(([stage, ms]) => `${stageNames[stage as Trace['stage']]} ${elapsed(ms)}`).join(' · '),
      ))),
    ) : null,
  );
}
