import http from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { UPDATE_GOAL_TOOL, parseGoalUpdate, type SwarmMcpUpdateGoalInput } from './update-goal.js';
import {
  EXTERNAL_TOOL_DESCRIPTIONS,
  WAIT_TOOL_DESCRIPTION,
  WAIT_TOOL_NAME,
  WAIT_TOOL_SCHEMA,
  parseWaitInput,
  type SwarmMcpWaitInput,
} from './external-tools.js';

export type { SwarmMcpUpdateGoalInput } from './update-goal.js';

/** Reported in initialize; sourced from the manifest so it tracks the released build. */
const SWARM_MCP_VERSION: string = (
  createRequire(import.meta.url)('../package.json') as { version: string }
).version;

export interface SwarmMcpMemberContext {
  swarmId: string;
  memberName: string;
  role: 'coordinator' | 'worker';
  depth: 0 | 1 | 2;
  /**
   * `external`: the coordinator is a CLI outside the mesh that reached the gateway through the
   * stdio bridge. It sees the external tool view (with `swarm_wait`) instead of the ACP one.
   */
  host?: 'external';
}

export type SwarmWakeMode = 'each' | 'all';

/**
 * The one default for a dispatch that omits `wake`. The runtime, the tool descriptions and the
 * member prompt all read it from here, so what the model is told is what the runtime does.
 * Fresh spawns batch (a batch with one target behaves exactly like "each"); posts wake per reply,
 * because review handoffs and replies to a working member must never be held in a batch.
 */
export function defaultSwarmWake(input: { op: 'spawn' | 'post'; standby?: boolean }): SwarmWakeMode {
  return input.op === 'spawn' && !input.standby ? 'all' : 'each';
}

/** Model-facing wording of {@link defaultSwarmWake}. */
export const SWARM_WAKE_DEFAULT_RULE =
  'Default wake: spawns in the same turn batch ("all": one wake after all settle; one spawn = "each"); posts and standby spawns use "each" (wake per reply), so pass wake="all" on every post of a same-turn fan-out. Urgent, blocker and question posts always wake immediately.';

export interface SwarmMcpPostInput {
  reviewer?: string;
  review_action?: 'submit' | 'changes' | 'pass';
  artifact_ref?: string;
  idempotency_key: string;
  kind: string;
  body: string;
  mentions?: string[];
  priority?: string;
  reply_to_seq?: number;
  wake?: SwarmWakeMode;
}

export interface SwarmMcpReadBoardInput {
  from_seq?: number;
  to_seq?: number;
  limit?: number;
  sender?: string;
  mentions_me?: boolean;
}

export interface SwarmMcpSpawnInput {
  idempotency_key: string;
  name: string;
  brief: string;
  standby?: boolean;
  adapter_id: string;
  permission: string;
  workspace_mode?: string;
  model?: string;
  reasoning_effort?: string;
  wake?: SwarmWakeMode;
}

export interface SwarmMcpRetireInput {
  name: string;
}

export interface SwarmMcpRestartInput {
  name: string;
}

export interface SwarmMcpBackend {
  resolve(token: string): SwarmMcpMemberContext | null;
  status(ctx: SwarmMcpMemberContext): Promise<unknown>;
  updateGoal(ctx: SwarmMcpMemberContext, input: SwarmMcpUpdateGoalInput): Promise<unknown>;
  post(ctx: SwarmMcpMemberContext, input: SwarmMcpPostInput): Promise<unknown>;
  readBoard(ctx: SwarmMcpMemberContext, input: SwarmMcpReadBoardInput): Promise<unknown>;
  spawn(ctx: SwarmMcpMemberContext, input: SwarmMcpSpawnInput): Promise<unknown>;
  retire(ctx: SwarmMcpMemberContext, input: SwarmMcpRetireInput): Promise<unknown>;
  restart(ctx: SwarmMcpMemberContext, input: SwarmMcpRestartInput): Promise<unknown>;
  /** Only hosts that serve external coordinators implement the long-poll inbox. */
  wait?(ctx: SwarmMcpMemberContext, input: SwarmMcpWaitInput): Promise<unknown>;
}

