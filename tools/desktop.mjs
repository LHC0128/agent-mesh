#!/usr/bin/env node
/**
 * pnpm desktop — 增量构建当前工作树中真正变更的包，核对桌面版加载状态，并给出最短生效步骤。
 *
 * 相比旧版全量 `pnpm -r build` 的改进：
 *   1. 按包依赖图与 mtime 增量规划：只重编源码有变更（或依赖已更新）的包，同拓扑波次并行 `tsc`；
 *      未改动依赖包的 dist mtime 保持不动，彻底消除「改一行 UI 却误报必须完全重启 DSH」。
 *   2. UI 仅在 ui/src 新于 ui/client.js 时进程内直接调 esbuild，零 pnpm/shell 子进程开销。
 *   3. 未传 --profile-dir / DSH_PROFILE_DIR 时，只读自动探测 ~/.dsh/profiles/desktop，
 *      并核对 link: 真实指向是否为当前工作树（防止在 Git Worktree 里误以为更新了桌面版）。
 *   4. 磁盘 fresh import 探针与桌面进程启动时刻并行查询。
 *
 * 用法：
 *   pnpm desktop                         增量构建宿主 + 客户端，然后给出结论
 *   pnpm desktop --check                 只核对，不构建
 *   pnpm desktop --host-only             只增量构建宿主包
 *   pnpm desktop --ui-only               只增量构建 ui/client.js
 *   pnpm desktop --force                 强制全量重编全部宿主包 + UI
 *   pnpm desktop --profile-dir <path>    显式指定 profile（默认 DSH_PROFILE_DIR，否则只读探测 desktop）
 *   pnpm desktop --no-profile            跳过 profile 安装态与磁盘加载核对
 *
 * 不做自动重启：那会杀掉当前正在跑的会话；也绝不写入 ~/.dsh/profiles/desktop/。
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { buildUi } from './build-ui.mjs';
import { planDesktopBuild } from './lib/desktop-build-plan.mjs';
import {
  PLUGIN_PACKAGE_DIR,
  PLUGIN_PACKAGE_NAME,
  decideDesktopState,
} from './lib/desktop-status.mjs';

const execFileAsync = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWindows = process.platform === 'win32';
const tscBin = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');

function usageError(message) {
  console.error('[desktop] ' + message);
  console.error(
    '[desktop] 支持：--check、--host-only、--ui-only、--force、--profile-dir <path>、--no-profile。',
  );
  process.exit(1);
}

function parseArgs(argv) {
  const flags = {
    check: false,
    hostOnly: false,
    uiOnly: false,
    force: false,
    noProfile: false,
    profileDir: null,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--check') {
      flags.check = true;
      continue;
    }
    if (arg === '--host-only') {
      flags.hostOnly = true;
      continue;
    }
    if (arg === '--ui-only') {
      flags.uiOnly = true;
      continue;
    }
    if (arg === '--force') {
      flags.force = true;
      continue;
    }
    if (arg === '--no-profile') {
      flags.noProfile = true;
      continue;
    }
    if (arg === '--profile-dir') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) usageError('--profile-dir 需要一个绝对路径。');
      flags.profileDir = value;
      index += 1;
      continue;
    }
    usageError('未知参数 ' + arg + '，拒绝猜测意图。');
  }
  if (flags.hostOnly && flags.uiOnly) {
    usageError('--host-only 与 --ui-only 不能同时指定。');
  }
  return flags;
}

const flags = parseArgs(process.argv.slice(2));

const newestMtime = (dir) => {
  if (!fs.existsSync(dir)) return null;
  let newest = null;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else {
        const stat = fs.statSync(full);
        if (newest === null || stat.mtimeMs > newest) newest = stat.mtimeMs;
      }
    }
  }
  return newest;
};

const mtimeOf = (file) => (fs.existsSync(file) ? fs.statSync(file).mtimeMs : null);

const maxMs = (...values) => {
  let max = null;
  for (const v of values) {
    if (v !== null && (max === null || v > max)) max = v;
  }
  return max;
};

const formatTime = (ms) =>
  ms === null ? '（缺失）' : new Date(ms).toLocaleString('zh-CN', { hour12: false });

const formatList = (items) => (items.length === 0 ? '无' : items.join(', '));

const samePath = (a, b) => {
  const na = path.resolve(a);
  const nb = path.resolve(b);
  return isWindows ? na.toLowerCase() === nb.toLowerCase() : na === nb;
};

const collectWorkspacePackages = () => {
  const packagesDir = path.join(root, 'packages');
  const baseTsconfigMs = mtimeOf(path.join(root, 'tsconfig.base.json'));
  const dirNames = fs
    .readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(packagesDir, entry.name, 'package.json')))
    .map((entry) => entry.name)
    .sort();

  const manifests = new Map();
  const nameToDir = new Map();
  for (const dirName of dirNames) {
    const pkgJsonPath = path.join(packagesDir, dirName, 'package.json');
    const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    manifests.set(dirName, pkgJson);
    if (typeof pkgJson.name === 'string') {
      nameToDir.set(pkgJson.name, dirName);
    }
  }

  return dirNames.map((dirName) => {
    const dir = path.join(packagesDir, dirName);
    const pkgJson = manifests.get(dirName);
    const depFields = { ...(pkgJson.dependencies || {}), ...(pkgJson.devDependencies || {}) };
    const internalDeps = [];
    for (const [depPkgName, depRange] of Object.entries(depFields)) {
      if (typeof depRange === 'string' && depRange.startsWith('workspace:')) {
        const depDir = nameToDir.get(depPkgName);
        if (depDir) internalDeps.push(depDir);
      }
    }
    const srcMs = newestMtime(path.join(dir, 'src'));
    const sourceMs = maxMs(
      srcMs,
      mtimeOf(path.join(dir, 'package.json')),
      mtimeOf(path.join(dir, 'tsconfig.json')),
      baseTsconfigMs,
    );
    const distDir = path.join(dir, 'dist');
    const distMs = newestMtime(distDir);
    const entryExists = fs.existsSync(path.join(distDir, 'index.js'));
    return {
      name: dirName,
      dir,
      internalDeps: internalDeps.sort(),
      sourceMs,
      distMs,
      entryExists,
      stale: !entryExists || distMs === null || (sourceMs !== null && sourceMs > distMs),
    };
  });
};

const runTscPackage = async (pkgName) => {
  const startedAt = performance.now();
  const tsconfigPath = path.join(root, 'packages', pkgName, 'tsconfig.json');
  try {
    await execFileAsync(process.execPath, [tscBin, '-p', tsconfigPath], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
    });
    return { ok: true, pkgName, ms: Math.round(performance.now() - startedAt) };
  } catch (error) {
    const err = /** @type {{ stdout?: string; stderr?: string; message?: string; code?: number }} */ (
      error
    );
    return {
      ok: false,
      pkgName,
      ms: Math.round(performance.now() - startedAt),
      output: [err.stdout, err.stderr].filter(Boolean).join('\n') || err.message || String(error),
      status: typeof err.code === 'number' ? err.code : 1,
    };
  }
};

