import { apiJson } from './api.js';
import type { SwarmDetailView, SwarmRecord, SwarmGoalUpdate } from './contracts.js';
import type { MeshStore } from './ui-types.js';

/** Merge just the objective: HTTP replies and SSE frames may arrive out of order. */
export function newerObjective(base: SwarmRecord, other?: SwarmRecord): SwarmRecord {
  if (!other || other.id !== base.id || other.objective.revision <= base.objective.revision) return base;
  return { ...base, goal: other.goal, objective: other.objective };
}

export function mergeObjectiveSnapshot(current: SwarmDetailView[], incoming: SwarmDetailView[]) {
  const previous = new Map(current.map((entry) => [entry.swarm.id, entry.swarm]));
  return incoming.map((entry) => {
    const swarm = newerObjective(entry.swarm, previous.get(entry.swarm.id));
    return swarm === entry.swarm ? entry : { ...entry, swarm };
  });
}

export async function updateObjective(store: MeshStore, id: string, input: SwarmGoalUpdate) {
  const detail = await apiJson<SwarmDetailView>(`/agent-mesh/api/swarms/${encodeURIComponent(id)}/goal`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const current = store.swarms.find((entry) => entry.swarm.id === id)?.swarm;
  if (!current) return; // Closed while the request was in flight.
  const swarm = newerObjective(current, detail.swarm);
  if (swarm !== current && store.patchSwarm(id, { swarm })) store.notify();
}
