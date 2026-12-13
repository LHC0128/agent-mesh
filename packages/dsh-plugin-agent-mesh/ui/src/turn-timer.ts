/**
 * Wall-clock timing for a chat turn, deliberately kept outside component state.
 *
 * Switching the conversation away unmounts the transcript. Timing that lived in a component ref
 * started again from zero on the way back; these maps keep the original start (and any measured
 * duration) keyed by session + turn, so re-entering a running turn continues its clock. A duration
 * is recorded only by a pane that actually watched the turn finish; a turn that ended while the
 * user was elsewhere has no honest end timestamp to derive one from, so the UI falls back to the
 * host-reported last turn time or simply omits it.
 */
const MAX_TRACKED_TURNS = 400;
const startedAtByTurn = new Map<string, number>();
const durationByTurn = new Map<string, number>();


function timerKey(scope: string, turnKey: string): string {
  return `${scope}\u0000${turnKey}`;
}


/** Insertion order doubles as recency: the oldest turn is pruned first when the cap is reached. */
function remember(map: Map<string, number>, key: string, value: number): void {
  map.delete(key);
  map.set(key, value);
  if (map.size <= MAX_TRACKED_TURNS) return;
  const oldest = map.keys().next();
  if (!oldest.done) map.delete(oldest.value);
}


/** Remembers when a running turn was first seen; later calls keep the original start. */
export function noteTurnActive(scope: string, turnKey: string, now: number = Date.now()): number {
  const key = timerKey(scope, turnKey);
  const existing = startedAtByTurn.get(key);
  if (existing !== undefined) return existing;
  remember(startedAtByTurn, key, now);
  return now;
}


/** Records a turn this pane watched finish; returns the measured duration, if any. */
export function noteTurnFinished(
  scope: string,
  turnKey: string,
  now: number = Date.now(),
): number | undefined {
  const key = timerKey(scope, turnKey);
  const start = startedAtByTurn.get(key);
  if (start === undefined) return undefined;
  startedAtByTurn.delete(key);
  const elapsed = Math.max(0, now - start);
  if (elapsed > 0) remember(durationByTurn, key, elapsed);
  return elapsed;
}


/** The remembered start of a turn that is still running (survives pane switches). */
export function turnStartedAt(scope: string, turnKey: string): number | undefined {
  return startedAtByTurn.get(timerKey(scope, turnKey));
}


/** The measured duration of a finished turn (survives pane switches). */
export function measuredTurnDuration(scope: string, turnKey: string): number | undefined {
  return durationByTurn.get(timerKey(scope, turnKey));
}


/** Test seam: forget every remembered turn. */
export function resetTurnTimers(): void {
  startedAtByTurn.clear();
  durationByTurn.clear();
}


/** One object for the client test surface; the named exports stay the real API. */
export const turnTimers = {
  reset: resetTurnTimers,
  noteActive: noteTurnActive,
  noteFinished: noteTurnFinished,
  startedAt: turnStartedAt,
  duration: measuredTurnDuration,
};
