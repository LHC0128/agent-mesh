import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { probeAcpAgent } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeServer = path.join(here, 'fixtures', 'fake-acp-server.mjs');

/**
 * Real runtime check (no mocked JSON-RPC): spawns the fake ACP server as a child process,
 * runs the shipped probe, and asserts the probe only performed the read-only handshake.
 */
test('read-only probe never prompts or writes agent configuration', async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-probe-boundary-'));
  const cwd = path.join(sandbox, 'project');
  await fs.mkdir(cwd, { recursive: true });
  const logFile = path.join(sandbox, 'methods.log');
  try {
    const report = await probeAcpAgent(
      {
        id: 'fake-probe',
        title: 'Fake Probe',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeServer],
        env: { FAKE_ACP_METHOD_LOG: logFile },
      },
      { cwd, commandWaitMs: 50, timeoutMs: 10_000 },
    );
    assert.equal(report.ok, true, 'probe must succeed against a real ACP child process');

    const methods = (await fs.readFile(logFile, 'utf8'))
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    assert.equal(methods[0], 'initialize', 'handshake starts with initialize');
    assert.ok(methods.includes('session/new'), 'probe opens one session');
    assert.equal(methods[methods.length - 1], 'session/close', 'probe closes the session');
    for (const forbidden of ['session/prompt', 'session/set_config_option', 'session/set_mode', 'session/load']) {
      assert.equal(
        methods.includes(forbidden),
        false,
        'read-only probe must never call ' + forbidden + ' (saw: ' + methods.join(',') + ')',
      );
    }

    assert.equal(
      await fs.stat(cwd).then(() => true),
      true,
      'probe must never delete the caller-provided workspace directory',
    );
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});
