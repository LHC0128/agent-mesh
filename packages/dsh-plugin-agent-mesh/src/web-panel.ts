import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { CordisLikeContext, DshSessionReader, DshSessionStoreLike } from './dsh-bridge.js';
import { readBuildInfo } from './build-info.js';
import {
  HANDOFF_TRANSCRIPT_MAX_MESSAGES,
  MAX_HANDOFF_PROMPT_CHARS,
  packageConversationHandoff,
  readHandoffSource,
} from './handoff.js';
import {
  type AgentMeshPluginConfig,
  type AgentMeshService,
  type MeshEvent,
  type MeshSessionView,
  type PermissionResolution,
} from './service.js';
import { buildSkillCatalogPayload } from './skill-catalog-view.js';
import type { SwarmService } from './swarm-service.js';
import { currentModelId } from './swarm-util.js';
import {
  inspectSkillSync,
  readCatalogEntry,
  refreshCatalog,
  syncSkills,
  type SkillSyncScope,
} from '@agent-mesh/skill-sync';
import { NotFoundError } from './mesh-errors.js';
import {
  HttpError,
  optionalBoolean,
  optionalString,
  parsePromptContent,
  permissionPolicyFrom,
  readJsonBody,
  readPromptText,
  requiredString,
  sendJson,
  sendStatic,
} from './web-http.js';
import { createApiHandler, type ApiRequest, type ApiRoute } from './web-router.js';
import { panelQuestions } from './web-questions.js';
import { buildSwarmRoutes } from './web-swarm-routes.js';

const SSE_HEARTBEAT_MS = 25_000;
const SSE_DELTA_COALESCE_MS = 16;
/**
 * How often a running `/ask` writes a byte to its response. One turn can run for many minutes
 * with nothing to send until it ends, and every hop that times out an idle connection then drops
 * it: Undici's default 300s header/body timeout, browser and proxy idle timeouts. The panel used
 * to report `发送失败：连不上本地服务` for a turn that was still running. A newline every 15s
 * (~4 bytes/minute) keeps the connection provably active and costs nothing.
 */
const ASK_HEARTBEAT_MS = 15_000;

/** `?lite=1` (or `true`) asks for the snapshot without per-session event history. */
function liteFlag(url: URL): boolean {
  const value = url.searchParams.get('lite');
  return value === '1' || value === 'true';
}

/** Drops `recentEvents`; everything else on the session stays exactly as it is. */
function liteSessionView(view: MeshSessionView): Record<string, unknown> {
  const { recentEvents, ...session } = view.session;
  return { ...view, session };
}

function buildStateSnapshot(service: AgentMeshService, options: { lite?: boolean } = {}) {
  const lite = Boolean(options.lite);
  const sessions = service.listSessions({ includeEvents: !lite });
  const bindings = lite ? service.listBindingSummaries() : service.listBindings();
  return {
    adapters: service.listAdapterDetails({ cloneCapabilities: false }),
    settings: service.getSettings(),
    sessions: lite ? sessions.map(liteSessionView) : sessions,
    pendingApprovals: service.listPendingApprovals(),
    startup: service.startupStats(),
    bindings,
    build: readBuildInfo(),
  };
}

/**
 * Appends the session view to session lifecycle events, so a client can merge them instead of
 * refetching `/api/state`. Only additive: every existing field is kept.
 */
function withSessionView(service: AgentMeshService, event: MeshEvent): unknown {
  let sessionId: string;
  switch (event.type) {
    case 'session_spawned': sessionId = event.session.id; break;
    case 'approval_requested': sessionId = event.approval.sessionId; break;
    case 'approval_resolved':
    case 'session_status':
    case 'session_closed':
    case 'ask_bound': sessionId = event.sessionId; break;
    default: return event;
  }
  const view = service.getSession(sessionId, { includeEvents: false });
  return view ? { ...(event as object), view: liteSessionView(view) } : event;
}

