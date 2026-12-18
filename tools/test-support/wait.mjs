/**
 * The one polling helper for tests in every package. Wait for a condition, never for a duration:
 * a fixed sleep is too short on a loaded machine (flaky) and too long everywhere else (slow).
 * tests/no-hand-rolled-wait rejects copies of this loop and fixed sleeps in test files.
 */

/**
 * Polls `probe` until it returns a truthy value and returns that value; throws on timeout, naming
 * `label` and the last value seen, so a failure says what never happened.
 */
export async function waitFor(probe, { timeoutMs = 10_000, intervalMs = 20, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last;
  for (;;) {
    last = await probe();
    if (last) return last;
    if (Date.now() > deadline) {
      throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label} (last: ${JSON.stringify(last)})`);
    }
    await tick(intervalMs);
  }
}

/** Yields to timers and I/O for `ms` (default: one macrotask). Not a way to wait for an outcome. */
export function tick(ms = 0) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