export interface SwarmMcpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties: boolean;
  };
}

export interface SwarmMcpLogEntry {
  httpMethod: string;
  path: string;
  member: string | null;
  rpcMethods: string[];
  status: number;
}

const WAKE_PARAM_DESCRIPTION =
  `Wake policy for this dispatch. "each": wake me when each target replies. "all": every wake="all" spawn/post in this turn joins one batch, delivered in one wake after all settle. ${SWARM_WAKE_DEFAULT_RULE}`;

const STATUS_TOOL: SwarmMcpToolDefinition = {
  name: 'swarm_status',
  description:
    'Show this swarm: goal, focus, revision and lock, roster with states, board head sequence and remaining wake budget. Do not poll in a loop waiting for replies; end your turn to be woken automatically.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
};

const POST_TOOL: SwarmMcpToolDefinition = {
  name: 'swarm_post',
  description:
    `Append a message to the shared swarm board. Use structured mentions to wake members asynchronously (mentioning yourself is ignored). ${SWARM_WAKE_DEFAULT_RULE} After posting a waking mention, end your turn so replies can wake you; never call wait_agent or poll for swarm replies.`,
  inputSchema: {
    type: 'object',
    properties: {
      idempotency_key: { type: 'string', description: 'Stable key so a retried post is not duplicated.' },
      kind: {
        type: 'string',
        enum: [
          'brief',
          'directive',
          'handoff',
          'question',
          'blocker',
          'review_request',
          'result',
          'ack',
          'status_update',
        ],
      },
      body: { type: 'string', description: 'Message body (max 16000 characters).' },
      mentions: {
        type: 'array',
        items: { type: 'string' },
        description: 'Member names to wake. "all" is only allowed for the coordinator. Blocker/question posts must mention someone (usually coordinator).',
      },
      priority: { type: 'string', enum: ['normal', 'urgent'] },
      reply_to_seq: { type: 'integer', description: 'Board sequence this message replies to.' },
      reviewer: { type: 'string', description: 'Optional coordinator directive: mention one owner and name a separate read_only reviewer. Put acceptance criteria in body.' },
      review_action: { type: 'string', enum: ['submit', 'changes', 'pass'],
        description: 'For assigned reviews only: reply_to_seq=current step, omit mentions. submit=review_request, changes=handoff, pass=result.' },
      artifact_ref: { type: 'string', description: 'Only with review_action=submit on a review step assigned by the coordinator: unique revision ID, preferably an immutable commit hash. Plain results put the hash in the body.' },
      wake: {
        type: 'string',
        enum: ['each', 'all'],
        description:
          WAKE_PARAM_DESCRIPTION,
      },
    },
    required: ['idempotency_key', 'kind', 'body'],
    additionalProperties: false,
  },
};

const READ_BOARD_TOOL: SwarmMcpToolDefinition = {
  name: 'swarm_read_board',
  description:
    'Read board messages by sequence range, sender or mention. Use it to recover posts that were folded out of a wake delta.',
  inputSchema: {
    type: 'object',
    properties: {
      from_seq: { type: 'integer' },
      to_seq: { type: 'integer' },
      limit: { type: 'integer', description: '1-200, default 50.' },
      sender: { type: 'string' },
      mentions_me: { type: 'boolean' },
    },
    additionalProperties: false,
  },
};

