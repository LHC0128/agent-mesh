import { createRequire } from 'node:module';
import { Readable, Writable } from 'node:stream';
import {
  ClientSideConnection,
  PROTOCOL_VERSION,
  ndJsonStream,
  type Client,
  type ContentBlock,
  type InitializeResponse,
  type McpServer,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionNotification,
} from '@agentclientprotocol/sdk';
import { reportDiagnostic } from './diagnostics.js';
import { TurnElicitations } from './elicitation.js';

/**
 * Product version reported to ACP peers in initialize. Read from this package's manifest so the
 * wire value can never drift from what DSH and the profile report for the installed bundle.
 */
export const AGENT_MESH_VERSION: string = (
  createRequire(import.meta.url)('../package.json') as { version: string }
).version;
import { normalizeSessionUpdate, type AcpTurnEvent } from './events.js';
import { spawnAcpProcess, type AcpChildProcess } from './process.js';
import type {
  AcpConnectionOptions,
  AcpDiagnosticListener,
  AcpForkSessionResult,
  AcpLaunchSpec,
  AcpLoadSessionResult,
  AcpResumeSessionResult,
  AcpModelState,
  AcpNewSessionResult,
  AcpPermissionDecisionHandler,
  AcpPermissionPolicy,
  AcpPromptContent,
  AcpPromptResult,
  AcpPromptTurnOptions,
  AcpPromptTurnResult,
  AcpSetConfigOptionResult,
  AcpSetModeResult,
  AcpSteerOptions,
  AcpSteerResult,
  AcpTurnEventListener,
  AcpTurnToolCall,
} from './types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRawCursorSessionUpdate(
  message: unknown,
): message is { method: 'session/update'; params: SessionNotification } {
  if (!isRecord(message) || message.method !== 'session/update') return false;
  if (!isRecord(message.params)) return false;
  const { sessionId, update } = message.params;
  return (
    typeof sessionId === 'string' &&
    sessionId.length > 0 &&
    isRecord(update) &&
    update.sessionUpdate === 'cursor_update' &&
    typeof update.cursorId === 'string' &&
    update.cursorId.length > 0
  );
}

function buildPromptBlocks(text: string, content?: AcpPromptContent[]): ContentBlock[] {
  const promptBlocks = [
    ...(text.trim() ? [{ type: 'text' as const, text }] : []),
    ...(content ?? []),
  ] as ContentBlock[];
  if (promptBlocks.length === 0) {
    promptBlocks.push({ type: 'text', text });
  }
  return promptBlocks;
}

