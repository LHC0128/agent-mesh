import { createHash } from 'node:crypto';
import type { RequestPermissionRequest } from '@agent-mesh/acp-core';
import type { SwarmHost } from './swarm-host.js';
import type { TokenRecord } from './swarm-types.js';
import { SWARM_MCP_SERVER_NAME } from './swarm-types.js';

// Public per-connection namespace, never the bearer token or a prefix of it. A project MCP
// server called agent-mesh-swarm must not inherit approval for our injected endpoint.
export function swarmServerName(token: string, adapterId?: string): string {
  if (adapterId !== 'qoder') return SWARM_MCP_SERVER_NAME;
  const suffix = createHash('sha256').update(token).digest('hex').slice(0, 24);
  return `${SWARM_MCP_SERVER_NAME}-${suffix}`;
}

// Discovery is a hint for caching clients, not an authority. Never skip call-time checks.
export type SwarmToolView = TokenRecord['initialTools'];
export function qoderToolView(adapter: string, policy: unknown, canDelegate: boolean): SwarmToolView {
  if (adapter !== 'qoder') return undefined;
  if (policy === 'deny_all') return 'none';
  if (policy !== 'read_only') return undefined;
  return canDelegate ? 'readonly-coordinator' : 'readonly-worker';
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// The native client supplies the structured name, not the model-written title. Validate the
// same operation again at HTTP dispatch, where the actual arguments and bearer are available.
export function permitsSwarmCall(
  host: SwarmHost, token: string, name: unknown, args: unknown,
): boolean {
  const binding = host.tokens.lookup(token);
  if (!binding?.sessionId || !binding.swarmId || !binding.memberName || host.isDisposed()) return false;
  const { sessionId, memberName } = binding;
  const rt = host.runtimes.get(binding.swarmId);
  if (!rt || rt.closing || !host.tokens.belongsTo(rt.id, token) || host.tokens.bySession(sessionId) !== token ||
      rt.members.sessionOf(memberName) !== sessionId || !rt.members.peek(memberName)?.inTurn) return false;
  const member = rt.store.getMember(memberName);
  const swarm = rt.store.readSwarmRecord();
  if (swarm.status !== 'active' || member.sessionId !== sessionId || member.state !== 'working' ||
      member.adapterId !== 'qoder' || member.permission !== 'read_only' || !record(args)) return false;
  if (name === 'swarm_status' || name === 'swarm_read_board') return true;
  if (name === 'swarm_post') {
    // The board kernel enforces assignment, recipient, exact revision and single-use verdicts.
    return member.role === 'coordinator' || (args.reviewer === undefined && args.kind !== 'directive' &&
      args.kind !== 'brief' && (!Array.isArray(args.mentions) || !args.mentions.includes('all')));
  }
  if (name === 'swarm_retire' || name === 'swarm_restart') {
    return member.role === 'coordinator' && member.depth === 0 &&
      swarm.permissionCeiling === 'read_only' && permitsMemberControl(args);
  }
  return name === 'swarm_spawn' && member.role === 'coordinator' && member.depth === 0 &&
    swarm.permissionCeiling === 'read_only' && args.permission === 'read_only' &&
    args.adapter_id === 'qoder' && swarm.allowedAdapters.includes(args.adapter_id) &&
    (args.workspace_mode === undefined || args.workspace_mode === 'inherit') &&
    !args.model && !args.reasoning_effort;
}

/** Read-only Qoder coordinator lifecycle control: strict `{ name }` only, never extra fields. */
function permitsMemberControl(args: Record<string, unknown>): boolean {
  const keys = Object.keys(args);
  return keys.length === 1 && keys[0] === 'name' &&
    typeof args.name === 'string' && args.name.trim().length > 0;
}

export function permitsQoderRequest(host: SwarmHost, id: string, request: RequestPermissionRequest): boolean {
  const token = host.tokens.bySession(id);
  if (!token || host.tokens.lookup(token)?.sessionId !== id) return false;
  const session = host.service.getSession(id, { includeEvents: false })?.session;
  if (!session || session.adapterId !== 'qoder' || session.metadata?.permissionPolicy !== 'read_only' ||
      session.acpSessionId !== request.sessionId || session.status === 'closed') return false;
  const call = request.toolCall;
  const input = call.rawInput;
  const meta = call._meta?.qoder;
  if (call.kind !== 'other' || !record(meta) || meta.toolName !== 'mcp_call' ||
      !record(input) || typeof input.toolName !== 'string') return false;
  const prefix = `mcp__${swarmServerName(token, session.adapterId)}__`;
  return input.toolName.startsWith(prefix) &&
    permitsSwarmCall(host, token, input.toolName.slice(prefix.length), input.arguments);
}