const SPAWN_TOOL: SwarmMcpToolDefinition = {
  name: 'swarm_spawn',
  description:
    'Spawn a worker member with a brief (non-blocking). The swarm enforces a hard active-worker concurrency quota: check swarm_status for activeWorkerCount/maxActiveWorkers and retire one with swarm_retire before exceeding it (an over-quota spawn is rejected without creating anything). Spawns in the same turn batch by default (0-token wait until all workers settle, then one wake); pass wake="each" to be woken per reply. Urgent, blocker and question posts still wake immediately. End your turn after dispatching; never call wait_agent or poll for swarm replies. Depth is limited to 2; members at depth 2 cannot spawn.',
  inputSchema: {
    type: 'object',
    properties: {
      idempotency_key: { type: 'string' },
      name: { type: 'string', description: 'Lowercase member name, e.g. "frontend".' },
      brief: { type: 'string', description: 'Assignment brief (max 16000 characters).' },
      standby: { type: 'boolean', description: 'For a role-only brief, start the session without inference. Dispatch later via a waking post (no wake="all" at spawn). Default false.' },
      adapter_id: { type: 'string', description: 'Adapter to run, e.g. qoder / antigravity / dsh.' },
      permission: { type: 'string', enum: ['read_only', 'workspace_full'] },
      workspace_mode: {
        type: 'string',
        enum: ['inherit', 'worktree'],
        description:
          'Use "worktree" for coding workers needing an isolated Git worktree (host-managed; avoids manual git worktree add); "inherit" for read_only or shared directory.',
      },
      model: { type: 'string' },
      reasoning_effort: { type: 'string' },
      wake: {
        type: 'string',
        enum: ['each', 'all'],
        description:
          WAKE_PARAM_DESCRIPTION,
      },
    },
    required: ['idempotency_key', 'name', 'brief', 'adapter_id', 'permission'],
    additionalProperties: false,
  },
};

const RETIRE_TOOL: SwarmMcpToolDefinition = {
  name: 'swarm_retire',
  description:
    'Coordinator only. Retire a worker you spawned (cascades to its descendants): closes its ACP session, frees its active-worker slot and keeps its worktree. Retired members stay on the roster and can be brought back with swarm_restart.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Worker you spawned.' },
    },
    required: ['name'],
    additionalProperties: false,
  },
};

const RESTART_TOOL: SwarmMcpToolDefinition = {
  name: 'swarm_restart',
  description:
    'Coordinator only. Restart a retired (killed) worker you spawned: reuses its worktree and board cursors, reattaches its previous agent session when the CLI supports it (otherwise starts a fresh context), and respects the active-worker quota. Dispatch work afterwards with swarm_post mentions=[name].',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Retired worker you spawned.' },
    },
    required: ['name'],
    additionalProperties: false,
  },
};

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

/**
 * The tool list is a frozen constant: it never grows with the board or the roster, so an agent
 * that cached `tools/list` at connect time keeps a complete view of the swarm tools.
 */
export const SWARM_MCP_TOOLS: readonly SwarmMcpToolDefinition[] = deepFreeze([
  STATUS_TOOL,
  POST_TOOL,
  READ_BOARD_TOOL,
  SPAWN_TOOL,
  UPDATE_GOAL_TOOL,
  RETIRE_TOOL,
  RESTART_TOOL,
]);

const WAIT_TOOL: SwarmMcpToolDefinition = {
  name: WAIT_TOOL_NAME,
  description: WAIT_TOOL_DESCRIPTION,
  inputSchema: WAIT_TOOL_SCHEMA,
};

/**
 * Frozen tool list of an external coordinator: the coordinator tools with wording for a caller
 * that is never woken, plus `swarm_wait`. Static for the same reason as `SWARM_MCP_TOOLS`.
 */
export const EXTERNAL_SWARM_MCP_TOOLS: readonly SwarmMcpToolDefinition[] = deepFreeze([
  ...SWARM_MCP_TOOLS.map((tool) => {
    const description = EXTERNAL_TOOL_DESCRIPTIONS[tool.name];
    return description ? { ...tool, description } : tool;
  }),
  WAIT_TOOL,
]);

export function toolsForMember(ctx: SwarmMcpMemberContext): SwarmMcpToolDefinition[] {
  if (ctx.host === 'external') {
    return ctx.role === 'coordinator' && ctx.depth === 0 ? [...EXTERNAL_SWARM_MCP_TOOLS] : [];
  }
  const coordinator = ctx.role === 'coordinator' && ctx.depth === 0;
  return SWARM_MCP_TOOLS.filter((tool) => {
    if (tool.name === UPDATE_GOAL_TOOL.name) return coordinator;
    if (tool.name === RETIRE_TOOL.name || tool.name === RESTART_TOOL.name) return coordinator;
    if (tool.name === 'swarm_spawn') return ctx.depth < 2;
    return true;
  });
}

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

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
    content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
    isError,
  };
}

