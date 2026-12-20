import { errorMessage } from '@agent-mesh/wire';

import type { SwarmHost } from './swarm-host.js';
import { afterPost } from './swarm-turns.js';
import type { SwarmRuntime } from './swarm-types.js';

/**
 * Deliveries whose verify commands run on the host. A project's check may take many minutes, while
 * the MCP clients of the agents give up on a tool call after about one (dsh: 60 s) and then retry
 * it. So the call waits a short while and is then answered; the delivery goes on without it.
 */

/** How long a tool call waits for the checks; well below the shortest known client timeout. */
export const VERIFY_WAIT_MS = 30_000;

type Outcome = { value: unknown } | { error: unknown };

/** One running delivery of a member, kept until its message is on the board. */
export interface RunningDelivery {
  /** What was submitted: a retry with the same key must carry the same content. */
  content: string;
  /** Never rejects. */
  outcome: Promise<Outcome>;
  abort: () => void;
}

const VERIFYING = {
  status: 'verifying',
  nextStep:
    'Received. The host is still running this project\'s checks on your worktree and delivers the post when they pass; ' +
    'if one fails you are woken with its output. Change no files, do not post it again, and end your turn now.',
};

/**
 * Runs `deliver` once per idempotency key, after the member's earlier deliveries, because two checks
 * in one worktree disturb each other. Resolves with its result, or with a "still verifying" answer.
 */
export async function deliverVerified(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  key: string,
  content: string,
  deliver: (signal: AbortSignal) => Promise<unknown>,
): Promise<unknown> {
  const runtime = rt.members.ensure(memberName);
  let delivery = runtime.deliveries.get(key);
  if (delivery && delivery.content !== content) {
    throw new Error(`The post with idempotency_key "${key}" is still being verified; use a new key for different content.`);
  }
  let answered = false;
  if (!delivery) {
    const stop = new AbortController();
    const signal = AbortSignal.any([rt.coldAbort.signal, stop.signal]);
    const earlier = Array.from(runtime.deliveries.values(), (running) => running.outcome);
    const outcome = Promise.all(earlier)
      .then(() => deliver(signal))
      .then((value): Outcome => ({ value }), (error: unknown): Outcome => ({ error }))
      .then(async (settled) => {
        if (answered && 'error' in settled && !signal.aborted) await reportRefused(host, rt, memberName, settled.error);
        runtime.endDelivery(key);
        host.notifyIdleChanged();
        return settled;
      });
    delivery = { content, outcome, abort: () => stop.abort() };
    runtime.deliveries.set(key, delivery);
  }

  let timer: NodeJS.Timeout | undefined;
  const waited = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      answered = true;
      resolve(null);
    }, host.verifyWaitMs);
  });
  const outcome = await Promise.race([delivery.outcome, waited]);
  clearTimeout(timer);
  if (!outcome) return VERIFYING;
  if ('error' in outcome) throw outcome.error;
  return outcome.value;
}

/** The call was already answered, so a board message is the only way left to tell the member. */
async function reportRefused(host: SwarmHost, rt: SwarmRuntime, memberName: string, error: unknown): Promise<void> {
  try {
    afterPost(host, rt, await rt.store.post({
      caller: null,
      kind: 'blocker',
      priority: 'urgent',
      body: `Your post was not delivered after its checks: ${errorMessage(error)}\nCorrect it and post again with a new idempotency_key.`,
      mentions: [memberName],
    }));
  } catch (failure) {
    host.emitWarning(rt.id, `A delivery of "${memberName}" was refused (${errorMessage(error)}), and it could not be told: ${errorMessage(failure)}`);
  }
}
