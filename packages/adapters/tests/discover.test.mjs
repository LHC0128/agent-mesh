import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  claudeAdapter,
  codexAdapter,
  discoverAdapter,
  discoverAllAdapters,
  discoverDshAdapter,
  findAdapter,
  minimaxAdapter,
  opencodeAdapter,
  piAdapter,
  resolveDshDesktopPatchFile,
} from '../dist/index.js';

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

test('discoverDshAdapter overlays desktop cordis.patch.yml via --patch only when present', async () => {
  const prevDshHome = process.env.DSH_HOME;
  const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-dsh-home-'));
  try {
    process.env.DSH_HOME = tmpHome;
    assert.equal(resolveDshDesktopPatchFile(), undefined);
    const withoutPatch = discoverDshAdapter();
    if (withoutPatch.found && withoutPatch.spec) {
      assert.equal(withoutPatch.spec.args.includes('--patch'), false);
    }

    const patchFile = path.join(tmpHome, 'profiles', 'desktop', 'cordis.patch.yml');
    await fs.mkdir(path.dirname(patchFile), { recursive: true });
    await fs.writeFile(patchFile, '[]\n', 'utf8');

    assert.equal(resolveDshDesktopPatchFile(), patchFile);
    const withPatch = discoverDshAdapter();
    if (withPatch.found && withPatch.spec) {
      const idx = withPatch.spec.args.indexOf('--patch');
      assert.ok(idx >= 0, 'expected --patch flag when desktop cordis.patch.yml exists');
      assert.equal(withPatch.spec.args[idx + 1], patchFile);
    }
  } finally {
    if (prevDshHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prevDshHome;
    await fs.rm(tmpHome, { recursive: true, force: true }).catch(() => {});
  }
});

test('claude and codex adapters discover global npm fallback bins even when PATH is empty', async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-optional-acp-'));
  try {
    const appData = path.join(tmpRoot, 'AppData', 'Roaming');
    const localAppData = path.join(tmpRoot, 'AppData', 'Local');
    const npmBinDir = path.join(appData, 'npm');
    const ctx = {
      platform: 'win32',
      homeDir: tmpRoot,
      localAppData,
      env: { PATH: '', APPDATA: appData, LOCALAPPDATA: localAppData },
    };

    const claudeMissing = discoverAdapter(claudeAdapter, ctx);
    assert.equal(claudeMissing.found, false);
    assert.match(claudeMissing.notes ?? '', /@agentclientprotocol\/claude-agent-acp/);

    const codexMissing = discoverAdapter(codexAdapter, ctx);
    assert.equal(codexMissing.found, false);
    assert.match(codexMissing.notes ?? '', /@agentclientprotocol\/codex-acp/);

    await fs.mkdir(npmBinDir, { recursive: true });
    const claudeBin = path.join(npmBinDir, 'claude-agent-acp.cmd');
    const codexBin = path.join(npmBinDir, 'codex-acp.cmd');
    await fs.writeFile(claudeBin, '@echo off\r\n', 'utf8');
    await fs.writeFile(codexBin, '@echo off\r\n', 'utf8');

    const claudeFound = discoverAdapter(claudeAdapter, ctx);
    assert.equal(claudeFound.found, true);
    assert.equal(claudeFound.spec?.command, claudeBin);
    assert.deepEqual(claudeFound.spec?.args, []);

    const codexFound = discoverAdapter(codexAdapter, ctx);
    assert.equal(codexFound.found, true);
    assert.equal(codexFound.spec?.command, codexBin);
    assert.deepEqual(codexFound.spec?.args, []);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  }
});

test('minimax adapter discovers npm global and .minimax-code fallback bins even when PATH is empty', async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-minimax-'));
  try {
    const appData = path.join(tmpRoot, 'AppData', 'Roaming');
    const localAppData = path.join(tmpRoot, 'AppData', 'Local');
    const npmBinDir = path.join(appData, 'npm');
    const ctx = {
      platform: 'win32',
      homeDir: tmpRoot,
      localAppData,
      env: { PATH: '', APPDATA: appData, LOCALAPPDATA: localAppData },
    };

    const missing = discoverAdapter(minimaxAdapter, ctx);
    assert.equal(missing.found, false);
    assert.match(missing.notes ?? '', /@minimax-ai\/code/);

    await fs.mkdir(npmBinDir, { recursive: true });
    const npmBin = path.join(npmBinDir, 'mcode.cmd');
    await fs.writeFile(npmBin, '@echo off\r\n', 'utf8');

    const npmFound = discoverAdapter(minimaxAdapter, ctx);
    assert.equal(npmFound.found, true);
    assert.equal(npmFound.spec?.command, npmBin);
    assert.deepEqual(npmFound.spec?.args, ['acp']);

    const homeInstallDir = path.join(tmpRoot, '.minimax-code');
    await fs.mkdir(homeInstallDir, { recursive: true });
    const homeBin = path.join(homeInstallDir, 'mcode.cmd');
    await fs.writeFile(homeBin, '@echo off\r\n', 'utf8');

    const homeFound = discoverAdapter(minimaxAdapter, ctx);
    assert.equal(homeFound.found, true);
    assert.equal(homeFound.spec?.command, homeBin);
    assert.deepEqual(homeFound.spec?.args, ['acp']);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  }
});

test('opencode and pi adapters discover global npm bins even when PATH is empty', async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-opencode-pi-'));
  try {
    const appData = path.join(tmpRoot, 'AppData', 'Roaming');
    const localAppData = path.join(tmpRoot, 'AppData', 'Local');
    const npmBinDir = path.join(appData, 'npm');
    const ctx = {
      platform: 'win32',
      homeDir: tmpRoot,
      localAppData,
      env: { PATH: '', APPDATA: appData, LOCALAPPDATA: localAppData },
    };

    const opencodeMissing = discoverAdapter(opencodeAdapter, ctx);
    assert.equal(opencodeMissing.found, false);
    assert.match(opencodeMissing.notes ?? '', /@opencode\/cli/);

    // A bare `pi` is not an ACP agent: without the pi-acp bridge the adapter stays missing.
    await fs.mkdir(npmBinDir, { recursive: true });
    await fs.writeFile(path.join(npmBinDir, 'pi.cmd'), '@echo off\r\n', 'utf8');
    const piMissing = discoverAdapter(piAdapter, ctx);
    assert.equal(piMissing.found, false);
    assert.match(piMissing.notes ?? '', /pi-acp/);

    const opencodeBin = path.join(npmBinDir, 'opencode.cmd');
    const piAcpBin = path.join(npmBinDir, 'pi-acp.cmd');
    await fs.writeFile(opencodeBin, '@echo off\r\n', 'utf8');
    await fs.writeFile(piAcpBin, '@echo off\r\n', 'utf8');

    const opencodeFound = discoverAdapter(opencodeAdapter, ctx);
    assert.equal(opencodeFound.found, true);
    assert.equal(opencodeFound.spec?.command, opencodeBin);
    assert.deepEqual(opencodeFound.spec?.args, ['acp']);

    const piFound = discoverAdapter(piAdapter, ctx);
    assert.equal(piFound.found, true);
    assert.equal(piFound.spec?.command, piAcpBin);
    assert.deepEqual(piFound.spec?.args, []);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  }
});
