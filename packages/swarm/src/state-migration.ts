import type { SwarmPostResult, SwarmSpawnResult } from './contracts.js';
import { cloneBreaker, cloneMember, cloneSkipped, cloneWake } from './store-records.js';
import type { SwarmIntentRecord } from './store-types.js';

/** Rebuilds a body-free v2 intent record from a legacy v1 `{ requestHash, result }` entry. */
export function migrateIntent(
  key: string,
  legacy: { requestHash: string; result: unknown },
): SwarmIntentRecord | null {
  const result = legacy.result as
    | (Partial<SwarmPostResult> & Partial<SwarmSpawnResult>)
    | undefined
    | null;
  if (!result || typeof result !== 'object') return null;

  const postSeq = result.message?.seq;
  const spawnSeq = result.briefMessage?.seq;
  const isSpawn = typeof spawnSeq === 'number';

  const seq = isSpawn ? spawnSeq : postSeq;
  if (typeof seq !== 'number') return null;

  return {
    key,
    requestHash: legacy.requestHash,
    kind: isSpawn ? 'spawn' : 'post',
    seq,
    breakerSeqs: (result.breakerMessages ?? []).map((m) => m.seq),
    plannedWakes: (result.plannedWakes ?? []).map(cloneWake),
    skipped: (result.skipped ?? []).map(cloneSkipped),
    breakers: (result.breakers ?? []).map(cloneBreaker),
    warnings: (result.warnings ?? []).slice(),
    ...(isSpawn && result.member ? { member: cloneMember(result.member) } : {}),
  };
}
