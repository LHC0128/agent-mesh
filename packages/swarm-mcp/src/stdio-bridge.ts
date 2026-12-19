import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import readline from 'node:readline';

import {
  AGENT_MESH_MEMBER_ENV,
  EXTERNAL_CALLER_HEADER,
  EXTERNAL_CLIENT_HEADER,
  EXTERNAL_CWD_HEADER,
  EXTERNAL_PID_HEADER,
  defaultExternalGatewayFile,
  encodeHeaderValue,
  parseExternalGatewayDiscovery,
  type ExternalGatewayDiscovery,
} from './external-gateway.js';
import { EXTERNAL_SWARM_MCP_TOOLS } from './server.js';
import { errorMessage, onSettled, parseJson } from '@agent-mesh/wire';
import { toJsonRpcMessage, type JsonRpcMessage } from './json-rpc.js';

const BRIDGE_VERSION: string = (
  createRequire(import.meta.url)('../package.json') as { version: string }
).version;

/** Notification the bridge sends when its client hangs up, so the host can put the swarm to sleep. */
export const EXTERNAL_CALLER_CLOSED_METHOD = 'notifications/agent_mesh/caller_closed';

/** Overrides the working directory the bridge reports (defaults to the bridge process cwd). */
export const EXTERNAL_CWD_ENV = 'AGENT_MESH_CWD';

const CLOSE_NOTICE_TIMEOUT_MS = 2000;

const INSTRUCTIONS =
  'Agent Mesh lets you delegate work to other coding agents (Claude Code, Codex, Qoder, Antigravity…) as sub-agents. ' +
  'Call swarm_status to see which adapters you can spawn, swarm_spawn to start one with a brief, and swarm_wait to collect its reply. ' +
  'To continue earlier delegated work, swarm_status lists this project\'s swarms and swarm_resume reconnects one with its original agents. ' +
  'The user can watch and approve sub-agent actions in the Agent Mesh panel.';

const MEMBER_REFUSAL =
  'This agent was started by Agent Mesh as a swarm member: use your own agent-mesh-swarm tools, not the external entry.';

export interface StdioBridgeOptions {
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  fetchImpl?: typeof fetch;
  readFile?: (file: string) => Promise<string>;
  /** Diagnostics only (stderr in the CLI): stdout belongs to the MCP protocol. */
  log?: (message: string) => void;
}

function toolError(id: string | number, text: string): Record<string, unknown> {
  return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], isError: true } };
}

/**
 * MCP stdio server that an external CLI launches. initialize / tools/list are answered locally
 * (the tool list is static, so it is complete even while Agent Mesh is not running); tools/call
 * is forwarded to the running host's loopback gateway with the external token from the
 * discovery file, re-read on each call. Resolves when the client closes stdin.
 */
