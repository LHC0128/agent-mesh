import type { NativeHandoffStage } from './native-handoff.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { AcpPermissionPolicy } from '@agent-mesh/acp-core';
import { requireAcpPermissionPolicy } from './permissions.js';
import type { AgentMeshService } from './service.js';
import type { SwarmService } from './swarm-service.js';
import type { MeshServiceBackend } from './mesh-backend.js';
import { createNativeQuestionHandler } from './native-question.js';
import { errorMessage } from '@agent-mesh/wire';

export interface DshWebPeer {
  readonly principal?: { readonly kind: string };
  readonly signal: AbortSignal;
}

export interface DshWebRoute {
  auth?: 'required';
  kind: 'exact' | 'prefix';
  path: string;
  handler: (req: IncomingMessage, res: ServerResponse, peer?: DshWebPeer) => void | Promise<void>;
}

export interface DshCommandContext {
  readonly agent?: {
    readonly id?: string;
    readonly cwd?: string;
    readonly workingDirectory?: string;
  };
  readonly rawInput: string;
  readonly signal?: AbortSignal;
}

export interface DshCommandResult {
  readonly kind: 'success' | 'error';
  readonly text: string;
}

export interface DshCommandDefinition {
  readonly name: string;
  readonly description: string;
  readonly input?: { readonly hint?: string };
  handler(ctx: DshCommandContext): Promise<DshCommandResult>;
}

export interface DshSessionMessageLike {
  readonly role?: string;
  readonly content?: unknown;
  readonly source?: { readonly kind?: string };
}

export interface DshSessionLike {
  readonly id?: string;
  readonly header?: { readonly cwd?: string };
  deriveMessages?(): readonly DshSessionMessageLike[];
}

export interface DshSessionStoreLike {
  get?(id: string): DshSessionLike | undefined;
}

export interface DshSurfaceEventLike {
  readonly type?: string;
  readonly data?: {
    readonly content?: unknown;
    readonly source?: { readonly kind?: string };
    readonly message?: { readonly content?: unknown };
  };
}

export interface DshSurfaceSnapshotLike {
  readonly session?: { readonly id?: string; readonly cwd?: string };
  readonly events?: readonly DshSurfaceEventLike[];
}

export interface DshSessionQueryLike {
  readSurface?(sessionId: string): Promise<DshSurfaceSnapshotLike>;
}

export interface DshSessionReader {
  getDshSessionQuery?: () => DshSessionQueryLike | undefined;
  getDshSessions?: () => DshSessionStoreLike | undefined;
  /** Handoffs staged for a native DSH session's next turn; absent when the host has no agents hook. */
  nativeHandoffs?: NativeHandoffStage;
}

export interface CordisLikeContext {
  get?(key: 'agents' | 'userQuestions' | 'sessions' | 'sessionQuery'): unknown;
  sessions?: DshSessionStoreLike;
  sessionQuery?: DshSessionQueryLike;
  on(event: 'dispose', listener: () => void | Promise<void>): () => void;
  inject?: (deps: string[], callback: (ctx: CordisLikeContext) => void) => () => void;
  provide?: (name: string, value: unknown) => void;
  effect?: (fn: () => (() => void) | void, label?: string) => () => void;
  logger?: {
    info?: (...args: unknown[]) => void;
    warn?: (...args: unknown[]) => void;
    error?: (...args: unknown[]) => void;
  };
  agentMesh?: AgentMeshService;
  agentMeshSwarm?: SwarmService;
  subagents?: {
    registerProvider(provider: DshSubagentProvider): () => void;
  };
  tools?: {
    register(definition: DshToolDefinition): () => void;
  };
  commands?: {
    register(definition: DshCommandDefinition): () => void;
  };
  webServer?: {
    register(route: DshWebRoute): () => void;
  };
  systemPrompt?: {
    section(definition: {
      name: string;
      order: number;
      text: string | (() => string);
    }): () => void;
  };
  workingDirectory?: {
    cwd?: string;
  };
}

export interface DshSubagentCapabilities {
  readonly agentOptions: boolean;
  readonly outputSchema: boolean;
  readonly depthLimit: boolean;
  readonly toolFilter: boolean;
  readonly persona: boolean;
}

export interface DshSubagentResult {
  readonly output: Array<{ type: 'text'; text: string }>;
  readonly diagnostic?: string;
  readonly stopReason: 'completed' | 'aborted' | 'error' | 'max-tokens' | 'refusal';
}

