/** Values shared by the right-pane swarm subviews without importing the pane itself. */
import type { SwarmAutonomyMode } from './contracts.js';
import { tr } from './i18n/index.js';

export const SWARM_COORDINATOR = 'coordinator';

export const AUTONOMY_STORAGE_KEY = 'agent-mesh:swarm-autonomy-mode';

/** Mirrors SWARM_DEFAULT_PAIR_HARD_CAP / SWARM_PAIR_HOP_WINDOW_MS of @agent-mesh/swarm. */
export const PAIR_CAP_DEFAULT = 20;
export const PAIR_CAP_WINDOW_HOURS = 2;
/** `loopPolicy.pairHardCap` value meaning "no pair cap". */
export const PAIR_CAP_UNLIMITED = 0;

/** Depth label used by every member row and the activity header. */
export function depthLabel(depth: number): string {
  return depth === 0 ? tr('swarm.roleCoordinator') : depth === 1 ? tr('swarm.roleMember') : tr('swarm.roleSubAgent');
}

export const AUTONOMY_LABELS: Record<string, string> = {
  get autonomous() { return tr('swarm.autonomyAuto'); },
  get supervised() { return tr('swarm.autonomySupervised'); },
  get manual_step() { return tr('swarm.autonomySupervised'); },
};

export const AUTONOMY_SHORT_LABELS: Record<'supervised' | 'autonomous', string> = {
  get supervised() { return tr('swarm.autonomySupervised'); },
  get autonomous() { return tr('swarm.autonomyAuto'); },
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
