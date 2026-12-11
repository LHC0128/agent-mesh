import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import {
  ProfileInstallError,
  assertProfileBundles,
  installProfileBundles,
  readProfileManifest,
  verifyProfileBundles,
} from '../dist/index.js';

const PROFILE_DIR = 'C:/profiles/desktop';

const MANIFEST = JSON.stringify({
  dependencies: { 'pkg-a': '1.0.0', 'pkg-b': 'link:../pkg-b' },
  dsh: { profile: { bundles: ['pkg-a', 'pkg-b', '@deepseek-ai/dsh-base'] } },
});

function makeDeps(overrides = {}) {
  const calls = [];
  const deps = {
    fileExists: () => true,
    readText: () => MANIFEST,
    resolveBundledPnpm: () => 'C:/bundled/pnpm.cjs',
    runPnpm: (pnpmPath, args, cwd) => {
      calls.push({ pnpmPath, args, cwd });
      return { status: 0, stdout: args[0] === '--version' ? '11.28.5\n' : 'done', stderr: '' };
    },
    isDshAppRunning: () => false,
    resolveFrom: () => true,
    ...overrides,
  };
  return { deps, calls };
}

describe('profile manifest', () => {
  it('rejects a directory without a profile manifest', () => {
    const { deps } = makeDeps({ fileExists: () => false });
    assert.throws(
      () => readProfileManifest(PROFILE_DIR, deps),
      (error) => error instanceof ProfileInstallError && /No profile manifest/.test(error.message),
    );
  });

  it('rejects a manifest that declares no bundles', () => {
    const { deps } = makeDeps({ readText: () => JSON.stringify({ dsh: { profile: {} } }) });
    assert.throws(
      () => readProfileManifest(PROFILE_DIR, deps),
      (error) =>
        error instanceof ProfileInstallError && /no dsh.profile.bundles/.test(error.message),
    );
  });
});

describe('profile verification', () => {
  it('reports declared dependencies that cannot be resolved', () => {
    const { deps } = makeDeps({ resolveFrom: (_dir, specifier) => specifier !== 'pkg-b' });
    const result = verifyProfileBundles({ profileDir: PROFILE_DIR, deps });
    assert.deepEqual(result.dependencies, ['pkg-a', 'pkg-b']);
    assert.deepEqual(result.missing, ['pkg-b']);
  });

  it('does not fail on bundles that DSH ships itself', () => {
    const { deps } = makeDeps({
      resolveFrom: (_dir, specifier) => specifier !== '@deepseek-ai/dsh-base',
    });
    const result = verifyProfileBundles({ profileDir: PROFILE_DIR, deps });
    assert.deepEqual(result.missing, []);
    assert.deepEqual(result.bundlesNotDeclared, ['@deepseek-ai/dsh-base']);
  });

  it('fails loudly when node_modules lost declared dependencies', () => {
    const { deps } = makeDeps({ resolveFrom: () => false });
    assert.throws(
      () => assertProfileBundles({ profileDir: PROFILE_DIR, deps }),
      (error) =>
        error instanceof ProfileInstallError &&
        /2 of 2 declared profile dependencies cannot be resolved/.test(error.message) &&
        /reinstall with installProfileBundles while DSH is closed/.test(error.remedy),
    );
  });

  it('counts a dependency as installed when its package.json is present, entry point or not', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-profile-'));
    try {
      await fs.mkdir(path.join(dir, 'node_modules', 'pkg-a'), { recursive: true });
      await fs.writeFile(
        path.join(dir, 'node_modules', 'pkg-a', 'package.json'),
        JSON.stringify({ name: 'pkg-a', type: 'module' }),
      );
      await fs.writeFile(
        path.join(dir, 'package.json'),
        JSON.stringify({
          dependencies: { 'pkg-a': '1.0.0' },
          dsh: { profile: { bundles: ['pkg-a'] } },
        }),
      );
      assert.deepEqual(verifyProfileBundles({ profileDir: dir }).missing, []);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('profile install preflight', () => {
  it('refuses to install while DSH is running', () => {
    const { deps, calls } = makeDeps({ isDshAppRunning: () => true });
    assert.throws(
      () => installProfileBundles({ profileDir: PROFILE_DIR, deps }),
      (error) =>
        error instanceof ProfileInstallError &&
        /DSH is running/.test(error.message) &&
        /quit DSH completely/.test(error.remedy),
    );
    assert.equal(calls.length, 0, 'no pnpm command may run when the preflight fails');
  });

  it('refuses a pnpm that DSH does not ship with', () => {
    const { deps, calls } = makeDeps();
    assert.throws(
      () =>
        installProfileBundles({ profileDir: PROFILE_DIR, pnpmPath: 'C:/global/pnpm.cjs', deps }),
      (error) =>
        error instanceof ProfileInstallError &&
        /not the pnpm DSH ships with/.test(error.message) &&
        /use the bundled pnpm/.test(error.remedy),
    );
    assert.equal(calls.length, 0);
  });

  it('refuses when no bundled pnpm exists and none was passed', () => {
    const { deps } = makeDeps({ resolveBundledPnpm: () => null });
    assert.throws(
      () => installProfileBundles({ profileDir: PROFILE_DIR, deps }),
      (error) => error instanceof ProfileInstallError && /was not found/.test(error.message),
    );
  });
});

describe('profile install', () => {
  it('installs with the bundled pnpm and verifies every declared dependency', () => {
    const { deps, calls } = makeDeps();
    const result = installProfileBundles({ profileDir: PROFILE_DIR, deps });
    assert.equal(result.pnpmVersion, '11.28.5');
    assert.equal(result.installed, 2);
    assert.deepEqual(result.bundlesNotDeclared, ['@deepseek-ai/dsh-base']);
    assert.deepEqual(
      calls.map((call) => call.args),
      [['--version'], ['install']],
    );
    assert.ok(calls.every((call) => call.pnpmPath === 'C:/bundled/pnpm.cjs'));
    assert.ok(calls.every((call) => call.cwd === PROFILE_DIR));
  });

  it('fails when the install leaves declared dependencies unresolvable', () => {
    let installed = false;
    const { deps } = makeDeps({
      runPnpm: (_path, args) => {
        if (args[0] === 'install') installed = true;
        return { status: 0, stdout: args[0] === '--version' ? '11.28.5\n' : 'done', stderr: '' };
      },
      resolveFrom: () => !installed,
    });
    assert.throws(
      () => installProfileBundles({ profileDir: PROFILE_DIR, deps }),
      (error) =>
        error instanceof ProfileInstallError &&
        /declared profile dependencies cannot be resolved/.test(error.message),
    );
  });

  it('surfaces a failed install instead of continuing', () => {
    const { deps } = makeDeps({
      runPnpm: (_path, args) =>
        args[0] === '--version'
          ? { status: 0, stdout: '11.28.5\n', stderr: '' }
          : { status: 1, stdout: '', stderr: 'ERR_PNPM_PACKAGE_MANAGER_REMOVE_MODULES_DIR' },
    });
    assert.throws(
      () => installProfileBundles({ profileDir: PROFILE_DIR, deps }),
      (error) =>
        error instanceof ProfileInstallError &&
        /pnpm install failed/.test(error.message) &&
        /REMOVE_MODULES_DIR/.test(error.message) &&
        /do not retry blindly/.test(error.remedy),
    );
  });
});