const resolveReadOnlyProfileDir = () => {
  if (flags.noProfile) return { dir: null, source: 'disabled' };
  if (flags.profileDir) return { dir: flags.profileDir, source: 'flag' };
  if (process.env.DSH_PROFILE_DIR) return { dir: process.env.DSH_PROFILE_DIR, source: 'env' };
  const defaultDesktop = path.join(os.homedir(), '.dsh', 'profiles', 'desktop');
  if (fs.existsSync(path.join(defaultDesktop, 'package.json'))) {
    return { dir: defaultDesktop, source: 'auto' };
  }
  return { dir: null, source: 'missing' };
};

const checkPluginLinkTarget = (profileDir) => {
  const installedDir = path.join(profileDir, 'node_modules', ...PLUGIN_PACKAGE_NAME.split('/'));
  const expectedDir = path.join(root, 'packages', PLUGIN_PACKAGE_DIR);
  if (!fs.existsSync(installedDir) || !fs.existsSync(expectedDir)) {
    return { linkMatched: false, linkMismatch: null };
  }
  try {
    const actual = fs.realpathSync(installedDir);
    const expected = fs.realpathSync(expectedDir);
    if (samePath(actual, expected)) {
      return { linkMatched: true, linkMismatch: null };
    }
    return { linkMatched: false, linkMismatch: { actual, expected } };
  } catch {
    return { linkMatched: false, linkMismatch: null };
  }
};

