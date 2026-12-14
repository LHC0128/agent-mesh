import { apiJson, describeError } from '../api.js';
import type { SwarmMetricsView } from '../contracts.js';
import { h, React } from '../runtime.js';
import type { AmNode } from '../ui-types.js';

type Counts = SwarmMetricsView['runtime']['totals'];
const count = (value: number) => value.toLocaleString('zh-CN');

function usage(row: Counts): string {
  if (!row.reportedUsage) return row.zeroUsageTurns ? '用量未知' : '未上报';
  const total = count(row.reportedUsage.totalTokens);
  return row.usageTurns < row.attempts ? `${total}（${row.usageTurns}/${row.attempts} 回合）` : total;
}

function stat(label: string, value: string): AmNode {
  return h('div', null, h('dt', null, label), h('dd', null, value));
}

function timing(t: Counts): AmNode {
  const average = (ms: number, n: number) => n ? `${count(Math.round(ms / n))} ms（${n} 次）` : '暂无样本';
  return h('details', { className: 'am-eff-note' },
    h('summary', null, '分阶段耗时 · 平均值'),
    h('div', null, `会话获取：${average(t.startupMs, t.startups)}`),
    h('div', null, `调度到发送：${average(t.dispatchMs, t.dispatches)}`),
    h('div', null, `发送到首事件：${average(t.firstEventMs, t.firstEvents)}`),
    h('div', null, `工具占用：${average(t.toolBusyMs, t.toolTurns)}`),
    h('div', null, '首事件含思考、文字或工具活动。工具按有调用的回合计，回合内重叠时间只算一次。各项不可相加。'),
  );
}

function snapshot({ runtime, reviews }: SwarmMetricsView): AmNode {
  const { totals: t } = runtime;
  const posts = t.posts + t.foldedPosts;
  const folded = posts ? t.foldedPosts / posts : 0;
  const started = new Date(runtime.startedAt).toLocaleString('zh-CN', { hour12: false });
  const members = [...runtime.members].sort((a, b) => b.promptChars - a.promptChars);
  return h(React.Fragment, null,
    h('div', { className: 'am-eff-note' }, `本次运行自 ${started} 起，冷恢复后重新计数。`),
    h('dl', { className: 'am-eff-stats' },
      stat('执行回合', count(t.attempts)), stat('提示字符', count(t.promptChars)),
      stat('单轮峰值', count(t.peakPromptChars)),
    ),
    h('div', null, `回合返回 ${t.completed} · 进行中 ${t.inFlight} · 取消 ${t.cancelled} · 失败 ${t.failed}`),
    t.failedToolCalls ? h('div', { className: 'am-eff-warning' },
      `工具调用失败 ${count(t.failedToolCalls)} 次。回合返回不代表任务成功，请查看执行日志。`) : null,
    timing(t),
    t.attempts ? h(React.Fragment, null,
      h('div', { className: 'am-eff-title' }, '成员开销', h('span', null, '按提示字符降序')),
      h('table', { 'aria-label': '成员开销' },
        h('thead', null, h('tr', null, ...['成员', '回合', '提示字符', 'Token'].map(label =>
          h('th', { key: label, scope: 'col' }, label)))),
        h('tbody', null, ...members.map(m => h('tr', { key: m.name },
          h('th', { scope: 'row' }, m.name, m.role === 'coordinator' ? h('small', null, '协调者') : null),
          h('td', null, count(m.attempts)),
          h('td', null, count(m.promptChars),
            h('div', { className: 'am-eff-track', 'aria-hidden': true },
              h('div', { style: { width: `${100 * m.promptChars / (members[0].promptChars || 1)}%` } }))),
          h('td', null, usage(m)),
        ))),
      ),
      h('div', { className: 'am-eff-note' }, t.reportedUsage
        ? `已上报 ${usage(t)} Token · 输入 ${count(t.reportedUsage.inputTokens)} / 输出 ${count(t.reportedUsage.outputTokens)}`
        : t.zeroUsageTurns ? '没有可用的 Token 统计。' : 'Token 未上报，提示字符数不代表用量。'),
      t.zeroUsageTurns ? h('div', { className: 'am-eff-note' },
        `${count(t.zeroUsageTurns)} 个回合返回全零用量，未计入统计，不代表免费。`) : null,
      h('div', { className: 'am-eff-title' }, '看板消息', h('span', null, posts ? `折叠 ${Math.round(folded * 100)}%` : '暂无消息')),
      posts ? h('div', { className: 'am-eff-track', 'aria-hidden': true },
        h('div', { style: { width: `${100 * folded}%` } })) : null,
      posts ? h('div', null, `投递 ${count(t.posts)} 条 · 折叠 ${count(t.foldedPosts)} 条（${count(t.foldedBodyChars)} 字符）`) : null,
    ) : h('div', { className: 'am-eff-note' }, '本次运行还没有执行回合。'),
    h('div', { className: 'am-eff-title' }, '任务验收', h('span', null, '看板历史')),
    !reviews.completeHistory ? h('div', { className: 'am-eff-warning' }, '看板历史不完整，以下仅统计可读记录。') : null,
    reviews.assigned ? h(React.Fragment, null,
      h('dl', { className: 'am-eff-stats' },
        stat('通过 / 分配', `${reviews.passed} / ${reviews.assigned}`),
        stat('待完成', count(reviews.pending)), stat('退回次数', count(reviews.returned)),
      ),
      h('div', null, `送审 ${reviews.submitted} 次 · 首次通过 ${reviews.firstPass} 项 · 返工后通过 ${reviews.passedAfterRework} 项`),
    ) : h('div', { className: 'am-eff-note' }, '暂无正式验收任务。'),
    reviews.undelivered ? h('div', { className: 'am-eff-warning' }, `有 ${reviews.undelivered} 次交接未送达`) : null,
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
        setState({ data, updated: new Date().toLocaleTimeString('zh-CN', { hour12: false }), busy: false });
      } catch (error) {
        if (signal.aborted) return;
        const message = describeError(error, '无法读取协作效率');
        setState(prev => ({ ...prev, busy: false, error: message }));
      }
    };
    void load();
    return () => controller.abort();
  }, [swarmId, refresh]);

  return h('section', { className: 'am-eff', 'aria-label': '协作效率', 'aria-busy': state.busy },
    h('div', { className: 'am-eff-line' },
      h('span', { role: 'status' }, state.updated ? `上次更新 ${state.updated}` : state.busy ? '正在读取统计…' : '协作效率'),
      h('button', { type: 'button', className: 'am-btn tiny', disabled: state.busy,
        onClick: () => {
          setState(prev => ({ ...prev, busy: true, error: undefined }));
          setRefresh(n => n + 1);
        },
      }, state.busy ? '读取中…' : state.error ? '重试' : '刷新'),
    ),
    state.error ? h('div', { role: 'alert', className: 'am-eff-warning' }, state.error,
      state.data ? '，仍显示上次结果。' : '') : null,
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
      full ? tabButton('activity', '实时过程') : tabButton('graph', '工作图'),
      tabButton('board', `看板 (${boardCount})`),
      h('button', { type: 'button', className: 'am-eff-toggle', 'aria-expanded': open,
        onClick: () => setOpen(value => !value),
      }, '协作效率'),
    ),
    open ? h(EfficiencyPanel, { key: swarmId, swarmId }) : null,
  );
}
