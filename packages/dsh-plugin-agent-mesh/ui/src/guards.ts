import type { AmServerEvent } from './ui-types.js';
import type { AmSwarmEvent } from './ui-models.js';

/** A plain JSON-style object (not null, not an array): narrow `unknown` with this, never `as`. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A server-sent panel event: an object with a string `type` (the server owns the field shapes). */
export function isServerEvent(value: unknown): value is AmServerEvent {
  return isRecord(value) && typeof value.type === 'string';
}

/** A swarm_* panel event carries a SwarmEvent; the server owns that contract (client-invariants tests pin it). */
export function isSwarmEvent(value: unknown): value is AmSwarmEvent {
  return isServerEvent(value) && value.type.startsWith('swarm_');
}
