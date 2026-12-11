import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import {
  CollabBoardStore,
  type CollabMessageKind,
  type CollabTaskStatus,
} from './store.js';

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties: boolean;
  };
}

export const COLLAB_MESSAGE_KINDS: readonly CollabMessageKind[] = [
  'update',
  'question',
  'blocker',
  'review',
  'done',
];

export const COLLAB_TASK_STATUSES: readonly CollabTaskStatus[] = [
  'pending',
  'in_progress',
  'blocked',
  'review',
  'done',
];

const MESSAGE_KIND_SET = new Set<string>(COLLAB_MESSAGE_KINDS);
const TASK_STATUS_SET = new Set<string>(COLLAB_TASK_STATUSES);

/**
 * Strictly the 5 collaboration tools exposed by the Agent Mesh collab MCP server.
 * Never exposes file read/write or shell/command execution tools.
 */
export const COLLAB_TOOLS: readonly McpToolDefinition[] = [
  {
    name: 'board_post',
    description: 'Post a collaboration message to the shared agent board.',
    inputSchema: {
      type: 'object',
      properties: {
        to: {
          type: 'string',
          description: 'Optional target agent name (omit to broadcast to all agents).',
        },
        kind: {
          type: 'string',
          enum: [...COLLAB_MESSAGE_KINDS],
          description: 'Message kind (defaults to "update").',
        },
        body: {
          type: 'string',
          description: 'Message body text.',
        },
      },
      required: ['body'],
      additionalProperties: false,
    },
  },
  {
    name: 'board_read',
    description: 'Read collaboration messages and current task statuses from the shared board.',
    inputSchema: {
      type: 'object',
      properties: {
        since_id: {
          type: 'string',
          description: 'Only return messages posted strictly after this message ID.',
        },
        limit: {
          type: 'integer',
          minimum: 0,
          description: 'Maximum number of messages to return.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'handoff_write',
    description: 'Write or update a named handoff note on the shared board.',
    inputSchema: {
      type: 'object',
      properties: {
        key: {
          type: 'string',
          description: 'Unique handoff key (e.g. "api-contract", "worker-1-summary").',
        },
        title: {
          type: 'string',
          description: 'Short handoff title.',
        },
        content: {
          type: 'string',
          description: 'Detailed handoff content.',
        },
      },
      required: ['key', 'title', 'content'],
      additionalProperties: false,
    },
  },
  {
    name: 'handoff_read',
    description: 'Read a specific handoff note by key, or list all handoffs when key is omitted.',
    inputSchema: {
      type: 'object',
      properties: {
        key: {
          type: 'string',
          description: 'Optional handoff key to retrieve. Omit to read all handoffs.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'task_status_update',
    description: 'Update the status and summary of a shared task on the board.',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: {
          type: 'string',
          description: 'Task identifier.',
        },
        status: {
          type: 'string',
          enum: [...COLLAB_TASK_STATUSES],
          description: 'New task status.',
        },
        summary: {
          type: 'string',
          description: 'Short progress or result summary.',
        },
      },
      required: ['task_id', 'status', 'summary'],
      additionalProperties: false,
    },
  },
];

export const COLLAB_TOOL_NAMES = COLLAB_TOOLS.map((tool) => tool.name);

const SUPPORTED_PROTOCOL_VERSIONS = new Set(['2025-06-18', '2025-03-26', '2024-11-05']);
const DEFAULT_PROTOCOL_VERSION = '2025-03-26';

export interface CollabMcpServerOptions {
  store: CollabBoardStore;
  agentName: string;
  serverName?: string;
  serverVersion?: string;
  stdin?: Readable;
  stdout?: Writable;
}

interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
}

type JsonRpcId = string | number | null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asOptionalString(value: unknown, field: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new Error(`Invalid "${field}": expected string`);
  }
  return value;
}

function asRequiredNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Invalid "${field}": expected non-empty string`);
  }
  return value;
}

function asRequiredString(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new Error(`Invalid "${field}": expected string`);
  }
  return value;
}

function formatToolResult(payload: unknown, isError = false): Record<string, unknown> {
  return {
    content: [
      {
        type: 'text',
        text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2),
      },
    ],
    ...(isError ? { isError: true } : {}),
  };
}

export class CollabMcpServer {
  private readonly store: CollabBoardStore;
  private readonly agentName: string;
  private readonly serverName: string;
  private readonly serverVersion: string;
  private readonly stdin: Readable;
  private readonly stdout: Writable;

  constructor(options: CollabMcpServerOptions) {
    this.store = options.store;
    this.agentName = options.agentName || 'agent';
    this.serverName = options.serverName ?? 'agent-mesh-collab';
    this.serverVersion = options.serverVersion ?? '0.1.0';
    this.stdin = options.stdin ?? process.stdin;
    this.stdout = options.stdout ?? process.stdout;
  }

  async handleMessage(rawLine: string): Promise<Record<string, unknown> | null> {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      return null;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32700,
          message: 'Parse error',
        },
      };
    }

    if (!isRecord(parsed)) {
      return {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32600,
          message: 'Invalid Request',
        },
      };
    }

    const req = parsed as JsonRpcRequest;
    const hasId = req.id !== undefined;
    const id: JsonRpcId =
      typeof req.id === 'string' || typeof req.id === 'number' || req.id === null ? req.id : null;

    if (req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
      if (!hasId) {
        return null;
      }
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32600,
          message: 'Invalid Request',
        },
      };
    }

    const method = req.method;
    const params = isRecord(req.params) ? req.params : {};

    // Notifications do not receive a JSON-RPC response.
    if (!hasId || method.startsWith('notifications/')) {
      return null;
    }

    try {
      const result = await this.dispatch(method, params);
      return {
        jsonrpc: '2.0',
        id,
        result,
      };
    } catch (err) {
      const rpcErr = err as { code?: number; message?: string };
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: typeof rpcErr.code === 'number' ? rpcErr.code : -32603,
          message: rpcErr.message ?? 'Internal error',
        },
      };
    }
  }

  private async dispatch(method: string, params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case 'initialize': {
        const requestedVersion =
          typeof params.protocolVersion === 'string' ? params.protocolVersion : undefined;
        const protocolVersion =
          requestedVersion && SUPPORTED_PROTOCOL_VERSIONS.has(requestedVersion)
            ? requestedVersion
            : DEFAULT_PROTOCOL_VERSION;
        return {
          protocolVersion,
          capabilities: {
            tools: {
              listChanged: false,
            },
          },
          serverInfo: {
            name: this.serverName,
            version: this.serverVersion,
          },
        };
      }

      case 'ping':
        return {};

      case 'tools/list':
        return {
          tools: COLLAB_TOOLS,
        };

      case 'tools/call':
        return this.handleToolCall(params);

      default:
        throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
    }
  }

  private async handleToolCall(params: Record<string, unknown>): Promise<unknown> {
    const name = typeof params.name === 'string' ? params.name : '';
    if (!name) {
      throw Object.assign(new Error('Missing tool name'), { code: -32602 });
    }
    const args = isRecord(params.arguments) ? params.arguments : {};

    try {
      switch (name) {
        case 'board_post': {
          const to = asOptionalString(args.to, 'to');
          const kindRaw = asOptionalString(args.kind, 'kind');
          if (kindRaw !== undefined && !MESSAGE_KIND_SET.has(kindRaw)) {
            throw new Error(
              `Invalid "kind": must be one of ${COLLAB_MESSAGE_KINDS.join(', ')}`,
            );
          }
          const body = asRequiredNonEmptyString(args.body, 'body');
          const message = await this.store.postMessage({
            from: this.agentName,
            ...(to !== undefined ? { to } : {}),
            ...(kindRaw !== undefined ? { kind: kindRaw as CollabMessageKind } : {}),
            body,
          });
          return formatToolResult({ message });
        }

        case 'board_read': {
          const sinceId = asOptionalString(args.since_id, 'since_id');
          let limit: number | undefined;
          if (args.limit !== undefined) {
            if (typeof args.limit !== 'number' || !Number.isFinite(args.limit) || args.limit < 0) {
              throw new Error('Invalid "limit": expected non-negative number');
            }
            limit = args.limit;
          }
          const [messages, snapshot] = await Promise.all([
            this.store.readMessages({ sinceId, limit }),
            this.store.snapshot(),
          ]);
          return formatToolResult({
            messages,
            tasks: snapshot.tasks,
          });
        }

        case 'handoff_write': {
          const key = asRequiredNonEmptyString(args.key, 'key');
          const title = asRequiredString(args.title, 'title');
          const content = asRequiredString(args.content, 'content');
          const handoff = await this.store.writeHandoff({
            key,
            author: this.agentName,
            title,
            content,
          });
          return formatToolResult({ handoff });
        }

        case 'handoff_read': {
          const key = asOptionalString(args.key, 'key');
          if (key !== undefined) {
            const handoff = await this.store.readHandoff(key);
            return formatToolResult({
              found: handoff !== null,
              handoff,
            });
          }
          const handoffs = await this.store.readHandoff();
          return formatToolResult({ handoffs });
        }

        case 'task_status_update': {
          const taskId = asRequiredNonEmptyString(args.task_id, 'task_id');
          const status = asRequiredNonEmptyString(args.status, 'status');
          if (!TASK_STATUS_SET.has(status)) {
            throw new Error(
              `Invalid "status": must be one of ${COLLAB_TASK_STATUSES.join(', ')}`,
            );
          }
          const summary = asRequiredString(args.summary, 'summary');
          const task = await this.store.updateTaskStatus({
            taskId,
            owner: this.agentName,
            status: status as CollabTaskStatus,
            summary,
          });
          return formatToolResult({ task });
        }

        default:
          throw Object.assign(new Error(`Unknown tool: ${name}`), { code: -32602 });
      }
    } catch (err) {
      const rpcErr = err as { code?: number; message?: string };
      if (typeof rpcErr.code === 'number') {
        throw err;
      }
      return formatToolResult(rpcErr.message ?? 'Tool execution failed', true);
    }
  }

  /**
   * Starts reading newline-delimited JSON-RPC 2.0 frames from stdin and writing
   * responses to stdout. Resolves cleanly once stdin reaches EOF and all in-flight
   * requests have completed.
   */
  run(): Promise<void> {
    return new Promise((resolve, reject) => {
      const rl = createInterface({
        input: this.stdin,
        crlfDelay: Infinity,
      });

      const inFlight = new Set<Promise<void>>();
      let closed = false;

      const maybeFinish = () => {
        if (closed && inFlight.size === 0) {
          resolve();
        }
      };

      rl.on('line', (line) => {
        const task = (async () => {
          const response = await this.handleMessage(line);
          if (response !== null) {
            this.stdout.write(`${JSON.stringify(response)}\n`);
          }
        })().catch((err) => {
          process.stderr.write(
            `[agent-mesh-collab-mcp] Unexpected error: ${err instanceof Error ? err.message : String(err)}\n`,
          );
        });

        inFlight.add(task);
        void task.finally(() => {
          inFlight.delete(task);
          maybeFinish();
        });
      });

      rl.on('close', () => {
        closed = true;
        maybeFinish();
      });

      this.stdin.on('error', (err) => {
        rl.close();
        reject(err);
      });
    });
  }
}

export function createCollabMcpServer(options: CollabMcpServerOptions): CollabMcpServer {
  return new CollabMcpServer(options);
}