function requireString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`"${key}" must be a non-empty string.`);
  }
  return value;
}

function optionalString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new Error(`"${key}" must be a string.`);
  return value;
}

function optionalNumber(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`"${key}" must be a number.`);
  }
  return value;
}

/** The legacy group-id field is rejected, never silently treated as the default wake mode. */
function optionalWake(args: Record<string, unknown>): SwarmWakeMode | undefined {
  if (args.join_group !== undefined) {
    throw new Error('"join_group" was removed; use "wake": "each" or "all" (default "each").');
  }
  const value = args.wake;
  if (value === undefined) return undefined;
  if (value === 'each' || value === 'all') return value;
  throw new Error(`"wake" must be "each" or "all" (got ${JSON.stringify(value)}).`);
}

function parseMemberTarget(
  args: Record<string, unknown>,
  toolName: string,
): SwarmMcpRetireInput {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error(`${toolName} arguments must be an object.`);
  }
  for (const key of Object.keys(args)) {
    if (key !== 'name') throw new Error(`Unexpected ${toolName} field "${key}".`);
  }
  const raw = args.name;
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('"name" must be a non-empty string.');
  }
  return { name: raw.trim() };
}

/** Shared HTTP and gateway dispatch. The transport must resolve ctx from the bearer token. */
export async function callSwarmTool(
  backend: SwarmMcpBackend,
  ctx: SwarmMcpMemberContext,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  if (!toolsForMember(ctx).some((tool) => tool.name === name)) {
    throw new Error(`Tool "${name}" is not available to member "${ctx.memberName}".`);
  }
  switch (name) {
    case 'swarm_status':
      return backend.status(ctx);
    case UPDATE_GOAL_TOOL.name:
      return backend.updateGoal(ctx, parseGoalUpdate(args));
    case 'swarm_post': {
      const mentions = args.mentions;
      if (mentions !== undefined && !Array.isArray(mentions)) {
        throw new Error('"mentions" must be an array of member names.');
      }
      const wake = optionalWake(args);
      const action = args.review_action;
      if (action !== undefined && action !== 'submit' && action !== 'changes' && action !== 'pass') {
        throw new Error('Invalid review_action.');
      }
      return backend.post(ctx, {
        ...(args.reviewer !== undefined ? { reviewer: requireString(args, 'reviewer') } : {}),
        ...(action !== undefined ? { review_action: action } : {}),
        ...(args.artifact_ref !== undefined ? { artifact_ref: requireString(args, 'artifact_ref') } : {}),
        idempotency_key: requireString(args, 'idempotency_key'),
        kind: requireString(args, 'kind'),
        body: requireString(args, 'body'),
        mentions: (mentions ?? []).map((m) => {
          if (typeof m !== 'string') throw new Error('"mentions" must contain only strings.');
          return m;
        }),
        priority: optionalString(args, 'priority'),
        reply_to_seq: optionalNumber(args, 'reply_to_seq'),
        ...(wake !== undefined ? { wake } : {}),
      });
    }
    case 'swarm_read_board':
      return backend.readBoard(ctx, {
        from_seq: optionalNumber(args, 'from_seq'),
        to_seq: optionalNumber(args, 'to_seq'),
        limit: optionalNumber(args, 'limit'),
        sender: optionalString(args, 'sender'),
        mentions_me: typeof args.mentions_me === 'boolean' ? args.mentions_me : undefined,
      });
    case 'swarm_spawn': {
      const wake = optionalWake(args);
      if (args.standby !== undefined && typeof args.standby !== 'boolean') {
        throw new Error('standby must be a boolean.');
      }
      return backend.spawn(ctx, {
        idempotency_key: requireString(args, 'idempotency_key'),
        name: requireString(args, 'name'),
        brief: requireString(args, 'brief'),
        ...(args.standby !== undefined ? { standby: args.standby } : {}),
        adapter_id: requireString(args, 'adapter_id'),
        permission: requireString(args, 'permission'),
        workspace_mode: optionalString(args, 'workspace_mode'),
        model: optionalString(args, 'model'),
        reasoning_effort: optionalString(args, 'reasoning_effort'),
        ...(wake !== undefined ? { wake } : {}),
      });
    }
    case 'swarm_retire':
      return backend.retire(ctx, parseMemberTarget(args, 'swarm_retire'));
    case 'swarm_restart':
      return backend.restart(ctx, parseMemberTarget(args, 'swarm_restart'));
    case WAIT_TOOL_NAME:
      if (!backend.wait) throw new Error('This Agent Mesh host does not serve swarm_wait.');
      return backend.wait(ctx, parseWaitInput(args));
    default:
      throw new Error(`Unhandled tool "${name}".`);
  }
}

