import os from 'node:os';
import path from 'node:path';
import type { ManagedAcpSession } from '@agent-mesh/acp-core';
import { SWARM_COORDINATOR_NAME, type SwarmMemberRecord } from '@agent-mesh/swarm';
import type { SwarmMcpMemberContext } from '@agent-mesh/swarm-mcp';

import { DEFAULT_CONFIG_FILE } from './config-store.js';
import { NotFoundError } from './mesh-errors.js';
import type { SwarmRuntime } from './swarm-types.js';

/** Adapter id recorded for a coordinator that is an external CLI (never a spawnable adapter). */
export const EXTERNAL_COORDINATOR_ADAPTER_ID = 'external';

/** Whether an external CLI coordinates this swarm (also after it left). */
export function isExternalSwarm(rt: SwarmRuntime): boolean {
  return rt.store.findMember(SWARM_COORDINATOR_NAME)?.adapterId === EXTERNAL_COORDINATOR_ADAPTER_ID;
}

/** Who a member token speaks for, and so which tools it is offered. */
export function memberContext(rt: SwarmRuntime, member: SwarmMemberRecord): SwarmMcpMemberContext {
  return {
    swarmId: rt.id,
    memberName: member.name,
    role: member.role,
    depth: member.depth,
    ...(isExternalSwarm(rt) ? { reports: true as const } : {}),
  };
}

/** Resolves the directory that holds `<swarmId>.json` state files (never inside a repo). */
export function resolveSwarmDir(
  configFile: string | null | undefined,
  override?: string,
): string {
  if (override && override.trim()) return path.resolve(override.trim());
  if (configFile === null) return path.join(os.tmpdir(), 'agent-mesh-swarms');
  const base = configFile === undefined ? DEFAULT_CONFIG_FILE : configFile;
  return path.join(path.dirname(base), 'swarms');
}

export function currentModelId(session: ManagedAcpSession): string | null {
  const option = session.configOptions?.find(
    (opt) => opt.category === 'model' || opt.id === 'model',
  );
  const value = option?.currentValue ?? session.models?.currentModelId;
  return typeof value === 'string' ? value : null;
}

export function requireRuntime(
  runtimes: ReadonlyMap<string, SwarmRuntime>,
  swarmId: string,
): SwarmRuntime {
  const rt = runtimes.get(swarmId);
  if (!rt) throw new NotFoundError(`Unknown swarm: ${swarmId}`);
  return rt;
}