export interface DshSubagentRun {
  readonly id: string;
  readonly localAgent: undefined;
  readonly result: Promise<DshSubagentResult>;
  dispose(): Promise<void>;
}

export interface DshSubagentStartRequest {
  readonly label?: string;
  readonly prompt: Array<{ type: string; text?: string }>;
  readonly parent?: {
    readonly id?: string;
    readonly cwd?: string;
    readonly workingDirectory?: string;
  };
  readonly signal: AbortSignal;
  readonly descriptor: {
    readonly label?: string;
  };
}

export interface DshSubagentProvider {
  readonly name: string;
  readonly capabilities: DshSubagentCapabilities;
  readonly inheritsParentContext: boolean;
  start(request: DshSubagentStartRequest): Promise<DshSubagentRun>;
}

export interface DshToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  output: {
    readonly schema: Record<string, unknown>;
    render(args: unknown, value: unknown): Array<{ type: 'text'; text: string }>;
  };
  execute(args: unknown, exec: { signal: AbortSignal; agent?: object }): Promise<unknown>;
  isConcurrencySafe?(args: unknown): boolean;
  presentCall?(args: unknown): {
    card: 'generic';
    title: string;
    kind: 'other';
    rawInput: unknown;
  };
}

const NO_CAPABILITIES: DshSubagentCapabilities = {
  agentOptions: false,
  outputSchema: false,
  depthLimit: false,
  toolFilter: false,
  persona: false,
};

function extractPromptText(blocks: Array<{ type: string; text?: string }>): string {
  return blocks
    .map((block) => (typeof block.text === 'string' ? block.text : ''))
    .filter(Boolean)
    .join('\n\n');
}

function resolveParentCwd(request: DshSubagentStartRequest, ctx: CordisLikeContext): string {
  const candidate =
    request.parent?.cwd ?? request.parent?.workingDirectory ?? ctx.workingDirectory?.cwd;
  if (candidate && path.isAbsolute(candidate)) {
    return candidate;
  }
  return process.cwd();
}

export function registerDshSubagentProviders(
  ctx: CordisLikeContext,
  service: MeshServiceBackend,
  options: { permissionPolicy?: AcpPermissionPolicy } = {},
): Array<() => void> {
  if (!ctx.subagents) return [];

  const disposers: Array<() => void> = [];
  const adapters = service.listDiscoveredAdapters().filter((entry) => entry.found && entry.spec);

  for (const adapter of adapters) {
    const providerName = `acp:${adapter.id}`;
    const provider: DshSubagentProvider = {
      name: providerName,
      capabilities: NO_CAPABILITIES,
      inheritsParentContext: false,
      async start(request: DshSubagentStartRequest): Promise<DshSubagentRun> {
        const cwd = resolveParentCwd(request, ctx);
        const view = await service.spawnSession({
          adapterId: adapter.id,
          cwd,
          workspaceMode: 'inherit',
          permissionPolicy: options.permissionPolicy ?? service.getSettings().defaultPermissionPolicy,
        });

        let disposed = false;
        let disposePromise: Promise<void> | undefined;
        const doDispose = () => {
          if (disposePromise) return disposePromise;
          disposed = true;
          disposePromise = Promise.resolve()
            .then(() => service.closeSession(view.session.id))
            .catch((error: unknown) => service.reportCleanupFailure('close-subagent-session', error));
          return disposePromise;
        };

        const promptText = extractPromptText(request.prompt);
        const resultPromise: Promise<DshSubagentResult> = (async () => {
          try {
            const turn = await service.send(view.session.id, promptText, {
              signal: request.signal,
            });
            if (request.signal.aborted || turn.stopReason === 'cancelled') {
              return {
                output: turn.text ? [{ type: 'text', text: turn.text }] : [],
                stopReason: 'aborted',
              };
            }
            if (turn.stopReason === 'max_tokens') {
              return {
                output: turn.text ? [{ type: 'text', text: turn.text }] : [],
                stopReason: 'max-tokens',
              };
            }
            if (turn.stopReason === 'refusal') {
              return {
                output: turn.text ? [{ type: 'text', text: turn.text }] : [],
                stopReason: 'refusal',
              };
            }
            return {
              output: [{ type: 'text', text: turn.text }],
              stopReason: 'completed',
            };
          } catch (error) {
            if (request.signal.aborted || disposed) {
              return { output: [], stopReason: 'aborted' };
            }
            const message = errorMessage(error);
            return {
              output: [],
              diagnostic: message.slice(0, 2000),
              stopReason: 'error',
            };
          } finally {
            await doDispose();
          }
        })();

        return {
          id: view.session.id,
          localAgent: undefined,
          result: resultPromise,
          dispose: doDispose,
        };
      },
    };
    disposers.push(ctx.subagents.registerProvider(provider));
  }

  return disposers;
}

