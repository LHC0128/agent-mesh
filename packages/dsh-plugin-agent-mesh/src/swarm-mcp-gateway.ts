import http from 'node:http';

import type { SwarmHost } from './swarm-host.js';
import { memberContext } from './swarm-util.js';
import { permitsSwarmCall, qoderToolView, swarmServerName, type SwarmToolView } from './swarm-permissions.js';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import {
  EXTERNAL_CALLER_HEADER,
  EXTERNAL_CLIENT_HEADER,
  EXTERNAL_CWD_HEADER,
  EXTERNAL_PID_HEADER,
  SWARM_MCP_TOOLS,
  callSwarmTool,
  decodeHeaderValue,
  parseJsonRpcBody,
  toolsForMember,
  type JsonRpcMessage,
  type SwarmMcpBackend,
  type SwarmMcpMemberContext,
} from '@agent-mesh/swarm-mcp';
import { errorMessage } from '@agent-mesh/wire';

/** Reported in initialize; sourced from the plugin manifest so it tracks the released build. */
const SWARM_MCP_VERSION: string = (
  createRequire(import.meta.url)('../package.json') as { version: string }
).version;

/** The one JSON-RPC message shape, owned by @agent-mesh/swarm-mcp. */
export type SwarmMcpJsonRpcMessage = JsonRpcMessage;

/**
 * How the gateway should serve one bearer token.
 *
 * - `unauthorized`: the token was never issued by this plugin.
 * - `idle`: the token is known but no swarm is bound to it. The tool list stays visible
 *   because agents cache it at connect time; calls answer with an explicit error.
 * - `bound`: dispatch in-process for the member the token belongs to.
 */
export type SwarmMcpGatewayRoute =
  | { kind: 'unauthorized' }
  | { kind: 'idle'; view?: SwarmToolView }
  | {
      kind: 'bound';
      memberName: string;
      /** `hungUp()` turns true once the client dropped this request: nobody will read the answer. */
      dispatch: (message: SwarmMcpJsonRpcMessage, hungUp: () => boolean) => Promise<Record<string, unknown>>;
      /** JSON-RPC notifications (no id) of this caller; members have none to act on. */
      notify?: (message: SwarmMcpJsonRpcMessage) => void;
    };

/** Identity headers an external caller (stdio bridge) sends alongside its bearer token. */
export interface SwarmMcpCallerHeaders {
  callerId?: string;
  cwd?: string;
  client?: string;
  pid?: string;
}

export interface SwarmMcpGatewayLogEntry {
  httpMethod: string;
  path: string;
  member: string | null;
  rpcMethods: string[];
  status: number;
}

export type SwarmMcpDispatcher = (
  ctx: SwarmMcpMemberContext,
  message: SwarmMcpJsonRpcMessage,
) => Promise<Record<string, unknown>>;

const IDLE_TOOL_CALL_TEXT =
  'No Agent Mesh swarm is active for this session. Start a swarm from the Agent Mesh panel to get the swarm_* tools.';

const EMPTY_TOOL_LIST_TEXT =
  'The swarm tool list is empty, which would make the swarm tools invisible to an agent that cached its tool list at connect time. Every member must be served at least swarm_status, swarm_post and swarm_read_board.';

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function extractToken(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() ?? null;
}

function toolResult(value: unknown, isError = false): Record<string, unknown> {
  return {
    content: [
      { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) },
    ],
    isError,
  };
}

export function visibleTools(view: SwarmToolView, ctx?: SwarmMcpMemberContext) {
  const tools = ctx ? toolsForMember(ctx) : SWARM_MCP_TOOLS;
  if (view === 'none') return [];
  if (!view) return tools;
  return tools.filter(({ name }) => name === 'swarm_status' || name === 'swarm_post' ||
    name === 'swarm_read_board' ||
    ((name === 'swarm_spawn' || name === 'swarm_retire' || name === 'swarm_restart') &&
      view === 'readonly-coordinator'));
}

