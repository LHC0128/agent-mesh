import path from 'node:path';
import {
  SwarmError,
  permissionRank,
  type SwarmMemberRecord,
  type SwarmRecord,
} from '@agent-mesh/swarm';

import type { ExternalCallerCeiling } from './config-store.js';
import { processAlive } from './owner-lock.js';
import { normalizeProjectKey, type SwarmCatalog } from './swarm-catalog.js';
import { readExternalSidecar, type ExternalOwner } from './swarm-external-mailbox.js';
import type { SwarmHost } from './swarm-host.js';
import type { SwarmRuntime } from './swarm-types.js';
import { EXTERNAL_COORDINATOR_ADAPTER_ID, isExternalSwarm } from './swarm-util.js';

/** Which earlier swarms an external caller may reconnect to, and why another one is refused. */

/** Without calls, results or running work for this long, the swarm goes to sleep (resumable). */
export const EXTERNAL_IDLE_TTL_MS = 30 * 60_000;
/** A live process id only proves a coordinator is online while it called recently: ids are reused. */
const OWNER_PID_TRUST_MS = 24 * 60 * 60_000;
const RESUMABLE_LIST_MAX = 5;

const ACTIVE_PHASES = new Set(['scheduled', 'working', 'starting', 'pausing', 'draining']);

/** The part of an external caller a reattach is judged by. */
export interface CallerIdentity {
  id: string;
  cwd: string;
}

/** The facts a reattach is judged by, from the live runtime or from the state file. */
interface ReattachTarget {
  swarm: SwarmRecord;
  members: SwarmMemberRecord[];
  owner: ExternalOwner | null;
}

export interface ExternalSwarmDirectoryOptions {
  host: SwarmHost;
  catalog: SwarmCatalog;
  ceiling: () => ExternalCallerCeiling;
  now: () => number;
  ownerOf: (rt: SwarmRuntime) => ExternalOwner | null;
  /** What this host has seen of a caller since it started. */
  presence: (callerId: string) => { lastSeen: number; closedAt: number | null } | undefined;
}

/** Whether anything can still produce a delivery: a running turn, a pending wake or a start. */
export function inFlight(rt: SwarmRuntime): boolean {
  if (rt.turns.size > 0 || rt.members.anyDelivering()) return true;
  return rt.store.listMembers().some((member) => ACTIVE_PHASES.has(rt.members.phaseOf(member.name)));
}

export class ExternalSwarmDirectory {
  constructor(private readonly options: ExternalSwarmDirectoryOptions) {}

  async isClosed(swarmId: string): Promise<boolean> {
    return (await this.inspect(swarmId)).swarm.status === 'closed';
  }

  /** A swarm that is not running: its state and what nobody collected. Throws for any other swarm. */
  async atRest(swarmId: string) {
    const { swarm, members } = await this.inspect(swarmId);
    if (members.find((member) => member.role === 'coordinator')?.adapterId !== EXTERNAL_COORDINATOR_ADAPTER_ID) {
      throw new SwarmError('NOT_FOUND', `${swarmId} was not started by an external coordinator.`);
    }
    return { status: swarm.status, deliveries: (await this.sidecar(swarmId)).deliveries };
  }

  /** After a host restart the same client still runs: find the swarm it coordinated. */
  async previousSwarmOf(caller: CallerIdentity): Promise<string | null> {
    for (const row of await this.resumableRows(caller)) {
      const { owner } = await this.sidecar(row.swarmId);
      if (owner?.callerId === caller.id) return row.swarmId;
    }
    return null;
  }

  private async resumableRows(caller: CallerIdentity) {
    if (!caller.cwd) return [];
    const { items } = await this.options.catalog.list({ projectId: caller.cwd, limit: 200 });
    return items.filter((row) => row.coordinatorAdapterId === EXTERNAL_COORDINATOR_ADAPTER_ID && row.displayStatus !== 'closed');
  }

  /** An unreadable sidecar is reported and treated as empty: the swarm itself is still fine. */
  private async sidecar(swarmId: string) {
    return readExternalSidecar(path.join(this.options.host.swarmDir, `${swarmId}.json`)).catch((error: unknown) => {
      this.options.host.service.reportCleanupFailure('read-external-sidecar', error);
      return { owner: null, deliveries: [] };
    });
  }

