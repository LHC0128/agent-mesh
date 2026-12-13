/** Values shared by the right-pane swarm subviews without importing the pane itself. */
export const SWARM_COORDINATOR = 'coordinator';

/** Depth label used by every member row and the activity header. */
export function depthLabel(depth: number): string {
  return depth === 0 ? '协调者' : depth === 1 ? '成员' : '子 Agent';
}