function dispatchIdle(message: SwarmMcpJsonRpcMessage, view?: SwarmToolView): Record<string, unknown> {
  const id = message.id as string | number;
  const params = (message.params ?? {}) as Record<string, unknown>;
  switch (message.method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion:
            typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'agent-mesh-swarm', version: SWARM_MCP_VERSION },
        },
      };
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      if (SWARM_MCP_TOOLS.length === 0) {
        return { jsonrpc: '2.0', id, error: { code: -32603, message: EMPTY_TOOL_LIST_TEXT } };
      }
      return { jsonrpc: '2.0', id, result: { tools: visibleTools(view) } };
    case 'tools/call':
      return { jsonrpc: '2.0', id, result: toolResult(IDLE_TOOL_CALL_TEXT, true) };
    default:
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${message.method ?? '(none)'}` },
      };
  }
}

/**
 * In-process JSON-RPC dispatch for a bound member. It mirrors `SwarmMcpHttpServer`, so the
 * gateway can answer member tool calls without a second HTTP hop.
 */
export function createSwarmMcpDispatcher(
  backend: SwarmMcpBackend,
  onRefusedCall?: (ctx: SwarmMcpMemberContext, tool: string, reason: string) => void,
): SwarmMcpDispatcher {
  return async (ctx, message) => {
    const id = message.id as string | number;
    const params = (message.params ?? {}) as Record<string, unknown>;

    switch (message.method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion:
              typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18',
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'agent-mesh-swarm', version: SWARM_MCP_VERSION },
          },
        };
      case 'ping':
        return { jsonrpc: '2.0', id, result: {} };
      case 'tools/list': {
        const tools = toolsForMember(ctx);
        if (tools.length === 0) {
          return { jsonrpc: '2.0', id, error: { code: -32603, message: EMPTY_TOOL_LIST_TEXT } };
        }
        return { jsonrpc: '2.0', id, result: { tools } };
      }
      case 'tools/call': {
        const name = typeof params.name === 'string' ? params.name : '';
        const args: unknown = params.arguments ?? {};
        try {
          return {
            jsonrpc: '2.0',
            id,
            result: toolResult(await callSwarmTool(backend, ctx, name, args)),
          };
        } catch (error) {
          const text = errorMessage(error);
          onRefusedCall?.(ctx, name, text);
          return { jsonrpc: '2.0', id, result: toolResult(text, true) };
        }
      }
      default:
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${message.method ?? '(none)'}` },
        };
    }
  };
}

export class SwarmMcpGateway {
  private readonly route: (token: string, caller: SwarmMcpCallerHeaders) => SwarmMcpGatewayRoute;
  private readonly onLog?: (entry: SwarmMcpGatewayLogEntry) => void;
  private readonly server: http.Server;
  private readonly openStreams = new Set<http.ServerResponse>();
  private baseUrlValue = '';

  constructor(options: {
    route: (token: string, caller: SwarmMcpCallerHeaders) => SwarmMcpGatewayRoute;
    onLog?: (entry: SwarmMcpGatewayLogEntry) => void;
  }) {
    this.route = options.route;
    this.onLog = options.onLog;
    this.server = http.createServer((req, res) => {
      void this.handle(req, res).catch((error) => {
        if (!res.headersSent) {
          res.writeHead(500, { 'content-type': 'application/json' });
        }
        res.end(JSON.stringify({ error: errorMessage(error) }));
      });
    });
    this.server.unref();
  }

  get baseUrl(): string {
    return this.baseUrlValue;
  }

