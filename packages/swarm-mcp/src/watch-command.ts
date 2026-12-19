import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { errorMessage, isRecord, parseJson } from '@agent-mesh/wire';
import {
  AGENT_MESH_MEMBER_ENV,
  EXTERNAL_CALLER_HEADER,
  defaultExternalGatewayFile,
  parseExternalGatewayDiscovery,
} from './external-gateway.js';
import { toJsonRpcMessage } from './json-rpc.js';

/**
 * `agent-mesh-mcp wait <swarm_id>`: blocks in a background shell until a swarm needs its external
 * coordinator. It only says that something happened; the messages stay queued for `swarm_wait`.
 */

/** Private gateway method behind the command. It registers no caller and hands nothing out. */
export const EXTERNAL_WATCH_METHOD = 'agent_mesh/watch';

export type SwarmWatchState = 'result' | 'failed' | 'finished' | 'question' | 'approval' | 'stopped' | 'unknown' | 'working';

export interface SwarmWatchReply {
  state: SwarmWatchState;
  /** One line for a person or a model; never carries a message body. */
  line: string;
  /** Tool calls waiting for the user right now. */
  approvals: string[];
}

export const WATCH_EXIT_CODES: Readonly<Record<Exclude<SwarmWatchState, 'working'>, number>> = Object.freeze({
  result: 0,
  finished: 0,
  unknown: 2,
  question: 3,
  approval: 4,
  stopped: 5,
  failed: 7,
});
export const WATCH_EXIT_UNREACHABLE = 1;
export const WATCH_EXIT_USAGE = 2;
export const WATCH_EXIT_TIMEOUT = 6;

const DEFAULT_MAX_SECONDS = 3_600;
const LIMIT_MAX_SECONDS = 86_400;
/** One request; far below the idle limits of HTTP clients. */
const HOLD_SECONDS = 25;
/** How long the host may be away: a restart of dsh web takes less. */
const HOST_GRACE_MS = 90_000;
const RETRY_MS = 1_000;

export const WATCH_USAGE =
  'Usage: agent-mesh-mcp wait <swarm_id> [--max-seconds N] [--approval-seen] [--gateway-file PATH]\n' +
  'Exit codes: 0 result or all finished, 3 question or blocker, 4 user approval pending, 5 swarm closed or asleep, 6 max time reached, 7 a worker could not do its task, 1 host unreachable, 2 wrong arguments.';

interface WatchArgs {
  swarmId: string;
  maxSeconds: number;
  approvalSeen: boolean;
  gatewayFile: string | null;
}

export interface WatchCommandOptions {
  args: readonly string[];
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  print: (line: string) => void;
  hostGraceMs?: number;
}

function parseArgs(args: readonly string[]): WatchArgs {
  const parsed: WatchArgs = { swarmId: '', maxSeconds: DEFAULT_MAX_SECONDS, approvalSeen: false, gatewayFile: null };
  const rest = [...args];
  for (let arg = rest.shift(); arg !== undefined; arg = rest.shift()) {
    if (arg === '--approval-seen') {
      parsed.approvalSeen = true;
    } else if (arg === '--max-seconds') {
      const value = Number(rest.shift());
      if (!Number.isInteger(value) || value < 1 || value > LIMIT_MAX_SECONDS) {
        throw new Error(`--max-seconds must be a whole number from 1 to ${LIMIT_MAX_SECONDS}.`);
      }
      parsed.maxSeconds = value;
    } else if (arg === '--gateway-file') {
      const value = rest.shift();
      if (!value) throw new Error('--gateway-file needs a path.');
      parsed.gatewayFile = value;
    } else if (!parsed.swarmId && /^swarm_[0-9a-f]{16}$/.test(arg)) {
      parsed.swarmId = arg;
    } else {
      throw new Error(`Unexpected argument "${arg}".`);
    }
  }
  if (!parsed.swarmId) throw new Error('A swarm id (swarm_ and 16 hex digits) is required.');
  return parsed;
}

