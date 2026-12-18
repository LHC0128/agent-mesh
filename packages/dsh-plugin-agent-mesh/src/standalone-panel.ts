import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { DshWebRoute } from './dsh-bridge.js';
import { sendJson, sendStatic } from './web-http.js';
import { errorMessage } from '@agent-mesh/wire';

interface CachedAsset {
  mtimeMs: number;
  size: number;
  etag: string;
  body: Buffer;
}

/**
 * The visual panel of agent-mesh-host: `ui/standalone.html` + `ui/standalone.js` (the same panel
 * DSH loads, with its own React and a minimal host). Registered after the shared panel routes, so
 * at `/agent-mesh/` it replaces the diagnostics page, which moves to `/agent-mesh/diag`.
 */
export function registerStandalonePanel(web: { register(route: DshWebRoute): () => void }): Array<() => void> {
  const cache = new Map<string, CachedAsset>();
  const serve = async (req: IncomingMessage, res: ServerResponse, filename: string, contentType: string): Promise<void> => {
    try {
      const url = new URL(`../ui/${filename}`, import.meta.url);
      const st = await stat(url);
      let cached = cache.get(filename);
      if (!cached || cached.mtimeMs !== st.mtimeMs || cached.size !== st.size) {
        cached = {
          mtimeMs: st.mtimeMs,
          size: st.size,
          etag: `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`,
          body: await readFile(url),
        };
        cache.set(filename, cached);
      }
      sendStatic(req, res, contentType, cached.body, cached.etag);
    } catch (error) {
      sendJson(res, 500, { error: `Failed to load UI asset ${filename}: ${errorMessage(error)}` });
    }
  };
  const page = (path: string, filename: string, contentType: string) =>
    web.register({ kind: 'exact', path, handler: (req, res) => serve(req, res, filename, contentType) });
  return [
    page('/agent-mesh/', 'standalone.html', 'text/html; charset=utf-8'),
    page('/agent-mesh/standalone.js', 'standalone.js', 'text/javascript; charset=utf-8'),
    page('/agent-mesh/diag', 'index.html', 'text/html; charset=utf-8'),
  ];
}