/**
 * DSH validates tool output as lossless JSON: a single undefined own property fails the whole call.
 * Views legitimately carry optional fields (an inherit-mode session has no worktree), so every tool
 * result is filtered through here before it reaches the host.
 */
export function toLosslessJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    // A hole or undefined element would silently become null; emit null so the value DSH receives
    // is exactly what a JSON round trip yields.
    return value.map((item) => toLosslessJson(item) ?? null);
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (typeof value === 'function' || typeof value === 'symbol') {
    return undefined;
  }
  if (value && typeof value === 'object') {
    const plain: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const clean = toLosslessJson(item);
      // JSON has no representation for undefined/function/symbol members; keeping one would make
      // the round trip lossy, so drop the key entirely.
      if (clean === undefined) continue;
      plain[key] = clean;
    }
    return plain;
  }
  return value;
}

const genericOutput = {
  schema: { type: 'object', additionalProperties: true },
  render(_args: unknown, value: unknown): Array<{ type: 'text'; text: string }> {
    return [{ type: 'text', text: JSON.stringify(value, null, 2) }];
  },
};

function asObj(args: unknown): Record<string, unknown> {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('Tool arguments must be an object.');
  }
  return args as Record<string, unknown>;
}

function asStr(obj: Record<string, unknown>, key: string): string {
  const val = obj[key];
  if (typeof val !== 'string' || !val.trim()) {
    throw new Error(`Missing required string argument '${key}'.`);
  }
  return val;
}

function optStr(obj: Record<string, unknown>, key: string): string | undefined {
  const val = obj[key];
  return typeof val === 'string' && val.trim() ? val : undefined;
}

/**
 * Destructive flags are never coerced: Boolean("false") is true, which would turn a
 * safety check into a real merge/force-delete. Values must be real booleans.
 */
function optBool(obj: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const val = obj[key];
  if (val === undefined) return fallback;
  if (typeof val !== 'boolean') {
    throw new Error(`Argument '${key}' must be a boolean, got ${JSON.stringify(val)}.`);
  }
  return val;
}

