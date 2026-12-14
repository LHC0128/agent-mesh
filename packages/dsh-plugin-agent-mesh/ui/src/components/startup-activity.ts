import type { StartupSnapshot } from '../contracts.js';
import { h, React } from '../runtime.js';
import { useMeshStore } from '../store.js';
import { displayAdapterName } from '../marks.js';
import { StatusPill } from './common.js';

type Trace = StartupSnapshot['running'][number];
const stageNames: Record<Trace['stage'], string> = {
  queued: '排队', starting: '准备启动', connect: '建立连接', initialize: '初始化握手',
  'session/new': '创建会话', 'session/load': '恢复会话',
};
const sources = { interactive: '对话', swarm: '协同', warm: '预热' };
const outcomes = { succeeded: '启动成功', failed: '启动失败', cancelled: '已取消' };

const elapsed = (ms: number) => ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} 秒`;

function row(job: Trace, label: string, tone: string, tick: number, hint?: string) {
  return h('div', { key: job.id, className: 'am-row' },
    h('div', { className: 'am-row-text' },
      h('div', { className: 'am-row-title', style: { flexWrap: 'wrap', overflowWrap: 'anywhere' } },
        displayAdapterName(job.adapter),
        h('span', { className: 'am-tag' }, sources[job.priority]),
        job.memberName ? `@${job.memberName}` : null,
        h(StatusPill, { tone, label }),
        h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, elapsed(job.elapsedMs + tick)),
      ),
      hint ? h('div', { className: 'am-row-hint', style: { whiteSpace: 'normal' } }, hint) : null,
    ),
  );
}

function warmSummary(warm: StartupSnapshot['interactiveWarm'], tick: number, connected: boolean) {
  const mode = { economy: '节省资源', balanced: '均衡', responsive: '响应优先' }[warm.mode];
  const total = warm.hits + warm.misses;
  const rate = total ? `${Math.round(100 * warm.hits / total)}%（${warm.hits}/${total}）` : '暂无样本';
  return h('details', { style: { marginBottom: '8px' } },
    h('summary', { style: { cursor: 'pointer' } },
      `对话预热 · ${mode} · 空闲进程 ${warm.idle.length} · 准备中 ${warm.warming} · 命中率 ${rate}`,
      connected ? null : '（上次状态）'),
    h('p', { className: 'am-sub' },
      `上限 ${warm.limit} 个，可在「全局默认」修改。命中率统计本次运行中成功领取预热的次数占尝试领取次数的比例。`),
    ...warm.idle.map((entry, i) => h('div', { key: i, className: 'am-row' },
      h('div', { className: 'am-row-text' },
        h('div', { className: 'am-row-title' }, `${displayAdapterName(entry.adapter)} · ${i + 1}`),
        h('div', { className: 'am-row-hint', style: { whiteSpace: 'normal' } },
          `已空闲 ${elapsed(entry.idleMs + tick)} · 预计再保留 ${elapsed(Math.max(0, entry.retentionMs - entry.idleMs - tick))}`),
      ),
    )),
  );
}

export function StartupActivity() {
  const s = useMeshStore();
  const stats = s.startup;
  const [now, setNow] = React.useState(Date.now());
  const live = Boolean(stats?.running?.length || stats?.waiting?.length);
  const ticking = live || Boolean(stats?.interactiveWarm?.idle.length);
  const connected = s.sseState === 'open';
  React.useEffect(() => {
    if (!ticking || !connected) return;
    const timer = globalThis.setInterval(() => setNow(Date.now()), 1000);
    return () => globalThis.clearInterval(timer);
  }, [ticking, connected]);
  if (!stats || (!stats.interactiveWarm && !live && !stats.recent?.length)) return null;
  const tick = connected ? Math.max(0, now - (s.startupReceivedAt ?? now)) : 0;
  return h('section', { 'aria-label': '启动情况' },
    stats.interactiveWarm ? warmSummary(stats.interactiveWarm, tick, connected) : null,
    live ? h('div', { className: 'am-list', style: { maxHeight: '40vh', overflowY: 'auto' } },
      h('div', { className: 'am-row-title', role: 'status' },
        `启动中 ${stats.active} · 排队 ${stats.waiting.length + stats.omitted}`,
        connected ? null : '（连接中断，显示上次状态）'),
      ...stats.running.map((job) => row(job, stageNames[job.stage], 'warn', tick)),
      ...stats.waiting.map((job) => row(job, '排队中', 'warn', tick, job.blockedBy === 'adapter_limit'
        ? `同一智能体的启动名额已满（${stats.maxPerAdapter} 个）`
        : `全局启动名额已满（${stats.maxConcurrent} 个）`)),
      stats.omitted ? h('div', { className: 'am-sub' }, `还有 ${stats.omitted} 项排队中`) : null,
    ) : null,
    stats.recent.length ? h('details', null,
      h('summary', { style: { cursor: 'pointer' } }, `最近启动 (${stats.recent.length}) · ${displayAdapterName(stats.recent[0].adapter)} ${outcomes[stats.recent[0].outcome]}`),
      h('div', { className: 'am-list' }, ...stats.recent.map((job) => row(job, outcomes[job.outcome],
        job.outcome === 'failed' ? 'err' : job.outcome === 'succeeded' ? 'ok' : 'muted', 0,
        Object.entries(job.stageMs).map(([stage, ms]) => `${stageNames[stage as Trace['stage']]} ${elapsed(ms)}`).join(' · '),
      ))),
    ) : null,
  );
}
