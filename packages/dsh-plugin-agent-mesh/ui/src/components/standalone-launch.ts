/**
 * "Start & history" view of the standalone page: the start form above the history of every
 * project. Starting or restoring a swarm hands the operator back to the workbench.
 */
import { h, React } from '../runtime.js';
import { tr } from '../i18n/index.js';
import { store } from '../store.js';
import { SwarmStartForm } from './board.js';
import { SwarmArchive } from './swarm-archive.js';

export function StandaloneLaunch(props: { onOpenWorkbench: () => void }) {
  const [pending, setPending] = React.useState('');

  const resume = (id: string) => {
    if (pending) return;
    const label = tr('swarm.restoreToGraph');
    setPending(label);
    void store.resumeRecoveredSwarm(id).then(
      () => {
        store.clearErrors(label);
        props.onOpenWorkbench();
      },
      (error: unknown) => store.reportServerError(label, error, {}),
    ).finally(() => setPending(''));
  };

  return h(
    'div',
    { className: 'am-board-scroll am-root' },
    h(
      'div',
      { className: 'am-board am-standalone-launch' },
      h('section', { className: 'am-standalone-section' },
        h('h2', { className: 'am-h2' }, tr('host.launchStartTitle')),
        h(SwarmStartForm),
      ),
      h('section', { className: 'am-standalone-section am-swarm' },
        h(SwarmArchive, { projectId: '', pending, onResume: resume }),
      ),
    ),
  );
}
