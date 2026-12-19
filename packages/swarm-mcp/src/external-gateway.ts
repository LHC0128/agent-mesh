import * as os from 'node:os';
import * as path from 'node:path';
import { errorMessage } from '@agent-mesh/wire';

/**
 * Rendezvous between a running Agent Mesh host and the stdio bridge an external CLI launches.
 * The host writes the discovery file (gateway URL + external bearer token) next to its config;
 * the bridge reads it on every call, so a restarted host is picked up without reconfiguring.
 */
export interface ExternalGatewayDiscovery {
  version: 1;
  /** Full MCP endpoint, e.g. http://127.0.0.1:51234/mcp. */
  url: string;
  token: string;
  pid: number;
  writtenAt: string;
}

/** Overrides where the bridge looks for the discovery file (tests, non-default config dirs). */
export const EXTERNAL_GATEWAY_FILE_ENV = 'AGENT_MESH_GATEWAY_FILE';

/**
 * Set on every agent process Agent Mesh starts. A bridge that sees it serves no tools, so a
 * worker CLI that also loads the user's global `agent-mesh` MCP entry cannot recurse into the
 * mesh through the external door (it keeps its own per-member swarm endpoint).
 */
export const AGENT_MESH_MEMBER_ENV = 'AGENT_MESH_MEMBER';

/** Per-request identity headers the bridge sends with the external token. Values are URI-encoded. */
export const EXTERNAL_CALLER_HEADER = 'x-agent-mesh-caller';
export const EXTERNAL_CWD_HEADER = 'x-agent-mesh-cwd';
export const EXTERNAL_CLIENT_HEADER = 'x-agent-mesh-client';
/** Bridge process id: the host uses it to tell a coordinator that is still online from a dead one. */
export const EXTERNAL_PID_HEADER = 'x-agent-mesh-pid';

export const EXTERNAL_GATEWAY_FILE_NAME = 'external-gateway.json';

/** Default location: beside the default Agent Mesh config (`~/.dsh/agent-mesh/config.json`). */
export function defaultExternalGatewayFile(env: NodeJS.ProcessEnv = process.env): string {
  const override = env[EXTERNAL_GATEWAY_FILE_ENV]?.trim();
  if (override) return override;
  return path.join(os.homedir(), '.dsh', 'agent-mesh', EXTERNAL_GATEWAY_FILE_NAME);
}

export function parseExternalGatewayDiscovery(raw: string): ExternalGatewayDiscovery {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object') throw new Error('Discovery file is not a JSON object.');
  const record = parsed as Record<string, unknown>;
  if (record.version !== 1) throw new Error(`Unsupported discovery version ${String(record.version)}.`);
  const { url, token, pid, writtenAt } = record;
  if (typeof url !== 'string' || !/^http:\/\/127\.0\.0\.1:\d+\/mcp$/.test(url)) {
    throw new Error('Discovery url must be a loopback http://127.0.0.1:<port>/mcp endpoint.');
  }
  if (typeof token !== 'string' || token.length < 32) throw new Error('Discovery token is missing.');
  if (typeof pid !== 'number' || typeof writtenAt !== 'string') {
    throw new Error('Discovery file is missing pid/writtenAt.');
  }
  return { version: 1, url, token, pid, writtenAt };
}

/** Header values must stay ASCII: paths and client names are URI-encoded on the wire. */
export function encodeHeaderValue(value: string): string {
  return encodeURIComponent(value);
}

export function decodeHeaderValue(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === undefined || raw === '') return undefined;
  try {
    return decodeURIComponent(raw);
  } catch (error) {
    throw new Error(`Malformed agent-mesh header value: ${errorMessage(error)}`);
  }
}
