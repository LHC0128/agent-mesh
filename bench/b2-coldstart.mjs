// B2: real cold-start cost of every installed CLI, measured strictly read-only
// (initialize -> session/new -> session/close). Never calls session/prompt,
// session/set_model or session/set_config_option, so no model quota is spent
// and no persisted user preference is touched.
import * as fs from 'node:fs/promises';
import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { AcpConnection } from '../packages/acp-core/dist/client.js';
import { discoverAllAdapters } from '../packages/adapters/dist/discover.js';
import { report, round, stats, tempDir } from './lib.mjs';

const COLD_RUNS = 3;
const WARM_SESSIONS = 3;
const TIMEOUT_MS = 90_000;

function startBenchMcpServer() {
  const server = http.createServer(async (req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      res.writeHead(400).end();
      return;
    }
    const reply = (result) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
    };
    if (message.id === undefined) {
      res.writeHead(202).end();
      return;
    }
    switch (message.method) {
      case 'initialize':
        return reply({
          protocolVersion: '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'agent-mesh-bench', version: '0.0.1' },
        });
      case 'tools/list':
        return reply({
          tools: [
            {
              name: 'bench_echo',
              description: 'Bench echo tool',
              inputSchema: { type: 'object', properties: {} },
            },
          ],
        });
      case 'tools/call':
        return reply({ content: [{ type: 'text', text: 'ok' }] });
      case 'ping':
        return reply({});
      default:
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: message.id,
            error: { code: -32601, message: 'Method not found' },
          }),
        );
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function coldRun(spec, cwd, mcpServers = []) {
  const t0 = performance.now();
  const conn = AcpConnection.connect(spec, {
    cwd,
    permissionPolicy: 'deny_all',
    requestTimeoutMs: TIMEOUT_MS,
  });
  const tSpawn = performance.now();
  const init = await conn.initialize();
  const tInit = performance.now();
  const session = await conn.newSession(cwd, mcpServers);
  const tSession = performance.now();
  await conn.closeSessionBestEffort(session.sessionId);
  const tClose = performance.now();
  await conn.close();
  const tEnd = performance.now();
  return {
    spawnMs: tSpawn - t0,
    initializeMs: tInit - tSpawn,
    newSessionMs: tSession - tInit,
    closeRpcMs: tClose - tSession,
    terminateMs: tEnd - tClose,
    totalMs: tEnd - t0,
    agent: init.agentInfo?.name ?? null,
    agentVersion: init.agentInfo?.version ?? null,
    canCloseSession: Boolean(init.agentCapabilities?.sessionCapabilities?.close),
  };
}

async function warmRun(spec, cwd) {
  const conn = AcpConnection.connect(spec, {
    cwd,
    permissionPolicy: 'deny_all',
    requestTimeoutMs: TIMEOUT_MS,
  });
  try {
    await conn.initialize();
    const samples = [];
    const ids = [];
    for (let i = 0; i < WARM_SESSIONS; i += 1) {
      const started = performance.now();
      const session = await conn.newSession(cwd, []);
      samples.push(performance.now() - started);
      ids.push(session.sessionId);
    }
    for (const id of ids) await conn.closeSessionBestEffort(id);
    return samples;
  } finally {
    await conn.close().catch(() => {});
  }
}

async function safe(label, fn) {
  try {
    return { ok: true, value: await fn() };
  } catch (error) {
    return { ok: false, label, error: error instanceof Error ? error.message : String(error) };
  }
}

const cwd = await tempDir('agent-mesh-bench-cwd-');
const mcpServer = await startBenchMcpServer();
const mcpPort = mcpServer.address().port;
const mcpEntry = {
  type: 'http',
  name: 'agent-mesh-bench',
  url: `http://127.0.0.1:${mcpPort}/`,
  headers: [{ name: 'Authorization', value: 'Bearer bench' }],
};

const adapters = discoverAllAdapters().filter((entry) => entry.found && entry.spec);
const results = [];

for (const adapter of adapters) {
  const spec = adapter.spec;
  const entry = { id: adapter.id, command: spec.command, args: spec.args };

  const cold = [];
  let sample = null;
  for (let i = 0; i < COLD_RUNS; i += 1) {
    const run = await safe('cold', () => coldRun(spec, cwd));
    if (!run.ok) {
      entry.coldError = run.error;
      break;
    }
    cold.push(run.value);
    sample = run.value;
  }
  if (cold.length > 0) {
    entry.coldTotalMs = stats(cold.map((r) => r.totalMs));
    entry.coldBreakdownMs = {
      spawn: stats(cold.map((r) => r.spawnMs)),
      initialize: stats(cold.map((r) => r.initializeMs)),
      newSession: stats(cold.map((r) => r.newSessionMs)),
      closeRpc: stats(cold.map((r) => r.closeRpcMs)),
      terminate: stats(cold.map((r) => r.terminateMs)),
    };
    entry.agent = sample.agent;
    entry.agentVersion = sample.agentVersion;
    entry.canCloseSession = sample.canCloseSession;
  }

  const warm = await safe('warm', () => warmRun(spec, cwd));
  if (warm.ok) {
    entry.warmNewSessionMs = stats(warm.value);
  } else {
    entry.warmError = warm.error;
  }

  const withMcp = await safe('withMcp', () => coldRun(spec, cwd, [mcpEntry]));
  if (withMcp.ok) {
    entry.withMcpNewSessionMs = round(withMcp.value.newSessionMs);
    entry.withMcpTotalMs = round(withMcp.value.totalMs);
  } else {
    entry.withMcpError = withMcp.error;
  }

  const parallel = await safe('parallel', async () => {
    const started = performance.now();
    await Promise.all([
      coldRun(spec, cwd),
      coldRun(spec, cwd),
      coldRun(spec, cwd),
    ]);
    return performance.now() - started;
  });
  if (parallel.ok) {
    entry.parallel3TotalMs = round(parallel.value);
  } else {
    entry.parallelError = parallel.error;
  }

  results.push(entry);
}

mcpServer.close();
await fs.rm(cwd, { recursive: true, force: true }).catch(() => {});

report('b2-coldstart', { coldRuns: COLD_RUNS, warmSessions: WARM_SESSIONS, adapters: results });
