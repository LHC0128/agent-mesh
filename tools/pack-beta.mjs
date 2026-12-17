#!/usr/bin/env node
/**
 * Closed-beta kit: a self-contained plugin directory with every runtime dependency vendored as
 * real directories (no symlinks, no pnpm workspace needed on the tester machine), plus a zip
 * that can be attached to a private GitHub Release.
 *
 *   pnpm pack:beta [--version 0.4.0-beta.1] [--out dist-beta]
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
  const args = { version: null, outDir: 'dist-beta' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (arg === '--version') {
      args.version = argv[i + 1];
      if (!args.version) throw new Error('--version needs a value');
      i += 1;
    } else if (arg === '--out') {
      args.outDir = argv[i + 1];
      if (!args.outDir) throw new Error('--out needs a value');
      i += 1;
    } else {
      throw new Error('unknown argument: ' + arg + ' (supported: --version, --out)');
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
    '',
    '卸载',
    '- dsh plugin --profile web remove @agent-mesh/dsh-plugin-agent-mesh',
    '',
  ];
  return lines.filter((line) => line !== null).join('\r\n');
}

function smokeTest(stagedPlugin) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-mesh-beta-smoke-'));
  try {
    const tempPlugin = path.join(tempRoot, path.basename(stagedPlugin));
    copyDir(stagedPlugin, tempPlugin);
    const entryUrl = pathToFileURL(path.join(tempPlugin, 'dist', 'index.js')).href;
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
      cwd: tempRoot,
      env,
      encoding: 'utf8',
      windowsHide: true,
    });
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.status !== 0) {
      if (result.stderr) process.stderr.write(result.stderr);
      throw new Error('staged plugin failed to load outside the repository (missing or wrong vendored dependency)');
    }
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
  const version = args.version ?? nextBeta(sourceManifest.version);
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error('invalid version: ' + version);
  }

  run(pnpm, ['run', 'build']);
  run(pnpm, ['run', 'check:ui']);

  const outRoot = path.resolve(root, args.outDir);
  const artifactRootName = `agent-mesh-beta-${version}`;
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

  fs.writeFileSync(
    path.join(artifactRoot, 'INSTALL-beta.txt'),
    installGuide(version, gitShortCommit(), pluginDirName),
    'utf8',
  );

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
