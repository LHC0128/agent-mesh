import assert from 'node:assert/strict';
import test from 'node:test';
import { discoverAllAdapters, findAdapter } from '../dist/index.js';

test('discoverAllAdapters returns primary trio with non-crippling flags', () => {
  const adapters = discoverAllAdapters();
  const ids = adapters.map((a) => a.id);
  assert.ok(ids.includes('dsh'));
  assert.ok(ids.includes('qoder'));
  assert.ok(ids.includes('antigravity'));

  const qoder = findAdapter('qoder');
  if (qoder?.spec) {
    assert.ok(!qoder.spec.args.includes('--tools'));
  }

  const dsh = findAdapter('dsh');
  if (process.platform === 'win32' && dsh?.spec) {
    assert.match(dsh.spec.command, /DeepSeek Harness\.exe$/i);
    assert.equal(dsh.spec.env?.ELECTRON_RUN_AS_NODE, '1');
  }

  const agy = findAdapter('antigravity');
  if (agy?.spec) {
    assert.ok(!agy.spec.args.includes('--include-default-customizations=false'));
    assert.equal(agy.spec.env?.AGY_CLI_DISABLE_AUTO_UPDATE, 'true');
  }
});
