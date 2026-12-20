import http from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { UPDATE_GOAL_TOOL, parseGoalUpdate, type SwarmMcpUpdateGoalInput } from './update-goal.js';
import {
  EXTERNAL_TOOL_VIEWS,
  RESUME_TOOL_DESCRIPTION,
  RESUME_TOOL_NAME,
  RESUME_TOOL_SCHEMA,
  STATUS_TOOL_DESCRIPTION,
  STATUS_TOOL_NAME,
  STATUS_TOOL_SCHEMA,
  WAIT_TOOL_DESCRIPTION,
  WAIT_TOOL_NAME,
  WAIT_TOOL_SCHEMA,
  parseWaitInput,
  type SwarmMcpWaitInput,
} from './external-tools.js';
import { assertMatchesSchema, dropNullOptionals, errorMessage, isRecord, type JsonSchema } from '@agent-mesh/wire';
import { parseJsonRpcBody, type JsonRpcMessage } from './json-rpc.js';

export type { SwarmMcpUpdateGoalInput } from './update-goal.js';

/** Reported in initialize; sourced from the manifest so it tracks the released build. */
const SWARM_MCP_VERSION: string = (
  createRequire(import.meta.url)('../package.json') as { version: string }
).version;

export interface SwarmMcpMemberContext {
  swarmId: string;
  memberName: string;
  role: 'coordinator' | 'worker';
  depth: 0 | 1;
  /**
   * `external`: the coordinator is a CLI outside the mesh that reached the gateway through the
   * stdio bridge. It sees the external tool view (with `swarm_wait`) instead of the ACP one.
   */
  host?: 'external';
  /** Worker of an external coordinator: its posts may carry a full report the host stores. */
  reports?: true;
}

export type SwarmWakeMode = 'each' | 'all';

/**
 * The one default for a dispatch that omits `wake`. The runtime, the tool descriptions and the
 * member prompt all read it from here, so what the model is told is what the runtime does.
 * Fresh spawns batch (a batch with one target behaves exactly like "each"); posts wake per reply,
 * because handoffs and replies to a working member must never be held in a batch.
 */
export function defaultSwarmWake(input: { op: 'spawn' | 'post'; standby?: boolean }): SwarmWakeMode {
  return input.op === 'spawn' && !input.standby ? 'all' : 'each';
}

/** Model-facing wording of {@link defaultSwarmWake}. */
export const SWARM_WAKE_DEFAULT_RULE =
  'Default wake: spawns in the same turn batch ("all": one wake after all settle; one spawn = "each"); posts and standby spawns use "each" (wake per reply), so pass wake="all" on every post of a same-turn fan-out. Urgent, blocker and question posts always wake immediately.';

export interface SwarmMcpPostInput {
  idempotency_key: string;
  kind: string;
  body: string;
  mentions?: string[];
  priority?: string;
  reply_to_seq?: number;
  wake?: SwarmWakeMode;
  /** Only offered to workers of an external coordinator. */
  report?: string;
  outcome?: 'succeeded' | 'failed';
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
  base_ref?: string;
  model?: string;
  reasoning_effort?: string;
  wake?: SwarmWakeMode;
}

export interface SwarmMcpRetireInput {
  name: string;
  remove_worktree?: boolean;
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
  /** Enforced on every call by callSwarmTool: the advertised schema is the contract. */
  inputSchema: JsonSchema & {
    type: 'object';
    properties: Readonly<Record<string, JsonSchema>>;
    required?: readonly string[];
    additionalProperties: boolean;
  };
}

/** Non-blank: a required string that is empty or only whitespace is rejected, not defaulted. */
const NON_BLANK = '\\S';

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
      idempotency_key: { type: 'string', pattern: NON_BLANK, description: 'Stable key so a retried post is not duplicated.' },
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
      body: { type: 'string', pattern: NON_BLANK, description: 'Message body (max 16000 characters).' },
      mentions: {
        type: 'array',
        items: { type: 'string', pattern: NON_BLANK },
        description: 'Member names to wake. "all" is only allowed for the coordinator. Blocker/question posts must mention someone (usually coordinator).',
      },
      priority: { type: 'string', enum: ['normal', 'urgent'] },
      reply_to_seq: { type: 'integer', minimum: 1, description: 'Board sequence this message replies to.' },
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

/** `swarm_post` for workers whose coordinator is an external CLI: conclusion and report apart. */
const REPORTING_POST_TOOL: SwarmMcpToolDefinition = deepFreeze({
  ...POST_TOOL,
  inputSchema: {
    ...POST_TOOL.inputSchema,
    properties: {
      ...POST_TOOL.inputSchema.properties,
      body: { type: 'string', pattern: NON_BLANK, description: 'For a result, the conclusion only, about 300 Chinese characters or 150 words: conclusion, changed files or commit, verification result, open issues. A result body over 1500 characters reaches the coordinator as an excerpt.' },
      outcome: { type: 'string', enum: ['succeeded', 'failed'], description: 'Set it on every kind=result. failed only when you could not do the task (no access, broken environment). Finished work is succeeded even if what you found is bad, e.g. failing tests: say so in body.' },
      report: { type: 'string', pattern: NON_BLANK, description: 'Full report (Markdown, any length): evidence, details, logs. The host stores it outside the project, also for read_only members, and the coordinator gets its path.' },
    },
  },
});

