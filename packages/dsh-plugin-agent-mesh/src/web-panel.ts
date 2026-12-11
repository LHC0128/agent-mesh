import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AcpPromptContent } from '@agent-mesh/acp-core';
import type { CordisLikeContext } from './dsh-bridge.js';
import type { SessionBindingRecord } from './config-store.js';
import {
  listProjectFiles,
  normalizePromptContent,
  type AgentMeshPluginConfig,
  type AgentMeshService,
  type MeshSessionView,
  type PermissionResolution,
} from './service.js';
import type { SwarmService } from './swarm-service.js';
import type { SwarmPostKind } from '@agent-mesh/swarm';
import { inspectSkillSync, syncSkills, type SkillSyncScope } from '@agent-mesh/skill-sync';

const MAX_BODY_BYTES = 16 * 1024 * 1024;
const SSE_HEARTBEAT_MS = 25_000;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
  });
  res.end(payload);
}

function sendStatic(res: ServerResponse, contentType: string, body: string): void {
  res.writeHead(200, {
    'content-type': contentType,
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function extractHostName(rawHost: string | string[] | undefined): string {
  const value = Array.isArray(rawHost) ? rawHost[0] ?? '' : rawHost ?? '';
  const trimmed = value.trim().toLowerCase();
  if (trimmed.startsWith('[')) {
    const end = trimmed.indexOf(']');
    if (end > 0) return trimmed.slice(1, end);
  }
  return trimmed.replace(/:\d+$/, '');
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new HttpError(413, 'Request body too large.');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'Request body must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

function requiredString(obj: Record<string, unknown>, key: string): string {
  const val = obj[key];
  if (typeof val !== 'string' || !val.trim()) {
    throw new HttpError(400, `Missing required string field '${key}'.`);
  }
  return val;
}

function optionalString(obj: Record<string, unknown>, key: string): string | undefined {
  const val = obj[key];
  return typeof val === 'string' && val.trim() ? val : undefined;
}

function parsePromptContent(body: Record<string, unknown>): AcpPromptContent[] {
  try {
    return normalizePromptContent(body.content);
  } catch (error) {
    throw new HttpError(400, error instanceof Error ? error.message : String(error));
  }
}

function readPromptText(body: Record<string, unknown>, content: AcpPromptContent[]): string {
  const prompt = typeof body.prompt === 'string' ? body.prompt : '';
  if (!prompt.trim() && content.length === 0) {
    throw new HttpError(400, "Missing required string field 'prompt'.");
  }
  return prompt;
}

/** Drops `recentEvents`; everything else on the session stays exactly as it is. */
function liteSessionView(view: MeshSessionView): Record<string, unknown> {
  const { recentEvents, ...session } = view.session;
  return { ...view, session };
}

function liteBindings(
  bindings: Record<string, SessionBindingRecord>,
): Record<string, Record<string, unknown>> {
  return Object.fromEntries(
    Object.entries(bindings).map(([id, record]) => {
      const { messages, ...rest } = record;
      return [id, rest];
    }),
  );
}

function buildStateSnapshot(service: AgentMeshService, options: { lite?: boolean } = {}) {
  const sessions = service.listSessions();
  const bindings = service.listBindings();
  return {
    adapters: service.listAdapterDetails(),
    settings: service.getSettings(),
    sessions: options.lite ? sessions.map(liteSessionView) : sessions,
    pendingApprovals: service.listPendingApprovals(),
    bindings: options.lite ? liteBindings(bindings) : bindings,
  };
}

/**
 * Appends the session view to session lifecycle events, so a client can merge them instead of
 * refetching `/api/state`. Only additive: every existing field is kept.
 */
function withSessionView(service: AgentMeshService, event: unknown): unknown {
  const type = (event as { type?: unknown }).type;
  if (type !== 'session_spawned' && type !== 'session_status' && type !== 'session_closed') {
    return event;
  }
  const sessionId =
    type === 'session_spawned'
      ? (event as { session?: { id?: string } }).session?.id
      : (event as { sessionId?: string }).sessionId;
  if (!sessionId) return event;
  const view = service.getSession(sessionId);
  return view ? { ...(event as object), view: liteSessionView(view) } : event;
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()));
  return out.length > 0 ? out : undefined;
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

  const serveUiAsset = async (
    res: ServerResponse,
    filename: string,
    contentType: string,
  ): Promise<void> => {
    try {
      const assetUrl = new URL(`../ui/${filename}`, import.meta.url);
      const body = await readFile(assetUrl, 'utf8');
      sendStatic(res, contentType, body);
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
        });
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/agent-mesh/api/files' && method === 'GET') {
        const cwd = url.searchParams.get('cwd');
        if (!cwd || !cwd.trim()) {
          throw new HttpError(400, "Missing required query parameter 'cwd'.");
        }
        const limitRaw = Number(url.searchParams.get('limit'));
        try {
          const result = await listProjectFiles({
            cwd,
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
        sendJson(res, 200, { bindings: service.listBindings() });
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
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-store',
          connection: 'keep-alive',
        });
        res.write(`: connected\n\n`);
        res.write(
          `data: ${JSON.stringify({
            type: 'snapshot',
            ...buildStateSnapshot(service),
            swarms: swarmService?.list() ?? [],
            timestamp: new Date().toISOString(),
          })}\n\n`,
        );

        const write = (payload: unknown): void => {
          if (res.writableEnded || res.destroyed) return;
          try {
            res.write(`data: ${JSON.stringify(payload)}\n\n`);
          } catch {
            entry.cleanup();
          }
        };

        const unsub = service.subscribe((event) => write(withSessionView(service, event)));
        const unsubSwarm = swarmService?.subscribe((event) => write(event));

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
            unsub();
            unsubSwarm?.();
            sseClients.delete(entry);
            if (!res.writableEnded && !res.destroyed) {
              res.end();
            }
          },
        };

        sseClients.add(entry);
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

      if (pathname === '/agent-mesh/api/sessions' && method === 'POST') {
        const body = await readJsonBody(req);
        const adapterId = requiredString(body, 'adapterId');
        const cwd = requiredString(body, 'cwd');
        const workspaceMode = body.workspaceMode === 'worktree' ? 'worktree' : 'inherit';
        const permissionPolicy =
          body.permissionPolicy === 'read_only' ||
          body.permissionPolicy === 'deny_all' ||
          body.permissionPolicy === 'ask_user'
            ? body.permissionPolicy
            : 'auto_allow';
        const view = await service.spawnSession({
          adapterId,
          cwd,
          workspaceMode,
          label: optionalString(body, 'label'),
          baseRef: optionalString(body, 'baseRef'),
          permissionPolicy,
          enableCollabBoard: Boolean(body.enableCollabBoard),
          boardFile: optionalString(body, 'boardFile'),
          agentName: optionalString(body, 'agentName'),
          modeId: optionalString(body, 'modeId'),
          modelId: optionalString(body, 'modelId'),
          reasoningEffort: optionalString(body, 'reasoningEffort'),
        });
        sendJson(res, 201, view);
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
        await service.setModel(sessionId, requiredString(body, 'modelId'));
        sendJson(res, 200, { ok: true, session: service.getSession(sessionId) });
        return;
      }

      const cfgOptMatch = /^\/agent-mesh\/api\/sessions\/([^/]+)\/config-option$/.exec(pathname);
      if (cfgOptMatch && method === 'POST') {
        const sessionId = decodeURIComponent(cfgOptMatch[1]);
        const body = await readJsonBody(req);
        const result = await service.setConfigOption(
          sessionId,
          requiredString(body, 'configId'),
          requiredString(body, 'value'),
        );
        sendJson(res, 200, { ok: true, session: service.getSession(sessionId), result });
        return;
      }

      const sendMatch = /^\/agent-mesh\/api\/sessions\/([^/]+)\/send$/.exec(pathname);
      if (sendMatch && method === 'POST') {
        const sessionId = decodeURIComponent(sendMatch[1]);
        const body = await readJsonBody(req);
        const content = parsePromptContent(body);
        const prompt = readPromptText(body, content);
        const turn = await service.send(sessionId, prompt, { content });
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
          body.strategy === 'ff-only' || body.strategy === 'squash' ? body.strategy : 'merge';
        const result = await service.merge(sessionId, {
          targetBranch: optionalString(body, 'targetBranch'),
          strategy,
          dryRun: Boolean(body.dryRun),
          autoCommitDirty:
            typeof body.autoCommitDirty === 'boolean' ? body.autoCommitDirty : true,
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
          removeWorktree: Boolean(body.removeWorktree),
          deleteBranch: Boolean(body.deleteBranch),
          force: Boolean(body.force),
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

      if (pathname === '/agent-mesh/api/board' && method === 'GET') {
        const file = url.searchParams.get('file');
        if (!file || !file.trim()) {
          throw new HttpError(400, "Missing required query parameter 'file'.");
        }
        const data = await service.readCollabBoard(file);
        sendJson(res, 200, data);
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
          dryRun: Boolean(body.dryRun),
          prune: Boolean(body.prune),
          includeOptional: Boolean(body.includeOptional),
        });
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/agent-mesh/api/swarms') {
        if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
        if (method === 'GET') {
          // Detail is inlined so a client renders every swarm with one request instead of N+1.
          sendJson(res, 200, { swarms: swarmService.listDetails() });
          return;
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const permissionCeiling =
            body.permissionCeiling === 'read_only' || body.permissionCeiling === 'workspace_full'
              ? body.permissionCeiling
              : undefined;
          const started = await swarmService.start({
            coordinatorSessionId: requiredString(body, 'coordinatorSessionId'),
            goal: requiredString(body, 'goal'),
            ...(optionalString(body, 'title') ? { title: optionalString(body, 'title') } : {}),
            ...(stringList(body.allowedAdapters) ? { allowedAdapters: stringList(body.allowedAdapters) } : {}),
            ...(permissionCeiling ? { permissionCeiling } : {}),
          });
          sendJson(res, 201, started);
          return;
        }
      }

      const swarmDetailMatch = /^\/agent-mesh\/api\/swarms\/([^/]+)$/.exec(pathname);
      if (swarmDetailMatch && method === 'GET') {
        if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
        const swarmId = decodeURIComponent(swarmDetailMatch[1]);
        let detail;
        try {
          detail = swarmService.detail(swarmId);
        } catch (error) {
          throw new HttpError(404, error instanceof Error ? error.message : String(error));
        }
        sendJson(res, 200, detail);
        return;
      }

      const swarmSendMatch = /^\/agent-mesh\/api\/swarms\/([^/]+)\/send$/.exec(pathname);
      if (swarmSendMatch && method === 'POST') {
        if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
        const swarmId = decodeURIComponent(swarmSendMatch[1]);
        const body = await readJsonBody(req);
        const kind = optionalString(body, 'kind');
        const priority = optionalString(body, 'priority');
        const result = await swarmService.send(swarmId, {
          body: requiredString(body, 'body'),
          ...(kind ? { kind: kind as SwarmPostKind } : {}),
          ...(stringList(body.mentions) ? { mentions: stringList(body.mentions) } : {}),
          ...(priority === 'normal' || priority === 'urgent' ? { priority } : {}),
          ...(typeof body.replyToSeq === 'number' ? { replyToSeq: body.replyToSeq } : {}),
          ...(optionalString(body, 'idempotencyKey')
            ? { idempotencyKey: optionalString(body, 'idempotencyKey') }
            : {}),
        });
        sendJson(res, 200, {
          seq: result.message.seq,
          plannedWakes: result.plannedWakes,
          skipped: result.skipped,
          warnings: result.warnings,
          breakers: result.breakers,
        });
        return;
      }

      const swarmRefillMatch = /^\/agent-mesh\/api\/swarms\/([^/]+)\/refill$/.exec(pathname);
      if (swarmRefillMatch && method === 'POST') {
        if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
        const swarmId = decodeURIComponent(swarmRefillMatch[1]);
        const body = await readJsonBody(req);
        const extra = typeof body.extra === 'number' && Number.isFinite(body.extra) ? body.extra : undefined;
        const snapshot = await swarmService.refill(swarmId, extra);
        sendJson(res, 200, { swarm: snapshot.swarm, budget: snapshot.budget });
        return;
      }

      const swarmShutdownMatch = /^\/agent-mesh\/api\/swarms\/([^/]+)\/shutdown$/.exec(pathname);
      if (swarmShutdownMatch && method === 'POST') {
        if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
        const swarmId = decodeURIComponent(swarmShutdownMatch[1]);
        const result = await swarmService.shutdown(swarmId);
        sendJson(res, 200, result);
        return;
      }

      sendJson(res, 404, { error: `Unknown Agent Mesh endpoint: ${method} ${pathname}` });
    } catch (error) {
      if (error instanceof HttpError) {
        sendJson(res, error.status, { error: error.message });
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
      handler: (_req, res) => serveUiAsset(res, 'index.html', 'text/html; charset=utf-8'),
    }),
    ctx.webServer.register({
      kind: 'exact',
      path: '/agent-mesh/app.js',
      handler: (_req, res) => serveUiAsset(res, 'app.js', 'text/javascript; charset=utf-8'),
    }),
    ctx.webServer.register({
      kind: 'exact',
      path: '/agent-mesh/styles.css',
      handler: (_req, res) => serveUiAsset(res, 'styles.css', 'text/css; charset=utf-8'),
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
    },
  ];

  return disposers;
}
