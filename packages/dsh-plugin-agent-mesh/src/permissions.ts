import type { AcpPermissionPolicy } from '@agent-mesh/acp-core';
import type { SwarmPermission } from '@agent-mesh/swarm';

/**
 * Single chokepoint for permission policy values.
 *
 * Boundary rule: an unknown policy value must be rejected at the boundary, never
 * coerced to a more permissive one. Omitted values fall back to the user's setting.
 */
export const ACP_PERMISSION_POLICIES = [
  'auto_allow',
  'read_only',
  'deny_all',
  'ask_user',
] as const satisfies readonly AcpPermissionPolicy[];

export function isAcpPermissionPolicy(value: unknown): value is AcpPermissionPolicy {
  return typeof value === 'string' && (ACP_PERMISSION_POLICIES as readonly string[]).includes(value);
}

/** Throws on an unknown non-empty value; undefined means "use the caller's fallback". */
export function requireAcpPermissionPolicy(value: unknown): AcpPermissionPolicy {
  if (!isAcpPermissionPolicy(value)) {
    throw new Error(
      `Invalid permission policy ${JSON.stringify(value)}; expected one of ${ACP_PERMISSION_POLICIES.join(', ')}.`,
    );
  }
  return value;
}

/** Swarm members only have read_only / workspace_full; map explicitly instead of guessing. */
export function toAcpPermission(permission: SwarmPermission): AcpPermissionPolicy {
  return permission === 'read_only' ? 'read_only' : 'auto_allow';
}

/**
 * Reverse direction: an ACP policy collapses onto the swarm's two levels. Both deny_all and
 * read_only mean "no writes"; ask_user/auto_allow stay writable (ask_user only gates approval,
 * it never widens access beyond workspace_full).
 */
export function toSwarmPermission(policy: AcpPermissionPolicy): SwarmPermission {
  return policy === 'read_only' || policy === 'deny_all' ? 'read_only' : 'workspace_full';
}