const readInstallState = async (profileInfo) => {
  if (!profileInfo.dir) {
    const detail =
      profileInfo.source === 'disabled'
        ? '已传入 --no-profile，跳过 profile 安装核对。'
        : '未设置 DSH_PROFILE_DIR、未传 --profile-dir，且未发现 ~/.dsh/profiles/desktop/package.json。';
    return { status: 'skipped', detail };
  }
  const profileDir = profileInfo.dir;
  const verifierPath = path.join(root, 'packages', 'adapters', 'dist', 'profile-install.js');
  if (!fs.existsSync(verifierPath)) {
    return {
      status: 'skipped',
      detail: 'packages/adapters/dist 尚未构建，无法核对安装态；先运行 pnpm desktop。',
    };
  }
  try {
    const verifier = await import(pathToFileURL(verifierPath).href);
    const verification = verifier.verifyProfileBundles({ profileDir });
    const manifest = verifier.readProfileManifest(profileDir);
    const bundleDeclared = manifest.bundles.includes(PLUGIN_PACKAGE_NAME);
    const ok = verification.missing.length === 0 && bundleDeclared;
    const link = ok ? checkPluginLinkTarget(profileDir) : { linkMatched: false, linkMismatch: null };
    return {
      status: ok ? 'ok' : 'missing',
      profileDir,
      profileSource: profileInfo.source,
      dependencyCount: verification.dependencies.length,
      missing: verification.missing,
      bundleDeclared,
      linkMatched: link.linkMatched,
      linkMismatch: link.linkMismatch,
    };
  } catch (error) {
    return {
      status: 'missing',
      profileDir,
      missing: [],
      bundleDeclared: false,
      detail: '读取 profile 失败：' + (error instanceof Error ? error.message : String(error)),
    };
  }
};

const tail = (text, limit = 900) => (text.length <= limit ? text : text.slice(-limit));

// 读取桌面进程启动时刻：宿主代码只在启动/重组时 import，所以这是「进程里的代码有多旧」的上界。
const desktopStartMsAsync = async () => {
  if (!isWindows) return null;
  const script =
    "(Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue | Sort-Object StartTime | Select-Object -First 1).StartTime.ToString('o')";
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', windowsHide: true, timeout: 10000 },
    );
    const text = (stdout ?? '').trim();
    if (text === '') return null;
    const ms = Date.parse(text);
    return Number.isNaN(ms) ? null : ms;
  } catch {
    return null;
  }
};

// 全新 node 进程从 profile 目录 import 插件：模拟「重启后第一次加载」，但不启动宿主。
const probePluginImportAsync = async (profileDir) => {
  const script =
    'import(' +
    JSON.stringify(PLUGIN_PACKAGE_NAME) +
    ').then(' +
    '() => process.exit(0),' +
    '(error) => { console.error(error && (error.stack || error.message) || String(error)); process.exit(1); }' +
    ');';
  try {
    await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: profileDir,
      encoding: 'utf8',
      timeout: 20000,
      windowsHide: true,
    });
    return { status: 'ok' };
  } catch (error) {
    const err = /** @type {{ stderr?: string; stdout?: string; message?: string }} */ (error);
    return {
      status: 'failed',
      detail: tail(err.stderr || err.stdout || err.message || 'import 失败且没有输出'),
    };
  }
};

const describeInstall = (install) => {
  if (install.status === 'ok') {
    const tag = install.profileSource === 'auto' ? '（只读自动探测）' : '';
    const linkNote = install.linkMatched
      ? ' · link → 当前工作树'
      : install.linkMismatch
        ? ' · 警告：指向 ' + install.linkMismatch.actual
        : '';
    return (
      'OK · profile=' +
      install.profileDir +
      tag +
      ' · ' +
      install.dependencyCount +
      ' 个声明依赖可解析' +
      linkNote
    );
  }
  if (install.status === 'missing') return 'FAIL · profile=' + (install.profileDir || '?');
  return '跳过 · ' + (install.detail || '');
};

const describeLoad = (load) => {
  if (load.status === 'ok') return 'OK · 全新 node import 成功';
  if (load.status === 'failed') return 'FAIL · 全新 node import 失败';
  return '跳过';
};

