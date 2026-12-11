// B6: the two questions that decide whether a warm process pool is viable.
//  1. Can one warm process host a session whose cwd differs from the process cwd?
//     (a pool pre-warmed on the project root would then hand out worktree sessions)
//  2. Can a warm process re-attach an existing session through session/load?
//     (the coordinator re-attach path would no longer need a cold start)
// Strictly read-only: initialize / session/new / session/load / session/close only.
import * as fs from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { AcpConnection } from '../packages/acp-core/dist/client.js';
import { discoverAllAdapters } from '../packages/adapters/dist/discover.js';
import { report, round, tempDir } from './lib.mjs';

const TIMEOUT_MS = 90_000;

function connect(spec, cwd) {
  return AcpConnection.connect(spec, {
    cwd,
    permissionPolicy: 'deny_all',
    requestTimeoutMs: TIMEOUT_MS,
  });
}

async function crossCwd(spec) {
  const cwdA = await tempDir('agent-mesh-bench-cwdA-');
  const cwdB = await tempDir('agent-mesh-bench-cwdB-');
  await fs.writeFile(`${cwdA}/marker-a.txt`, 'a', 'utf8');
  await fs.writeFile(`${cwdB}/marker-b.txt`, 'b', 'utf8');
  const conn = connect(spec, cwdA);
  try {
    await conn.initialize();
    const first = await conn.newSession(cwdA, []);
    const started = performance.now();
    const second = await conn.newSession(cwdB, []);
    const secondMs = performance.now() - started;
    const third = await conn.newSession(cwdB, []);
    await conn.closeSessionBestEffort(first.sessionId);
    await conn.closeSessionBestEffort(second.sessionId);
    await conn.closeSessionBestEffort(third.sessionId);
    return {
      ok: true,
      secondSessionOtherCwdMs: round(secondMs),
      sessions: [first.sessionId, second.sessionId, third.sessionId].length,
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    await conn.close().catch(() => {});
    await fs.rm(cwdA, { recursive: true, force: true }).catch(() => {});
    await fs.rm(cwdB, { recursive: true, force: true }).catch(() => {});
  }
}

async function loadOnWarmProcess(spec) {
  const cwd = await tempDir('agent-mesh-bench-load-');
  const owner = connect(spec, cwd);
  let sessionId;
  try {
    const init = await owner.initialize();
    if (init.agentCapabilities?.loadSession !== true) {
      return { ok: false, skipped: 'adapter does not advertise loadSession' };
    }
    const created = await owner.newSession(cwd, []);
    sessionId = created.sessionId;
  } finally {
    await owner.close().catch(() => {});
  }

  const warm = connect(spec, cwd);
  try {
    await warm.initialize();
    const started = performance.now();
    const loaded = await warm.loadSession(sessionId, cwd, []);
    return {
      ok: true,
      loadSessionMs: round(performance.now() - started),
      sameSessionId: loaded.sessionId === sessionId,
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    await warm.close().catch(() => {});
    await fs.rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
}

const adapters = discoverAllAdapters().filter((entry) => entry.found && entry.spec);
const results = [];
for (const adapter of adapters) {
  const spec = adapter.spec;
  results.push({
    id: adapter.id,
    crossCwd: await crossCwd(spec).catch((error) => ({ ok: false, error: String(error) })),
    loadOnWarmProcess: await loadOnWarmProcess(spec).catch((error) => ({
      ok: false,
      error: String(error),
    })),
  });
}

report('b6-pool-viability', { adapters: results });
