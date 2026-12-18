import http from 'node:http';

import type { CordisLikeContext } from './dsh-bridge.js';
import { readHostEndpoint } from './mesh-client.js';
import type { AgentMeshPluginConfig } from './service.js';
import { sendJson } from './web-http.js';
import { createApiHandler, type ApiMethod } from './web-router.js';
import { errorMessage } from '@agent-mesh/wire';

/** Request headers worth forwarding; identity (cookie, authorization) never leaves DSH. */
const FORWARDED_REQUEST_HEADERS = ['content-type', 'accept', 'last-event-id', 'if-none-match', 'cache-control'];
/** Response headers dropped: the host's own session cookie and hop-by-hop framing. */
const DROPPED_RESPONSE_HEADERS = new Set(['set-cookie', 'connection', 'keep-alive', 'transfer-encoding']);

/**
 * Pipes one request to the standalone host with its token. Streams both ways, so SSE
 * (`/api/events`) and the streamed `/api/ask` work unchanged; a browser that leaves aborts upstream.
 */
function forward(lockFile: string, req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  let endpoint;
  try {
    endpoint = readHostEndpoint(lockFile);
  } catch (error) {
    sendJson(res, 502, { error: errorMessage(error) });
    return Promise.resolve();
  }
  const target = new URL(req.url ?? '/', endpoint.apiUrl);
  const headers: http.OutgoingHttpHeaders = { authorization: `Bearer ${endpoint.apiToken}` };
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = req.headers[name];
    if (value !== undefined) headers[name] = value;
  }
  return new Promise<void>((resolve) => {
    const upstream = http.request(target, { method: req.method, headers }, (reply) => {
      const out: http.OutgoingHttpHeaders = {};
      for (const [name, value] of Object.entries(reply.headers)) {
        if (value !== undefined && !DROPPED_RESPONSE_HEADERS.has(name)) out[name] = value;
      }
      res.writeHead(reply.statusCode ?? 502, out);
      res.flushHeaders();
      reply.pipe(res);
      reply.on('end', resolve);
      reply.on('error', (error) => {
        res.destroy(error);
        resolve();
      });
    });
    res.on('close', () => {
      if (!res.writableFinished) upstream.destroy();
      resolve();
    });
    upstream.on('error', (error) => {
      if (!res.headersSent) {
        sendJson(res, 502, { error: `Agent Mesh host at ${endpoint.apiUrl} is unreachable: ${error.message}` });
      } else {
        res.destroy(error);
      }
      resolve();
    });
    req.pipe(upstream);
  });
}

/**
 * Client mode panel: DSH keeps serving `/agent-mesh/` under its own origin and admission, and every
 * asset and API call is answered by the standalone host that owns the state.
 */
export function registerMeshProxy(
  ctx: CordisLikeContext,
  config: AgentMeshPluginConfig,
  lockFile: string,
): Array<() => void> {
  const web = ctx.webServer;
  if (!web) return [];
  const trustedHosts = new Set<string>([
    'localhost',
    '127.0.0.1',
    '::1',
    ...(config.trustedHosts ?? []).map((host) => String(host).trim().toLowerCase()).filter(Boolean),
  ]);
  const methods: ApiMethod[] = ['GET', 'POST', 'PATCH', 'DELETE'];
  const asset = (path: string) =>
    web.register({ kind: 'exact', path, handler: (req, res) => forward(lockFile, req, res) });
  return [
    asset('/agent-mesh'),
    asset('/agent-mesh/'),
    asset('/agent-mesh/app.js'),
    asset('/agent-mesh/styles.css'),
    asset('/agent-mesh/standalone.js'),
    asset('/agent-mesh/diag'),
    web.register({
      kind: 'prefix',
      path: '/agent-mesh/api',
      auth: 'required',
      handler: createApiHandler({
        routes: methods.map((method) => ({
          method,
          path: /^\/agent-mesh\/api\/.*$/,
          handler: ({ req, res }) => forward(lockFile, req, res),
        })),
        trustedHosts,
        followHost: config.trustedHosts === undefined,
        onUntypedError: (message) => ctx.logger?.warn?.('[agent-mesh] proxy error:', message),
      }),
    }),
  ];
}
