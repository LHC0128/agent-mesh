import { h, React } from '../runtime.js';
import { tr } from '../i18n/index.js';
import { standaloneHost } from '../host.js';
import { store, useMeshStore } from '../store.js';
import { SwarmStartForm } from './board.js';
import { SwarmWorkbench } from './swarm-workbench.js';

/**
 * Full-canvas collaboration section. It is only a shell: the start form plus the *same*
 * `SwarmWorkbench` the right dock renders, so both scales compose one work graph and share the
 * selected swarm/node through the store.
 */
export function SwarmSection() {
  const swarmCount = useMeshStore((st) => st.swarms.length);
  const hasSwarms = swarmCount > 0;
  const s = store;
  const [formOpen, setFormOpen] = React.useState(false);
  React.useEffect(() => {
    void s.refreshSwarms();
  }, []);
  // A swarm that just started takes the place of the form that started it.
  const seenCount = React.useRef(swarmCount);
  React.useEffect(() => {
    if (swarmCount > seenCount.current) setFormOpen(false);
    seenCount.current = swarmCount;
  }, [swarmCount]);
  const showForm = formOpen || !hasSwarms;

  return h(
    'div',
    { className: 'am-swarm' },
    hasSwarms
      ? h(
          'div',
          { className: 'am-footer-bar' },
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn',
              onClick: () => setFormOpen((value) => !value),
            },
            showForm ? tr('swarm.collapseStartForm') : tr('swarm.startSwarm'),
          ),
          // The standalone page has no right dock to share the graph with.
          standaloneHost
            ? null
            : h(
                'span',
                { className: 'am-notice', 'data-role': 'workbench-shared' },
                tr('swarm.workbenchHint'),
              ),
        )
      : null,
    showForm ? h(SwarmStartForm) : null,
    h(
      'div',
      { className: 'am-dock am-root am-workbench-full' },
      h(SwarmWorkbench, { variant: 'full' }),
    ),
  );
}
