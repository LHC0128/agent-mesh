import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const nodeFs = require('node:fs');
let statSyncCalls = 0;
const realStatSync = nodeFs.statSync;
nodeFs.statSync = function patchedStatSync(...args) {
  statSyncCalls += 1;
  return realStatSync.apply(this, args);
};

// Imported after the patch so the ESM namespace of node:fs picks the wrapper up.
const {
  configureDiscoverCache,
  discoverAllAdapters,
  findAdapter,
  getDiscoverCacheStats,
  invalidateAdapterCache,
} = await import('../dist/index.js');

test('discovery is scanned once and every later read is served from the cache', () => {
  invalidateAdapterCache();
  const before = getDiscoverCacheStats();
  assert.equal(before.cached, false);

  const statBefore = statSyncCalls;
  const first = discoverAllAdapters();
  const scanCalls = statSyncCalls - statBefore;
  assert.ok(scanCalls > 0, 'the first call must actually scan the machine');

  const statsAfterFirst = getDiscoverCacheStats();
  assert.equal(statsAfterFirst.cached, true);
  assert.equal(statsAfterFirst.misses, before.misses + 1);

  const statAfterFirst = statSyncCalls;
  const second = discoverAllAdapters();
  assert.equal(statSyncCalls, statAfterFirst, 'a cached read must not touch the filesystem');
  assert.deepEqual(second, first);
  assert.notEqual(second, first, 'callers get their own array');
  assert.equal(getDiscoverCacheStats().hits, statsAfterFirst.hits + 1);

  const qoder = findAdapter('qoder');
  assert.equal(statSyncCalls, statAfterFirst, 'findAdapter must reuse the same scan');
  assert.equal(qoder?.id, 'qoder');
  assert.equal(getDiscoverCacheStats().misses, statsAfterFirst.misses);

  const dsh = findAdapter('dsh');
  const antigravity = findAdapter('antigravity');
  assert.equal(dsh?.id, 'dsh');
  assert.equal(antigravity?.id, 'antigravity');
  assert.equal(statSyncCalls, statAfterFirst);
});

test('invalidateAdapterCache forces the next read to rescan', () => {
  discoverAllAdapters();
  const statsBefore = getDiscoverCacheStats();
  const statBefore = statSyncCalls;

  invalidateAdapterCache();
  assert.equal(getDiscoverCacheStats().cached, false);
  assert.equal(getDiscoverCacheStats().invalidations, statsBefore.invalidations + 1);

  discoverAllAdapters();
  assert.ok(statSyncCalls > statBefore, 'an invalidated cache must rescan');
  assert.equal(getDiscoverCacheStats().misses, statsBefore.misses + 1);
});

test('a TTL of zero rescans every time and a positive TTL keeps serving the cache', async () => {
  configureDiscoverCache({ ttlMs: 0 });
  try {
    const statBefore = statSyncCalls;
    discoverAllAdapters();
    discoverAllAdapters();
    assert.ok(statSyncCalls - statBefore > 0);
    const misses = getDiscoverCacheStats().misses;
    discoverAllAdapters();
    assert.equal(getDiscoverCacheStats().misses, misses + 1);
  } finally {
    configureDiscoverCache({ ttlMs: 60_000 });
  }

  const statAfter = statSyncCalls;
  discoverAllAdapters();
  const statCached = statSyncCalls;
  discoverAllAdapters();
  assert.equal(statSyncCalls, statCached);
  assert.ok(statCached >= statAfter);
  assert.throws(() => configureDiscoverCache({ ttlMs: -1 }), RangeError);
});

test('cached adapter entries are frozen so a caller cannot corrupt later reads', () => {
  invalidateAdapterCache();
  const entry = findAdapter('qoder');
  assert.ok(entry);
  assert.ok(Object.isFrozen(entry));
  if (entry.spec) {
    assert.ok(Object.isFrozen(entry.spec));
    assert.ok(Object.isFrozen(entry.spec.args));
  }
  assert.throws(() => {
    entry.searchedPaths.push('mutated');
  }, TypeError);
});
