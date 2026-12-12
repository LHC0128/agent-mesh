import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildWindowsBatchCommandLine,
  isExpectedProcessExitError,
  spawnAcpProcess,
  terminateProcessTree,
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

test('isExpectedProcessExitError accepts only "already gone" failure shapes', () => {
  for (const expected of [
    'ESRCH',
    'EPERM',
    'EPIPE',
    'ERR_STREAM_DESTROYED',
    'ERR_STREAM_WRITE_AFTER_END',
  ]) {
    assert.equal(
      isExpectedProcessExitError(errorWithCode(expected)),
      true,
      expected + ' means the process/pipe is already gone',
    );
  }
  // execFile folds a non-zero taskkill exit into a numeric code; the direct-kill fallback owns it.
  assert.equal(isExpectedProcessExitError(errorWithCode(128)), true);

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
  assert.equal(
    diagnostics.some((event) => event.scope === 'process.taskkill-fallback'),
    false,
    'taskkill non-zero exit is the documented fallback trigger, not a diagnostic',
  );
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