export class SwarmMcpHttpServer {
  private readonly backend: SwarmMcpBackend;
  private readonly onLog?: (entry: SwarmMcpLogEntry) => void;
  private readonly server: http.Server;
  private readonly openStreams = new Set<http.ServerResponse>();
  private baseUrlValue = '';

  constructor(options: { backend: SwarmMcpBackend; onLog?: (entry: SwarmMcpLogEntry) => void }) {
    this.backend = options.backend;
    this.onLog = options.onLog;
    this.server = http.createServer((req, res) => {
      void this.handle(req, res).catch((error) => {
        if (!res.headersSent) {
          res.writeHead(500, { 'content-type': 'application/json' });
        }
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
      });
    });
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

  unref(): void {
    this.server.unref();
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const rpcMethods: string[] = [];
    const token = extractToken(req.headers.authorization);
    const ctx = token ? this.backend.resolve(token) : null;
    const path = req.url ?? '/';

    if (!ctx) {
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
      this.log('GET', path, ctx.memberName, rpcMethods, 200);
      return;
    }

    if (req.method === 'DELETE') {
      this.log('DELETE', path, ctx.memberName, rpcMethods, 200);
      res.writeHead(200).end();
      return;
    }

    if (req.method !== 'POST') {
      this.log(req.method ?? 'UNKNOWN', path, ctx.memberName, rpcMethods, 405);
      res.writeHead(405).end();
      return;
    }

    const raw = await readBody(req);
    let parsed: JsonRpcMessage | JsonRpcMessage[];
    try {
      parsed = JSON.parse(raw) as JsonRpcMessage | JsonRpcMessage[];
    } catch {
      this.log('POST', path, ctx.memberName, rpcMethods, 400);
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid json' }));
      return;
    }

    const messages = Array.isArray(parsed) ? parsed : [parsed];
    const responses: unknown[] = [];
    for (const message of messages) {
      if (typeof message.method === 'string') rpcMethods.push(message.method);
      if (message.id === undefined || message.id === null) continue;
      responses.push(await this.dispatch(ctx, message));
    }

    this.log('POST', path, ctx.memberName, rpcMethods, responses.length > 0 ? 200 : 202);
    if (responses.length === 0) {
      res.writeHead(202).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(Array.isArray(parsed) ? responses : responses[0]));
  }

  private async dispatch(
    ctx: SwarmMcpMemberContext,
    message: JsonRpcMessage,
  ): Promise<Record<string, unknown>> {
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
          return {
            jsonrpc: '2.0',
            id,
            error: {
              code: -32603,
              message:
                'The swarm tool list is empty, which would make the swarm tools invisible to an agent that cached its tool list at connect time. Every member must be served at least swarm_status, swarm_post and swarm_read_board.',
            },
          };
        }
        return { jsonrpc: '2.0', id, result: { tools } };
      }
      case 'tools/call': {
        const name = typeof params.name === 'string' ? params.name : '';
        const args = (params.arguments ?? {}) as Record<string, unknown>;
        try {
          const value = await callSwarmTool(this.backend, ctx, name, args);
          return { jsonrpc: '2.0', id, result: toolResult(value) };
        } catch (error) {
          const text = error instanceof Error ? error.message : String(error);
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
