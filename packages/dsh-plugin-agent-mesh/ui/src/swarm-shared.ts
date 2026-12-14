/** Values shared by the right-pane swarm subviews without importing the pane itself. */
import type { SwarmAutonomyMode } from './contracts.js';

export const SWARM_COORDINATOR = 'coordinator';

export const AUTONOMY_STORAGE_KEY = 'agent-mesh:swarm-autonomy-mode';

/** Depth label used by every member row and the activity header. */
export function depthLabel(depth: number): string {
  return depth === 0 ? '协调者' : depth === 1 ? '成员' : '子 Agent';
}

export const AUTONOMY_LABELS: Record<string, string> = {
  autonomous: '自动派发',
  supervised: '派发需审批',
  manual_step: '派发需审批',
};

export const AUTONOMY_SHORT_LABELS: Record<'supervised' | 'autonomous', string> = {
  supervised: '派发需审批',
  autonomous: '自动派发',
};

export function isSwarmAutonomyMode(value: unknown): value is SwarmAutonomyMode {
  return value === 'autonomous' || value === 'supervised' || value === 'manual_step';
}

/** Normalizes legacy manual_step into supervised for the simplified two-mode UI toggle. */
export function uiAutonomyMode(
  value: unknown,
  fallback: 'supervised' | 'autonomous' = 'supervised',
): 'supervised' | 'autonomous' {
  if (value === 'autonomous') return 'autonomous';
  if (value === 'supervised' || value === 'manual_step') return 'supervised';
  return fallback;
}

/** Reads the operator's last chosen autonomy mode when running in a browser; falls back safely. */
export function readStoredAutonomyMode(
  fallback: 'supervised' | 'autonomous',
): 'supervised' | 'autonomous' {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(AUTONOMY_STORAGE_KEY);
    return isSwarmAutonomyMode(raw) ? uiAutonomyMode(raw, fallback) : fallback;
  } catch (error) {
    console.warn('[agent-mesh] failed to read saved autonomyMode', error);
    return fallback;
  }
}

export function writeStoredAutonomyMode(mode: SwarmAutonomyMode): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(AUTONOMY_STORAGE_KEY, mode);
  } catch (error) {
    console.warn('[agent-mesh] failed to persist autonomyMode', error);
  }
}

/** Missing field = a swarm started before autonomy modes existed: autonomous. */
export function autonomyLabel(mode: string | undefined): string {
  return AUTONOMY_LABELS[mode || 'autonomous'] || AUTONOMY_LABELS.autonomous;
}
