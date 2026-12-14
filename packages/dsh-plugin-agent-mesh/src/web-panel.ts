import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { CordisLikeContext } from './dsh-bridge.js';
import { readBuildInfo } from './build-info.js';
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
import { SwarmError } from '@agent-mesh/swarm';
import {
  inspectSkillSync,
  readCatalogEntry,
  refreshCatalog,
  syncSkills,
  type SkillSyncScope,
} from '@agent-mesh/skill-sync';
import {
  extractHostName,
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
import { handleSwarmRoutes } from './web-swarm-routes.js';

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
): Array<() => void> {
  if (!ctx.webServer) return [];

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

  const handleApi = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      const hostname = extractHostName(req.headers.host);
      if (!trustedHosts.has(hostname)) {
        sendJson(res, 403, { error: 'Untrusted Host header.' });
        return;
      }

      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const pathname = url.pathname;
      const method = (req.method ?? 'GET').toUpperCase();

      if (pathname === '/agent-mesh/api/state' && method === 'GET') {
        const liteParam = url.searchParams.get('lite');
        const lite = liteParam === '1' || liteParam === 'true';
        sendJson(res, 200, buildStateSnapshot(service, { lite }));
        return;
      }

      if (pathname === '/agent-mesh/api/config') {
        if (method === 'GET') {
          sendJson(res, 200, service.getSettings());
          return;
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const settings = await service.updateSettings(body);
          sendJson(res, 200, { settings, adapters: service.listAdapterDetails() });
          return;
        }
      }

      if (pathname === '/agent-mesh/api/prewarm' && method === 'POST') {
        const body = await readJsonBody(req);
        const adapterId = requiredString(body, 'adapterId');
        const cwd =
          optionalString(body, 'cwd') || service.getSettings().defaultCwd.trim() || process.cwd();
        const result = service.prewarmInteractiveSession(adapterId, cwd);
        sendJson(res, result.status === 'warming' ? 202 : 200, { ok: true, ...result });
        return;
      }

      if (pathname === '/agent-mesh/api/ask' && method === 'POST') {
        const body = await readJsonBody(req);
        const adapterId = requiredString(body, 'adapterId');
        const content = parsePromptContent(body);
        const prompt = readPromptText(body, content);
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
          const result = await service.quickAsk({
            adapterId,
            prompt,
            content,
            cwd: optionalString(body, 'cwd'),
            sessionId: optionalString(body, 'sessionId'),
            workspaceMode,
            permissionPolicy,
            modeId: optionalString(body, 'modeId'),
            modelId: optionalString(body, 'modelId'),
            reasoningEffort: optionalString(body, 'reasoningEffort'),
            reuseSession: typeof body.reuseSession === 'boolean' ? body.reuseSession : true,
            requestKey: optionalString(body, 'requestKey'),
            signal: abandon.signal,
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
            res.end(
              JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
            );
          }
        } finally {
          if (heartbeat) clearInterval(heartbeat);
          res.off('close', onClose);
        }
        return;
      }

      if (pathname === '/agent-mesh/api/ask/cancel' && method === 'POST') {
        const body = await readJsonBody(req);
        const requestKey = optionalString(body, 'requestKey');
        const cancelled = requestKey ? service.cancelPendingAsk(requestKey) : false;
        sendJson(res, 200, { ok: true, cancelled });
        return;
      }

      if (pathname === '/agent-mesh/api/files' && method === 'GET') {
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
        return;
      }

      if (pathname === '/agent-mesh/api/bindings' && method === 'GET') {
        const id = url.searchParams.get('id');
        if (id === null) {
          sendJson(res, 200, { bindings: service.listBindings() });
        } else {
          const record = service.getBinding(id);
          sendJson(res, 200, { bindings: record ? { [id]: record } : {} });
        }
        return;
      }

      const bindingMatch = /^\/agent-mesh\/api\/bindings\/([^/]+)$/.exec(pathname);
      if (bindingMatch) {
        const dshSessionId = decodeURIComponent(bindingMatch[1]);
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const adapterId = requiredString(body, 'adapterId');
          const record = await service.upsertBinding(dshSessionId, {
            ...body,
            adapterId,
          });
          sendJson(res, 200, { binding: record });
          return;
        }
        if (method === 'DELETE') {
          const deleted = await service.deleteBinding(dshSessionId);
          sendJson(res, 200, { ok: true, deleted });
          return;
        }
      }

      if (pathname === '/agent-mesh/api/events' && method === 'GET') {
        const liteParam = url.searchParams.get('lite');
        const lite = liteParam === '1' || liteParam === 'true';
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-store',
          connection: 'keep-alive',
        });
        res.write(`: connected\n\n`);
        res.write(
          `data: ${JSON.stringify({
            type: 'snapshot',
            ...buildStateSnapshot(service, { lite }),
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
        return;
      }

      const probeMatch = /^\/agent-mesh\/api\/adapters\/([^/]+)\/probe$/.exec(pathname);
      if (probeMatch && method === 'POST') {
        const body = await readJsonBody(req);
        const adapterId = decodeURIComponent(probeMatch[1]);
        const cwd = optionalString(body, 'cwd');
        const report = await service.probeAdapter(adapterId, cwd);
        sendJson(res, 200, report);
        return;
      }

      if (pathname === '/agent-mesh/api/adapters/quota/refresh' && method === 'POST') {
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
        return;
      }

      const quotaRefreshMatch = /^\/agent-mesh\/api\/adapters\/([^/]+)\/quota\/refresh$/.exec(
        pathname,
      );
      if (quotaRefreshMatch && method === 'POST') {
        const body = await readJsonBody(req);
        const adapterId = decodeURIComponent(quotaRefreshMatch[1]);
        const cwd = optionalString(body, 'cwd');
        const quota = await service.refreshAdapterQuota(adapterId, cwd);
        sendJson(res, 200, {
          quota,
          adapters: service.listAdapterDetails({ cloneCapabilities: false }),
        });
        return;
      }

      if (pathname === '/agent-mesh/api/sessions' && method === 'POST') {
        const body = await readJsonBody(req);
        const adapterId = requiredString(body, 'adapterId');
        const cwd = requiredString(body, 'cwd');
        const workspaceMode =
          body.workspaceMode === undefined
            ? 'inherit'
            : body.workspaceMode === 'worktree' || body.workspaceMode === 'inherit'
              ? body.workspaceMode
              : (() => {
                  throw new HttpError(400, "Field 'workspaceMode' must be 'inherit' or 'worktree'.");
                })();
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
        return;
      }

      const sessionDetailMatch = /^\/agent-mesh\/api\/sessions\/([^/]+)$/.exec(pathname);
      if (sessionDetailMatch && method === 'GET') {
        const sessionId = decodeURIComponent(sessionDetailMatch[1]);
        const view = service.getSession(sessionId);
        if (!view) {
          throw new HttpError(404, `Managed session not found: ${sessionId}`);
        }
        sendJson(res, 200, view);
        return;
      }

      const modeMatch = /^\/agent-mesh\/api\/sessions\/([^/]+)\/mode$/.exec(pathname);
      if (modeMatch && method === 'POST') {
        const sessionId = decodeURIComponent(modeMatch[1]);
        const body = await readJsonBody(req);
        const resMode = await service.setMode(sessionId, requiredString(body, 'modeId'));
        sendJson(res, 200, { ok: true, session: service.getSession(sessionId), result: resMode });
        return;
      }

      const modelMatch = /^\/agent-mesh\/api\/sessions\/([^/]+)\/model$/.exec(pathname);
      if (modelMatch && method === 'POST') {
        const sessionId = decodeURIComponent(modelMatch[1]);
        const body = await readJsonBody(req);
        const modelId = requiredString(body, 'modelId');
        const prevSession = service.getSession(sessionId, { includeEvents: false })?.session;
        const previousModel = prevSession ? currentModelId(prevSession) : null;
        await service.setModel(sessionId, modelId);
        if (swarmService) await swarmService.syncMemberSessionModel(sessionId, modelId, previousModel);
        sendJson(res, 200, { ok: true, session: service.getSession(sessionId) });
        return;
      }

      const cfgOptMatch = /^\/agent-mesh\/api\/sessions\/([^/]+)\/config-option$/.exec(pathname);
      if (cfgOptMatch && method === 'POST') {
        const sessionId = decodeURIComponent(cfgOptMatch[1]);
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
        return;
      }

      const policyMatch = /^\/agent-mesh\/api\/sessions\/([^/]+)\/permission-policy$/.exec(pathname);
      if (policyMatch && method === 'POST') {
        const sessionId = decodeURIComponent(policyMatch[1]);
        const body = await readJsonBody(req);
        const permissionPolicy =
          body.permissionPolicy === undefined
            ? (() => {
                throw new HttpError(
                  400,
                  "Field 'permissionPolicy' must be one of 'ask_user', 'auto_allow', 'read_only', 'deny_all'.",
                );
              })()
            : permissionPolicyFrom(service, body.permissionPolicy);
        swarmService?.assertSessionPermissionAllowed(sessionId, permissionPolicy);
        const session = service.setPermissionPolicy(sessionId, permissionPolicy);
        if (swarmService) await swarmService.syncMemberSessionPermission(sessionId, permissionPolicy);
        sendJson(res, 200, { ok: true, session });
        return;
      }

      const sendMatch = /^\/agent-mesh\/api\/sessions\/([^/]+)\/send$/.exec(pathname);
      if (sendMatch && method === 'POST') {
        const sessionId = decodeURIComponent(sendMatch[1]);
        const body = await readJsonBody(req);
        const content = parsePromptContent(body);
        const prompt = readPromptText(body, content);
        const attentionCutoff = swarmService
          ? swarmService.attentionCutoffForSession(sessionId)
          : 0;
        const turn = await service.send(sessionId, prompt, { content });
        await resolveSessionAttention(sessionId, attentionCutoff);
        sendJson(res, 200, turn);
        return;
      }

      const cancelMatch = /^\/agent-mesh\/api\/sessions\/([^/]+)\/cancel$/.exec(pathname);
      if (cancelMatch && method === 'POST') {
        const sessionId = decodeURIComponent(cancelMatch[1]);
        await service.cancel(sessionId);
        sendJson(res, 200, { ok: true, sessionId });
        return;
      }

      const steerMatch = /^\/agent-mesh\/api\/sessions\/([^/]+)\/steer$/.exec(pathname);
      if (steerMatch && method === 'POST') {
        const sessionId = decodeURIComponent(steerMatch[1]);
        const body = await readJsonBody(req);
        const content = parsePromptContent(body);
        const prompt = readPromptText(body, content);
        const idleBehavior =
          body.idleBehavior === undefined
            ? undefined
            : body.idleBehavior === 'promptRequired'
              ? 'promptRequired'
              : (() => {
                  throw new HttpError(400, "Field 'idleBehavior' must be 'promptRequired'.");
                })();
        try {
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
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error);
          if (/does not support/i.test(msg)) throw new HttpError(409, msg);
          throw error;
        }
        return;
      }

      const rewindMatch = /^\/agent-mesh\/api\/sessions\/([^/]+)\/rewind$/.exec(pathname);
      if (rewindMatch && method === 'POST') {
        const sessionId = decodeURIComponent(rewindMatch[1]);
        const body = await readJsonBody(req);
        const cursorId = requiredString(body, 'cursorId');
        try {
          await service.rewindSession(sessionId, cursorId);
          sendJson(res, 200, { ok: true, session: service.getSession(sessionId) });
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error);
          if (/does not support|is busy/i.test(msg)) throw new HttpError(409, msg);
          throw error;
        }
        return;
      }

      const forkMatch = /^\/agent-mesh\/api\/sessions\/([^/]+)\/fork$/.exec(pathname);
      if (forkMatch && method === 'POST') {
        const sessionId = decodeURIComponent(forkMatch[1]);
        const body = await readJsonBody(req);
        const cursorId = optionalString(body, 'cursorId');
        try {
          const view = await service.forkSession(sessionId, { ...(cursorId ? { cursorId } : {}) });
          sendJson(res, 201, { ok: true, session: view });
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error);
          if (/does not support|cannot open a forked|is busy/i.test(msg)) {
            throw new HttpError(409, msg);
          }
          throw error;
        }
        return;
      }

      const diffMatch = /^\/agent-mesh\/api\/sessions\/([^/]+)\/diff$/.exec(pathname);
      if (diffMatch && method === 'GET') {
        const sessionId = decodeURIComponent(diffMatch[1]);
        const maxRaw = url.searchParams.get('maxDiffBytes');
        const maxDiffBytes = maxRaw ? Number(maxRaw) : undefined;
        const diff = await service.diff(sessionId, {
          ...(Number.isFinite(maxDiffBytes) ? { maxDiffBytes } : {}),
        });
        sendJson(res, 200, diff);
        return;
      }

      const mergeMatch = /^\/agent-mesh\/api\/sessions\/([^/]+)\/merge$/.exec(pathname);
      if (mergeMatch && method === 'POST') {
        const sessionId = decodeURIComponent(mergeMatch[1]);
        const body = await readJsonBody(req);
        const strategy =
          body.strategy === undefined
            ? 'merge'
            : body.strategy === 'ff-only' || body.strategy === 'squash' || body.strategy === 'merge'
              ? body.strategy
              : (() => {
                  throw new HttpError(400, "Field 'strategy' must be 'merge', 'ff-only' or 'squash'.");
                })();
        const result = await service.merge(sessionId, {
          targetBranch: optionalString(body, 'targetBranch'),
          strategy,
          // Safe default: merging is destructive, so dry-run unless the caller opted in.
          dryRun: optionalBoolean(body, 'dryRun', true),
          autoCommitDirty: optionalBoolean(body, 'autoCommitDirty', false),
          commitMessage: optionalString(body, 'commitMessage'),
        });
        sendJson(res, 200, result);
        return;
      }

      const closeMatch = /^\/agent-mesh\/api\/sessions\/([^/]+)\/close$/.exec(pathname);
      if (closeMatch && method === 'POST') {
        const sessionId = decodeURIComponent(closeMatch[1]);
        const body = await readJsonBody(req);
        await service.closeSession(sessionId, {
          removeWorktree: optionalBoolean(body, 'removeWorktree', false),
          deleteBranch: optionalBoolean(body, 'deleteBranch', false),
          force: optionalBoolean(body, 'force', false),
        });
        sendJson(res, 200, { ok: true, sessionId });
        return;
      }

      const approvalMatch = /^\/agent-mesh\/api\/approvals\/([^/]+)$/.exec(pathname);
      if (approvalMatch && method === 'POST') {
        const approvalId = decodeURIComponent(approvalMatch[1]);
        const body = await readJsonBody(req);
        let resolution: PermissionResolution;
        if (body.outcome === 'selected') {
          resolution = { outcome: 'selected', optionId: requiredString(body, 'optionId') };
        } else if (body.outcome === 'cancelled') {
          resolution = { outcome: 'cancelled' };
        } else {
          throw new HttpError(400, "Approval resolution 'outcome' must be 'selected' or 'cancelled'.");
        }
        const resolved = service.resolveApproval(approvalId, resolution);
        if (!resolved) {
          throw new HttpError(404, `Pending approval not found: ${approvalId}`);
        }
        sendJson(res, 200, { ok: true, approvalId, resolution });
        return;
      }

      if (pathname === '/agent-mesh/api/skills/status' && method === 'GET') {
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
        return;
      }

      if (pathname === '/agent-mesh/api/skills/sync' && method === 'POST') {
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
        return;
      }

      if (pathname === '/agent-mesh/api/skills/catalog' && method === 'GET') {
        const adapterId = (url.searchParams.get('adapterId') ?? '').trim();
        if (!adapterId) throw new HttpError(400, "Missing required query parameter 'adapterId'.");
        const cwd = (url.searchParams.get('cwd') ?? '').trim();
        if (!cwd) throw new HttpError(400, "Missing required query parameter 'cwd'.");
        // Read-only: a cache miss must not spawn an agent or rescan skill directories.
        const entry = await readCatalogEntry(adapterId, cwd, { onWarning: reportCatalogWarning });
        sendJson(res, 200, buildSkillCatalogPayload(adapterId, cwd, service.adapterAdvertisesSkillCommands(adapterId), entry));
        return;
      }

      if (pathname === '/agent-mesh/api/skills/catalog/refresh' && method === 'POST') {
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
        return;
      }

      if (await handleSwarmRoutes(req, res, url, method, swarmService)) {
        return;
      }

      sendJson(res, 404, { error: `Unknown Agent Mesh endpoint: ${method} ${pathname}` });
    } catch (error) {
      // The /ask stream commits its headers before the turn runs, so an error can surface after
      // the status line is gone; writing a status then would throw on the finished response.
      if (res.headersSent) {
        if (!res.writableEnded) {
          res.end(
            JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
          );
        }
        return;
      }
      if (error instanceof HttpError) {
        sendJson(res, error.status, { error: error.message });
        return;
      }
      if (error instanceof SwarmError) {
        const status =
          error.code === 'NOT_FOUND'
            ? 404
            : error.code === 'INVALID_REQUEST'
              ? 400
              : error.code === 'SCOPE_DENIED'
                ? 403
                : 409;
        sendJson(res, status, { error: error.message, code: error.code });
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      const status = /not found/i.test(message) ? 404 : 500;
      ctx.logger?.warn?.('[agent-mesh] web API error:', message);
      sendJson(res, status, { error: message });
    }
  };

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
      handler: handleApi,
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
