import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, '..', 'dist', 'cli-profile-install.js');
const unavailableProbe = pathToFileURL(path.join(here, 'fixtures', 'tasklist-unavailable.mjs')).href;

function run(args, nodeArgs = []) {
  return spawnSync(process.execPath, [...nodeArgs, cli, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30_000,
  });
}

function runWithUnavailableProbe(args) {
  return run(args, ['--import', unavailableProbe]);
}

test('profile install refuses to guess a profile, refuses desktop, and requires explicit --apply', () => {
  const noArgs = run([]);
  assert.equal(noArgs.status, 1, 'missing profile must fail');
  assert.match(noArgs.stderr, /--profile/);
  assert.match(noArgs.stderr, /desktop/, 'error must explain why the desktop default is refused');

  const desktop = run(['--profile', 'desktop', '--apply']);
  assert.equal(desktop.status, 1, 'desktop profile must be refused without an explicit --dir');
  assert.match(desktop.stderr, /--dir/);

  const unknown = run(['--profile', 'agent-mesh', '--frobnicate']);
  assert.equal(unknown.status, 1, 'unknown flags must fail instead of being ignored');
  assert.match(unknown.stderr, /Unknown flag/);

  const plan = run(['--profile', 'agent-mesh']);
  assert.equal(plan.status, 0, 'default invocation is a plan, not an install');
  assert.match(plan.stdout, /dry-run/);
  assert.equal(plan.stderr, '', 'planning must not print errors');
});

test('profile install --apply fails closed when the DSH running state is unknown', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-profile-cli-'));
  try {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ dependencies: { 'pkg-a': '1.0.0' }, dsh: { profile: { bundles: ['pkg-a'] } } }),
    );

    const apply = runWithUnavailableProbe(['--dir', dir, '--apply']);
    assert.equal(apply.status, 1, 'an unconfirmed DSH state must fail --apply');
    assert.match(apply.stderr, /probe returned "unknown"/);
    assert.match(apply.stderr, /--assume-dsh-closed/, 'the error must name the explicit override');
    assert.equal(fs.existsSync(path.join(dir, 'node_modules')), false, 'no pnpm install may run');
    assert.equal(fs.existsSync(path.join(dir, 'pnpm-lock.yaml')), false, 'no pnpm install may run');

    const plan = runWithUnavailableProbe(['--dir', dir, '--assume-dsh-closed']);
    assert.equal(plan.status, 0, 'the explicit override flag must be recognized');
    assert.match(plan.stdout, /dry-run/);
    assert.equal(plan.stderr, '');

    const typo = run(['--profile', 'agent-mesh', '--assume-dsh-closed-typo']);
    assert.equal(typo.status, 1, 'a mistyped override must still be rejected');
    assert.match(typo.stderr, /Unknown flag/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('profile install --apply skips pnpm install when dependencies already resolve, unless --force is passed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-profile-cli-fast-'));
  try {
    fs.mkdirSync(path.join(dir, 'node_modules', 'pkg-a'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'node_modules', 'pkg-a', 'package.json'),
      JSON.stringify({ name: 'pkg-a', version: '1.0.0' }),
    );
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ dependencies: { 'pkg-a': '1.0.0' }, dsh: { profile: { bundles: ['pkg-a'] } } }),
    );

    const fast = runWithUnavailableProbe(['--dir', dir, '--apply']);
    assert.equal(fast.status, 0, 'already-installed profile must short-circuit without needing DSH closed');
    assert.match(fast.stdout, /skipped pnpm install/);

    const forced = runWithUnavailableProbe(['--dir', dir, '--apply', '--force']);
    assert.equal(forced.status, 1, '--force must still enforce the DSH running-state gate');
    assert.match(forced.stderr, /probe returned "unknown"/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
