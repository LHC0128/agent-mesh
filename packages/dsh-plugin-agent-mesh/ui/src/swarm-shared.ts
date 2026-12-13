/** Values shared by the right-pane swarm subviews without importing the pane itself. */
export const SWARM_COORDINATOR = 'coordinator';

/** Depth label used by every member row and the activity header. */
export function depthLabel(depth: number): string {
  return depth === 0 ? '协调者' : depth === 1 ? '成员' : '子 Agent';
}

export const AUTONOMY_LABELS: Record<string, string> = {
  autonomous: '全自动',
  supervised: '受控 · 提案待批',
  manual_step: '手动 · 批准停驻',
};

/** Missing field = a swarm started before autonomy modes existed: autonomous. */
export function autonomyLabel(mode: string | undefined): string {
  return AUTONOMY_LABELS[mode || 'autonomous'] || AUTONOMY_LABELS.autonomous;
}
