#!/usr/bin/env node
/**
 * Closed-beta kit: a self-contained plugin directory with every runtime dependency vendored as
 * real directories (no symlinks, no pnpm workspace needed on the tester machine), plus a zip
 * that can be attached to a private GitHub Release.
 *
 *   pnpm pack:beta [--version 0.4.0-beta.1] [--out dist-beta]
 *   pnpm pack:npm  [--version 0.3.0] [--out dist-beta]
 *
 * --npm also writes a publishable tarball for the official install route
 * (`dsh plugin --profile web add <name>`, i.e. pnpm add): the manifest drops `private`, every
 * vendored package becomes an exact-version bundled dependency (no workspace: protocol left), and
 * the tarball is installed with pnpm into a scratch directory and loaded before it is kept. It is
 * never written when the staged tree names the packer (see assertNoIdentity).
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWindows = process.platform === 'win32';
const pnpm = isWindows ? 'pnpm.cmd' : 'pnpm';
const PLUGIN_DIR = 'dsh-plugin-agent-mesh';

function parseArgs(argv) {
  const args = { version: null, outDir: 'dist-beta', npm: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (arg === '--version') {
      args.version = argv[i + 1];
      if (!args.version) throw new Error('--version needs a value');
      i += 1;
    } else if (arg === '--npm') {
      args.npm = true;
    } else if (arg === '--out') {
      args.outDir = argv[i + 1];
      if (!args.outDir) throw new Error('--out needs a value');
      i += 1;
    } else {
      throw new Error('unknown argument: ' + arg + ' (supported: --version, --out, --npm)');
    }
  }
  return args;
}

function nextBeta(base) {
  const pre = /^(\d+\.\d+\.\d+)-beta\.(\d+)$/.exec(base);
  if (pre) return `${pre[1]}-beta.${Number(pre[2]) + 1}`;
  const stable = /^(\d+)\.(\d+)\.(\d+)$/.exec(base);
  if (stable) return `${stable[1]}.${Number(stable[2]) + 1}.0-beta.1`;
  return base + '-beta.1';
}

function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, {
    cwd: root,
    env: process.env,
    stdio: 'inherit',
    shell: isWindows && cmd.toLowerCase().endsWith('.cmd'),
    windowsHide: true,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} failed (status ${result.status ?? result.signal})`);
  }
}

function skipNestedNodeModules(srcRoot) {
  return (candidate) => {
    const rel = path.relative(srcRoot, candidate);
    if (rel === '') return true;
    return !rel.split(path.sep).includes('node_modules');
  };
}

function copyDir(src, dest, filter = undefined) {
  fs.cpSync(src, dest, { recursive: true, filter });
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function resolvePackageRoot(fromDir, specifier) {
  const req = createRequire(path.join(fromDir, 'package.json'));
  let dir = path.dirname(req.resolve(specifier));
  for (;;) {
    const manifestPath = path.join(dir, 'package.json');
    if (fs.existsSync(manifestPath)) {
      const json = readJson(manifestPath);
      if (json.name === specifier) return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('cannot locate package root for ' + specifier + ' from ' + fromDir);
    dir = parent;
  }
}

function vendorExternal(fromDir, specifier, nodeModulesDir) {
  const srcRoot = resolvePackageRoot(fromDir, specifier);
  const dest = path.join(nodeModulesDir, ...specifier.split('/'));
  copyDir(srcRoot, dest, skipNestedNodeModules(srcRoot));
  return srcRoot;
}

function gitShortCommit() {
  const result = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  return result.status === 0 ? result.stdout.trim() : null;
}

function installGuide(version, commit, pluginDirName) {
  const lines = [
    `Agent Mesh 内测版 ${version}`,
    '自包含插件包：所有运行依赖已内置，不需要 clone 仓库、Git 或 pnpm 构建。',
    commit ? `构建自 commit ${commit}` : null,
    '',
    '环境要求',
    '- Windows，Node.js 22 或更高版本，pnpm，DSH',
    '- 至少安装并登录一个支持 ACP 的原生 CLI（如 dsh / qoder / antigravity）',
    '',
    '安装',
    '1. 把压缩包解压到一个固定目录，不要放在临时目录；安装后不要移动或删除它（DSH 的 link: 指向该目录）。',
    '2. 在解压目录打开 PowerShell，执行：',
    `   $plugin = (Resolve-Path ".\\${pluginDirName}").Path`,
    '   dsh plugin --profile web add "link:$plugin"',
    '3. 在 DSH 插件页启用或重载 Agent Mesh，然后刷新页面。',
    '',
    '更新',
    `- 把新版本解压到新目录，再对同一 profile 重新执行 dsh plugin --profile web add "link:<新版本的 ${pluginDirName} 绝对路径>"。`,
    '- 旧版本按 @agent-mesh/dsh-plugin-agent-mesh 登记过的，先执行 dsh plugin --profile web remove @agent-mesh/dsh-plugin-agent-mesh。',
    '',
    '卸载',
    '- dsh plugin --profile web remove dsh-plugin-agent-mesh',
    '',
  ];
  return lines.filter((line) => line !== null).join('\r\n');
}

/** Imports the plugin entry in a fresh Node process whose only module source is that directory tree. */
function assertPluginLoads(pluginDir, cwd, what) {
  const entryUrl = pathToFileURL(path.join(pluginDir, 'dist', 'index.js')).href;
  const script = [
    "const mod = await import(process.env.AGENT_MESH_BETA_ENTRY);",
    "if (mod.name !== 'agent-mesh' || typeof mod.apply !== 'function') {",
    "  throw new Error('unexpected plugin exports');",
    '}',
    "console.log('[pack-beta] smoke ok: ' + mod.name + ' (' + Object.keys(mod).length + ' exports)');",
  ].join('\n');
  const env = { ...process.env, AGENT_MESH_BETA_ENTRY: entryUrl };
  delete env.NODE_PATH;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd,
    env,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.status !== 0) {
    if (result.stderr) process.stderr.write(result.stderr);
    throw new Error(what + ' failed to load outside the repository (missing or wrong vendored dependency)');
  }
}

