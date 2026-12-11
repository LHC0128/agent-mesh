import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { SWARM_MCP_TOOLS } from '@agent-mesh/swarm-mcp';

/**
 * How the gateway should serve one bearer token.
 *
 * - `unauthorized`: the token was never issued by this plugin.
 * - `idle`: the token is known but no swarm is bound to it. The tool list stays visible
 *   because agents cache it at connect time; calls answer with an explicit error.
 * - `bound`: forward to the swarm MCP server that owns the member.
 */
export type SwarmMcpGatewayRoute =
  | { kind: 'unauthorized' }
  | { kind: 'idle' }
  | { kind: 'bound'; baseUrl: string; memberName: string };

export interface SwarmMcpGatewayLogEntry {
  httpMethod: string;
  path: string;
  member: string | null;
  rpcMethods: string[];
  status: number;
  forwarded: boolean;
}

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const IDLE_TOOL_CALL_TEXT =
  'No Agent Mesh swarm is active for this session. Start a swarm from the Agent Mesh panel to get the swarm_* tools.';

const EMPTY_TOOL_LIST_TEXT =
  'The swarm tool list is empty, which would make the swarm tools invisible to an agent that cached its tool list at connect time. Always serve the full swarm tool list.';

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
  return match ? match[1].trim() : null;
}

function toolResult(value: unknown, isError = false): Record<string, unknown> {
  return {
    content: [
      { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) },
    ],
    isError,
  };
}

function dispatchIdle(message: JsonRpcMessage): Record<string, unknown> {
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
          serverInfo: { name: 'agent-mesh-swarm', version: '0.1.0' },
        },
      };
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      if (SWARM_MCP_TOOLS.length === 0) {
        return { jsonrpc: '2.0', id, error: { code: -32603, message: EMPTY_TOOL_LIST_TEXT } };
      }
      return { jsonrpc: '2.0', id, result: { tools: SWARM_MCP_TOOLS } };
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

export class SwarmMcpGateway {
  private readonly route: (token: string) => SwarmMcpGatewayRoute;
  private readonly onLog?: (entry: SwarmMcpGatewayLogEntry) => void;
  private readonly server: http.Server;
  private readonly openStreams = new Set<http.ServerResponse>();
  private baseUrlValue = '';

  constructor(options: {
    route: (token: string) => SwarmMcpGatewayRoute;
    onLog?: (entry: SwarmMcpGatewayLogEntry) => void;
  }) {
    this.route = options.route;
    this.onLog = options.onLog;
    this.server = http.createServer((req, res) => {
      void this.handle(req, res).catch((error) => {
        if (!res.headersSent) {
          res.writeHead(500, { 'content-type': 'application/json' });
        }
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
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
    const route = tokenValue ? this.route(tokenValue) : { kind: 'unauthorized' as const };
    const member = route.kind === 'bound' ? route.memberName : null;
    const path = req.url ?? '/';

    if (route.kind === 'unauthorized') {
      this.log(req.method ?? 'UNKNOWN', path, null, rpcMethods, 401, false);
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
      this.log('GET', path, member, rpcMethods, 200, false);
      return;
    }

    if (req.method === 'DELETE') {
      this.log('DELETE', path, member, rpcMethods, 200, false);
      res.writeHead(200).end();
      return;
    }

    if (req.method !== 'POST') {
      this.log(req.method ?? 'UNKNOWN', path, member, rpcMethods, 405, false);
      res.writeHead(405).end();
      return;
    }

    const raw = await readBody(req);

    if (route.kind === 'bound') {
      const upstream = await fetch(`${route.baseUrl}/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          authorization: req.headers.authorization ?? '',
        },
        body: raw,
      });
      const text = await upstream.text();
      this.collectMethods(raw, rpcMethods);
      this.log('POST', path, member, rpcMethods, upstream.status, true);
      res.writeHead(upstream.status, {
        'content-type': upstream.headers.get('content-type') ?? 'application/json',
      });
      res.end(text);
      return;
    }

    let parsed: JsonRpcMessage | JsonRpcMessage[];
    try {
      parsed = JSON.parse(raw) as JsonRpcMessage | JsonRpcMessage[];
    } catch {
      this.log('POST', path, member, rpcMethods, 400, false);
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid json' }));
      return;
    }

    const messages = Array.isArray(parsed) ? parsed : [parsed];
    const responses: unknown[] = [];
    for (const message of messages) {
      if (typeof message.method === 'string') rpcMethods.push(message.method);
      if (message.id === undefined || message.id === null) continue;
      responses.push(dispatchIdle(message));
    }

    this.log('POST', path, member, rpcMethods, responses.length > 0 ? 200 : 202, false);
    if (responses.length === 0) {
      res.writeHead(202).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(Array.isArray(parsed) ? responses : responses[0]));
  }

  private collectMethods(raw: string, into: string[]): void {
    try {
      const parsed = JSON.parse(raw) as JsonRpcMessage | JsonRpcMessage[];
      for (const message of Array.isArray(parsed) ? parsed : [parsed]) {
        if (typeof message.method === 'string') into.push(message.method);
      }
    } catch {
      // The upstream server reports malformed payloads; logging is best effort.
    }
  }

  private log(
    httpMethod: string,
    path: string,
    member: string | null,
    rpcMethods: string[],
    status: number,
    forwarded: boolean,
  ): void {
    this.onLog?.({ httpMethod, path, member, rpcMethods, status, forwarded });
  }
}

export function createSwarmMcpServerEntry(options: {
  baseUrl: string;
  token: string;
  serverName?: string;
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
    name: options.serverName ?? 'agent-mesh-swarm',
    url: `${options.baseUrl.replace(/\/+$/, '')}/mcp`,
    headers: [{ name: 'Authorization', value: `Bearer ${options.token}` }],
  };
}
