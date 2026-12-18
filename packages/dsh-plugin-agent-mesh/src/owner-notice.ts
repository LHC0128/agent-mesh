import type { ServerResponse } from 'node:http';

import type { CordisLikeContext } from './dsh-bridge.js';
import type { OwnerLockRecord } from './owner-lock.js';
import { sendJson } from './web-http.js';
import { createApiHandler } from './web-router.js';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/**
 * Registered instead of the panel when another process owns the Agent Mesh state: the DSH route
 * explains where Agent Mesh runs, and the API answers 503 rather than serving stale state.
 */
export function registerOwnerElsewhereNotice(ctx: CordisLikeContext, holder: OwnerLockRecord): Array<() => void> {
  const register = (web: CordisLikeContext): Array<() => void> => {
    if (!web.webServer) return [];
    const panel = holder.apiUrl ? `${holder.apiUrl.replace(/\/+$/, '')}/agent-mesh/` : null;
    const page =
      '<!doctype html><meta charset="utf-8"><title>Agent Mesh</title>' +
      '<body style="font-family:system-ui;max-width:40rem;margin:4rem auto;line-height:1.6">' +
      `<h1>Agent Mesh runs in another process</h1><p>Owner: ${escapeHtml(holder.kind)} (pid ${holder.pid}), since ${escapeHtml(holder.startedAt)}.</p>` +
      (panel
        ? `<p>Open its panel: <a href="${escapeHtml(panel)}">${escapeHtml(panel)}</a> (sign in with the link the host printed when it started).</p>`
        : '<p>Stop that instance and reload this plugin to use Agent Mesh inside DSH.</p>') +
      '</body>';
    const sendPage = (res: ServerResponse): void => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(page);
    };
    return [
      web.webServer.register({ kind: 'exact', path: '/agent-mesh', handler: (_req, res) => sendPage(res) }),
      web.webServer.register({ kind: 'exact', path: '/agent-mesh/', handler: (_req, res) => sendPage(res) }),
      web.webServer.register({
        kind: 'prefix',
        path: '/agent-mesh/api',
        auth: 'required',
        handler: createApiHandler({
          routes: (['GET', 'POST', 'PATCH', 'DELETE'] as const).map((method) => ({
            method,
            path: /^\/agent-mesh\/api\/.*$/,
            handler: ({ res }) =>
              sendJson(res, 503, {
                error: `Agent Mesh is owned by ${holder.kind} pid ${holder.pid}.`,
                ownerApiUrl: holder.apiUrl ?? null,
              }),
          })),
          trustedHosts: new Set(['localhost', '127.0.0.1', '::1']),
          followHost: true,
        }),
      }),
    ];
  };
  if (typeof ctx.inject === 'function') {
    return [
      ctx.inject(['webServer'], (webCtx) => {
        const disposers = register(webCtx);
        webCtx.on('dispose', () => {
          for (const dispose of disposers.splice(0)) dispose();
        });
      }),
    ];
  }
  return register(ctx);
}