function smokeTest(stagedPlugin) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-mesh-beta-smoke-'));
  try {
    const tempPlugin = path.join(tempRoot, path.basename(stagedPlugin));
    copyDir(stagedPlugin, tempPlugin);
    assertPluginLoads(tempPlugin, tempRoot, 'staged plugin');
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

/** Name -> { dir, version } of every package vendored under node_modules (scoped ones included). */
function vendoredPackages(nodeModulesDir) {
  const out = new Map();
  for (const entry of fs.readdirSync(nodeModulesDir)) {
    const dirs = entry.startsWith('@')
      ? fs.readdirSync(path.join(nodeModulesDir, entry)).map((child) => path.join(nodeModulesDir, entry, child))
      : [path.join(nodeModulesDir, entry)];
    for (const dir of dirs) {
      const json = readJson(path.join(dir, 'package.json'));
      out.set(json.name, { dir, version: json.version });
    }
  }
  return out;
}

/** Drops repo-only fields and pins every workspace: range to the vendored exact version. */
function publishableManifest(manifest, vendored) {
  const { private: _private, scripts: _scripts, devDependencies: _devDependencies, ...rest } = manifest;
  const dependencies = {};
  for (const [name, range] of Object.entries(rest.dependencies || {})) {
    if (!String(range).startsWith('workspace:')) {
      dependencies[name] = range;
      continue;
    }
    const hit = vendored.get(name);
    if (!hit) throw new Error('workspace dependency ' + name + ' is not vendored');
    dependencies[name] = hit.version;
  }
  return { ...rest, dependencies };
}

/**
 * Turns the staged tree into what a registry install needs: no private flag and no workspace:
 * protocol anywhere, every vendored package an exact-version bundled dependency, plus the
 * repository README/LICENSE so the package page is not empty.
 */
function prepareNpmTree(stagedPlugin, manifest) {
  const vendored = vendoredPackages(path.join(stagedPlugin, 'node_modules'));
  for (const [name, { dir }] of vendored) {
    if (!name.startsWith('@agent-mesh/')) continue;
    const file = path.join(dir, 'package.json');
    fs.writeFileSync(file, JSON.stringify(publishableManifest(readJson(file), vendored), null, 2) + '\n');
  }
  const dependencies = Object.fromEntries(
    [...vendored].map(([name, { version }]) => [name, version]).sort(([a], [b]) => a.localeCompare(b)),
  );
  const npmManifest = {
    ...publishableManifest(manifest, vendored),
    dependencies,
    bundleDependencies: Object.keys(dependencies),
  };
  fs.writeFileSync(path.join(stagedPlugin, 'package.json'), JSON.stringify(npmManifest, null, 2) + '\n');
  for (const doc of ['README.md', 'LICENSE']) {
    const src = path.join(root, doc);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(stagedPlugin, doc));
  }
  if (!fs.existsSync(path.join(root, 'LICENSE'))) {
    console.warn('[pack-npm] WARNING: no LICENSE file at the repository root; add one before publishing.');
  }
  return npmManifest;
}

function gitConfig(key) {
  const result = spawnSync('git', ['config', '--get', key], { cwd: root, encoding: 'utf8', windowsHide: true });
  return result.status === 0 ? result.stdout.trim() : '';
}

/** A path in every spelling a file may carry it: drive dropped, / or \ separators, JSON-escaped \\. */
function pathSpellings(dir) {
  const bare = dir.replace(/^[A-Za-z]:/, '').replaceAll('\\', '/');
  return [bare, bare.replaceAll('/', '\\'), bare.replaceAll('/', '\\\\')];
}