const DEFAULT_RPC_TIMEOUT_MS = 25_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  if (!Number.isFinite(ms) || ms <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
    timer.unref();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function isReadOnlyPermissionRequest(request: RequestPermissionRequest): boolean {
  const kind = request.toolCall?.kind;
  return kind === 'read' || kind === 'search' || kind === 'think' || kind === 'fetch';
}

export function decidePermissionByPolicy(
  policy: AcpPermissionPolicy,
  request: RequestPermissionRequest,
): RequestPermissionResponse {
  if (policy === 'ask_user') {
    return { outcome: { outcome: 'cancelled' } };
  }

  const options = request.options ?? [];
  const allowOpt =
    options.find((opt) => opt.kind === 'allow_once') ??
    options.find((opt) => opt.kind === 'allow_always');
  const rejectOpt =
    options.find((opt) => opt.kind === 'reject_once') ??
    options.find((opt) => opt.kind === 'reject_always');

  const shouldAllow =
    policy === 'auto_allow' ||
    (policy === 'read_only' && isReadOnlyPermissionRequest(request));

  if (shouldAllow && allowOpt) {
    return { outcome: { outcome: 'selected', optionId: allowOpt.optionId } };
  }
  if (rejectOpt) {
    return { outcome: { outcome: 'selected', optionId: rejectOpt.optionId } };
  }
  return { outcome: { outcome: 'cancelled' } };
}

export class AcpConnection {
  readonly spec: AcpLaunchSpec;
  readonly cwd: string;
  private readonly proc: AcpChildProcess;
  private readonly conn: ClientSideConnection;
  private requestTimeoutMs: number;
  private policy: AcpPermissionPolicy;
  private permissionHandler: AcpPermissionDecisionHandler | undefined;
  private readonly onDiagnostic: AcpDiagnosticListener | undefined;
  private readonly listeners = new Set<(notification: SessionNotification) => void>();
  private readonly turnEventListeners = new Set<AcpTurnEventListener>();
  private closing = false;
  private initInfo: InitializeResponse | undefined;

  private constructor(
    spec: AcpLaunchSpec,
    cwd: string,
    proc: AcpChildProcess,
    conn: ClientSideConnection,
    requestTimeoutMs: number,
    policy: AcpPermissionPolicy,
    permissionHandler: AcpPermissionDecisionHandler | undefined,
    onDiagnostic: AcpDiagnosticListener | undefined,
    private readonly elicitations: TurnElicitations | undefined,
  ) {
    this.spec = spec;
    this.cwd = cwd;
    this.proc = proc;
    this.conn = conn;
    this.requestTimeoutMs = requestTimeoutMs;
    this.policy = policy;
    this.permissionHandler = permissionHandler;
    this.onDiagnostic = onDiagnostic;
  }

  static connect(spec: AcpLaunchSpec, options: AcpConnectionOptions): AcpConnection {
    const proc = spawnAcpProcess(spec, { cwd: options.cwd, onDiagnostic: options.onDiagnostic });
    const policy = options.permissionPolicy ?? 'deny_all';
    const timeoutMs = options.requestTimeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;

    const writable = Writable.toWeb(proc.child.stdin) as unknown as WritableStream<Uint8Array>;
    const readable = Readable.toWeb(proc.child.stdout) as unknown as ReadableStream<Uint8Array>;
    const rawStream = ndJsonStream(writable, readable);

    let instance: AcpConnection | undefined;

    const dispatchSessionUpdate = (params: SessionNotification): void => {
      if (options.onSessionUpdate) {
        options.onSessionUpdate(params);
      }
      if (instance) {
        for (const listener of instance.listeners) {
          listener(params);
        }
        const event = normalizeSessionUpdate(params);
        if (event) {
          instance.emitTurnEvent(event);
        }
      }
    };

    const interceptedReadable = rawStream.readable.pipeThrough(
      new TransformStream({
        transform(message, controller) {
          if (isRawCursorSessionUpdate(message)) {
            dispatchSessionUpdate(message.params);
            return;
          }
          controller.enqueue(message);
        },
      }),
    );
    const stream = { readable: interceptedReadable, writable: rawStream.writable };

    const elicitations = options.enableElicitation === true ? new TurnElicitations(options.onDiagnostic) : undefined;
    const clientHandler = (): Client => ({
      createElicitation: (params) => elicitations?.request(params) ?? { action: 'cancel' },
      async requestPermission(params: RequestPermissionRequest): Promise<RequestPermissionResponse> {
        if (instance?.closing) {
          return { outcome: { outcome: 'cancelled' } };
        }
        const toolCallId = params.toolCall?.toolCallId ?? '';
        const title = params.toolCall?.title ?? '';
        const kind = params.toolCall?.kind ?? undefined;
        instance?.emitTurnEvent({
          type: 'permission_requested',
          sessionId: params.sessionId,
          toolCallId,
          title,
          ...(kind ? { kind } : {}),
        });

        let response: RequestPermissionResponse;
        try {
          const handler = instance?.permissionHandler;
          const activePolicy = instance?.policy ?? policy;
          response = handler
            ? await handler(params)
            : decidePermissionByPolicy(activePolicy, params);
        } catch (error) {
          instance?.emitTurnEvent({
            type: 'permission_decided',
            sessionId: params.sessionId,
            toolCallId,
            outcome: 'error',
          });
          throw error;
        }

        const outcome =
          response.outcome.outcome === 'selected'
            ? response.outcome.optionId
            : response.outcome.outcome;
        instance?.emitTurnEvent({
          type: 'permission_decided',
          sessionId: params.sessionId,
          toolCallId,
          outcome,
        });
        return response;
      },
      sessionUpdate(params: SessionNotification): void {
        dispatchSessionUpdate(params);
      },
    });

    const conn = new ClientSideConnection(clientHandler, stream);
    if (elicitations) conn.signal.addEventListener('abort', () => elicitations.close(), { once: true });
    instance = new AcpConnection(
      spec,
      options.cwd,
      proc,
      conn,
      timeoutMs,
      policy,
      options.onPermissionRequest,
      options.onDiagnostic,
      elicitations,
    );
    return instance;
  }

  private emitTurnEvent(event: AcpTurnEvent): void {
    for (const listener of this.turnEventListeners) {
      try {
        listener(event);
      } catch (error) {
        // Observer errors must not block protocol handling.
        reportDiagnostic(this.onDiagnostic, 'connection.turn-listener', error);
      }
    }
  }

  onSessionUpdate(listener: (notification: SessionNotification) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onTurnEvent(listener: AcpTurnEventListener): () => void {
    this.turnEventListeners.add(listener);
    return () => {
      this.turnEventListeners.delete(listener);
    };
  }

  stderrTail(): string {
    return this.proc.stderrTail();
  }

  get pid(): number | undefined {
    return this.proc.pid;
  }

  get exited(): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
    return this.proc.exited;
  }

  get initialized(): InitializeResponse | undefined {
    return this.initInfo;
  }

  get initMeta(): Record<string, unknown> | null {
    return (this.initInfo?._meta as Record<string, unknown> | null | undefined) ?? null;
  }

  get elicitationEnabled(): boolean {
    return this.elicitations !== undefined;
  }

  get supportsNativeSteering(): boolean {
    const steering = this.initMeta?.steering;
    return isRecord(steering) && steering.supported === true;
  }

  get supportsFork(): boolean {
    return Boolean(this.initInfo?.agentCapabilities?.sessionCapabilities?.fork);
  }

  /** `session/resume`: reattach a persisted session without replaying its history. */
  get supportsResume(): boolean {
    return Boolean(this.initInfo?.agentCapabilities?.sessionCapabilities?.resume);
  }

  getPermissionPolicy(): AcpPermissionPolicy {
    return this.policy;
  }

  /**
   * Replaces the permission decision path on an existing connection. A pre-warmed
   * process can therefore be handed out under a different policy without being
   * respawned or re-initialized.
   */
  setPermissionPolicy(
    policy: AcpPermissionPolicy,
    handler?: AcpPermissionDecisionHandler,
  ): void {
    this.policy = policy;
    this.permissionHandler = handler;
  }

  setRequestTimeoutMs(ms: number): void {
    this.requestTimeoutMs = ms;
  }

  async initialize(
    clientInfo = { name: 'agent-mesh', version: AGENT_MESH_VERSION },
  ): Promise<InitializeResponse> {
    const sessionCaps: Record<string, unknown> = {
      notices: {},
      cursors: {},
    };
    const response = await withTimeout(
      this.conn.initialize({
        protocolVersion: PROTOCOL_VERSION,
        clientInfo,
        clientCapabilities: {
          session: sessionCaps,
          ...(this.elicitations ? { elicitation: { form: {} } } : {}),
        },
      }),
      this.requestTimeoutMs,
      `${this.spec.id}.initialize`,
    );
    this.initInfo = response;
    return response;
  }

  async newSession(cwd = this.cwd, mcpServers: McpServer[] = []): Promise<AcpNewSessionResult> {
    const raw = await withTimeout(
      this.conn.newSession({ cwd, mcpServers }),
      this.requestTimeoutMs,
      `${this.spec.id}.session/new`,
    );
    const maybeWithModels = raw as typeof raw & { models?: AcpModelState | null };
    return {
      sessionId: raw.sessionId,
      modes: raw.modes ?? null,
      models: maybeWithModels.models ?? null,
      configOptions: raw.configOptions ?? null,
      _meta: raw._meta ?? null,
    };
  }

  async loadSession(
    sessionId: string,
    cwd = this.cwd,
    mcpServers: McpServer[] = [],
  ): Promise<AcpLoadSessionResult> {
    if (this.initInfo?.agentCapabilities?.loadSession !== true) {
      throw new Error(
        `${this.spec.id} does not support session/load (agentCapabilities.loadSession !== true)`,
      );
    }
    const raw = await withTimeout(
      this.conn.loadSession({ sessionId, cwd, mcpServers }),
      this.requestTimeoutMs,
      `${this.spec.id}.session/load`,
    );
    const maybeWithModels = raw as typeof raw & { models?: AcpModelState | null };
    return {
      sessionId,
      modes: raw.modes ?? null,
      models: maybeWithModels.models ?? null,
      configOptions: raw.configOptions ?? null,
      _meta: raw._meta ?? null,
    };
  }

  async resumeSession(
    sessionId: string,
    cwd = this.cwd,
    mcpServers: McpServer[] = [],
  ): Promise<AcpResumeSessionResult> {
    if (!this.supportsResume) {
      throw new Error(
        `${this.spec.id} does not support session/resume (agentCapabilities.sessionCapabilities.resume is absent)`,
      );
    }
    const raw = await withTimeout(
      this.conn.resumeSession({ sessionId, cwd, mcpServers }),
      this.requestTimeoutMs,
      `${this.spec.id}.session/resume`,
    );
    const maybeWithModels = raw as typeof raw & { models?: AcpModelState | null };
    return {
      sessionId,
      modes: raw.modes ?? null,
      models: maybeWithModels.models ?? null,
      configOptions: raw.configOptions ?? null,
      _meta: raw._meta ?? null,
    };
  }

  async forkSession(
    sessionId: string,
    cwd = this.cwd,
    options?: { mcpServers?: McpServer[]; cursorId?: string },
  ): Promise<AcpForkSessionResult> {
    if (!this.supportsFork) {
      throw new Error(
        `${this.spec.id} does not support session/fork (agentCapabilities.sessionCapabilities.fork is absent)`,
      );
    }
    const mcpServers = options?.mcpServers ?? [];
    const extConn = this.conn as unknown as {
      unstable_forkSession?: (params: {
        sessionId: string;
        cwd: string;
        mcpServers: McpServer[];
      }) => Promise<Record<string, unknown>>;
      extMethod?: (method: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>;
    };
    const raw = await withTimeout(
      options?.cursorId
        ? typeof extConn.extMethod === 'function'
          ? extConn.extMethod('session/fork', {
              sessionId,
              cwd,
              mcpServers,
              cursorId: options.cursorId,
            })
          : Promise.reject(new Error(`${this.spec.id} does not support extMethod('session/fork')`))
        : typeof extConn.unstable_forkSession === 'function'
          ? extConn.unstable_forkSession({ sessionId, cwd, mcpServers })
          : typeof extConn.extMethod === 'function'
            ? extConn.extMethod('session/fork', { sessionId, cwd, mcpServers })
            : Promise.reject(new Error(`${this.spec.id} does not support session/fork`)),
      this.requestTimeoutMs,
      `${this.spec.id}.session/fork`,
    );
    if (typeof raw?.sessionId !== 'string' || !raw.sessionId) {
      throw new Error(`${this.spec.id}.session/fork returned no sessionId.`);
    }
    return {
      sessionId: raw.sessionId,
      modes: (raw.modes as AcpNewSessionResult['modes']) ?? null,
      models: (raw.models as AcpModelState | null | undefined) ?? null,
      configOptions: (raw.configOptions as AcpNewSessionResult['configOptions']) ?? null,
      _meta: (raw._meta as Record<string, unknown> | null | undefined) ?? null,
    };
  }

  async steer(
    sessionId: string,
    text: string,
    options?: AcpSteerOptions,
  ): Promise<AcpSteerResult> {
    if (!this.supportsNativeSteering) {
      throw new Error(
        `${this.spec.id} does not support _session/steering (_meta.steering.supported !== true)`,
      );
    }
    const extConn = this.conn as unknown as {
      extMethod?: (method: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>;
    };
    if (typeof extConn.extMethod !== 'function') {
      throw new Error(`${this.spec.id} connection does not expose extMethod for _session/steering`);
    }
    const blocks = buildPromptBlocks(text, options?.content);
    const params: Record<string, unknown> = {
      sessionId,
      prompt: blocks,
      ...(options?.idleBehavior ? { _meta: { steering: { idleBehavior: options.idleBehavior } } } : {}),
    };
    const raw = await withTimeout(
      extConn.extMethod('_session/steering', params),
      this.requestTimeoutMs,
      `${this.spec.id}._session/steering`,
    );
    const outcome = raw?.outcome;
    if (
      outcome !== 'injected' &&
      outcome !== 'startedNewTurn' &&
      outcome !== 'promptRequired'
    ) {
      throw new Error(`${this.spec.id}._session/steering returned unexpected outcome: ${String(outcome)}`);
    }
    return {
      outcome,
      ...(typeof raw.reason === 'string' ? { reason: raw.reason } : {}),
      _meta: (raw._meta as Record<string, unknown> | null | undefined) ?? null,
    };
  }

  async setMode(sessionId: string, modeId: string): Promise<AcpSetModeResult> {
    const raw = await withTimeout(
      this.conn.setSessionMode({ sessionId, modeId }),
      this.requestTimeoutMs,
      `${this.spec.id}.session/set_mode`,
    );
    return {
      _meta: raw._meta ?? null,
    };
  }

  async setModel(sessionId: string, modelId: string): Promise<{ _meta?: Record<string, unknown> | null }> {
    const extConn = this.conn as unknown as {
      unstable_setSessionModel?: (params: { sessionId: string; modelId: string }) => Promise<Record<string, unknown>>;
      extMethod?: (method: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>;
    };
    const raw = await withTimeout(
      typeof extConn.unstable_setSessionModel === 'function'
        ? extConn.unstable_setSessionModel({ sessionId, modelId })
        : typeof extConn.extMethod === 'function'
          ? extConn.extMethod('session/set_model', { sessionId, modelId })
          : Promise.reject(new Error(`${this.spec.id} does not support session/set_model`)),
      this.requestTimeoutMs,
      `${this.spec.id}.session/set_model`,
    );
    return {
      _meta: (raw?._meta as Record<string, unknown> | null | undefined) ?? null,
    };
  }

  async setConfigOption(
    sessionId: string,
    configId: string,
    value: string,
  ): Promise<AcpSetConfigOptionResult> {
    const raw = await withTimeout(
      this.conn.setSessionConfigOption({ sessionId, configId, value }),
      this.requestTimeoutMs,
      `${this.spec.id}.session/set_config_option`,
    );
    return {
      configOptions: raw.configOptions,
      _meta: raw._meta ?? null,
    };
  }

  async prompt(sessionId: string, text: string): Promise<AcpPromptResult> {
    const finish = this.elicitations?.begin(sessionId);
    try {
      const res = await this.conn.prompt({ sessionId, prompt: [{ type: 'text', text }] });
      return { stopReason: res.stopReason, _meta: res._meta ?? null };
    } finally {
      finish?.();
    }
  }

  async promptTurn(
    sessionId: string,
    text: string,
    options?: AcpPromptTurnOptions,
  ): Promise<AcpPromptTurnResult> {
    const textChunks: string[] = [];
    const thoughtChunks: string[] = [];
    const events: AcpTurnEvent[] | undefined = options?.collectEvents ? [] : undefined;
    const toolCallMap = new Map<string, AcpTurnToolCall>();

    const finish = this.elicitations?.begin(sessionId, options?.onElicitation);
    const unsubscribe = this.onTurnEvent((event) => {
      if (event.sessionId !== sessionId) return;
      events?.push(event);
      switch (event.type) {
        case 'text_delta':
          textChunks.push(event.text);
          break;
        case 'thought_delta':
          thoughtChunks.push(event.text);
          break;
        case 'tool_call':
          toolCallMap.set(event.toolCallId, {
            toolCallId: event.toolCallId,
            title: event.title,
            ...(event.kind !== undefined ? { kind: event.kind } : {}),
            ...(event.status !== undefined ? { status: event.status } : {}),
          });
          break;
        case 'tool_update': {
          const existing = toolCallMap.get(event.toolCallId);
          if (existing) {
            if (event.title !== undefined) existing.title = event.title;
            if (event.status !== undefined) existing.status = event.status;
          } else {
            toolCallMap.set(event.toolCallId, {
              toolCallId: event.toolCallId,
              title: event.title ?? '',
              ...(event.status !== undefined ? { status: event.status } : {}),
            });
          }
          break;
        }
        default:
          break;
      }
      if (options?.onEvent) {
        try {
          options.onEvent(event);
        } catch (error) {
          // Observer errors must not abort the turn.
          reportDiagnostic(this.onDiagnostic, 'connection.prompt-observer', error);
        }
      }
    });

    let cancelSent = false;
    const onAbort = () => {
      if (cancelSent) return;
      cancelSent = true;
      void this.cancel(sessionId).catch((error) => {
        // Cancel is best-effort after an abort; the failure must stay observable.
        reportDiagnostic(this.onDiagnostic, 'connection.cancel-on-abort', error);
      });
    };

    const signal = options?.signal;
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      const promptBlocks = buildPromptBlocks(text, options?.content);
      const promptPromise = this.conn.prompt({
        sessionId,
        prompt: promptBlocks,
      });
      if (signal?.aborted) {
        onAbort();
      }
      const res = await promptPromise;
      return {
        stopReason: res.stopReason,
        text: textChunks.join(''),
        thoughts: thoughtChunks.join(''),
        toolCalls: Array.from(toolCallMap.values()),
        ...(events ? { events } : {}),
        usage: res.usage ?? null,
        _meta: res._meta ?? null,
      };
    } finally {
      finish?.();
      signal?.removeEventListener('abort', onAbort);
      unsubscribe();
    }
  }

  async cancel(sessionId: string): Promise<void> {
    this.elicitations?.cancel(sessionId);
    await this.conn.cancel({ sessionId });
  }

  async closeSessionBestEffort(sessionId: string): Promise<void> {
    this.elicitations?.cancel(sessionId);
    const canClose = Boolean(this.initInfo?.agentCapabilities?.sessionCapabilities?.close);
    if (!canClose) return;
    try {
      await withTimeout(
        this.conn.closeSession({ sessionId }),
        3000,
        `${this.spec.id}.session/close`,
      );
    } catch (error) {
      // Best-effort during teardown.
      reportDiagnostic(this.onDiagnostic, 'connection.session-close', error);
    }
  }

  async close(): Promise<void> {
    this.closing = true;
    this.elicitations?.close();
    await this.proc.terminate(3000);
  }
}
