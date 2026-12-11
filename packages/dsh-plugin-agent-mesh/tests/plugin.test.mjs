import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, name } from '../dist/index.js';

test('Cordis plugin scaffold attaches agentMesh and disposes cleanly', async () => {
  assert.equal(name, 'agent-mesh');
  const disposers = [];
  const fakeCtx = {
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
  };

  const service = apply(fakeCtx);
  const list = service.listDiscoveredAdapters();
  assert.ok(list.length >= 3);

  const missing = await service.probeAdapter('non-existent-agent');
  assert.equal(missing.ok, false);
  assert.equal(missing.error?.code, 'NOT_FOUND');

  for (const fn of disposers) await fn();
  await assert.rejects(() => service.probeAdapter('dsh'), /disposed/i);
});
