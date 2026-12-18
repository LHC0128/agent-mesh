import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildWindowsBatchCommandLine,
  isExpectedProcessExitError,
  isExpectedTaskkillExitCode,
  spawnAcpProcess,
  terminateProcessTree,
  withCommandDirOnPath,
} from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeServer = path.join(here, 'fixtures', 'fake-acp-server.mjs');

const fakeSpec = {
  id: 'fake',
  title: 'Fake ACP Agent',
  tier: 'native-acp',
  command: process.execPath,
  args: [fakeServer],
};

const errorWithCode = (code) => Object.assign(new Error(String(code)), { code });

test('teardown error classification only forgives "already gone" states', () => {
  for (const expected of ['ESRCH', 'EPIPE', 'ERR_STREAM_DESTROYED', 'ERR_STREAM_WRITE_AFTER_END']) {
    assert.equal(
      isExpectedProcessExitError(errorWithCode(expected)),
      true,
      expected + ' means the process/pipe is already gone',
    );
  }
  // EPERM means permission denied: the process may still be alive, so it must be reported.
  assert.equal(isExpectedProcessExitError(errorWithCode('EPERM')), false);
  assert.equal(isExpectedProcessExitError(errorWithCode(128)), false, 'numeric codes are not kill errors');

  // taskkill's only documented "already gone" exit is 128; any other non-zero exit is a failure.
  assert.equal(isExpectedTaskkillExitCode(errorWithCode(128)), true);
  for (const unexpected of [1, 5, 0, 'ESRCH', undefined]) {
    assert.equal(
      isExpectedTaskkillExitCode(unexpected === undefined ? undefined : errorWithCode(unexpected)),
      false,
      'taskkill exit ' + String(unexpected) + ' must be reported',
    );
  }

  assert.equal(isExpectedProcessExitError(new Error('teardown exploded')), false, 'uncoded error');
  assert.equal(isExpectedProcessExitError(errorWithCode('ERR_INVALID_ARG_TYPE')), false);
  assert.equal(isExpectedProcessExitError(errorWithCode('ENOENT')), false);
  assert.equal(
    isExpectedProcessExitError({ killed: true, signal: 'SIGTERM' }),
    false,
    'a killed taskkill process does not prove the target exited',
  );
  assert.equal(isExpectedProcessExitError(undefined), false);
  assert.equal(isExpectedProcessExitError(null), false);
  assert.equal(isExpectedProcessExitError('ESRCH'), false);
});

test('terminating an already exited process resolves without diagnostics', async () => {
  const diagnostics = [];
  const onDiagnostic = (event) => diagnostics.push(event);
  const proc = spawnAcpProcess(fakeSpec, { cwd: here, onDiagnostic });
  const pid = proc.pid;
  assert.ok(pid, 'spawned fake ACP server must have a pid');

  await proc.terminate(1000);
  await proc.exited;
  // terminate() is idempotent: the cached promise resolves instead of rejecting.
  await proc.terminate(50);

  await assert.doesNotReject(() => terminateProcessTree(pid, { onDiagnostic }));
  assert.deepEqual(
    diagnostics,
    [],
    'expected exit states (taskkill non-zero / ESRCH) must stay silent',
  );
});

test('a non-exit teardown failure is reported instead of swallowed', async () => {
  const diagnostics = [];
  // A fractional pid is a caller bug: the platform kill rejects with ERR_INVALID_ARG_TYPE,
  // which is not an expected exit state, so it has to reach onDiagnostic and not throw.
  await assert.doesNotReject(() =>
    terminateProcessTree(1.5, { onDiagnostic: (event) => diagnostics.push(event) }),
  );

  const reported = diagnostics.find((event) => event.scope === 'process.kill-fallback');
  assert.ok(
    reported,
    'unexpected failure must be reported, saw: ' + JSON.stringify(diagnostics.map((e) => e.scope)),
  );
  assert.equal(reported.error?.code, 'ERR_INVALID_ARG_TYPE');
  assert.equal(typeof reported.timestamp, 'string');
});

test('buildWindowsBatchCommandLine refuses characters cmd.exe would re-parse', () => {
  for (const unsafe of ['a"b', 'a%b', 'a\nb', 'a\rb', 'a\u0000b']) {
    assert.throws(
      () => buildWindowsBatchCommandLine('C:\\safe\\agent.cmd', [unsafe]),
      /Refusing to build a Windows batch command line/,
      'unsafe argument must fail closed: ' + JSON.stringify(unsafe),
    );
  }
});

test('buildWindowsBatchCommandLine survives cmd.exe /s quote stripping', () => {
  const line = buildWindowsBatchCommandLine('C:\\Program Files\\agent shim.cmd', [
    '--flag',
    'a b',
  ]);
  assert.equal(
    line,
    '"\"C:\\Program Files\\agent shim.cmd\" --flag \"a b\""',
    'the whole line is wrapped so the per-argument quotes survive /s',
  );
  assert.equal(line.startsWith('"') && line.endsWith('"'), true);
});

test('spawnAcpProcess can start a .cmd shim whose path contains spaces', async () => {
  if (process.platform !== 'win32') return;
  const os = await import('node:os');
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
  const sandbox = await mkdtemp(path.join(os.tmpdir(), 'acp-shim-'));
  const spacedDir = path.join(sandbox, 'agent space');
  await mkdir(spacedDir, { recursive: true });
  const shim = path.join(spacedDir, 'exit-ok.cmd');
  await writeFile(shim, '@echo off\r\nexit /b 0\r\n', 'utf8');
  try {
    const child = spawnAcpProcess(
      {
        id: 'shim',
        title: 'Cmd Shim Agent',
        tier: 'native-acp',
        command: shim,
        args: [],
      },
      { cwd: spacedDir },
    );
    const exited = await child.exited;
    assert.equal(exited.code, 0, 'the cmd.exe /s wrapper must keep the spaced shim path intact');
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});

test('withCommandDirOnPath appends a GUI-launched agent\'s own bin dir on POSIX only, never reordering PATH', () => {
  const env = { PATH: '/usr/bin:/bin', OTHER: 'kept' };
  const appended = withCommandDirOnPath(env, '/Users/me/.nvm/versions/node/v22.3.0/bin/claude-agent-acp', 'darwin');
  assert.equal(appended.PATH, '/usr/bin:/bin:/Users/me/.nvm/versions/node/v22.3.0/bin');
  assert.equal(appended.OTHER, 'kept');
  assert.equal(env.PATH, '/usr/bin:/bin', 'the input env is not mutated');
  assert.equal(withCommandDirOnPath(env, '/usr/bin/agy', 'linux'), env, 'a dir already on PATH changes nothing');
  assert.equal(withCommandDirOnPath(env, 'agy', 'linux'), env, 'a bare command is resolved by PATH as is');
  assert.equal(withCommandDirOnPath(env, 'C:\\npm\\codex-acp.cmd', 'win32'), env, 'Windows resolves shims without it');
  assert.equal(withCommandDirOnPath({}, '/opt/homebrew/bin/opencode', 'darwin').PATH, '/opt/homebrew/bin');
});