/**
 * What would tie a public tarball to whoever packed it, read from this machine at pack time so
 * none of it is written into the repository: git name and email, the origin remote's GitHub
 * owner, the home directory and this checkout's absolute path. AGENT_MESH_PACK_DENY adds more
 * (comma-separated), such as a private domain.
 */
function identityTerms() {
  const terms = new Set();
  const add = (value, minLength = 4) => {
    const term = value?.trim();
    if (term && term.length >= minLength) terms.add(term);
  };
  add(gitConfig('user.name'));
  add(gitConfig('user.email'));
  const owner = /github\.com[:/]([^/]+)\//i.exec(gitConfig('remote.origin.url'))?.[1];
  if (owner) add('github.com/' + owner);
  for (const dir of [os.homedir(), root]) for (const spelling of pathSpellings(dir)) add(spelling);
  for (const extra of (process.env.AGENT_MESH_PACK_DENY ?? '').split(',')) add(extra, 3);
  return [...terms];
}

function listFiles(dir, base = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listFiles(full, base, out);
    else if (entry.isFile()) out.push(path.relative(base, full));
  }
  return out;
}

/** Fails the pack when any file name or byte of the staged tree matches an identity term (ASCII case ignored). */
function assertNoIdentity(stagedPlugin) {
  const fold = (text) => text.toLowerCase();
  const needles = identityTerms().map((term) => ({ term, bytes: fold(Buffer.from(term, 'utf8').toString('latin1')) }));
  const hits = [];
  for (const file of listFiles(stagedPlugin)) {
    const name = fold(Buffer.from(file, 'utf8').toString('latin1'));
    const body = fold(fs.readFileSync(path.join(stagedPlugin, file)).toString('latin1'));
    for (const { term, bytes } of needles) {
      if (name.includes(bytes) || body.includes(bytes)) hits.push(file.replaceAll('\\', '/') + '  <-  ' + term);
    }
  }
  if (hits.length > 0) {
    throw new Error(
      'the package would carry identifying text; remove it from the source (or the file from the package) and pack again:\n  ' +
        hits.slice(0, 20).join('\n  ') +
        (hits.length > 20 ? '\n  ... ' + (hits.length - 20) + ' more' : ''),
    );
  }
  console.log('[pack-npm] identity scan clean (' + needles.length + ' terms from git config, remote, home and checkout paths)');
}