const READ_BOARD_TOOL: SwarmMcpToolDefinition = {
  name: 'swarm_read_board',
  description:
    'Read board messages by sequence range, sender or mention. Use it to recover posts that were folded out of a wake delta.',
  inputSchema: {
    type: 'object',
    properties: {
      from_seq: { type: 'integer', minimum: 0 },
      to_seq: { type: 'integer', minimum: 0 },
      limit: { type: 'integer', minimum: 1, maximum: 200, description: '1-200, default 50.' },
      sender: { type: 'string', pattern: NON_BLANK },
      mentions_me: { type: 'boolean' },
    },
    additionalProperties: false,
  },
};

const SPAWN_TOOL: SwarmMcpToolDefinition = {
  name: 'swarm_spawn',
  description:
    'Coordinator only. Spawn a worker member with a brief (non-blocking). The swarm enforces a hard active-worker concurrency quota: check swarm_status for activeWorkerCount/maxActiveWorkers and retire one with swarm_retire before exceeding it (an over-quota spawn is rejected without creating anything). Spawns in the same turn batch by default (0-token wait until all workers settle, then one wake); pass wake="each" to be woken per reply. Urgent, blocker and question posts still wake immediately. End your turn after dispatching; never call wait_agent or poll for swarm replies.',
  inputSchema: {
    type: 'object',
    properties: {
      idempotency_key: { type: 'string', pattern: NON_BLANK },
      name: { type: 'string', pattern: NON_BLANK, description: 'Lowercase member name, e.g. "frontend".' },
      brief: { type: 'string', pattern: NON_BLANK, description: 'Assignment brief (max 16000 characters).' },
      standby: { type: 'boolean', description: 'For a role-only brief, start the session without inference. Dispatch later via a waking post (no wake="all" at spawn). Default false.' },
      adapter_id: { type: 'string', pattern: NON_BLANK, description: 'Adapter to run, e.g. qoder / antigravity / dsh.' },
      permission: {
        type: 'string',
        enum: ['read_only', 'workspace_full'],
        description: 'read_only workers can only read and search: edits and most shell commands (rg, git, tests) are refused, and some agents then end the turn. Do not brief them to run commands; use workspace_full (within your ceiling) when the task needs them.',
      },
      workspace_mode: {
        type: 'string',
        enum: ['inherit', 'worktree'],
        description:
          'Omit it normally. "worktree" (default for workspace_full in a Git project): an isolated host-managed Git worktree that starts from the last commit. "inherit" (read_only always): the project directory, shared with everyone, including uncommitted files.',
      },
      base_ref: {
        type: 'string',
        pattern: NON_BLANK,
        description:
          'Commit or branch the worker\'s own worktree starts from instead of the last project commit, e.g. the commit to review or a branch to continue. Implies workspace_mode="worktree".',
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
    'Coordinator only. Retire a worker you spawned: closes its ACP session, frees its active-worker slot and keeps its worktree unless remove_worktree is set. Retired members stay on the roster and can be brought back with swarm_restart while their worktree exists.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', pattern: NON_BLANK, description: 'Worker you spawned.' },
      remove_worktree: {
        type: 'boolean',
        description:
          'Also delete its worktree and branch, e.g. after you merged its commits. Refused, with the reason, while it holds uncommitted changes or commits that are on no other branch. Works on an already retired worker too. Default false.',
      },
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
      name: { type: 'string', pattern: NON_BLANK, description: 'Retired worker you spawned.' },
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

/** Served by the external entry itself: it runs before the caller has a swarm to dispatch into. */
export const RESUME_TOOL: SwarmMcpToolDefinition = {
  name: RESUME_TOOL_NAME,
  description: RESUME_TOOL_DESCRIPTION,
  inputSchema: RESUME_TOOL_SCHEMA,
};

/** Served by the external entry itself as well: a short table, or one adapter in detail. */
export const EXTERNAL_STATUS_TOOL: SwarmMcpToolDefinition = {
  name: STATUS_TOOL_NAME,
  description: STATUS_TOOL_DESCRIPTION,
  inputSchema: STATUS_TOOL_SCHEMA,
};

function externalView(tool: SwarmMcpToolDefinition): SwarmMcpToolDefinition {
  const view = EXTERNAL_TOOL_VIEWS[tool.name];
  if (!view) return tool;
  const properties = Object.fromEntries(
    Object.entries(tool.inputSchema.properties)
      .filter(([name]) => !view.omit?.includes(name))
      .map(([name, schema]) => {
        const description = view.params?.[name];
        return [name, description ? { ...schema, description } : schema];
      }),
  );
  return { ...tool, description: view.description ?? tool.description, inputSchema: { ...tool.inputSchema, properties } };
}

/**
 * Frozen tool list of an external coordinator: the coordinator tools with wording for a caller
 * that is never woken, plus `swarm_resume` and `swarm_wait`. Static for the same reason as `SWARM_MCP_TOOLS`.
 */
export const EXTERNAL_SWARM_MCP_TOOLS: readonly SwarmMcpToolDefinition[] = deepFreeze([
  EXTERNAL_STATUS_TOOL,
  ...SWARM_MCP_TOOLS.filter((tool) => tool !== STATUS_TOOL).map(externalView),
  RESUME_TOOL,
  WAIT_TOOL,
]);

const COORDINATOR_TOOLS = new Set([UPDATE_GOAL_TOOL.name, SPAWN_TOOL.name, RETIRE_TOOL.name, RESTART_TOOL.name]);

export function toolsForMember(ctx: SwarmMcpMemberContext): SwarmMcpToolDefinition[] {
  if (ctx.host === 'external') {
    return ctx.role === 'coordinator' && ctx.depth === 0 ? [...EXTERNAL_SWARM_MCP_TOOLS] : [];
  }
  const coordinator = ctx.role === 'coordinator' && ctx.depth === 0;
  return SWARM_MCP_TOOLS
    .filter((tool) => coordinator || !COORDINATOR_TOOLS.has(tool.name))
    .map((tool) => (tool === POST_TOOL && ctx.reports && !coordinator ? REPORTING_POST_TOOL : tool));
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
  return match?.[1]?.trim() ?? null;
}

function toolResult(value: unknown, isError = false): Record<string, unknown> {
  return {
    content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
    isError,
  };
}

function parseMemberTarget(
  args: Record<string, unknown>,
  toolName: string,
): SwarmMcpRestartInput {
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

/**
 * Checks arguments against the tool's own advertised inputSchema (unknown fields, wrong types,
 * integers, ranges, enums, blank required strings) and drops optional nulls. Every transport goes
 * through here, so a field the schema rejects can never reach a backend.
 */
export function validateToolArgs(tool: SwarmMcpToolDefinition, args: unknown): Record<string, unknown> {
  if (!isRecord(args)) throw new Error(`${tool.name} arguments must be an object.`);
  const nullAsOmitted = NULL_AS_OMITTED_TOOLS.has(tool.name);
  assertMatchesSchema(tool.inputSchema, args, `${tool.name} arguments`, { nullAsOmitted });
  return nullAsOmitted ? dropNullOptionals(tool.inputSchema, args) : args;
}

/**
 * The backend input types mirror the tool schemas field for field, so arguments that passed
 * validateToolArgs already have the input's shape. This is the one place that says so: call it
 * only with arguments validateToolArgs returned, never with raw input.
 */
function validated<T>(args: Record<string, unknown>): T {
  return args as T;
}

/**
 * Tools whose optional fields always read null as "not set". Everything else is strict: in
 * swarm_update_goal null means "clear", and retire/restart take no null.
 */
const NULL_AS_OMITTED_TOOLS: ReadonlySet<string> = new Set([STATUS_TOOL_NAME, 'swarm_post', 'swarm_read_board', 'swarm_spawn', WAIT_TOOL_NAME]);

/** Shared HTTP and gateway dispatch. The transport must resolve ctx from the bearer token. */
export async function callSwarmTool(
  backend: SwarmMcpBackend,
  ctx: SwarmMcpMemberContext,
  name: string,
  rawArgs: unknown,
): Promise<unknown> {
  const tool = toolsForMember(ctx).find((candidate) => candidate.name === name);
  if (!tool) {
    throw new Error(`Tool "${name}" is not available to member "${ctx.memberName}".`);
  }
  const args = validateToolArgs(tool, rawArgs);
  switch (name) {
    case 'swarm_status':
      return backend.status(ctx);
    case UPDATE_GOAL_TOOL.name:
      return backend.updateGoal(ctx, parseGoalUpdate(args));
    case 'swarm_post':
      return backend.post(ctx, validated<SwarmMcpPostInput>(args));
    case 'swarm_read_board':
      return backend.readBoard(ctx, validated<SwarmMcpReadBoardInput>(args));
    case 'swarm_spawn':
      return backend.spawn(ctx, validated<SwarmMcpSpawnInput>(args));
    case 'swarm_retire': {
      const { remove_worktree: removeWorktree, ...target } = args;
      return backend.retire(ctx, {
        ...parseMemberTarget(target, 'swarm_retire'),
        ...(removeWorktree === true ? { remove_worktree: true } : {}),
      });
    }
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
        res.end(JSON.stringify({ error: errorMessage(error) }));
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
    const parsed = parseJsonRpcBody(raw);
    if (!parsed.ok) {
      this.log('POST', path, ctx.memberName, rpcMethods, 400);
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: parsed.error }));
      return;
    }

    const messages = parsed.messages;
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
        const args: unknown = params.arguments ?? {};
        try {
          const value = await callSwarmTool(this.backend, ctx, name, args);
          return { jsonrpc: '2.0', id, result: toolResult(value) };
        } catch (error) {
          const text = errorMessage(error);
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