export async function runStdioBridge(options: StdioBridgeOptions): Promise<void> {
  const env = options.env ?? process.env;
  const isMember = Boolean(env[AGENT_MESH_MEMBER_ENV]?.trim());
  const fetchImpl = options.fetchImpl ?? fetch;
  const readFile = options.readFile ?? ((file: string) => fs.readFile(file, 'utf8'));
  const log = options.log ?? (() => undefined);
  const discoveryFile = defaultExternalGatewayFile(env);
  const callerId = randomUUID();
  const cwd = env[EXTERNAL_CWD_ENV]?.trim() || options.cwd || process.cwd();
  let clientName = 'external';
  const inflight = new Map<string | number, AbortController>();
  const pending = new Set<Promise<void>>();

  const write = (message: unknown): void => {
    options.output.write(`${JSON.stringify(message)}\n`);
  };

  const discover = async (): Promise<ExternalGatewayDiscovery> => {
    let raw: string;
    try {
      raw = await readFile(discoveryFile);
    } catch (error) {
      throw new Error(
        `Agent Mesh is not running or has external callers disabled (no ${discoveryFile}: ${errorMessage(error)}). ` +
          'Start dsh web with the Agent Mesh plugin, then retry.',
      );
    }
    return parseExternalGatewayDiscovery(raw);
  };

  const post = async (body: JsonRpcMessage, signal?: AbortSignal): Promise<Response> => {
    const gateway = await discover();
    try {
      return await fetchImpl(gateway.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${gateway.token}`,
          [EXTERNAL_CALLER_HEADER]: callerId,
          [EXTERNAL_CWD_HEADER]: encodeHeaderValue(cwd),
          [EXTERNAL_CLIENT_HEADER]: encodeHeaderValue(clientName),
          [EXTERNAL_PID_HEADER]: String(process.pid),
        },
        body: JSON.stringify(body),
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      throw new Error(`Agent Mesh gateway ${gateway.url} is unreachable (${errorMessage(error)}). Is dsh web still running?`);
    }
  };

  const forwardToolCall = async (message: JsonRpcMessage, id: string | number): Promise<void> => {
    const controller = new AbortController();
    inflight.set(id, controller);
    try {
      const res = await post({ jsonrpc: '2.0', id, method: 'tools/call', params: message.params ?? {} }, controller.signal);
      if (res.status === 401) {
        write(toolError(id, 'Agent Mesh rejected the external token: the host restarted or disabled external callers. Retry once; if it persists, check the Agent Mesh settings.'));
        return;
      }
      const text = await res.text();
      if (!res.ok) {
        write(toolError(id, `Agent Mesh gateway answered HTTP ${res.status}: ${text.slice(0, 500)}`));
        return;
      }
      const reply = toJsonRpcMessage(parseJson(text));
      if (!reply) {
        write(toolError(id, `Agent Mesh gateway answered with a non-JSON-RPC body: ${text.slice(0, 500)}`));
        return;
      }
      write({ ...reply, id });
    } catch (error) {
      if (controller.signal.aborted) return;
      write(toolError(id, errorMessage(error)));
    } finally {
      inflight.delete(id);
    }
  };

  const handle = (message: JsonRpcMessage): void => {
    const id = message.id;
    if (id === undefined || id === null) {
      if (message.method === 'notifications/cancelled') {
        const target = message.params?.requestId;
        if (typeof target === 'string' || typeof target === 'number') inflight.get(target)?.abort();
      }
      return;
    }
    switch (message.method) {
      case 'initialize': {
        const params = message.params ?? {};
        const info = params.clientInfo as { name?: unknown } | undefined;
        if (typeof info?.name === 'string' && info.name.trim()) clientName = info.name.trim().slice(0, 80);
        write({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18',
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'agent-mesh', version: BRIDGE_VERSION },
            instructions: isMember ? MEMBER_REFUSAL : INSTRUCTIONS,
          },
        });
        return;
      }
      case 'ping':
        write({ jsonrpc: '2.0', id, result: {} });
        return;
      case 'tools/list':
        write({ jsonrpc: '2.0', id, result: { tools: isMember ? [] : EXTERNAL_SWARM_MCP_TOOLS } });
        return;
      case 'tools/call': {
        if (isMember) {
          write(toolError(id, MEMBER_REFUSAL));
          return;
        }
        const task = forwardToolCall(message, id);
        pending.add(task);
        onSettled(task, () => pending.delete(task));
        return;
      }
      default:
        write({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${message.method ?? '(none)'}` } });
    }
  };

  const lines = readline.createInterface({ input: options.input, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    let data: unknown;
    try {
      data = parseJson(line);
    } catch (error) {
      write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: `Parse error: ${errorMessage(error)}` } });
      continue;
    }
    const message = toJsonRpcMessage(data);
    if (!message) {
      write({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Expected one JSON-RPC object per line.' } });
      continue;
    }
    handle(message);
  }

  // The client is gone: nobody can read answers to calls still in flight.
  for (const controller of inflight.values()) controller.abort();
  await Promise.all(pending);
  if (isMember) return;
  // The client hung up: tell the host, which lets running work finish and then puts the swarm to sleep.
  try {
    await post(
      { jsonrpc: '2.0', method: EXTERNAL_CALLER_CLOSED_METHOD, params: {} },
      AbortSignal.timeout(CLOSE_NOTICE_TIMEOUT_MS),
    );
  } catch (error) {
    log(`agent-mesh bridge: close notice not delivered (${errorMessage(error)})`);
  }
}
