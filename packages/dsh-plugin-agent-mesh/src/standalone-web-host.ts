import { randomBytes, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import type { DshWebPeer, DshWebRoute } from './dsh-bridge.js';

export const STANDALONE_AUTH_COOKIE = 'agent_mesh_host';
export const STANDALONE_LOGIN_PATH = '/agent-mesh/login';
/** The login cookie outlives browser restarts; with a persisted host token, bookmarks keep working. */
const COOKIE_MAX_AGE_S = 180 * 24 * 3600;
const PANEL_PAGES = new Set(['/agent-mesh', '/agent-mesh/']);

const SIGN_IN_PAGE = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>Agent Mesh</title>
<style>body{font:15px/1.6 system-ui,sans-serif;max-width:640px;margin:12vh auto;padding:0 24px;color:#222}
code{background:#f2f2f2;padding:1px 6px;border-radius:4px}</style></head>
<body><h2>Agent Mesh 需要登录</h2>
<p>这个浏览器还没有登录本机的 Agent Mesh 常驻进程。用下面任一方式打开一次面板即可，之后书签可以直接用：</p>
<ul><li>点击 <b>Agent Mesh 启动</b> 快捷方式，在弹框里选择打开面板；</li>
<li>或运行 <code>agent-mesh-host open</code>，在浏览器打开它输出的登录链接。</li></ul>
<p lang="en">This browser is not signed in to the local Agent Mesh host. Open the panel once through the
launcher or the link <code>agent-mesh-host open</code> prints; bookmarks work afterwards.</p></body></html>`;

function sameSecret(given: string | undefined, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function cookieValue(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return undefined;
}

function bearer(header: string | undefined): string | undefined {
  const match = /^Bearer\s+(.+)$/i.exec(header?.trim() ?? '');
  return match?.[1]?.trim();
}

/**
 * The slice of DSH's web server the panel registers on, served by the standalone host on loopback.
 * DSH admits `auth: 'required'` routes with its own session; here admission is the host's access
 * token, presented once through the printed login link (then an HttpOnly SameSite=Strict cookie)
 * or as a Bearer header by a local client. Admitted requests are the owner.
 */
export class StandaloneWebHost {
  readonly accessToken: string;
  private readonly routes = new Set<DshWebRoute>();
  private readonly owner = new AbortController();
  private readonly server: http.Server;
  private baseUrlValue = '';

  /** `accessToken` lets the host keep one token across restarts (see mesh-host); default: fresh. */
  constructor(
    private readonly onError: (error: unknown) => void,
    accessToken: string = randomBytes(24).toString('hex'),
  ) {
    this.accessToken = accessToken;
    this.server = http.createServer((req, res) => {
      void this.handle(req, res).catch((error: unknown) => {
        this.onError(error);
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
        if (!res.writableEnded) res.end(JSON.stringify({ error: 'Internal error' }));
      });
    });
  }

  get baseUrl(): string {
    return this.baseUrlValue;
  }

  get loginUrl(): string {
    return `${this.baseUrlValue}${STANDALONE_LOGIN_PATH}?token=${this.accessToken}`;
  }

  register(route: DshWebRoute): () => void {
    this.routes.add(route);
    return () => {
      this.routes.delete(route);
    };
  }

  async listen(port: number): Promise<string> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(port, '127.0.0.1', () => {
        this.server.removeListener('error', reject);
        resolve();
      });
    });
    const address = this.server.address() as AddressInfo;
    this.baseUrlValue = `http://127.0.0.1:${address.port}`;
    return this.baseUrlValue;
  }

  /** Ends admitted streams (their owner signal aborts) and stops listening. */
  async close(): Promise<void> {
    this.owner.abort();
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private match(pathname: string): DshWebRoute | undefined {
    let best: DshWebRoute | undefined;
    for (const route of this.routes) {
      const hit =
        route.kind === 'exact'
          ? pathname === route.path
          : pathname === route.path || pathname.startsWith(`${route.path}/`);
      // Longest path wins; on a tie the later registration (the host's own override) wins.
      if (hit && (!best || route.path.length >= best.path.length)) best = route;
    }
    return best;
  }

  private admitted(req: http.IncomingMessage): boolean {
    return (
      sameSecret(cookieValue(req.headers.cookie, STANDALONE_AUTH_COOKIE), this.accessToken) ||
      sameSecret(bearer(req.headers.authorization), this.accessToken)
    );
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === STANDALONE_LOGIN_PATH) {
      if (!sameSecret(url.searchParams.get('token') ?? undefined, this.accessToken)) {
        res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Invalid or expired login link. Use the link the Agent Mesh host printed when it started.');
        return;
      }
      res.writeHead(302, {
        'set-cookie': `${STANDALONE_AUTH_COOKIE}=${this.accessToken}; Path=/; Max-Age=${COOKIE_MAX_AGE_S}; HttpOnly; SameSite=Strict`,
        location: '/agent-mesh/',
        'cache-control': 'no-store',
      });
      res.end();
      return;
    }
    if (PANEL_PAGES.has(url.pathname) && req.method === 'GET' && !this.admitted(req)) {
      // The panel shell is public under DSH (its API is not); here it would only render 401s.
      res.writeHead(401, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(SIGN_IN_PAGE);
      return;
    }
    const route = this.match(url.pathname);
    if (!route) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    let peer: DshWebPeer | undefined;
    if (route.auth === 'required') {
      if (!this.admitted(req)) {
        res.writeHead(401, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Sign in through the login link the Agent Mesh host printed.' }));
        return;
      }
      peer = { principal: { kind: 'owner' }, signal: this.owner.signal };
    }
    await route.handler(req, res, peer);
  }
}