function parseReply(text: string): SwarmWatchReply {
  const message = toJsonRpcMessage(parseJson(text));
  if (isRecord(message?.error)) {
    throw new WatchRefused(message.error.code === -32601
      ? 'This Agent Mesh host is older than the wait command; restart it.'
      : String(message.error.message));
  }
  const reply = message?.result;
  if (!isRecord(reply) || typeof reply.state !== 'string' || typeof reply.line !== 'string' || !Array.isArray(reply.approvals)) {
    throw new WatchRefused('The Agent Mesh host sent an answer this wait command does not understand; restart the host.');
  }
  return { state: reply.state as SwarmWatchState, line: reply.line, approvals: reply.approvals.map(String) };
}

/** The host answered, and asking again would not change the answer. */
class WatchRefused extends Error {}

/** Runs the command and returns its exit code. Prints one line; never the token. */
export async function runWatchCommand(options: WatchCommandOptions): Promise<number> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  if (env[AGENT_MESH_MEMBER_ENV]?.trim()) {
    options.print('Swarm members do not wait for swarms: end your turn instead.');
    return WATCH_EXIT_USAGE;
  }
  let args: WatchArgs;
  try {
    args = parseArgs(options.args);
  } catch (error) {
    options.print(`${errorMessage(error)}\n${WATCH_USAGE}`);
    return WATCH_EXIT_USAGE;
  }
  const gatewayFile = args.gatewayFile ?? defaultExternalGatewayFile(env);
  const callerId = `watch-${randomUUID()}`;
  const deadline = Date.now() + args.maxSeconds * 1000;
  let hostSeenAt = Date.now();
  let ignoreApprovals: string[] | null = args.approvalSeen ? null : [];
  let lastLine = '';

  while (Date.now() < deadline) {
    const left = Math.max(1, Math.ceil((deadline - Date.now()) / 1000));
    // The first look with --approval-seen only learns which approvals the caller knows already.
    const hold = ignoreApprovals === null ? 0 : Math.min(HOLD_SECONDS, left);
    let reply: SwarmWatchReply;
    try {
      // Read again every time: a restarted host has a new address and token.
      const gateway = parseExternalGatewayDiscovery(await fs.readFile(gatewayFile, 'utf8'));
      const res = await fetchImpl(gateway.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${gateway.token}`,
          [EXTERNAL_CALLER_HEADER]: callerId,
        },
        body: JSON.stringify({
          jsonrpc: '2.0', id: 1, method: EXTERNAL_WATCH_METHOD,
          params: { swarm_id: args.swarmId, hold_seconds: hold, ignore_approvals: ignoreApprovals ?? [] },
        }),
        signal: AbortSignal.timeout((hold + 15) * 1000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      reply = parseReply(await res.text());
    } catch (error) {
      const refused = error instanceof WatchRefused;
      if (refused || Date.now() - hostSeenAt > (options.hostGraceMs ?? HOST_GRACE_MS)) {
        options.print(refused ? errorMessage(error) : `Agent Mesh is not reachable (${errorMessage(error)}). Is dsh web running? Results are kept; run this command again later.`);
        return WATCH_EXIT_UNREACHABLE;
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(RETRY_MS, Math.max(0, deadline - Date.now()))));
      continue;
    }
    hostSeenAt = Date.now();
    lastLine = reply.line;
    if (ignoreApprovals === null) {
      ignoreApprovals = reply.approvals;
      if (reply.state === 'approval') continue;
    }
    if (reply.state !== 'working') {
      options.print(reply.line);
      return WATCH_EXIT_CODES[reply.state] ?? WATCH_EXIT_UNREACHABLE;
    }
  }
  options.print(`Max time reached after ${args.maxSeconds}s. ${lastLine || 'Agent Mesh did not answer.'} Run this command again to keep waiting.`);
  return WATCH_EXIT_TIMEOUT;
}
