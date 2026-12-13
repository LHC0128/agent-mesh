/**
 * The right-pane swarm dock. It is a thin host for the shared `SwarmWorkbench`, so the dock and
 * the full-canvas page render the same work graph and share `rightSwarmId` / `rightInspectMember`
 * (selected swarm and node) through the store (#5).
 */
import { h } from '../runtime.js';
import { SwarmWorkbench } from './swarm-workbench.js';

interface RightPaneSwarmProps {
  sessionId?: string | null;
}

export function RightPaneSwarm(props: RightPaneSwarmProps) {
  return h(SwarmWorkbench, { variant: 'dock', sessionId: props.sessionId });
}

export { directedEdges, memberSignals } from '../swarm-signals.js';