export function registerDshMeshTools(
  ctx: CordisLikeContext,
  service: MeshServiceBackend,
): Array<() => void> {
  const tools = ctx.tools;
  if (!tools) return [];

  const definitions: DshToolDefinition[] = [
    {
      name: 'agent_list',
      description: 'List discovered native ACP adapters and active Agent Mesh sessions.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      output: genericOutput,
      isConcurrencySafe: () => true,
      async execute() {
        return {
          adapters: service.listAdapterDetails(),
          settings: service.getSettings(),
          sessions: await service.listSessions(),
        };
      },
    },
    {
      name: 'agent_ask',
      description:
        'Send a prompt directly to a native ACP external agent (call `agent_list` to see available IDs). Reuses an idle session for the same adapter and cwd, or automatically spawns a new ACP session.',
      parameters: {
        type: 'object',
        required: ['adapter_id', 'prompt'],
        properties: {
          adapter_id: {
            type: 'string',
            description: 'Target ACP adapter ID (from `agent_list`).',
          },
          prompt: {
            type: 'string',
            description: 'Message or task instruction to send to the target agent.',
          },
          cwd: {
            type: 'string',
            description: 'Optional working directory (defaults to configured defaultCwd or current workspace).',
          },
          session_id: {
            type: 'string',
            description: 'Optional existing Agent Mesh session ID to continue.',
          },
          workspace_mode: {
            type: 'string',
            enum: ['inherit', 'worktree'],
            description: 'inherit (default for quick ask) or worktree (isolated Git branch).',
          },
          permission_policy: {
            type: 'string',
            enum: ['auto_allow', 'read_only', 'deny_all', 'ask_user'],
          },
          reuse_session: {
            type: 'boolean',
            description: 'Reuse an existing idle session for the same adapter and cwd (default true).',
          },
        },
        additionalProperties: false,
      },
      output: genericOutput,
      async execute(args, exec) {
        const obj = asObj(args);
        const fallbackCwd =
          service.getSettings().defaultCwd.trim() || ctx.workingDirectory?.cwd || process.cwd();
        const workspaceMode =
          obj.workspace_mode === 'worktree' || obj.workspace_mode === 'inherit'
            ? obj.workspace_mode
            : undefined;
        const permissionPolicy =
          obj.permission_policy === undefined
            ? undefined
            : requireAcpPermissionPolicy(obj.permission_policy);
        return service.quickAsk({
          adapterId: asStr(obj, 'adapter_id'),
          prompt: asStr(obj, 'prompt'),
          cwd: optStr(obj, 'cwd') ?? fallbackCwd,
          sessionId: optStr(obj, 'session_id'),
          workspaceMode,
          permissionPolicy,
          reuseSession: typeof obj.reuse_session === 'boolean' ? obj.reuse_session : true,
          askUser: createNativeQuestionHandler(ctx, exec),
          signal: exec.signal,
        });
      },
    },
    {
      name: 'agent_spawn',
      description:
        'Spawn a persistent multi-turn native ACP Agent session in the project directory or an isolated Git worktree.',
      parameters: {
        type: 'object',
        required: ['adapter_id', 'cwd'],
        properties: {
          adapter_id: { type: 'string', description: 'Target ACP adapter ID (from `agent_list`).' },
          cwd: { type: 'string', description: 'Absolute repository or project path.' },
          workspace_mode: {
            type: 'string',
            enum: ['inherit', 'worktree'],
            description: 'Use inherit for shared dir or worktree for isolated parallel Git branch.',
          },
          label: { type: 'string', description: 'Short label used to name the worktree branch.' },
          permission_policy: {
            type: 'string',
            enum: ['auto_allow', 'read_only', 'deny_all', 'ask_user'],
          },
        },
        additionalProperties: false,
      },
      output: genericOutput,
      async execute(args) {
        const obj = asObj(args);
        const workspaceMode =
          obj.workspace_mode === undefined
            ? 'inherit'
            : obj.workspace_mode === 'worktree' || obj.workspace_mode === 'inherit'
              ? obj.workspace_mode
              : (() => {
                  throw new Error(
                    `Argument 'workspace_mode' must be 'inherit' or 'worktree', got ${JSON.stringify(obj.workspace_mode)}.`,
                  );
                })();
        const permissionPolicy =
          obj.permission_policy === undefined
            ? service.getSettings().defaultPermissionPolicy
            : requireAcpPermissionPolicy(obj.permission_policy);
        return service.spawnSession({
          adapterId: asStr(obj, 'adapter_id'),
          cwd: asStr(obj, 'cwd'),
          workspaceMode,
          label: optStr(obj, 'label'),
          permissionPolicy,
        });
      },
    },
    {
      name: 'agent_send',
      description: 'Send a prompt turn to an active Agent Mesh session and wait for completion.',
      parameters: {
        type: 'object',
        required: ['session_id', 'prompt'],
        properties: {
          session_id: { type: 'string' },
          prompt: { type: 'string' },
        },
        additionalProperties: false,
      },
      output: genericOutput,
      async execute(args, exec) {
        const obj = asObj(args);
        return service.send(asStr(obj, 'session_id'), asStr(obj, 'prompt'), {
          askUser: createNativeQuestionHandler(ctx, exec),
          signal: exec.signal,
        });
      },
    },
    {
      name: 'agent_cancel',
      description: 'Send ACP session/cancel to an active running Agent Mesh session.',
      parameters: {
        type: 'object',
        required: ['session_id'],
        properties: {
          session_id: { type: 'string' },
        },
        additionalProperties: false,
      },
      output: genericOutput,
      async execute(args) {
        const obj = asObj(args);
        const sessionId = asStr(obj, 'session_id');
        await service.cancel(sessionId);
        return { ok: true, sessionId };
      },
    },
    {
      name: 'agent_diff',
      description: 'Inspect git status and diff for an Agent Mesh session worktree or directory.',
      parameters: {
        type: 'object',
        required: ['session_id'],
        properties: {
          session_id: { type: 'string' },
          max_diff_bytes: { type: 'integer' },
        },
        additionalProperties: false,
      },
      output: genericOutput,
      isConcurrencySafe: () => true,
      async execute(args) {
        const obj = asObj(args);
        const maxDiffBytes =
          typeof obj.max_diff_bytes === 'number' ? obj.max_diff_bytes : undefined;
        return service.diff(asStr(obj, 'session_id'), { maxDiffBytes });
      },
    },
    {
      name: 'agent_merge',
      description:
        'Dry-run or execute merging an isolated Agent Mesh session worktree back to the target branch.',
      parameters: {
        type: 'object',
        required: ['session_id'],
        properties: {
          session_id: { type: 'string' },
          target_branch: { type: 'string' },
          strategy: { type: 'string', enum: ['merge', 'ff-only', 'squash'] },
          dry_run: { type: 'boolean' },
          auto_commit_dirty: { type: 'boolean' },
          commit_message: { type: 'string' },
        },
        additionalProperties: false,
      },
      output: genericOutput,
      async execute(args) {
        const obj = asObj(args);
        const strategy =
          obj.strategy === undefined
            ? 'merge'
            : obj.strategy === 'ff-only' || obj.strategy === 'squash' || obj.strategy === 'merge'
              ? obj.strategy
              : (() => {
                  throw new Error(
                    `Argument 'strategy' must be 'merge', 'ff-only' or 'squash', got ${JSON.stringify(obj.strategy)}.`,
                  );
                })();
        return service.merge(asStr(obj, 'session_id'), {
          targetBranch: optStr(obj, 'target_branch'),
          strategy,
          // Safe default: merging is destructive, so dry-run unless the caller opted in.
          dryRun: optBool(obj, 'dry_run', true),
          autoCommitDirty: optBool(obj, 'auto_commit_dirty', false),
          commitMessage: optStr(obj, 'commit_message'),
        });
      },
    },
    {
      name: 'agent_close',
      description: 'Close an Agent Mesh session and optionally clean up its Git worktree.',
      parameters: {
        type: 'object',
        required: ['session_id'],
        properties: {
          session_id: { type: 'string' },
          remove_worktree: { type: 'boolean' },
          delete_branch: { type: 'boolean' },
          force: { type: 'boolean' },
        },
        additionalProperties: false,
      },
      output: genericOutput,
      async execute(args) {
        const obj = asObj(args);
        const sessionId = asStr(obj, 'session_id');
        await service.closeSession(sessionId, {
          removeWorktree: optBool(obj, 'remove_worktree', false),
          deleteBranch: optBool(obj, 'delete_branch', false),
          force: optBool(obj, 'force', false),
        });
        return { ok: true, sessionId };
      },
    },
  ];

  return definitions.map((def) =>
    tools.register({
      ...def,
      async execute(args, exec) {
        // `?? null` only catches a tool that returns undefined; every other value keeps its type.
        return toLosslessJson(await def.execute(args, exec)) ?? null;
      },
      presentCall: (args: unknown) => ({
        card: 'generic',
        title: def.name,
        kind: 'other', rawInput: args ?? null,
      }),
    }),
  );
}

