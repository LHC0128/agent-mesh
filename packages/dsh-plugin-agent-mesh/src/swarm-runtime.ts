import type { SwarmStore } from '@agent-mesh/swarm';

import type { AgentMeshService } from './service.js';
import { swarmBoardRelativePath } from './swarm-board-file.js';
import { MemberTable } from './swarm-member-phase.js';
import type { SwarmMetrics } from './swarm-metrics.js';
import {
  BOARD_VIEW_LIMIT,
  type SwarmDetailView,
  type SwarmRuntime,
  type TrackedSlotPreference,
} from './swarm-types.js';

/** Construction of a swarm runtime and its read-only detail projection. */

export interface SwarmRuntimeInit {
  id: string;
  metrics: SwarmMetrics;
  filePath: string;
  store: SwarmStore;
  projectRoot: string;
  coordinatorSessionId: string;
  conversationId?: string;
  verifyCommands: string[];
  verifyTimeoutMs: number;
  slotPreferences: TrackedSlotPreference[];
}

/** A runtime with no member activity, no tokens and no live sessions yet. */
export function createSwarmRuntime(init: SwarmRuntimeInit): SwarmRuntime {
  return {
    ...init,
    gateIntents: new Map(),
    boardRelativePath: swarmBoardRelativePath(init.id),
    protocolSentSessions: new Set(),
    members: new MemberTable(),
    warmSlots: new Map(),
    turns: new Set(),
    gates: new Map(),
    restores: [],
    lastBudgetKey: '',
    closing: false,
    coldAbort: new AbortController(),
  };
}

export function buildSwarmDetail(service: AgentMeshService, rt: SwarmRuntime): SwarmDetailView {
  // One snapshot, not one per field: loop edges have no narrow read in @agent-mesh/swarm.
  const snapshot = rt.store.snapshot();
  const head = snapshot.swarm.boardHeadSeq;
  const worktreeHealth = rt.members.worktreeHealthView();
  return {
    swarm: snapshot.swarm,
    members: snapshot.members,
    memberPhases: Object.fromEntries(snapshot.members.map(({ name, sessionId }) => {
      if (rt.members.phaseOf(name) === 'starting') return [name, 'starting'];
      const id = rt.members.sessionOf(name) ?? sessionId;
      if (id) return [name, service.getSession(id, { includeEvents: false })?.phase ?? 'missing'];
      return [name, rt.members.isRecovered(name) ? 'parked' : 'unbound'];
    })),
    edges: snapshot.edges,
    joinGroups: snapshot.joinGroups,
    budget: snapshot.budget,
    board: rt.store.readBoard({
      fromSeq: Math.max(1, head - BOARD_VIEW_LIMIT + 1),
      limit: BOARD_VIEW_LIMIT,
    }),
    pendingRestores: [...rt.restores],
    coordinatorSessionId: rt.coordinatorSessionId,
    conversationId: rt.conversationId,
    filePath: rt.filePath,
    ...(Object.keys(worktreeHealth).length > 0 ? { worktreeHealth } : {}),
    ...(rt.coldResumedAt
      ? {
          coldResume: {
            resumedAt: rt.coldResumedAt,
            archivedSessions: rt.coldResumeArchivedSessions ?? 0,
          },
        }
      : {}),
    // Runtime-only gate evidence: never persisted on the member, so a state file cannot fake it.
    ...(rt.gates.size > 0 ? { gates: Object.fromEntries(rt.gates) } : {}),
  };
}