const main = async () => {
  const totalStart = performance.now();
  const pluginDir = path.join(root, 'packages', PLUGIN_PACKAGE_DIR);
  const uiClientPath = path.join(pluginDir, 'ui', 'client.js');
  const uiSrcDir = path.join(pluginDir, 'ui', 'src');

  if (!flags.check) {
    const initialPackages = collectWorkspacePackages();
    const initialUiBuilt = mtimeOf(uiClientPath);
    const initialUiSource = newestMtime(uiSrcDir);
    const plan = planDesktopBuild({
      packages: initialPackages,
      uiSourceMs: initialUiSource,
      uiBuiltMs: initialUiBuilt,
      hostOnly: flags.hostOnly,
      uiOnly: flags.uiOnly,
      force: flags.force,
    });

    if (plan.waves.length === 0 && !plan.buildUi) {
      console.log('[desktop] 增量检查：产物均已是最新，跳过全部构建（0 个宿主包，UI 未变更）。');
    } else {
      for (const wave of plan.waves) {
        const waveResults = await Promise.all(wave.map((pkgName) => runTscPackage(pkgName)));
        const failed = waveResults.find((item) => !item.ok);
        if (failed) {
          console.error('[desktop] 编译失败：' + failed.pkgName);
          if (failed.output) console.error(failed.output.trim());
          console.error('[desktop] 先按上面的报错修源码。');
          process.exitCode = failed.status || 1;
          return;
        }
        const summary = waveResults.map((item) => item.pkgName + ' (' + item.ms + 'ms)').join(', ');
        console.log('[desktop] 编译宿主包：' + summary);
      }

      if (plan.buildUi) {
        const uiStart = performance.now();
        try {
          const outRel = await buildUi({ silent: true });
          console.log(
            '[desktop] 编译客户端：' +
              outRel +
              ' (' +
              Math.round(performance.now() - uiStart) +
              'ms · ' +
              plan.uiReason +
              ')',
          );
        } catch (error) {
          console.error(
            '[desktop] 客户端构建失败：' + (error instanceof Error ? error.message : String(error)),
          );
          process.exitCode = 1;
          return;
        }
      }
    }
  }

  const hostPackages = collectWorkspacePackages();
  const uiBuilt = mtimeOf(uiClientPath);
  const uiSource = newestMtime(uiSrcDir);
  const uiStale = uiBuilt === null || (uiSource !== null && uiSource > uiBuilt);
  const newestHost = hostPackages.reduce((max, row) => Math.max(max, row.distMs ?? 0), 0);

  const profileInfo = resolveReadOnlyProfileDir();
  const install = await readInstallState(profileInfo);
  const shouldProbeImport = install.status === 'ok' && !install.linkMismatch;
  const [load, started] = await Promise.all([
    shouldProbeImport
      ? probePluginImportAsync(install.profileDir)
      : Promise.resolve({
          status: 'skipped',
          detail: install.linkMismatch
            ? 'profile 插件指向其他目录，跳过磁盘加载探针'
            : '安装态未通过，跳过磁盘加载探针',
        }),
    desktopStartMsAsync(),
  ]);

  const postPlan = planDesktopBuild({
    packages: hostPackages,
    uiSourceMs: uiSource,
    uiBuiltMs: uiBuilt,
  });

  const state = decideDesktopState({
    install,
    build: { stale: postPlan.hostPackages, uiStale },
    load,
    startedMs: started,
    hostPackages: hostPackages.map((row) => ({ name: row.name, builtMs: row.distMs })),
    uiBuiltMs: uiBuilt,
  });

  const totalMs = Math.round(performance.now() - totalStart);
  console.log('');
  console.log('[desktop] 1/4 安装态      ' + describeInstall(install));
  console.log(
    '[desktop] 2/4 产物       宿主 dist 最新 ' +
      formatTime(newestHost === 0 ? null : newestHost) +
      '（' +
      hostPackages.length +
      ' 个包） · client.js ' +
      formatTime(uiBuilt),
  );
  console.log('[desktop] 3/4 磁盘加载    ' + describeLoad(load));
  console.log('[desktop] 4/4 运行态     进程启动 ' + formatTime(started));
  console.log('');
  console.log('[desktop] 结论：' + state.headline);
  for (const reason of state.reasons) console.log('  原因：' + reason);
  if (state.steps.length > 0) {
    console.log('  下一步：');
    for (const step of state.steps) console.log('    - ' + step);
  }
  if (state.ahead.dependencies.length > 0) {
    console.log('  依赖包超前：' + formatList(state.ahead.dependencies));
  }
  console.log('[desktop] 总耗时 ' + totalMs + 'ms');
  process.exitCode = state.ok ? 0 : 1;
};

await main();
