/**
 * Interrupted-swarm recovery panel: the single explicit "mount it back" entry point, plus the
 * worktree diagnostics a mounted graph must show before any node is continued.
 */
import { h } from '../runtime.js';
import { shorten, StatusPill } from './common.js';
import type { RecoveredSwarmView, SwarmColdResumeView, SwarmWorktreeHealth } from '../contracts.js';

export interface SwarmRecoveredListProps {
  recovered: RecoveredSwarmView[];
  pending: string;
  onResume: (view: RecoveredSwarmView) => void;
}

/** Lists every scanned-but-unmounted swarm. The scan is read-only; only the button mounts one. */
export function SwarmRecoveredList(props: SwarmRecoveredListProps) {
  const items = props.recovered || [];
  if (items.length === 0) return null;
  const busy = props.pending === '恢复到工作图';
  return h(
    'div',
    { className: 'am-proposal-panel', 'data-role': 'recovered-swarms' },
    h(
      'div',
      { className: 'am-proposal-head' },
      h('span', { className: 'am-topo-label' }, `中断的协同 ${items.length}`),
      h('span', { className: 'am-dim' }, '重启后不会自动拉起进程；恢复只重新挂载状态、成员与留言板'),
    ),
    ...items.map((view) =>
      h(
        'div',
        {
          key: view.swarmId,
          className: 'am-recovered-card',
          'data-swarm-id': view.swarmId,
        },
        h(
          'div',
          { className: 'am-row-title', style: { flexWrap: 'wrap' } },
          shorten(view.title || view.goal || view.swarmId, 40),
          h(StatusPill, { status: view.status, tone: 'warn', label: '已中断' }),
          h(
            'span',
            { className: 'am-dim' },
            `${view.memberCount} 成员 · 留言 #${view.boardHeadSeq} · 原状态 ${view.status}`,
          ),
        ),
        view.goal
          ? h('div', { className: 'am-proposal-brief' }, shorten(view.goal, 200))
          : null,
        h(
          'div',
          { className: 'am-row-hint' },
          `中断于 ${view.updatedAt} · ${view.swarmId} · ${view.filePath}`,
        ),
        h(
          'div',
          { className: 'am-ctrl-group' },
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny primary',
              'data-action': 'resume-recovered',
              disabled: busy,
              title: '重新挂载成员名册、留言板与仍存在的 Worktree；不会启动任何 ACP 进程或发送模型请求',
              onClick: () => props.onResume(view),
            },
            busy ? '恢复中…' : '恢复到工作图',
          ),
        ),
      ),
    ),
  );
}

export interface SwarmWorktreeHealthRowsProps {
  health: Record<string, SwarmWorktreeHealth> | undefined;
}

/** Warning rows for every worktree the cold resume could not validate. Missing is never hidden. */
export function SwarmWorktreeHealthRows(props: SwarmWorktreeHealthRowsProps) {
  const entries = Object.entries(props.health || {}).filter(([, health]) => health.state !== 'ok');
  if (entries.length === 0) return null;
  return h(
    'div',
    { 'data-role': 'worktree-health', style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
    ...entries.map(([name, health]) =>
      h(
        'div',
        {
          key: name,
          className: 'am-notice-row',
          'data-severity': 'warning',
          'data-member': name,
          'data-health': health.state,
        },
        `@${name} 的工作树${health.state === 'missing' ? '缺失' : '无效'}：${health.message || '未提供诊断'}（不会静默改用主目录）`,
      ),
    ),
  );
}

export interface SwarmColdResumeNoticeProps {
  coldResume: SwarmColdResumeView | undefined;
}

/** One-line mount summary so the operator knows the roster was parked, not resumed. */
export function SwarmColdResumeNotice(props: SwarmColdResumeNoticeProps) {
  if (!props.coldResume) return null;
  return h(
    'div',
    { className: 'am-notice-row', 'data-severity': 'info', 'data-role': 'cold-resume' },
    `已冷恢复：${props.coldResume.archivedSessions} 个旧会话归档至 sessionHistory，所有非终止成员停驻为 waiting；点「继续」或发送消息才会拉起新会话。`,
  );
}
