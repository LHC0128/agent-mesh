import assert from 'node:assert/strict';
import test from 'node:test';
import { findLaunchSpecViolation, spawnAcpProcess } from '../dist/index.js';

const baseSpec = {
  id: 'dsh',
  title: 'DSH',
  tier: 'native-acp',
  command: 'node',
  args: ['--profile', 'acp'],
};

function withArgs(args, env) {
  return { ...baseSpec, args: [...baseSpec.args, ...args], ...(env ? { env } : {}) };
}

function variants(name, value) {
  return [
    name,
    name.toUpperCase(),
    name + '=' + value,
    name + '=' + value.toUpperCase(),
    name + '=' + value.toLowerCase(),
  ];
}

test('every spelling of a forbidden launch flag is rejected', () => {
  for (const flag of variants('--strict-mcp-config', 'true')) {
    assert.ok(findLaunchSpecViolation(withArgs([flag])), 'must reject ' + flag);
  }
  for (const flag of variants('--include-default-customizations', 'false')) {
    assert.ok(findLaunchSpecViolation(withArgs([flag])), 'must reject ' + flag);
  }
  assert.ok(findLaunchSpecViolation(withArgs(['--tools', ''])));
  assert.ok(findLaunchSpecViolation(withArgs(['--tools='])));
  assert.ok(findLaunchSpecViolation(withArgs(['--tools='])));
  assert.ok(findLaunchSpecViolation(withArgs(['--TOOLS='])));
});

test('identity environment overrides are rejected case-insensitively', () => {
  for (const key of ['HOME', 'home', 'UserProfile', 'APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME']) {
    const spec = withArgs([], { [key]: '/tmp/fake-home' });
    assert.ok(findLaunchSpecViolation(spec), 'must reject env override ' + key);
  }
});

test('benign args and additive env switches stay allowed', () => {
  const rand = (() => {
    let state = 42;
    return () => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648;
    };
  })();
  for (let round = 0; round < 200; round += 1) {
    const safeArgs = [
      '--profile',
      'acp',
      '--flag-' + Math.floor(rand() * 1000),
      '--value=' + Math.floor(rand() * 1000),
    ];
    const spec = withArgs(safeArgs, { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' });
    assert.equal(findLaunchSpecViolation(spec), undefined, 'safe spec must pass: ' + safeArgs.join(' '));
  }
});

test('the spawn entry point refuses a violating spec before any process is started', () => {
  assert.throws(
    () => spawnAcpProcess(withArgs(['--strict-mcp-config']), { cwd: process.cwd() }),
    /forbidden/,
  );
});
