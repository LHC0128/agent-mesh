/**
 * Operator controls over per-pair loop breakers: release one paused edge, or change the loop
 * policy of a running swarm. Both are pure control-plane writes on the store; the coordinator is
 * told through one non-waking host note so its next turn knows the pair is reachable again.
 */
import {
  SWARM_COORDINATOR_NAME,
  SWARM_PAIR_HOP_WINDOW_MS,
  effectivePairHardCap,
  type SwarmLoopEdge,
  type SwarmLoopPolicyPatch,
  type SwarmRecord,
} from '@agent-mesh/swarm';

import type { SwarmHost } from './swarm-host.js';
import { afterPost } from './swarm-turns.js';
import type { SwarmRuntime } from './swarm-types.js';
import { requireRuntime } from './swarm-util.js';
import { errorMessage } from '@agent-mesh/wire';

export interface SwarmEdgesResult {
  swarm: SwarmRecord;
  edges: SwarmLoopEdge[];
  /** Pairs this call reopened, in store order. */
  releasedPairs: string[];
}

function pairLabel(pairKey: string): string {
  return pairKey
    .split('|')
    .map((name) => `@${name}`)
    .join(' ↔ ');
}

function capLabel(policy: SwarmRecord['loopPolicy']): string {
  const cap = effectivePairHardCap(policy);
  return cap === null ? '不限' : String(cap);
}

/** Non-waking: the note rides the coordinator's next delta instead of starting a turn. */
async function noteToCoordinator(host: SwarmHost, rt: SwarmRuntime, body: string): Promise<void> {
  try {
    const posted = await rt.store.post({
      caller: null,
      kind: 'status_update',
      body,
      mentions: [SWARM_COORDINATOR_NAME],
    });
    afterPost(host, rt, posted);
  } catch (error) {
    // A paused/closed swarm refuses new board rows; the edge change itself already landed.
    host.emitWarning(rt.id, `熔断变更已生效，但未能通知协调者：${errorMessage(error)}`);
  }
}

function publish(host: SwarmHost, rt: SwarmRuntime, swarm: SwarmRecord, releasedPairs: string[]): SwarmEdgesResult {
  const edges = rt.store.readEdges();
  host.emit({ type: 'swarm_edges', swarmId: rt.id, swarm, edges, timestamp: host.timestamp() });
  return { swarm, edges, releasedPairs };
}

export async function releaseSwarmEdge(
  host: SwarmHost,
  swarmId: string,
  pairKey: string,
): Promise<SwarmEdgesResult> {
  const rt = requireRuntime(host.runtimes, swarmId);
  const before = rt.store.readEdges().find((edge) => edge.pairKey === pairKey);
  const edge = await rt.store.releaseEdge(pairKey);
  if (before?.paused) {
    await noteToCoordinator(
      host,
      rt,
      `操作者已解除 ${pairLabel(edge.pairKey)} 的熔断（${before.pauseReason ?? 'paused'}），` +
        '计数清零，这对成员可以再次互相唤醒。',
    );
  }
  return publish(host, rt, rt.store.readSwarmRecord(), before?.paused ? [edge.pairKey] : []);
}

export async function updateSwarmLoopPolicy(
  host: SwarmHost,
  swarmId: string,
  patch: SwarmLoopPolicyPatch,
): Promise<SwarmEdgesResult> {
  const rt = requireRuntime(host.runtimes, swarmId);
  const result = await rt.store.updateLoopPolicy(patch);
  const releasedPairs = result.releasedEdges.map((edge) => edge.pairKey);
  if ('pairHardCap' in patch) {
    const released = releasedPairs.length > 0
      ? `；已随之解除 ${releasedPairs.map(pairLabel).join('、')} 的熔断`
      : '';
    await noteToCoordinator(
      host,
      rt,
      `操作者把对子互相唤醒上限改为 ${capLabel(result.swarm.loopPolicy)}（每 ${SWARM_PAIR_HOP_WINDOW_MS / 3_600_000} 小时窗口）${released}。`,
    );
  }
  return publish(host, rt, result.swarm, releasedPairs);
}