export function registerDshSystemPrompt(
  ctx: CordisLikeContext,
  service: MeshServiceBackend,
): Array<() => void> {
  if (!ctx.systemPrompt) return [];

  const buildText = () => {
    const readyAdapters = service
      .listAdapterDetails()
      .filter((a) => a.found && a.enabled);
    const ready = readyAdapters.map((a) => `${a.id} (${a.command} ${a.args.join(' ')})`.trim());
    const providerList = readyAdapters.map((a) => `\`acp:${a.id}\``).join(', ');

    return [
      '## Agent Mesh (Native ACP v1 Multi-Agent Orchestration)',
      `Available native ACP v1 agents: ${ready.length > 0 ? ready.join(', ') : 'none currently discovered'}.`,
      '- When the user asks to message, ask, or collaborate with another native ACP agent:',
      '  1. Use `agent_ask` for a quick direct message or single-agent turn (automatically reuses an idle ACP session or spawns one).',
      '  2. Use `agent_spawn` (with `workspace_mode: "worktree"`) + `agent_send` + `agent_diff` + `agent_merge` + `agent_close` for parallel multi-agent coding, or start an Agent Mesh Swarm for autonomous board-coordinated teamwork.',
      providerList
        ? `  3. One-shot delegation is also available via subagent providers ${providerList}.`
        : '  3. One-shot delegation is also available via `acp:<adapter_id>` subagent providers when adapters are available.',
    ].join('\n');
  };

  return [
    ctx.systemPrompt.section({
      name: 'agent-mesh:acp-orchestration',
      order: 2850,
      text: buildText,
    }),
  ];
}