  async listen(host = '127.0.0.1', port = 0): Promise<string> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(port, host, () => {
        this.server.removeListener('error', reject);
        resolve();
      });
    });
    const address = this.server.address() as AddressInfo;
    this.baseUrlValue = `http://${host}:${address.port}`;
    return this.baseUrlValue;
  }

  async close(): Promise<void> {
    for (const stream of this.openStreams) {
      stream.end();
    }
    this.openStreams.clear();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const rpcMethods: string[] = [];
    const tokenValue = extractToken(req.headers.authorization);
    let caller: SwarmMcpCallerHeaders;
    try {
      caller = {
        callerId: decodeHeaderValue(req.headers[EXTERNAL_CALLER_HEADER]),
        cwd: decodeHeaderValue(req.headers[EXTERNAL_CWD_HEADER]),
        client: decodeHeaderValue(req.headers[EXTERNAL_CLIENT_HEADER]),
        pid: decodeHeaderValue(req.headers[EXTERNAL_PID_HEADER]),
      };
    } catch (error) {
      this.log(req.method ?? 'UNKNOWN', req.url ?? '/', null, rpcMethods, 400);
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: errorMessage(error) }));
      return;
    }
    const route = tokenValue ? this.route(tokenValue, caller) : { kind: 'unauthorized' as const };
    const member = route.kind === 'bound' ? route.memberName : null;
    const path = req.url ?? '/';

    if (route.kind === 'unauthorized') {
      this.log(req.method ?? 'UNKNOWN', path, null, rpcMethods, 401);
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }

    if (req.method === 'GET') {
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      });
      this.openStreams.add(res);
      req.on('close', () => this.openStreams.delete(res));
      this.log('GET', path, member, rpcMethods, 200);
      return;
    }

    if (req.method === 'DELETE') {
      this.log('DELETE', path, member, rpcMethods, 200);
      res.writeHead(200).end();
      return;
    }

    if (req.method !== 'POST') {
      this.log(req.method ?? 'UNKNOWN', path, member, rpcMethods, 405);
      res.writeHead(405).end();
      return;
    }

    const raw = await readBody(req);
    const parsed = parseJsonRpcBody(raw);
    if (!parsed.ok) {
      this.log('POST', path, member, rpcMethods, 400);
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: parsed.error }));
      return;
    }

    const messages = parsed.messages;
    for (const message of messages) {
      if (typeof message.method === 'string') rpcMethods.push(message.method);
    }

    let dropped = false;
    res.once('close', () => { dropped = !res.writableEnded; });
    const responses: unknown[] = [];
    for (const message of messages) {
      if (message.id === undefined || message.id === null) {
        if (route.kind === 'bound') route.notify?.(message);
        continue;
      }
      responses.push(
        route.kind === 'bound' ? await route.dispatch(message, () => dropped) : dispatchIdle(message, route.view),
      );
    }

    this.log('POST', path, member, rpcMethods, responses.length > 0 ? 200 : 202);
    if (responses.length === 0) {
      res.writeHead(202).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(Array.isArray(parsed) ? responses : responses[0]));
  }

  private log(
    httpMethod: string,
    path: string,
    member: string | null,
    rpcMethods: string[],
    status: number,
  ): void {
    this.onLog?.({ httpMethod, path, member, rpcMethods, status });
  }
}

export function createSwarmMcpServerEntry(options: {
  baseUrl: string;
  token: string;
  serverName?: string;
  adapterId?: string;
}): {
  type: 'http';
  name: string;
  url: string;
  headers: Array<{ name: string; value: string }>;
} {
  if (!options.baseUrl) throw new Error('Swarm MCP base URL must not be empty.');
  if (!options.token) throw new Error('Swarm MCP token must not be empty.');
  return {
    type: 'http',
    name: options.serverName ?? swarmServerName(options.token, options.adapterId),
    url: `${options.baseUrl.replace(/\/+$/, '')}/mcp`,
    headers: [{ name: 'Authorization', value: `Bearer ${options.token}` }],
  };
}

/**
 * Serves one bearer token: unknown tokens are unauthorized, tokens without a live member stay
 * idle, and a member token dispatches in-process. Read-only Qoder members see a reduced tool list
 * and every call is re-validated against the live turn and session permission.
 */
export function routeSwarmToken(
  host: SwarmHost,
  dispatch: SwarmMcpDispatcher,
  token: string,
): SwarmMcpGatewayRoute {
  const record = host.tokens.lookup(token);
  if (!record) return { kind: 'unauthorized' };
  const rt = record.swarmId ? host.runtimes.get(record.swarmId) : undefined;
  if (!rt || rt.closing || !record.memberName) {
    return { kind: 'idle', view: record.initialTools };
  }
  const member = rt.store.findMember(record.memberName);
  if (!member || member.state === 'killed') return { kind: 'idle' };
  const ctx = memberContext(rt, member);
  return {
    kind: 'bound',
    memberName: member.name,
    dispatch: async (message: SwarmMcpJsonRpcMessage) => {
      if (member.adapterId === 'qoder' && (message.method === 'tools/call' || message.method === 'tools/list')) {
        const session = record.sessionId
          ? host.service.getSession(record.sessionId, { includeEvents: false })?.session : undefined;
        const policy = session?.metadata?.permissionPolicy;
        if (message.method === 'tools/list') {
          const canDelegate = member.role === 'coordinator' && rt.store.readSwarmRecord().permissionCeiling === 'read_only';
          const view = qoderToolView(member.adapterId, policy ?? member.permission, canDelegate);
          return { jsonrpc: '2.0', id: message.id, result: { tools: visibleTools(view, ctx) } };
        }
        if (!session || policy === 'deny_all' || (policy === 'read_only' &&
            !permitsSwarmCall(host, token, message.params?.name, message.params?.arguments ?? {}))) {
          return { jsonrpc: '2.0', id: message.id, error: { code: -32602, message: 'Swarm operation not permitted.' } };
        }
      }
      return dispatch(ctx, message);
    },
  };
}