export function registerDshWebPanel(
  ctx: CordisLikeContext,
  service: AgentMeshService,
  config: AgentMeshPluginConfig = {},
  swarmService?: SwarmService,
  dshSessionReader?: DshSessionReader | (() => DshSessionStoreLike | undefined),
): Array<() => void> {
  if (!ctx.webServer) return [];
  const getDshSessions =
    typeof dshSessionReader === 'function' ? dshSessionReader : dshSessionReader?.getDshSessions;
  const getDshSessionQuery =
    typeof dshSessionReader === 'function' ? undefined : dshSessionReader?.getDshSessionQuery;
  const nativeHandoffs = typeof dshSessionReader === 'function' ? undefined : dshSessionReader?.nativeHandoffs;

  const trustedHosts = new Set<string>([
    'localhost',
    '127.0.0.1',
    '::1',
    ...(config.trustedHosts ?? []).map((h) => String(h).trim().toLowerCase()).filter(Boolean),
  ]);

  const sseClients = new Set<{
    res: ServerResponse;
    cleanup: () => void;
  }>();

  const staticAssetCache = new Map<
    string,
    { mtimeMs: number; size: number; etag: string; body: Buffer }
  >();

  /**
   * The operator typed directly into a member's ACP session: that member's open question/blocker
   * items are now answered, so the host appends one non-waking ack each and the next inbox
   * projection drops them. Never lets bookkeeping fail the delivered turn.
   */
  const resolveSessionAttention = async (
    sessionId: string | undefined,
    throughSeq: number,
  ): Promise<void> => {
    if (!swarmService || !sessionId) return;
    try {
      await swarmService.resolveBlockersForSession(sessionId, { throughSeq });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ctx.logger?.warn?.(
        "[agent-mesh] failed to auto-resolve attention for session " + sessionId + ":",
        message,
      );
    }
  };

  /** Cache warnings (corrupted file, unreadable skill dir) must stay visible, not be dropped. */
  const reportCatalogWarning = (message: string): void => {
    ctx.logger?.warn?.('[agent-mesh] skill catalog:', message);
  };

  // Shared SSE broadcaster with 16ms delta coalescing: serializes each event ONCE for all
  // clients and merges rapid text_delta / thought_delta chunks while keeping strict ordering.
  const pendingDeltas = new Map<
    string,
    {
      type: 'turn_event';
      sessionId: string;
      event: { type: 'text_delta' | 'thought_delta'; sessionId: string; text: string };
      timestamp: string;
    }
  >();
  let deltaFlushTimer: NodeJS.Timeout | null = null;
  let sharedUnsubService: (() => void) | null = null;
  let sharedUnsubSwarm: (() => void) | null = null;

  const writeFrameToAll = (frame: string): void => {
    for (const client of Array.from(sseClients)) {
      if (client.res.writableEnded || client.res.destroyed) {
        client.cleanup();
        continue;
      }
      try {
        client.res.write(frame);
      } catch {
        client.cleanup();
      }
    }
  };

  const flushPendingDeltas = (): void => {
    if (deltaFlushTimer) {
      clearTimeout(deltaFlushTimer);
      deltaFlushTimer = null;
    }
    if (pendingDeltas.size === 0) return;
    if (sseClients.size === 0) {
      pendingDeltas.clear();
      return;
    }
    let batch = '';
    for (const payload of pendingDeltas.values()) {
      batch += `data: ${JSON.stringify(payload)}\n\n`;
    }
    pendingDeltas.clear();
    writeFrameToAll(batch);
  };

  const broadcastEvent = (payload: unknown): void => {
    if (sseClients.size === 0) return;
    const ev = payload as MeshEvent;
    if (
      ev &&
      ev.type === 'turn_event' &&
      (ev.event.type === 'text_delta' || ev.event.type === 'thought_delta')
    ) {
      const key = `${ev.sessionId}\u0000${ev.event.type}`;
      const existing = pendingDeltas.get(key);
      if (existing) {
        existing.event.text += ev.event.text;
        existing.timestamp = ev.timestamp;
      } else {
        pendingDeltas.set(key, {
          type: 'turn_event',
          sessionId: ev.sessionId,
          event: {
            type: ev.event.type,
            sessionId: ev.event.sessionId,
            text: ev.event.text,
          },
          timestamp: ev.timestamp,
        });
      }
      if (!deltaFlushTimer) {
        deltaFlushTimer = setTimeout(flushPendingDeltas, SSE_DELTA_COALESCE_MS);
        deltaFlushTimer.unref();
      }
      return;
    }
    // Preserve strict ordering: flush any buffered deltas before emitting non-delta events.
    if (pendingDeltas.size > 0) flushPendingDeltas();
    writeFrameToAll(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const ensureBroadcaster = (): void => {
    if (sharedUnsubService) return;
    sharedUnsubService = service.subscribe((event) => {
      broadcastEvent(withSessionView(service, event));
    });
    sharedUnsubSwarm = swarmService?.subscribe((event) => {
      broadcastEvent(event);
    }) ?? null;
  };

  const stopBroadcasterIfIdle = (): void => {
    if (sseClients.size > 0) return;
    if (deltaFlushTimer) {
      clearTimeout(deltaFlushTimer);
      deltaFlushTimer = null;
    }
    pendingDeltas.clear();
    sharedUnsubService?.();
    sharedUnsubService = null;
    sharedUnsubSwarm?.();
    sharedUnsubSwarm = null;
  };

  const serveUiAsset = async (
    req: IncomingMessage,
    res: ServerResponse,
    filename: string,
    contentType: string,
  ): Promise<void> => {
    try {
      const assetUrl = new URL(`../ui/${filename}`, import.meta.url);
      const st = await stat(assetUrl);
      let cached = staticAssetCache.get(filename);
      if (!cached || cached.mtimeMs !== st.mtimeMs || cached.size !== st.size) {
        const body = await readFile(assetUrl);
        cached = {
          mtimeMs: st.mtimeMs,
          size: st.size,
          etag: `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`,
          body,
        };
        staticAssetCache.set(filename, cached);
      }
      sendStatic(req, res, contentType, cached.body, cached.etag);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      sendJson(res, 500, { error: `Failed to load UI asset ${filename}: ${msg}` });
    }
  };

  /**
   * `/ask` streams: the headers go out before the turn runs and a newline keeps the connection
   * alive (see ASK_HEARTBEAT_MS); the result or the failure is the body the client unwraps.
   */
  const handleAsk = async ({ req, res, ownerSignal }: ApiRequest): Promise<void> => {
    const body = await readJsonBody(req);
    const adapterId = requiredString(body, 'adapterId');
    const content = parsePromptContent(body);
    const prompt = readPromptText(body, content);
    let handoffContext: string | undefined;
    if (body.handoffContext !== undefined) {
      if (typeof body.handoffContext !== 'string' || !body.handoffContext.trim()) {
        throw new HttpError(400, "Field 'handoffContext' must be a non-empty string.");
      }
      if (body.handoffContext.length > MAX_HANDOFF_PROMPT_CHARS) {
        throw new HttpError(400, `Field 'handoffContext' exceeds ${MAX_HANDOFF_PROMPT_CHARS} characters.`);
      }
      handoffContext = body.handoffContext.trim();
    }
    const effectivePrompt = handoffContext
      ? (prompt ? `${handoffContext}\n\n${prompt}` : handoffContext)
      : prompt;
    const workspaceMode =
      body.workspaceMode === 'worktree' || body.workspaceMode === 'inherit'
        ? body.workspaceMode
        : undefined;
    const permissionPolicy =
      body.permissionPolicy === 'auto_allow' ||
      body.permissionPolicy === 'read_only' ||
      body.permissionPolicy === 'deny_all' ||
      body.permissionPolicy === 'ask_user'
        ? body.permissionPolicy
        : undefined;
    // Only questions that predate this message may be auto-answered; a blocker the member
    // posts during the turn is new information the operator has not seen yet.
    const attentionSessionId = optionalString(body, 'sessionId');
    const attentionCutoff =
      attentionSessionId && swarmService
        ? swarmService.attentionCutoffForSession(attentionSessionId)
        : null;
    // A page that navigates away or reloads closes this request. The turn must not keep
    // running unwatched afterwards, so the close aborts it through the same signal path the
    // stop button uses (the agent receives `session/cancel`).
    const abandon = new AbortController();
    const onClose = (): void => {
      if (!res.writableEnded) abandon.abort();
    };
    res.on('close', onClose);
    // Commit the headers before the turn runs and keep writing a newline while it is in
    // flight (see ASK_HEARTBEAT_MS): a response that stays silent for minutes is dropped by
    // transports that time out idle connections, and the panel then shows a send failure for
    // a turn that is still running. Leading whitespace is legal JSON, so the body the client
    // parses is unchanged.
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    try {
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        connection: 'keep-alive',
      });
      res.flushHeaders();
      heartbeat = setInterval(() => {
        if (res.writableEnded || res.destroyed) return;
        try {
          res.write('\n');
        } catch {
          // The client is already gone; 'close' aborts the turn, the timer has nothing to do.
          if (heartbeat) clearInterval(heartbeat);
          heartbeat = undefined;
        }
      }, ASK_HEARTBEAT_MS);
      heartbeat.unref();
      const reuseSession =
        handoffContext && !optionalString(body, 'sessionId')
          ? false
          : typeof body.reuseSession === 'boolean'
            ? body.reuseSession
            : true;
      const result = await service.quickAsk({
        adapterId,
        prompt: effectivePrompt,
        content,
        cwd: optionalString(body, 'cwd'),
        sessionId: optionalString(body, 'sessionId'),
        workspaceMode,
        permissionPolicy,
        modeId: optionalString(body, 'modeId'),
        modelId: optionalString(body, 'modelId'),
        reasoningEffort: optionalString(body, 'reasoningEffort'),
        reuseSession,
        requestKey: optionalString(body, 'requestKey'),
        signal: abandon.signal,
        ...panelQuestions(ctx, service, ownerSignal, body, attentionSessionId, adapterId, abandon.signal),
      });
      // The main composer path (the operator's real input box) reaches /ask, so a message
      // sent into a member conversation must auto-resolve that member's blockers here too.
      if (attentionCutoff !== null) {
        await resolveSessionAttention(result.sessionId, attentionCutoff);
      }
      // The client is gone: writing to a closed response is not a result anybody reads.
      if (!abandon.signal.aborted && !res.writableEnded) res.end(JSON.stringify(result));
    } catch (error) {
      // Headers are already out, so the failure travels as a body the client unwraps instead
      // of as an HTTP status; the panel turns `error` into the same plain-language message.
      if (!abandon.signal.aborted && !res.writableEnded) {
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
      }
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      res.off('close', onClose);
    }
  };

  const handleEvents = ({ req, res, url, peerSignal }: ApiRequest): void => {
    res.writeHead(200, {
      'x-accel-buffering': 'no',
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    });
    res.write(`: connected\n\n`);
    res.write(
      `data: ${JSON.stringify({
        type: 'snapshot',
        ...buildStateSnapshot(service, { lite: liteFlag(url) }),
        swarms: swarmService?.listDetails() ?? [],
        inbox: swarmService?.inbox() ?? null,
        timestamp: new Date().toISOString(),
      })}\n\n`,
    );

    const heartbeat = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        entry.cleanup();
        return;
      }
      try {
        res.write(`: ping\n\n`);
      } catch {
        entry.cleanup();
      }
    }, SSE_HEARTBEAT_MS);
    heartbeat.unref();

    let cleaned = false;
    const entry = {
      res,
      cleanup: () => {
        if (cleaned) return;
        cleaned = true;
        clearInterval(heartbeat);
        peerSignal?.removeEventListener('abort', entry.cleanup);
        sseClients.delete(entry);
        stopBroadcasterIfIdle();
        if (!res.writableEnded && !res.destroyed) {
          res.end();
        }
      },
    };

    sseClients.add(entry);
    ensureBroadcaster();
    req.on('close', entry.cleanup);
    res.on('close', entry.cleanup);
    peerSignal?.addEventListener('abort', entry.cleanup, { once: true });
    if (peerSignal?.aborted) entry.cleanup();
  };

  /** Pattern for `/agent-mesh/api/sessions/:id<suffix>`; the id is params[0]. */
  const sessionPath = (suffix: string): RegExp =>
    new RegExp(`^/agent-mesh/api/sessions/([^/]+)${suffix}$`);

  /**
   * The panel's own routes, then the swarm routes. Order matters only where two paths overlap
   * (first match wins); success shapes and statuses are the API contract the UI depends on.
   */
  const routes: ApiRoute[] = [
    {
      method: 'GET',
      path: '/agent-mesh/api/state',
      handler: ({ res, url }) => sendJson(res, 200, buildStateSnapshot(service, { lite: liteFlag(url) })),
    },
    {
      method: 'GET',
      path: '/agent-mesh/api/config',
      handler: ({ res }) => sendJson(res, 200, service.getSettings()),
    },
    {
      method: 'POST',
      path: '/agent-mesh/api/config',
      handler: async ({ req, res }) => {
        const settings = await service.updateSettings(await readJsonBody(req));
        sendJson(res, 200, { settings, adapters: service.listAdapterDetails() });
      },
    },
    {
      method: 'POST',
      path: '/agent-mesh/api/prewarm',
      handler: async ({ req, res }) => {
        const body = await readJsonBody(req);
        const adapterId = requiredString(body, 'adapterId');
        const cwd =
          optionalString(body, 'cwd') || service.getSettings().defaultCwd.trim() || process.cwd();
        const result = service.prewarmInteractiveSession(adapterId, cwd);
        sendJson(res, result.status === 'warming' ? 202 : 200, { ok: true, ...result });
      },
    },
    { method: 'POST', path: '/agent-mesh/api/ask', handler: handleAsk },
    {
      method: 'POST',
      path: '/agent-mesh/api/handoff',
      handler: async ({ req, res }) => {
        const body = await readJsonBody(req);
        const sourceSessionId = requiredString(body, 'sourceSessionId');
        const sourceAdapterId = optionalString(body, 'sourceAdapterId');
        const sourceTitle = optionalString(body, 'sourceTitle');
        const cwd = optionalString(body, 'cwd');
        if (
          body.workspaceMode !== undefined &&
          body.workspaceMode !== 'inherit' &&
          body.workspaceMode !== 'worktree'
        ) {
          throw new HttpError(400, "Field 'workspaceMode' must be 'inherit' or 'worktree'.");
        }
        const workspaceMode = body.workspaceMode;
        const includeTranscript = optionalBoolean(body, 'includeTranscript', false);
        // Handing the same conversation back to native DSH: its next turn receives the handoff.
        const stageNative = optionalBoolean(body, 'stageNative', false);
        const deps = {
          service,
          getDshSessionQuery,
          getDshSessions,
          onWarning: (message: string) => ctx.logger?.warn?.('[agent-mesh] handoff:', message),
        };
        const source = await readHandoffSource(deps, {
          sourceSessionId,
          ...(sourceAdapterId ? { sourceAdapterId } : {}),
          ...(sourceTitle ? { sourceTitle } : {}),
          ...(cwd ? { cwd } : {}),
        });
        if (!source) {
          sendJson(res, 200, { handoff: null });
          return;
        }
        const handoff = await packageConversationHandoff(deps, source, {
          ...(workspaceMode ? { workspaceMode } : {}),
        });
        const staged = Boolean(stageNative && nativeHandoffs);
        if (staged) {
          // The panel localizes the row summary; `{count}` is the number of turns the handoff kept.
          const summary = (optionalString(body, 'nativeSummary') || '').replace('{count}', String(handoff.messageCount));
          nativeHandoffs?.stage(sourceSessionId, handoff, summary);
        }
        // The transcript lets the panel keep a native chat's history on screen after an in-place
        // Agent switch; the target Agent itself only ever receives the bounded promptBlock.
        sendJson(res, 200, {
          handoff,
          ...(stageNative ? { staged } : {}),
          ...(includeTranscript
            ? { transcript: source.messages.slice(-HANDOFF_TRANSCRIPT_MAX_MESSAGES) }
            : {}),
        });
      },
    },
    {
      method: 'GET',
      path: '/agent-mesh/api/handoff/native',
      handler: async ({ res, url }) => {
        const dshSessionId = url.searchParams.get('dshSessionId') || '';
        sendJson(res, 200, { handoff: (dshSessionId && nativeHandoffs?.peek(dshSessionId)) || null });
      },
    },
    {
      method: 'POST',
      path: '/agent-mesh/api/handoff/native/cancel',
      handler: async ({ req, res }) => {
        const dshSessionId = requiredString(await readJsonBody(req), 'dshSessionId');
        sendJson(res, 200, { ok: true, cancelled: nativeHandoffs?.cancel(dshSessionId) ?? false });
      },
    },
    {
      method: 'POST',
      path: '/agent-mesh/api/ask/cancel',
      handler: async ({ req, res }) => {
        const requestKey = optionalString(await readJsonBody(req), 'requestKey');
        const cancelled = requestKey ? service.cancelPendingAsk(requestKey) : false;
        sendJson(res, 200, { ok: true, cancelled });
      },
    },
    {
      method: 'GET',
      path: '/agent-mesh/api/files',
      handler: async ({ res, url }) => {
        const cwd = url.searchParams.get('cwd');
        if (!cwd || !cwd.trim()) {
          throw new HttpError(400, "Missing required query parameter 'cwd'.");
        }
        const limitRaw = Number(url.searchParams.get('limit'));
        try {
          const result = await service.listProjectFiles(cwd, {
            query: url.searchParams.get('q') ?? undefined,
            limit: Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 50,
          });
          sendJson(res, 200, result);
        } catch (error) {
          throw new HttpError(400, error instanceof Error ? error.message : String(error));
        }
      },
    },
    {
      method: 'GET',
      path: '/agent-mesh/api/bindings',
      handler: ({ res, url }) => {
        const id = url.searchParams.get('id');
        if (id === null) {
          sendJson(res, 200, { bindings: service.listBindings() });
          return;
        }
        const record = service.getBinding(id);
        sendJson(res, 200, { bindings: record ? { [id]: record } : {} });
      },
    },
    {
      method: 'POST',
      path: /^\/agent-mesh\/api\/bindings\/([^/]+)$/,
      handler: async ({ req, res, params: [dshSessionId] }) => {
        const body = await readJsonBody(req);
        const adapterId = requiredString(body, 'adapterId');
        const record = await service.upsertBinding(dshSessionId, { ...body, adapterId });
        sendJson(res, 200, { binding: record });
      },
    },
    {
      method: 'DELETE',
      path: /^\/agent-mesh\/api\/bindings\/([^/]+)$/,
      handler: async ({ res, params: [dshSessionId] }) => {
        const deleted = await service.deleteBinding(dshSessionId);
        sendJson(res, 200, { ok: true, deleted });
      },
    },
    { method: 'GET', path: '/agent-mesh/api/events', handler: handleEvents },
    {
      method: 'POST',
      path: /^\/agent-mesh\/api\/adapters\/([^/]+)\/probe$/,
      handler: async ({ req, res, params: [adapterId] }) => {
        const cwd = optionalString(await readJsonBody(req), 'cwd');
        sendJson(res, 200, await service.probeAdapter(adapterId, cwd));
      },
    },
    {
      method: 'POST',
      path: '/agent-mesh/api/adapters/rediscover',
      handler: ({ res }) => sendJson(res, 200, { adapters: service.rediscoverAdapters() }),
    },
    {
      method: 'POST',
      path: '/agent-mesh/api/adapters/quota/refresh',
      handler: async ({ req, res }) => {
        const body = await readJsonBody(req);
        const cwd = optionalString(body, 'cwd');
        let adapterIds: string[] | undefined;
        if (body.adapterIds !== undefined) {
          if (
            !Array.isArray(body.adapterIds) ||
            body.adapterIds.some((item) => typeof item !== 'string' || !item.trim())
          ) {
            throw new HttpError(400, "Field 'adapterIds' must be an array of non-empty strings.");
          }
          adapterIds = body.adapterIds.map((item) => item.trim());
        }
        const quotas = await service.refreshAllAdapterQuotas({ cwd, adapterIds });
        sendJson(res, 200, {
          quotas,
          adapters: service.listAdapterDetails({ cloneCapabilities: false }),
        });
      },
    },
    {
      method: 'POST',
      path: /^\/agent-mesh\/api\/adapters\/([^/]+)\/quota\/refresh$/,
      handler: async ({ req, res, params: [adapterId] }) => {
        const cwd = optionalString(await readJsonBody(req), 'cwd');
        const quota = await service.refreshAdapterQuota(adapterId, cwd);
        sendJson(res, 200, {
          quota,
          adapters: service.listAdapterDetails({ cloneCapabilities: false }),
        });
      },
    },
    {
      method: 'POST',
      path: '/agent-mesh/api/sessions',
      handler: async ({ req, res }) => {
        const body = await readJsonBody(req);
        const adapterId = requiredString(body, 'adapterId');
        const cwd = requiredString(body, 'cwd');
        if (
          body.workspaceMode !== undefined &&
          body.workspaceMode !== 'worktree' &&
          body.workspaceMode !== 'inherit'
        ) {
          throw new HttpError(400, "Field 'workspaceMode' must be 'inherit' or 'worktree'.");
        }
        const workspaceMode = body.workspaceMode ?? 'inherit';
        const permissionPolicy = permissionPolicyFrom(service, body.permissionPolicy);
        const view = await service.spawnSession({
          adapterId,
          cwd,
          workspaceMode,
          label: optionalString(body, 'label'),
          baseRef: optionalString(body, 'baseRef'),
          permissionPolicy,
          modeId: optionalString(body, 'modeId'),
          modelId: optionalString(body, 'modelId'),
          reasoningEffort: optionalString(body, 'reasoningEffort'),
        });
        sendJson(res, 201, view);
      },
    },
    {
      method: 'GET',
      path: sessionPath(''),
      handler: ({ res, params: [sessionId] }) => {
        const view = service.getSession(sessionId);
        if (!view) throw new NotFoundError(`Managed session not found: ${sessionId}`);
        sendJson(res, 200, view);
      },
    },
    {
      method: 'POST',
      path: sessionPath('/mode'),
      handler: async ({ req, res, params: [sessionId] }) => {
        const body = await readJsonBody(req);
        const resMode = await service.setMode(sessionId, requiredString(body, 'modeId'));
        sendJson(res, 200, { ok: true, session: service.getSession(sessionId), result: resMode });
      },
    },
    {
      method: 'POST',
      path: sessionPath('/model'),
      handler: async ({ req, res, params: [sessionId] }) => {
        const modelId = requiredString(await readJsonBody(req), 'modelId');
        const prevSession = service.getSession(sessionId, { includeEvents: false })?.session;
        const previousModel = prevSession ? currentModelId(prevSession) : null;
        await service.setModel(sessionId, modelId);
        if (swarmService) await swarmService.syncMemberSessionModel(sessionId, modelId, previousModel);
        sendJson(res, 200, { ok: true, session: service.getSession(sessionId) });
      },
    },
    {
      method: 'POST',
      path: sessionPath('/config-option'),
      handler: async ({ req, res, params: [sessionId] }) => {
        const body = await readJsonBody(req);
        const configId = requiredString(body, 'configId');
        const value = requiredString(body, 'value');
        const prevSession = service.getSession(sessionId, { includeEvents: false })?.session;
        const prevOpt = prevSession?.configOptions?.find((opt) => opt.id === configId);
        const previousValue = typeof prevOpt?.currentValue === 'string' ? prevOpt.currentValue : null;
        const result = await service.setConfigOption(sessionId, configId, value);
        if (
          swarmService &&
          (prevOpt?.category === 'thought_level' || /reason|thought|effort/i.test(configId))
        ) {
          await swarmService.syncMemberSessionEffort(sessionId, configId, value, previousValue);
        }
        sendJson(res, 200, { ok: true, session: service.getSession(sessionId), result });
      },
    },
    {
      method: 'POST',
      path: sessionPath('/permission-policy'),
      handler: async ({ req, res, params: [sessionId] }) => {
        const body = await readJsonBody(req);
        if (body.permissionPolicy === undefined) {
          throw new HttpError(
            400,
            "Field 'permissionPolicy' must be one of 'ask_user', 'auto_allow', 'read_only', 'deny_all'.",
          );
        }
        const permissionPolicy = permissionPolicyFrom(service, body.permissionPolicy);
        swarmService?.assertSessionPermissionAllowed(sessionId, permissionPolicy);
        const session = service.setPermissionPolicy(sessionId, permissionPolicy);
        if (swarmService) await swarmService.syncMemberSessionPermission(sessionId, permissionPolicy);
        sendJson(res, 200, { ok: true, session });
      },
    },
    {
      method: 'POST',
      path: sessionPath('/send'),
      handler: async ({ req, res, params: [sessionId], ownerSignal }) => {
        const body = await readJsonBody(req);
        const content = parsePromptContent(body);
        const prompt = readPromptText(body, content);
        const attentionCutoff = swarmService
          ? swarmService.attentionCutoffForSession(sessionId)
          : 0;
        const turn = await service.send(sessionId, prompt, {
          content, ...panelQuestions(ctx, service, ownerSignal, body, sessionId),
        });
        await resolveSessionAttention(sessionId, attentionCutoff);
        sendJson(res, 200, turn);
      },
    },
    {
      method: 'POST',
      path: sessionPath('/cancel'),
      handler: async ({ res, params: [sessionId] }) => {
        await service.cancel(sessionId);
        sendJson(res, 200, { ok: true, sessionId });
      },
    },
    {
      method: 'POST',
      path: sessionPath('/steer'),
      handler: async ({ req, res, params: [sessionId] }) => {
        const body = await readJsonBody(req);
        const content = parsePromptContent(body);
        const prompt = readPromptText(body, content);
        if (body.idleBehavior !== undefined && body.idleBehavior !== 'promptRequired') {
          throw new HttpError(400, "Field 'idleBehavior' must be 'promptRequired'.");
        }
        const idleBehavior = body.idleBehavior;
        // An agent without native steering is a 409 through the legacy fallback (acp-core error).
        const result = await service.steerSession(sessionId, prompt, {
          ...(content.length > 0 ? { content } : {}),
          ...(idleBehavior ? { idleBehavior } : {}),
        });
        sendJson(res, 200, {
          ok: true,
          mode: 'native_steer',
          outcome: result.outcome,
          ...(result.reason ? { reason: result.reason } : {}),
        });
      },
    },
    {
      method: 'POST',
      path: sessionPath('/rewind'),
      handler: async ({ req, res, params: [sessionId] }) => {
        const cursorId = requiredString(await readJsonBody(req), 'cursorId');
        await service.rewindSession(sessionId, cursorId);
        sendJson(res, 200, { ok: true, session: service.getSession(sessionId) });
      },
    },
    {
      method: 'POST',
      path: sessionPath('/fork'),
      handler: async ({ req, res, params: [sessionId] }) => {
        const cursorId = optionalString(await readJsonBody(req), 'cursorId');
        const view = await service.forkSession(sessionId, { ...(cursorId ? { cursorId } : {}) });
        sendJson(res, 201, { ok: true, session: view });
      },
    },
    {
      method: 'GET',
      path: sessionPath('/processes'),
      handler: async ({ res, url, params: [sessionId] }) => {
        const force = url.searchParams.get('refresh') === '1';
        const bySession = await service.listBackgroundProcesses([sessionId], { force });
        sendJson(res, 200, { sessionId, processes: bySession[sessionId] ?? [] });
      },
    },
    {
      method: 'GET',
      path: sessionPath('/diff'),
      handler: async ({ res, url, params: [sessionId] }) => {
        const maxRaw = url.searchParams.get('maxDiffBytes');
        const maxDiffBytes = maxRaw ? Number(maxRaw) : undefined;
        const diff = await service.diff(sessionId, {
          ...(Number.isFinite(maxDiffBytes) ? { maxDiffBytes } : {}),
        });
        sendJson(res, 200, diff);
      },
    },
    {
      method: 'POST',
      path: sessionPath('/merge'),
      handler: async ({ req, res, params: [sessionId] }) => {
        const body = await readJsonBody(req);
        if (
          body.strategy !== undefined &&
          body.strategy !== 'ff-only' &&
          body.strategy !== 'squash' &&
          body.strategy !== 'merge'
        ) {
          throw new HttpError(400, "Field 'strategy' must be 'merge', 'ff-only' or 'squash'.");
        }
        const result = await service.merge(sessionId, {
          targetBranch: optionalString(body, 'targetBranch'),
          strategy: body.strategy ?? 'merge',
          // Safe default: merging is destructive, so dry-run unless the caller opted in.
          dryRun: optionalBoolean(body, 'dryRun', true),
          autoCommitDirty: optionalBoolean(body, 'autoCommitDirty', false),
          commitMessage: optionalString(body, 'commitMessage'),
        });
        sendJson(res, 200, result);
      },
    },
    {
      method: 'POST',
      path: sessionPath('/close'),
      handler: async ({ req, res, params: [sessionId] }) => {
        const body = await readJsonBody(req);
        const options = {
          removeWorktree: optionalBoolean(body, 'removeWorktree', false),
          deleteBranch: optionalBoolean(body, 'deleteBranch', false),
          force: optionalBoolean(body, 'force', false),
        };
        // The client may be stale: never tear down a live coordinator or its worktree first.
        if (swarmService?.isSessionReserved(sessionId)) {
          const owners = swarmService.listDetails().filter((d) => d.coordinatorSessionId === sessionId);
          if (!owners.length) throw new HttpError(409, '请从协同工作台管理正在使用的成员。');
          for (const owner of owners) await swarmService.hibernate(owner.swarm.id);
          if (swarmService.isSessionReserved(sessionId)) throw new HttpError(409, '会话仍由协同使用。');
          options.removeWorktree = false;
        }
        if (service.getSession(sessionId)?.session.status !== 'closed') {
          await service.closeSession(sessionId, options);
        }
        sendJson(res, 200, { ok: true, sessionId });
      },
    },
    {
      method: 'POST',
      path: /^\/agent-mesh\/api\/approvals\/([^/]+)$/,
      handler: async ({ req, res, params: [approvalId] }) => {
        const body = await readJsonBody(req);
        let resolution: PermissionResolution;
        if (body.outcome === 'selected') {
          resolution = { outcome: 'selected', optionId: requiredString(body, 'optionId') };
        } else if (body.outcome === 'cancelled') {
          resolution = { outcome: 'cancelled' };
        } else {
          throw new HttpError(400, "Approval resolution 'outcome' must be 'selected' or 'cancelled'.");
        }
        if (!service.resolveApproval(approvalId, resolution)) {
          throw new NotFoundError(`Pending approval not found: ${approvalId}`);
        }
        sendJson(res, 200, { ok: true, approvalId, resolution });
      },
    },
    {
      method: 'GET',
      path: '/agent-mesh/api/skills/status',
      handler: async ({ res, url }) => {
        const scope: SkillSyncScope =
          url.searchParams.get('scope') === 'project' ? 'project' : 'global';
        const projectDir = url.searchParams.get('projectDir') ?? undefined;
        const includeOptional = url.searchParams.get('includeOptional') === 'true';
        const report = await inspectSkillSync({
          scope,
          ...(projectDir ? { projectDir } : {}),
          includeOptional,
        });
        sendJson(res, 200, report);
      },
    },
    {
      method: 'POST',
      path: '/agent-mesh/api/skills/sync',
      handler: async ({ req, res }) => {
        const body = await readJsonBody(req);
        const scope: SkillSyncScope = body.scope === 'project' ? 'project' : 'global';
        const targets = Array.isArray(body.targets)
          ? body.targets.filter((t): t is string => typeof t === 'string' && Boolean(t.trim()))
          : undefined;
        const result = await syncSkills({
          scope,
          projectDir: optionalString(body, 'projectDir'),
          targets,
          dryRun: optionalBoolean(body, 'dryRun', true),
          prune: optionalBoolean(body, 'prune', false),
          includeOptional: optionalBoolean(body, 'includeOptional', false),
        });
        sendJson(res, 200, result);
      },
    },
    {
      method: 'GET',
      path: '/agent-mesh/api/skills/catalog',
      handler: async ({ res, url }) => {
        const adapterId = (url.searchParams.get('adapterId') ?? '').trim();
        if (!adapterId) throw new HttpError(400, "Missing required query parameter 'adapterId'.");
        const cwd = (url.searchParams.get('cwd') ?? '').trim();
        if (!cwd) throw new HttpError(400, "Missing required query parameter 'cwd'.");
        // Read-only: a cache miss must not spawn an agent or rescan skill directories.
        const entry = await readCatalogEntry(adapterId, cwd, { onWarning: reportCatalogWarning });
        sendJson(res, 200, buildSkillCatalogPayload(adapterId, cwd, service.adapterAdvertisesSkillCommands(adapterId), entry));
      },
    },
    {
      method: 'POST',
      path: '/agent-mesh/api/skills/catalog/refresh',
      handler: async ({ req, res }) => {
        const body = await readJsonBody(req);
        const adapterId = requiredString(body, 'adapterId');
        const cwd = requiredString(body, 'cwd');
        const probe = optionalBoolean(body, 'probe', false);
        const advertises = service.adapterAdvertisesSkillCommands(adapterId);
        const report = probe && advertises ? await service.probeAdapter(adapterId, cwd) : null;
        // skill-sync owns scan + merge + the single write; orchestration stays out of the route.
        const entry = await refreshCatalog(adapterId, cwd, {
          ...(report?.ok && report.availableCommands ? { probe: report.availableCommands } : {}),
          onWarning: reportCatalogWarning,
        });
        sendJson(res, 200, buildSkillCatalogPayload(adapterId, cwd, advertises, entry));
      },
    },
    ...buildSwarmRoutes(swarmService),
  ];

  const disposers: Array<() => void> = [
    ctx.webServer.register({
      kind: 'exact',
      path: '/agent-mesh',
      handler: (_req, res) => {
        res.writeHead(302, { location: '/agent-mesh/' });
        res.end();
      },
    }),
    ctx.webServer.register({
      kind: 'exact',
      path: '/agent-mesh/',
      handler: (req, res) => serveUiAsset(req, res, 'index.html', 'text/html; charset=utf-8'),
    }),
    ctx.webServer.register({
      kind: 'exact',
      path: '/agent-mesh/app.js',
      handler: (req, res) => serveUiAsset(req, res, 'app.js', 'text/javascript; charset=utf-8'),
    }),
    ctx.webServer.register({
      kind: 'exact',
      path: '/agent-mesh/styles.css',
      handler: (req, res) => serveUiAsset(req, res, 'styles.css', 'text/css; charset=utf-8'),
    }),
    ctx.webServer.register({
      kind: 'prefix',
      path: '/agent-mesh/api',
      auth: 'required',
      handler: createApiHandler({
        routes,
        trustedHosts,
        followHost: config.trustedHosts === undefined,
        onUntypedError: (message) => ctx.logger?.warn?.('[agent-mesh] web API error:', message),
      }),
    }),
    () => {
      for (const client of Array.from(sseClients)) {
        client.cleanup();
      }
      stopBroadcasterIfIdle();
      staticAssetCache.clear();
    },
  ];

  return disposers;
}
