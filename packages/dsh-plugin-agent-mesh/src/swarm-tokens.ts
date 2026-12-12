import { randomBytes } from 'node:crypto';

import type { SwarmHost } from './swarm-host.js';
import type { SwarmRuntime } from './swarm-types.js';

/** Swarm MCP member tokens: issuance, session binding and unbinding (state is owned by the service). */

export function issueMemberToken(
  host: SwarmHost,
  rt: SwarmRuntime, memberName: string): string {
  const token = randomBytes(24).toString('hex');
  host.tokens.set(token, { swarmId: rt.id, memberName, sessionId: null });
  rt.tokens.add(token);
  return token;
}

export function bindSessionToken(
  host: SwarmHost,
  token: string, rt: SwarmRuntime, memberName: string): void {
  const record = host.tokens.get(token);
  if (!record) throw new Error('Swarm MCP token is no longer registered.');
  record.swarmId = rt.id;
  record.memberName = memberName;
  rt.tokens.add(token);
}

export function unbindToken(
  host: SwarmHost,
  token: string): void {
  const record = host.tokens.get(token);
  if (!record) return;
  const rt = record.swarmId ? host.runtimes.get(record.swarmId) : undefined;
  rt?.tokens.delete(token);
  record.swarmId = null;
  record.memberName = null;
}