  private async inspect(swarmId: string): Promise<ReattachTarget> {
    const live = this.options.host.runtimes.get(swarmId);
    if (live?.closing) await live.shutdownPromise;
    const rt = this.options.host.runtimes.get(swarmId);
    if (rt) {
      const owner = this.options.ownerOf(rt) ?? (await this.sidecar(swarmId)).owner;
      return { swarm: rt.store.readSwarmRecord(), members: rt.store.listMembers(), owner };
    }
    const { snapshot } = await this.options.catalog.detail(swarmId, { limit: 1 });
    return { swarm: snapshot.swarm, members: snapshot.members, owner: (await this.sidecar(swarmId)).owner };
  }

  /** Whether the client that last coordinated a swarm may still be using it. */
  private online(owner: ExternalOwner): boolean {
    const known = this.options.presence(owner.callerId);
    if (known ? known.closedAt !== null : owner.leftAt !== undefined) return false;
    const quietFor = this.options.now() - (known?.lastSeen ?? Date.parse(owner.seenAt));
    if (owner.pid === null) return quietFor < EXTERNAL_IDLE_TTL_MS;
    return processAlive(owner.pid) && quietFor < OWNER_PID_TRUST_MS;
  }

  /** Throws the reason when this caller may not take the swarm. */
  async assertReattachable(caller: CallerIdentity, swarmId: string): Promise<void> {
    const { swarm, members, owner } = await this.inspect(swarmId);
    const refuse = (reason: string): never => {
      throw new SwarmError('STATE_CONFLICT', `Cannot resume swarm ${swarm.id}: ${reason}`);
    };
    const coordinator = members.find((member) => member.role === 'coordinator');
    if (coordinator?.adapterId !== EXTERNAL_COORDINATOR_ADAPTER_ID) {
      refuse('it was not started by an external coordinator. Continue it in the Agent Mesh panel.');
    }
    if (!caller.cwd || normalizeProjectKey(swarm.projectId) !== normalizeProjectKey(caller.cwd)) {
      refuse(`it belongs to another project directory than yours (${caller.cwd || 'unknown'}).`);
    }
    if (swarm.status === 'closed') refuse('it was closed. Start a new one with swarm_spawn.');
    const ceiling = this.options.ceiling();
    if (ceiling === 'off' || permissionRank(swarm.permissionCeiling) > permissionRank(ceiling)) {
      refuse(`it was created with the permission ceiling "${swarm.permissionCeiling}", above the current limit "${ceiling}" for external callers in the Agent Mesh settings.`);
    }
    if (owner && owner.callerId !== caller.id && this.online(owner)) {
      refuse(`its coordinator (${owner.client}) is still online. Continue there, or close that session first.`);
    }
  }

  /** What `swarm_resume` can reconnect to from this directory, newest first. */
  async list(caller: CallerIdentity): Promise<unknown[]> {
    if (!caller.cwd) return [];
    const projectKey = normalizeProjectKey(caller.cwd);
    const awake = Array.from(this.options.host.runtimes.values(), (rt) => ({ rt, swarm: rt.store.readSwarmRecord() }))
      .filter(({ rt, swarm }) => !rt.closing && isExternalSwarm(rt) && normalizeProjectKey(swarm.projectId) === projectKey)
      .map(({ rt, swarm }) => ({ swarmId: rt.id, updatedAt: swarm.updatedAt, state: inFlight(rt) ? 'working' : 'idle' }));
    const asleep = (await this.resumableRows(caller))
      .map((row) => ({ swarmId: row.swarmId, updatedAt: row.updatedAt, state: row.displayStatus }));
    const newest = [...awake, ...asleep].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, RESUMABLE_LIST_MAX);
    const list: unknown[] = [];
    for (const { swarmId, updatedAt, state } of newest) {
      try {
        const { swarm, members, owner } = await this.inspect(swarmId);
        list.push({
          swarmId,
          title: swarm.title,
          members: members.filter((member) => member.role === 'worker').map((member) => `${member.name} (${member.adapterId})`),
          lastActivity: updatedAt,
          state,
          ...(owner && owner.callerId !== caller.id && this.online(owner) ? { coordinatorOnline: true } : {}),
        });
      } catch (error) {
        this.options.host.service.reportCleanupFailure('list-resumable-swarm', error);
      }
    }
    return list;
  }
}
