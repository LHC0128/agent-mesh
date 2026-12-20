/** Worktree diagnostics of a swarm that was opened again. */
import { h } from '../runtime.js';
import type { SwarmWorktreeHealth } from '../contracts.js';
import { tr } from '../i18n/index.js';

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

