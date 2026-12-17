/**
 * Per-pair loop edge rules shared by the router and the store: hop windows, operator release and
 * runtime policy changes. A paused edge is only ever reopened by an explicit operator decision
 * (release, or a cap change that puts the edge back under the limit); time alone never unpauses.
 */
import {
  SWARM_DEFAULT_PAIR_HARD_CAP,
  SWARM_PAIR_HARD_CAP_UNLIMITED,
  SWARM_PAIR_HOP_WINDOW_MS,
  SwarmError,
  type SwarmLoopEdge,
  type SwarmLoopPolicy,
} from './contracts.js';

/** Starts a fresh hop window: counts restart, the pause flag is untouched. */
export function restartHopWindow(edge: SwarmLoopEdge, nowIso: string): void {
  edge.totalHops = 0;
  edge.hopWindowStartedAt = nowIso;
}

/**
 * Rolls the hop window forward when it aged out. Edges written before windows existed carry a
 * lifetime total, which is exactly what a window must not count, so they restart as well.
 * Returns true when the edge changed.
 */
export function rollHopWindow(edge: SwarmLoopEdge, now: number): boolean {
  const started = edge.hopWindowStartedAt ? Date.parse(edge.hopWindowStartedAt) : Number.NaN;
  if (Number.isFinite(started) && now - started < SWARM_PAIR_HOP_WINDOW_MS) return false;
  restartHopWindow(edge, new Date(now).toISOString());
  return true;
}

/** Operator release: reopens the edge and clears every loop counter on it. */
export function releaseLoopEdge(edge: SwarmLoopEdge, nowIso: string): void {
  edge.paused = false;
  edge.pauseReason = null;
  edge.textOnlyStreak = 0;
  if (edge.reviewRounds !== undefined) edge.reviewRounds = 0;
  restartHopWindow(edge, nowIso);
  edge.updatedAt = nowIso;
}

/** The effective pair cap; `null` means the operator turned it off. */
export function effectivePairHardCap(policy: SwarmLoopPolicy | undefined): number | null {
  const value = policy?.pairHardCap;
  if (value === SWARM_PAIR_HARD_CAP_UNLIMITED) return null;
  return typeof value === 'number' && Number.isFinite(value) && value >= 1
    ? Math.floor(value)
    : SWARM_DEFAULT_PAIR_HARD_CAP;
}

/**
 * Edges paused only by the pair cap that a new cap no longer trips. Other pause reasons
 * (text-only ping-pong, review rounds) are independent of the cap and stay paused.
 */
export function edgesUnderPairCap(
  edges: readonly SwarmLoopEdge[],
  policy: SwarmLoopPolicy | undefined,
): SwarmLoopEdge[] {
  const cap = effectivePairHardCap(policy);
  return edges.filter(
    (edge) => edge.paused && edge.pauseReason === 'PAIR_HARD_CAP' && (cap === null || edge.totalHops <= cap),
  );
}

/**
 * One runtime policy change: a number sets the field, `null` drops it back to the default. Keys
 * are open on purpose: wire input arrives untyped and `applyLoopPolicyPatch` rejects unknown ones.
 */
export type SwarmLoopPolicyPatch = Readonly<Record<string, number | null>>;

const LOOP_POLICY_KEYS: readonly (keyof SwarmLoopPolicy)[] = [
  'textOnlySoftWarnHops',
  'textOnlyHardPauseHops',
  'pairHardCap',
  'maxReviewRoundsPerPair',
];

function isLoopPolicyKey(key: string): key is keyof SwarmLoopPolicy {
  return LOOP_POLICY_KEYS.some((known) => known === key);
}

/**
 * Applies a policy patch, failing closed on anything that is not a known field with a whole
 * number >= 1 (or 0 for `pairHardCap`, the explicit "no cap" opt-in). Never drops a bad value
 * silently: a typo must not quietly leave the old limit in force.
 */
export function applyLoopPolicyPatch(
  current: SwarmLoopPolicy | undefined,
  patch: SwarmLoopPolicyPatch,
): SwarmLoopPolicy | undefined {
  const next: SwarmLoopPolicy = { ...(current ?? {}) };
  const keys = Object.keys(patch);
  if (keys.length === 0) throw new SwarmError('INVALID_REQUEST', 'Loop policy patch is empty.');
  for (const field of keys) {
    if (!isLoopPolicyKey(field)) {
      throw new SwarmError('INVALID_REQUEST', `Unknown loop policy field "${field}".`);
    }
    const value = patch[field];
    if (value === null) {
      delete next[field];
      continue;
    }
    const floor = field === 'pairHardCap' ? SWARM_PAIR_HARD_CAP_UNLIMITED : 1;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < floor) {
      throw new SwarmError(
        'INVALID_REQUEST',
        `Loop policy "${field}" must be a whole number >= ${floor} or null.`,
      );
    }
    next[field] = value;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}
