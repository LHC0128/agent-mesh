// B1: cost of adapter discovery, which runs on every system-prompt render,
// every /api/state, every SSE connect and every spawnSession.
import { createRequire } from 'node:module';
import path from 'node:path';
import { report, stats, timed } from './lib.mjs';

const require = createRequire(import.meta.url);
const nodeFs = require('node:fs');
let statSyncCalls = 0;
const realStatSync = nodeFs.statSync;
nodeFs.statSync = function patchedStatSync(...args) {
  statSyncCalls += 1;
  return realStatSync.apply(this, args);
};

// Imported after the patch so the ESM namespace of node:fs picks the wrapper up.
const { discoverAllAdapters, findAdapter } = await import('../packages/adapters/dist/discover.js');

const pathDirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean).length;
const all = discoverAllAdapters();

const beforeDiscovery = statSyncCalls;
const discovery = [];
for (let i = 0; i < 30; i += 1) {
  discovery.push((await timed(() => discoverAllAdapters())).ms);
}
const statPerDiscovery = (statSyncCalls - beforeDiscovery) / 30;

const find = [];
for (let i = 0; i < 30; i += 1) {
  find.push((await timed(() => findAdapter('qoder'))).ms);
}

// Mirrors AgentMeshService.listAdapterDetails(): one full discovery plus one
// findAdapter() (a second full discovery) per entry.
const beforeDetail = statSyncCalls;
const detail = [];
for (let i = 0; i < 10; i += 1) {
  detail.push(
    (
      await timed(() => {
        const entries = discoverAllAdapters();
        for (const entry of entries) findAdapter(entry.id);
        return entries;
      })
    ).ms,
  );
}
const statPerDetail = (statSyncCalls - beforeDetail) / 10;

report('b1-discover', {
  pathDirs,
  adapters: all.map((entry) => ({ id: entry.id, found: entry.found })),
  discoverAllAdaptersMs: stats(discovery),
  findAdapterMs: stats(find),
  listAdapterDetailsPatternMs: stats(detail),
  statSyncPerDiscovery: statSyncCalls > 0 ? statPerDiscovery : null,
  statSyncPerListAdapterDetails: statSyncCalls > 0 ? statPerDetail : null,
});
