import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  AgentInstallError,
  BUILTIN_ADAPTERS,
  antigravityAdapter,
  codexAdapter,
  discoverAdapter,
  dshAdapter,
  globalBinDirs,
  opencodeAdapter,
  planAgentInstall,
  qoderAdapter,
  runAgentInstall,
} from '../dist/index.js';

async function withTmp(prefix, fn) {
  // realpath: os.tmpdir() may be an 8.3 short path (C:\Users\RUNNER~1 on CI), which discovery keeps
  // and fs.realpath expands, so the same file would compare unequal.
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefix)));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function touch(file, content = '') {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content, 'utf8');
}

function winCtx(home, extraEnv = {}) {
  const appData = path.join(home, 'AppData', 'Roaming');
  const localAppData = path.join(home, 'AppData', 'Local');
  return {
    platform: 'win32',
    homeDir: home,
    localAppData,
    env: { PATH: '', APPDATA: appData, LOCALAPPDATA: localAppData, ...extraEnv },
    hostExecPath: path.join(home, 'no-runtime', 'node.exe'),
    hostEntry: path.join(home, 'no-runtime', 'entry.js'),
  };
}

test('global bin dirs cover the official Windows install routes, most specific first', async () => {
  await withTmp('agent-mesh-bindirs-win-', async (home) => {
    const ctx = winCtx(home, { PNPM_HOME: path.join(home, 'pnpm-home'), SCOOP: path.join(home, 'scoopy') });
    const dirs = globalBinDirs(ctx);
    const expectInOrder = [
      path.join(home, 'AppData', 'Roaming', 'npm'),
      path.join(home, 'pnpm-home'),
      path.join(home, 'AppData', 'Local', 'pnpm'),
      path.join(home, 'AppData', 'Local', 'Volta', 'bin'),
      path.join(home, '.bun', 'bin'),
      path.join(home, 'scoopy', 'shims'),
      path.join(home, 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links'),
      path.join(home, '.local', 'bin'),
    ];
    let last = -1;
    for (const dir of expectInOrder) {
      const at = dirs.indexOf(dir);
      assert.ok(at > last, `${dir} must be listed after the previous entry (got ${at})`);
      last = at;
    }
    assert.equal(new Set(dirs).size, dirs.length, 'directories are deduplicated');
  });
});

test('a custom npm prefix in ~/.npmrc and nvm installs are searched on POSIX, newest Node first', async () => {
  await withTmp('agent-mesh-bindirs-posix-', async (home) => {
    await touch(path.join(home, '.npmrc'), 'registry=https://registry.npmjs.org/\nprefix = ~/node-global\n');
    for (const version of ['v18.20.0', 'v22.3.0', 'v20.11.1']) {
      await fs.mkdir(path.join(home, '.nvm', 'versions', 'node', version, 'bin'), { recursive: true });
    }
    const dirs = globalBinDirs({ platform: 'darwin', homeDir: home, localAppData: home, env: { PATH: '' } });
    assert.equal(dirs[0], path.join(home, 'node-global', 'bin'), 'the ~/.npmrc prefix wins over the defaults');
    const nvm = dirs.filter((dir) => dir.includes(`${path.sep}.nvm${path.sep}`));
    assert.deepEqual(nvm.map((dir) => path.basename(path.dirname(dir))), ['v22.3.0', 'v20.11.1', 'v18.20.0']);
    assert.ok(dirs.includes('/opt/homebrew/bin'), 'Homebrew on Apple silicon is searched');
    assert.ok(dirs.includes(path.join(home, '.npm-global', 'bin')));
    assert.equal(dirs.at(-1), '/usr/local/bin');
  });
});

test('Qoder finds the international qodercli npm shim and still prefers the CN CLI', async () => {
  await withTmp('agent-mesh-qoder-', async (home) => {
    const ctx = winCtx(home);
    const npmDir = path.join(home, 'AppData', 'Roaming', 'npm');
    assert.equal(discoverAdapter(qoderAdapter, ctx).found, false);

    const intl = path.join(npmDir, 'qodercli.cmd');
    await touch(intl, '@echo off\r\n');
    const intlFound = discoverAdapter(qoderAdapter, ctx);
    assert.equal(intlFound.spec?.command, intl);
    assert.deepEqual(intlFound.spec?.args, ['--acp']);
    assert.match(intlFound.notes ?? '', /International Qoder CLI/);

    const cn = path.join(npmDir, 'qoderclicn.cmd');
    await touch(cn, '@echo off\r\n');
    const cnFound = discoverAdapter(qoderAdapter, ctx);
    assert.equal(cnFound.spec?.command, cn, 'the CN CLI the adapter was measured with wins');
    assert.doesNotMatch(cnFound.notes ?? '', /International/);
  });
});

test('Antigravity has no machine-specific path and finds a WinGet-linked agy', async () => {
  await withTmp('agent-mesh-agy-', async (home) => {
    const ctx = winCtx(home);
    const missing = discoverAdapter(antigravityAdapter, ctx);
    assert.equal(missing.found, false);
    assert.ok(
      missing.searchedPaths.every((candidate) => candidate.startsWith(home)),
      'every candidate derives from the user profile: ' + missing.searchedPaths.join(', '),
    );
    const linked = path.join(home, 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'agy.exe');
    await touch(linked);
    assert.equal(discoverAdapter(antigravityAdapter, ctx).spec?.command, linked);
  });
});

test('OpenCode finds the v2 installer default ~/.opencode/bin on POSIX', async () => {
  await withTmp('agent-mesh-opencode-', async (home) => {
    const ctx = { platform: 'linux', homeDir: home, localAppData: home, env: { PATH: '' } };
    assert.equal(discoverAdapter(opencodeAdapter, ctx).found, false);
    const bin = path.join(home, '.opencode', 'bin', 'opencode');
    await touch(bin);
    const found = discoverAdapter(opencodeAdapter, ctx);
    assert.equal(found.spec?.command, bin);
    assert.deepEqual(found.spec?.args, ['acp']);
  });
});

test('DSH started through npx (no dsh anywhere) reuses the hosting CLI entry', async () => {
  await withTmp('agent-mesh-dsh-host-', async (home) => {
    const runtime = path.join(home, 'runtime', 'node.exe');
    const entry = path.join(home, 'npx-cache', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
    await touch(runtime);
    await touch(entry, '// dsh entry');
    const ctx = { ...winCtx(home, { DSH_HOME: path.join(home, '.dsh') }), hostExecPath: runtime, hostEntry: entry };
    const found = discoverAdapter(dshAdapter, ctx);
    assert.equal(found.found, true);
    assert.equal(found.spec?.command, runtime);
    assert.deepEqual(found.spec?.args, [await fs.realpath(entry), '--profile', 'acp']);

    // The same entry under a non-Node runtime (the Electron desktop host) is not reused.
    const electron = path.join(home, 'runtime', 'DeepSeek Harness.exe');
    await touch(electron);
    assert.equal(discoverAdapter(dshAdapter, { ...ctx, hostExecPath: electron }).found, false);

    // A globally installed dsh shim outranks the host fallback.
    const shim = path.join(home, 'AppData', 'Roaming', 'npm', 'dsh.cmd');
    await touch(shim, '@echo off\r\n');
    assert.equal(discoverAdapter(dshAdapter, ctx).spec?.command, shim);
  });
});

test('every built-in adapter ships an official install route; npm ones offer the exact one-click command', () => {
  const ctx = winCtx(path.join(os.tmpdir(), 'agent-mesh-no-such-home'));
  for (const definition of BUILTIN_ADAPTERS) {
    const install = definition.install;
    assert.ok(install, `${definition.id}: missing install guide`);
    assert.match(install.docsUrl, /^https:\/\//, `${definition.id}: docs must be an https URL`);
    assert.ok(install.commands.win32.length > 0 && install.commands.posix.length > 0, `${definition.id}: commands for both shells`);
    for (const name of install.npmPackages ?? []) {
      assert.match(name, /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/, `${definition.id}: plain npm name`);
    }
  }
  const codex = discoverAdapter(codexAdapter, ctx).install;
  assert.deepEqual(codex?.commands, ['npm install -g @agentclientprotocol/codex-acp']);
  assert.equal(codex?.oneClickCommand, 'npm install --global --no-fund --no-audit @agentclientprotocol/codex-acp');
  const agy = discoverAdapter(antigravityAdapter, ctx).install;
  assert.equal(agy?.oneClickCommand, undefined, 'a native installer is never run on the user\'s behalf');
  assert.deepEqual(discoverAdapter(antigravityAdapter, { ...ctx, platform: 'linux' }).install?.commands, [
    'curl -fsSL https://antigravity.google/cli/install.sh | bash',
  ]);
});

test('planAgentInstall refuses unknown agents, native installers and machines without npm', async () => {
  await withTmp('agent-mesh-plan-', async (home) => {
    const ctx = winCtx(home);
    assert.throws(() => planAgentInstall('no-such-agent', ctx), (error) => error instanceof AgentInstallError && error.code === 'UNKNOWN_ADAPTER');
    assert.throws(() => planAgentInstall('antigravity', ctx), (error) => error.code === 'NO_ONE_CLICK_INSTALL');
    assert.throws(() => planAgentInstall('codex', ctx), (error) => error.code === 'NPM_NOT_FOUND');

    const npm = path.join(home, 'AppData', 'Roaming', 'npm', 'npm.cmd');
    await touch(npm, '@echo off\r\n');
    const plan = planAgentInstall('pi', ctx);
    assert.equal(plan.npm, npm);
    assert.deepEqual(plan.args, ['install', '--global', '--no-fund', '--no-audit', '@earendil-works/pi-coding-agent', 'pi-acp']);
    assert.equal(plan.display, 'npm install --global --no-fund --no-audit @earendil-works/pi-coding-agent pi-acp');
  });
});

async function fakeNpm(dir, body) {
  if (process.platform === 'win32') {
    const file = path.join(dir, 'npm.cmd');
    await touch(file, `@echo off\r\n${body.win}\r\n`);
    return file;
  }
  const file = path.join(dir, 'npm');
  await touch(file, `#!/bin/sh\n${body.posix}\n`);
  await fs.chmod(file, 0o755);
  return file;
}

test('runAgentInstall reports npm success, failure and timeout with the output tail', async () => {
  await withTmp('agent-mesh-run-', async (dir) => {
    const plan = (npm) => ({ adapterId: 'pi', packages: ['pi-acp'], npm, args: ['install', '--global', 'pi-acp'], display: 'npm install --global pi-acp' });

    const ok = await runAgentInstall(plan(await fakeNpm(path.join(dir, 'ok'), { win: 'echo fake-npm %*', posix: 'echo fake-npm "$@"' })));
    assert.equal(ok.ok, true);
    assert.equal(ok.exitCode, 0);
    assert.match(ok.output, /fake-npm install --global pi-acp/);

    const failed = await runAgentInstall(plan(await fakeNpm(path.join(dir, 'fail'), { win: 'echo EACCES denied 1>&2\r\nexit /b 243', posix: 'echo EACCES denied >&2; exit 243' })));
    assert.equal(failed.ok, false);
    assert.equal(failed.exitCode, 243);
    assert.match(failed.output, /EACCES denied/);

    const slow = await runAgentInstall(
      plan(await fakeNpm(path.join(dir, 'slow'), { win: 'ping -n 30 127.0.0.1 >nul', posix: 'sleep 30' })),
      { timeoutMs: 300 },
    );
    assert.equal(slow.ok, false);
    assert.equal(slow.timedOut, true);
    assert.match(slow.output, /Timed out/);
  });
});
