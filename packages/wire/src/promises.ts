/**
 * Runs `callback` once `promise` settles either way. Use it instead of `void p.finally(cb)`:
 * finally() returns a new promise that re-rejects when `p` rejects, and nobody observes that copy,
 * so every rejection of `p` becomes an unhandled rejection even when `p` itself is awaited elsewhere.
 */
export function onSettled(promise: PromiseLike<unknown>, callback: () => unknown): void {
  const run = (): void => {
    callback();
  };
  promise.then(run, run);
}
