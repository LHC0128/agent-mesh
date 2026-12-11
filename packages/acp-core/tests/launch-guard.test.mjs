import assert from 'node:assert/strict';
import test from 'node:test';
import { findLaunchSpecViolation, spawnAcpProcess } from '../dist/index.js';

const spec = {
  id: 'fake',
  title: 'Fake',
  tier: 'native-acp',
  command: process.execPath,
  args: [],
};

test('spawnAcpProcess refuses launch specs that would cripple the agent', () => {
  for (const args of [
    ['--tools', ''],
    ['--tools='],
    ['--strict-mcp-config'],
    ['--include-default-customizations=false'],
    ['--include-default-customizations', 'false'],
  ]) {
    assert.throws(
      () => spawnAcpProcess({ ...spec, args }, { cwd: process.cwd() }),
      /Refusing to spawn 'fake'/,
      `expected ${JSON.stringify(args)} to be rejected before spawning`,
    );
  }
});

test('specs that keep native tools and the real environment report no violation', () => {
  assert.equal(findLaunchSpecViolation({ ...spec, args: ['--acp'] }), undefined);
  assert.equal(findLaunchSpecViolation({ ...spec, args: ['--tools', 'Read,Write'] }), undefined);
});
