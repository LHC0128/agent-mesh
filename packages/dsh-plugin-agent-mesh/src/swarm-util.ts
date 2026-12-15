import os from 'node:os';
import path from 'node:path';
import type { ManagedAcpSession } from '@agent-mesh/acp-core';

import { DEFAULT_CONFIG_FILE } from './config-store.js';
import { NotFoundError } from './mesh-errors.js';
import type { SwarmRuntime } from './swarm-types.js';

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

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Trims a caller-supplied value and maps ""/whitespace to "not specified", so `??` fallbacks
 * reach the configured default instead of stopping at an empty string.
 */
export function trimToUndefined(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function requireRuntime(
  runtimes: ReadonlyMap<string, SwarmRuntime>,
  swarmId: string,
): SwarmRuntime {
  const rt = runtimes.get(swarmId);
  if (!rt) throw new NotFoundError(`Unknown swarm: ${swarmId}`);
  return rt;
}
