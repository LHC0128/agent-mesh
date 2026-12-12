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

test('spawnAcpProcess refuses env overrides that fake user home or config directories', () => {
  for (const env of [
    { HOME: '/tmp/fake-home' },
    { home: '/tmp/fake-home' },
    { USERPROFILE: 'C:\\FakeUser' },
    { APPDATA: 'C:\\FakeAppData' },
    { LOCALAPPDATA: 'C:\\FakeLocalAppData' },
    { XDG_CONFIG_HOME: '/tmp/fake-xdg' },
  ]) {
    assert.throws(
      () => spawnAcpProcess({ ...spec, env }, { cwd: process.cwd() }),
      /Refusing to spawn 'fake'.*env override/,
      `expected ${JSON.stringify(env)} to be rejected before spawning`,
    );
  }
});

test('specs that keep native tools and the real environment report no violation', () => {
  assert.equal(findLaunchSpecViolation({ ...spec, args: ['--acp'] }), undefined);
  assert.equal(findLaunchSpecViolation({ ...spec, args: ['--tools', 'Read,Write'] }), undefined);
  assert.equal(
    findLaunchSpecViolation({
      ...spec,
      args: ['acp', '--stdio'],
      env: { AGY_CLI_DISABLE_AUTO_UPDATE: 'true', ELECTRON_RUN_AS_NODE: '1' },
    }),
    undefined,
  );
});