/** `npm pack` in the staged dir (no spaced paths reach the shell), then moved next to the zip. */
function npmPack(stagedPlugin, outRoot) {
  const npm = isWindows ? 'npm.cmd' : 'npm';
  const result = spawnSync(npm, ['pack', '--json'], {
    cwd: stagedPlugin,
    encoding: 'utf8',
    shell: isWindows,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (result.stderr) process.stderr.write(result.stderr);
    throw new Error('npm pack failed (status ' + (result.status ?? result.signal) + ')');
  }
  const [info] = JSON.parse(result.stdout.slice(result.stdout.indexOf('[')));
  const target = path.join(outRoot, info.filename);
  fs.renameSync(path.join(stagedPlugin, info.filename), target);
  return { tarball: target, files: info.entryCount, unpackedSize: info.unpackedSize };
}

/** What `dsh plugin add <pkg>` does: pnpm add in a fresh directory, then load the installed copy. */
function smokeInstallTarball(tarball, packageName) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-mesh-npm-smoke-'));
  try {
    fs.writeFileSync(path.join(tempRoot, 'package.json'), JSON.stringify({ name: 'agent-mesh-npm-smoke', private: true }) + '\n');
    fs.copyFileSync(tarball, path.join(tempRoot, 'plugin.tgz'));
    run(pnpm, ['add', './plugin.tgz'], { cwd: tempRoot });
    const installed = path.join(tempRoot, 'node_modules', ...packageName.split('/'));
    assertPluginLoads(installed, tempRoot, 'pnpm-installed tarball');
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

function createZip(outRoot, artifactRootName, zipPath) {
  if (fs.existsSync(zipPath)) fs.rmSync(zipPath, { force: true });
  if (isWindows) {
    // Git Bash ships GNU tar which ignores -a and writes tar data; Windows' bsdtar writes real zip.
    const systemTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    const tar = fs.existsSync(systemTar) ? systemTar : 'tar';
    run(tar, ['-a', '-c', '-f', zipPath, '-C', outRoot, artifactRootName]);
    return;
  }
  const probe = spawnSync('zip', ['-v'], { stdio: 'ignore' });
  if (probe.status !== 0) throw new Error('zip is required to build the archive on this platform');
  run('zip', ['-qr', zipPath, artifactRootName], { cwd: outRoot });
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const pluginSrc = path.join(root, 'packages', PLUGIN_DIR);
  const sourceManifest = readJson(path.join(pluginSrc, 'package.json'));
  const version = args.version ?? (args.npm ? sourceManifest.version : nextBeta(sourceManifest.version));
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error('invalid version: ' + version);
  }

  run(pnpm, ['run', 'build']);
  run(pnpm, ['run', 'check:ui']);

  const outRoot = path.resolve(root, args.outDir);
  const artifactRootName = `agent-mesh-${args.npm ? 'npm' : 'beta'}-${version}`;
  const artifactRoot = path.join(outRoot, artifactRootName);
  const pluginDirName = `agent-mesh-dsh-plugin-${version}`;
  const stagedPlugin = path.join(artifactRoot, pluginDirName);
  const zipPath = path.join(outRoot, artifactRootName + '.zip');

  fs.rmSync(artifactRoot, { recursive: true, force: true });
  fs.mkdirSync(stagedPlugin, { recursive: true });

  for (const name of ['dist', 'ui']) {
    copyDir(path.join(pluginSrc, name), path.join(stagedPlugin, name));
  }
  fs.copyFileSync(path.join(pluginSrc, 'cordis.patch.yml'), path.join(stagedPlugin, 'cordis.patch.yml'));

  const manifest = { ...sourceManifest, version };
  fs.writeFileSync(path.join(stagedPlugin, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');

  const nodeModulesDir = path.join(stagedPlugin, 'node_modules');
  for (const depName of Object.keys(manifest.dependencies || {})) {
    if (!depName.startsWith('@agent-mesh/')) throw new Error('unexpected runtime dependency: ' + depName);
    const pkgDirName = depName.slice('@agent-mesh/'.length);
    const depSrc = path.join(root, 'packages', pkgDirName);
    const depManifest = readJson(path.join(depSrc, 'package.json'));
    if (depManifest.name !== depName) throw new Error('dependency folder mismatch for ' + depName);
    const depDest = path.join(nodeModulesDir, '@agent-mesh', pkgDirName);
    fs.mkdirSync(depDest, { recursive: true });
    fs.copyFileSync(path.join(depSrc, 'package.json'), path.join(depDest, 'package.json'));
    copyDir(path.join(depSrc, 'dist'), path.join(depDest, 'dist'));
  }

  const sdkSource = vendorExternal(path.join(root, 'packages', 'acp-core'), '@agentclientprotocol/sdk', nodeModulesDir);
  vendorExternal(sdkSource, 'zod', nodeModulesDir);

  if (!args.npm) {
    fs.writeFileSync(
      path.join(artifactRoot, 'INSTALL-beta.txt'),
      installGuide(version, gitShortCommit(), pluginDirName),
      'utf8',
    );
  }

  if (args.npm) {
    const npmManifest = prepareNpmTree(stagedPlugin, manifest);
    console.log('[pack-npm] verifying staged plugin loads outside the repository...');
    smokeTest(stagedPlugin);
    assertNoIdentity(stagedPlugin);
    const packed = npmPack(stagedPlugin, outRoot);
    console.log('[pack-npm] installing the tarball with pnpm into a scratch directory...');
    smokeInstallTarball(packed.tarball, npmManifest.name);
    console.log('');
    console.log('[pack-npm] tarball: ' + packed.tarball + ' (' + packed.files + ' files, ' + (packed.unpackedSize / 1024 / 1024).toFixed(1) + ' MB unpacked)');
    console.log('[pack-npm] publish (needs npm login; the name must be unclaimed or yours): npm publish "' + packed.tarball + '" --access public');
    console.log('[pack-npm] users then install with: dsh plugin --profile web add ' + npmManifest.name);
    return;
  }

  console.log('[pack-beta] verifying staged plugin loads outside the repository...');
  smokeTest(stagedPlugin);
  createZip(outRoot, artifactRootName, zipPath);

  const zipBytes = fs.statSync(zipPath).size;
  const sha256 = createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
  fs.writeFileSync(zipPath + '.sha256', `${sha256}  ${path.basename(zipPath)}\n`, 'utf8');

  console.log('');
  console.log('[pack-beta] artifact: ' + artifactRoot);
  console.log('[pack-beta] zip:      ' + zipPath + ' (' + (zipBytes / 1024 / 1024).toFixed(1) + ' MB)');
  console.log('[pack-beta] sha256:   ' + sha256);
  console.log('[pack-beta] publish as a private prerelease (optional):');
  console.log(
    `  gh release create v${version} "${zipPath}" --repo <owner>/<private-repo> --prerelease ` +
      `--title "Agent Mesh ${version} (closed beta)"`,
  );
}

try {
  main();
} catch (error) {
  console.error('[pack-beta] FAILED: ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
}
