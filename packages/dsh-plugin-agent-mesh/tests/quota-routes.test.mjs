import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { apply } from '../dist/index.js';

function createFakeWebHost() {
  const exact = new Map();
  const prefixes = new Map();
  const disposers = [];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const exactRoute = exact.get(url.pathname);
    if (exactRoute) {
      await exactRoute.handler(req, res);
      return;
    }
    for (const [prefix, route] of prefixes) {
      if (url.pathname.startsWith(prefix)) {
        await route.handler(req, res);
        return;
      }
    }
    res.writeHead(404).end('not found');
  });

  const webServer = {
    register(route) {
      const table = route.kind === 'exact' ? exact : prefixes;
      table.set(route.path, route);
      return () => table.delete(route.path);
    },
  };

  const ctx = {
    webServer,
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
    inject(deps, cb) {
      if (deps.includes('webServer')) {
        cb({ webServer, on: ctx.on });
      }
      return () => {};
    },
  };

  return { server, ctx, disposers };
}

test('quota routes are strictly manual, persist sanitized quotas.json, deduplicate concurrent refreshes, and stream SSE', async () => {
  const cfgDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-quota-routes-'));
  const configFile = path.join(cfgDir, 'config.json');
  const { server, ctx, disposers } = createFakeWebHost();

  let fetchCalls = [];
  let pendingResolver;
  const service = apply(ctx, {
    configFile,
    quotaFetcher: async (adapterId, opts) => {
      fetchCalls.push({ adapterId, opts });
      if (adapterId === 'codex') {
        await new Promise((resolve) => {
          pendingResolver = resolve;
        });
      }
      return {
        adapterId,
        support: adapterId === 'qoder' ? 'account-only' : 'full',
        status: adapterId === 'codex' ? 'limited' : adapterId === 'qoder' ? 'account_only' : 'ok',
        plan: adapterId === 'antigravity' ? 'Google AI Pro' : adapterId === 'codex' ? 'ChatGPT Plus' : 'Qoder Teams',
        source: `${adapterId}-cli`,
        groups:
          adapterId === 'qoder'
            ? []
            : [
                {
                  id: 'g1',
                  name: adapterId === 'codex' ? 'Codex' : 'Gemini Models',
                  buckets: [
                    {
                      id: 'b1',
                      label: '5 小时窗口',
                      window: '5h',
                      remainingPercent: adapterId === 'codex' ? 0 : 75,
                      usedPercent: adapterId === 'codex' ? 100 : 25,
                    },
                  ],
                },
              ],
        fetchedAt: '2026-12-14T03:00:00.000Z',
        extraSecretFieldThatMustBeDropped: 'should-not-persist',
      };
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const postJson = (url, body) =>
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  const abort = new AbortController();
  const frames = [];
  try {
    // 1. Reading state never auto-fetches quotas.
    const initialFull = await (await fetch(`${baseUrl}/agent-mesh/api/state`)).json();
    const initialLite = await (await fetch(`${baseUrl}/agent-mesh/api/state?lite=1`)).json();
    assert.deepEqual(initialLite.adapters, initialFull.adapters);
    assert.equal(fetchCalls.length, 0, 'opening state must never trigger automatic quota queries');
    const agyBefore = initialFull.adapters.find((a) => a.id === 'antigravity');
    assert.equal(agyBefore.quotaSupport, 'full');
    assert.equal(agyBefore.quota, undefined);

    // 2. Connect SSE to observe quota_updated.
    const stream = await fetch(`${baseUrl}/agent-mesh/api/events?lite=1`, { signal: abort.signal });
    const reader = stream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const pump = (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split('\n\n');
          buffer = parts.pop() ?? '';
          for (const part of parts) {
            for (const line of part.split('\n')) {
              if (line.startsWith('data: ')) frames.push(JSON.parse(line.slice(6)));
            }
          }
        }
      } catch {
        // Closed via abort.
      }
    })();

    // 3. Single adapter refresh updates cache, state, SSE, and quotas.json.
    const refreshAgy = await postJson(`${baseUrl}/agent-mesh/api/adapters/antigravity/quota/refresh`, {});
    assert.equal(refreshAgy.status, 200);
    const agyPayload = await refreshAgy.json();
    assert.equal(agyPayload.quota.status, 'ok');
    assert.equal(agyPayload.quota.plan, 'Google AI Pro');
    assert.equal(
      agyPayload.adapters.find((a) => a.id === 'antigravity').quota.groups[0].buckets[0].remainingPercent,
      75,
    );

    const quotaFrame = await (async () => {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const hit = frames.find((f) => f.type === 'quota_updated' && f.adapterId === 'antigravity');
        if (hit) return hit;
        await new Promise((r) => setTimeout(r, 20));
      }
      return null;
    })();
    assert.ok(quotaFrame, 'SSE must emit quota_updated after manual refresh');
    assert.equal(quotaFrame.quota.plan, 'Google AI Pro');

    // 4. Concurrent refresh calls for the same adapter deduplicate into one fetch.
    const p1 = postJson(`${baseUrl}/agent-mesh/api/adapters/codex/quota/refresh`, {});
    const p2 = postJson(`${baseUrl}/agent-mesh/api/adapters/codex/quota/refresh`, {});
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(
      fetchCalls.filter((c) => c.adapterId === 'codex').length,
      1,
      'concurrent refreshes for codex must deduplicate',
    );
    pendingResolver();
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);

    // 5. Batch refresh validates adapterIds and skips disabled/unsupported adapters when omitted.
    const badBatch = await postJson(`${baseUrl}/agent-mesh/api/adapters/quota/refresh`, {
      adapterIds: [''],
    });
    assert.equal(badBatch.status, 400);

    fetchCalls = [];
    await postJson(`${baseUrl}/agent-mesh/api/config`, {
      adapters: { qoder: { enabled: false } },
    });
    const disabledQoder = await postJson(`${baseUrl}/agent-mesh/api/adapters/qoder/quota/refresh`, {});
    assert.equal(disabledQoder.status, 200);
    const disabledPayload = await disabledQoder.json();
    assert.equal(disabledPayload.quota.status, 'unavailable');
    assert.equal(fetchCalls.length, 0, 'disabled adapter must not invoke quotaFetcher');

    const batchRes = await postJson(`${baseUrl}/agent-mesh/api/adapters/quota/refresh`, {
      adapterIds: ['antigravity', 'dsh'],
    });
    assert.equal(batchRes.status, 200);
    const batchJson = await batchRes.json();
    assert.ok(batchJson.quotas.antigravity);
    assert.ok(batchJson.quotas.dsh);

    // 6. Verify disk persistence & normalization on reload + quarantine of corrupt quotas.json.
    const quotasFile = path.join(cfgDir, 'quotas.json');
    const savedRaw = JSON.parse(await fs.readFile(quotasFile, 'utf8'));
    assert.equal(savedRaw.antigravity.plan, 'Google AI Pro');
    assert.equal('extraSecretFieldThatMustBeDropped' in savedRaw.antigravity, false);

    // Reload in a fresh service instance with corrupt field injected on disk -> normalized cleanly.
    savedRaw.antigravity.email = 'should-be-stripped@example.com';
    await fs.writeFile(quotasFile, JSON.stringify(savedRaw), 'utf8');
    const host2 = createFakeWebHost();
    const service2 = apply(host2.ctx, { configFile });
    try {
      const reloadedAgy = service2.listAdapterDetails().find((a) => a.id === 'antigravity');
      assert.equal(reloadedAgy.quota.plan, 'Google AI Pro');
      assert.equal('email' in reloadedAgy.quota, false);
    } finally {
      for (const d of host2.disposers) await d();
      await service2.dispose().catch(() => {});
    }

    abort.abort();
    await pump;
  } finally {
    abort.abort();
    for (const dispose of disposers) await dispose();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(cfgDir, { recursive: true, force: true }).catch(() => {});
  }
});
