import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, '..', 'dist', 'cli-profile-install.js');

function run(args) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30_000,
  });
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
