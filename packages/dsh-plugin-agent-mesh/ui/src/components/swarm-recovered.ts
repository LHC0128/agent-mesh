/**
 * Interrupted-swarm recovery panel: the single explicit "mount it back" entry point, plus the
 * worktree diagnostics a mounted graph must show before any node is continued.
 */
import { h } from '../runtime.js';
import { shorten, StatusPill } from './common.js';
import type { RecoveredSwarmView, SwarmColdResumeView, SwarmWorktreeHealth } from '../contracts.js';
import { tr } from '../i18n/index.js';

export interface SwarmRecoveredListProps {
  recovered: RecoveredSwarmView[];
  pending: string;
  onResume: (view: RecoveredSwarmView) => void;
}

/** Lists every scanned-but-unmounted swarm. The scan is read-only; only the button mounts one. */
export function SwarmRecoveredList(props: SwarmRecoveredListProps) {
  const items = props.recovered || [];
  if (items.length === 0) return null;
  const busy = props.pending === tr('swarm.restoreToGraph');
  return h(
    'div',
    { className: 'am-proposal-panel', 'data-role': 'recovered-swarms' },
    h(
      'div',
      { className: 'am-proposal-head' },
      h('span', { className: 'am-topo-label' }, tr('swarm.interruptedSwarms', { count: items.length })),
      h('span', { className: 'am-dim' }, tr('swarm.interruptedHint')),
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
          h(StatusPill, { status: view.status, tone: 'warn', label: tr('swarm.interruptedPill') }),
          h(
            'span',
            { className: 'am-dim' },
            tr('swarm.interruptedMeta', { members: view.memberCount, seq: view.boardHeadSeq, status: view.status }),
          ),
        ),
        view.goal
          ? h('div', { className: 'am-proposal-brief' }, shorten(view.goal, 200))
          : null,
        h('details', { className: 'am-row-hint', style: { overflowWrap: 'anywhere' } },
          h('summary', { style: { cursor: 'pointer' } }, view.updatedAt),
          tr('swarm.interruptedAt', { time: view.updatedAt, id: view.swarmId, file: view.filePath })),
        h(
          'div',
          { className: 'am-ctrl-group' },
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny primary',
              'data-action': 'resume-recovered',
              disabled: Boolean(props.pending),
              title: tr('swarm.restoreTitle'),
              onClick: () => props.onResume(view),
            },
            busy ? tr('swarm.restoring') : tr('swarm.restoreToGraph'),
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
        tr('swarm.worktreeHealth', {
          name,
          problem: health.state === 'missing' ? tr('swarm.worktreeMissing') : tr('swarm.worktreeInvalid'),
          detail: health.message || tr('swarm.worktreeNoDiagnosis'),
        }),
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
    tr('swarm.coldResumed', { count: props.coldResume.archivedSessions }),
  );
}
