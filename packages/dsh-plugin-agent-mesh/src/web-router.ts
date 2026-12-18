/**
 * The single entry of `/agent-mesh/api`: Host allow-list, cross-site request defense, then a
 * declarative route table (method + exact path or pattern). Unknown paths are 404, a known path
 * with another method is 405 with `Allow`, and every thrown error goes through web-errors.ts.
 *
 * The plugin cannot rely on how DSH authenticates the page (possibly a cookie), so it defends
 * itself: any page can send a CORS "simple request" (`text/plain` POST, no preflight) to a local
 * port, and one such request to `/ask` or `/sessions` could start a paid model turn or, under
 * auto_allow, have an Agent run commands. A state-changing request therefore must carry JSON (which
 * a cross-site page can only send after a preflight this server never approves) and, when the
 * browser names its Origin, come from this very host.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DshWebPeer } from './dsh-bridge.js';
import { apiErrorResponse } from './web-errors.js';
import { extractHostName, HttpError, sendJson } from './web-http.js';

export type ApiMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export interface ApiRequest {
  peerSignal?: AbortSignal;
  ownerSignal?: AbortSignal;
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  /** Decoded capture groups of a pattern route, in order; '' for a group that did not take part. */
  params: RouteParams;
}

/** No route pattern has more than three groups; matching one that does is a programming error. */
export type RouteParams = readonly [string, string, string];

export interface ApiRoute {
  method: ApiMethod;
  /** An exact pathname, or a pattern anchored with ^...$ whose groups become `params`. */
  path: string | RegExp;
  handler: (request: ApiRequest) => Promise<void> | void;
}

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function headerValue(req: IncomingMessage, name: string): string | undefined {
  const raw = req.headers[name];
  return Array.isArray(raw) ? raw[0] : raw;
}

/** Compares host:port the way the browser serialized the Origin (default ports are dropped). */
function originMatchesHost(origin: string, host: string | undefined): boolean {
  if (!host) return false;
  let originUrl: URL;
  let hostUrl: URL;
  try {
    originUrl = new URL(origin);
    if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return false;
    hostUrl = new URL(`${originUrl.protocol}//${host.trim()}`);
  } catch {
    // `Origin: null` (sandboxed frame, file://) and garbage are never this host.
    return false;
  }
  return originUrl.host === hostUrl.host;
}

/**
 * Throws the 403/415 for a request a foreign page could have forged. Requests without Origin
 * (tests, CLI, other non-browser clients) pass the origin check; they still need JSON to change state.
 */
function assertNotCrossSite(req: IncomingMessage, method: string): void {
  if (headerValue(req, 'sec-fetch-site')?.trim().toLowerCase() === 'cross-site') {
    throw new HttpError(403, 'Cross-site request rejected.');
  }
  const origin = headerValue(req, 'origin');
  if (origin !== undefined && !originMatchesHost(origin, headerValue(req, 'host'))) {
    throw new HttpError(403, 'Cross-origin request rejected: Origin does not match Host.');
  }
  if (!STATE_CHANGING_METHODS.has(method)) return;
  const mime = ((headerValue(req, 'content-type') ?? '').split(';')[0] ?? '').trim().toLowerCase();
  if (mime !== 'application/json') {
    throw new HttpError(415, "State-changing requests must send 'content-type: application/json'.");
  }
}

function decodeParams(match: RegExpExecArray): RouteParams {
  if (match.length > 4) throw new Error('An API route pattern has more than three capture groups.');
  const [first = '', second = '', third = ''] = match.slice(1).map((segment) => {
    if (segment === undefined) return '';
    try {
      return decodeURIComponent(segment);
    } catch {
      // decodeURIComponent throws URIError on a malformed `%` escape: a client error, not a 500.
      throw new HttpError(400, 'Malformed path segment in the request path.');
    }
  });
  return [first, second, third];
}

type RouteMatch =
  | { kind: 'route'; route: ApiRoute; params: RouteParams }
  | { kind: 'method_not_allowed'; allow: ApiMethod[] }
  | { kind: 'not_found' };

/** First declared route whose path and method match wins, so order specific paths first. */
function matchRoute(routes: readonly ApiRoute[], method: string, pathname: string): RouteMatch {
  const allow = new Set<ApiMethod>();
  for (const route of routes) {
    const match = typeof route.path === 'string' ? null : route.path.exec(pathname);
    if (typeof route.path === 'string' ? route.path !== pathname : !match) continue;
    if (route.method !== method) {
      allow.add(route.method);
      continue;
    }
    return { kind: 'route', route, params: match ? decodeParams(match) : ['', '', ''] };
  }
  return allow.size > 0 ? { kind: 'method_not_allowed', allow: [...allow] } : { kind: 'not_found' };
}

/**
 * The only handler that may be registered for an `/agent-mesh/api` path (enforced by the
 * `api/guarded-api-entry` guardrail): the Host and cross-site checks run before any route.
 */
export function createApiHandler(options: {
  routes: readonly ApiRoute[];
  trustedHosts: ReadonlySet<string>;
  followHost?: boolean;
  onUntypedError?: (message: string) => void;
}): (req: IncomingMessage, res: ServerResponse, peer?: DshWebPeer) => Promise<void> {
  return async (req, res, peer) => {
    try {
      // Only DSH can supply the third argument after required admission. Never infer
      // it from cookies, forwarded headers or browser-provided fetch metadata.
      const peerSignal = peer?.signal;
      if (peerSignal?.aborted) throw new HttpError(401, 'Session expired.');
      const host = extractHostName(req.headers.host);
      const admitted = options.followHost && peerSignal instanceof AbortSignal;
      if (!host || (!options.trustedHosts.has(host) && !admitted)) {
        throw new HttpError(403, 'Untrusted Host header.');
      }
      const method = (req.method ?? 'GET').toUpperCase();
      assertNotCrossSite(req, method);
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const found = matchRoute(options.routes, method, url.pathname);
      if (found.kind === 'not_found') {
        sendJson(res, 404, { error: `Unknown Agent Mesh endpoint: ${method} ${url.pathname}` });
        return;
      }
      if (found.kind === 'method_not_allowed') {
        sendJson(
          res,
          405,
          { error: `Method ${method} is not allowed for ${url.pathname}.` },
          { allow: found.allow.join(', ') },
        );
        return;
      }
      const ownerSignal = peer?.principal?.kind === 'owner' && peerSignal instanceof AbortSignal
        ? peerSignal : undefined;
      await found.route.handler({ req, res, url, params: found.params, peerSignal, ownerSignal });
    } catch (error) {
      const mapped = apiErrorResponse(error);
      if (mapped.untyped) options.onUntypedError?.(mapped.body.error);
      // A streaming route (`/ask`) commits its headers before the work runs, so an error can
      // surface after the status line is gone: it then travels as the body the client unwraps.
      if (res.headersSent) {
        if (!res.writableEnded) res.end(JSON.stringify({ error: mapped.body.error }));
        return;
      }
      sendJson(res, mapped.status, mapped.body);
    }
  };
}
