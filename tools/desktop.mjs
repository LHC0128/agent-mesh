#!/usr/bin/env node
/**
 * pnpm desktop — 把当前工作树构建成桌面版能直接加载的产物，并回答「还差哪一步」。
 *
 * 背景：desktop profile 用 `link:` 指向本仓库；宿主只在启动/重组时 import dist/index.js，
 * 浏览器只读 ui/client.js。只比「进程启动时间 vs 产物时间」会把三类不同故障混成一句
 * 「需要重载」：profile 根本没装、产物与源码不一致、依赖模块已被旧进程缓存。
 * 这里按顺序核对并分开给结论：
 *   1. 安装态：profile 是否声明并解析这个插件（读 DSH_PROFILE_DIR，或 --profile-dir）
 *   2. 产物：每个宿主包的 src/dist 与 ui/src vs ui/client.js
 *   3. 磁盘加载：从 profile 目录用全新 node import 一次插件模块
 *   4. 运行态：进程启动时间 vs 各包产物，决定「刷新 / 热重载 / 完全重启」
 * 判定逻辑在 tools/lib/desktop-status.mjs，测试在 tools/tests/desktop-status.test.mjs。
 *
 * 用法：
 *   pnpm desktop                         构建宿主 + 客户端，然后给出结论
 *   pnpm desktop --check                 只核对，不构建
 *   pnpm desktop --host-only             只构建宿主（只改了 packages/<pkg>/src 下的 TS）
 *   pnpm desktop --profile-dir <path>    指定 profile（默认取 DSH_PROFILE_DIR）
 *
 * 不做自动重启：那会杀掉当前正在跑的会话（本命令通常就在该进程里执行）。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  PLUGIN_PACKAGE_DIR,
  PLUGIN_PACKAGE_NAME,
  decideDesktopState,
} from './lib/desktop-status.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWindows = process.platform === 'win32';
const pnpm = isWindows ? 'pnpm.cmd' : 'pnpm';

function usageError(message) {
  console.error('[desktop] ' + message);
  console.error('[desktop] 支持：--check、--host-only、--profile-dir <path>。');
  process.exit(1);
}

function parseArgs(argv) {
  const flags = { check: false, hostOnly: false, profileDir: null };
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
    if (arg === '--profile-dir') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) usageError('--profile-dir 需要一个绝对路径。');
      flags.profileDir = value;
      index += 1;
      continue;
    }
    usageError('未知参数 ' + arg + '，拒绝猜测意图。');
  }
  return flags;
}

const flags = parseArgs(process.argv.slice(2));

const run = (command, commandArgs) => {
  console.log('[desktop] $ ' + [command, ...commandArgs].join(' '));
  const result = spawnSync(command, commandArgs, {
    stdio: 'inherit',
    cwd: root,
    env: process.env,
    shell: isWindows && command === pnpm,
    windowsHide: true,
  });
  if (result.status !== 0) {
    console.error('[desktop] 构建失败，先按上面的报错修源码。');
    process.exitCode = result.status ?? 1;
    return false;
  }
  return true;
};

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

const formatTime = (ms) =>
  ms === null ? '（缺失）' : new Date(ms).toLocaleString('zh-CN', { hour12: false });

const formatList = (items) => (items.length === 0 ? '无' : items.join(', '));

// 读取桌面进程启动时刻：宿主代码只在启动/重组时 import，所以这是「进程里的代码有多旧」的上界。
const desktopStartMs = () => {
  if (!isWindows) return null;
  const script =
    "(Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue | Sort-Object StartTime | Select-Object -First 1).StartTime.ToString('o')";
  const result = spawnSync(
    'powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
    { encoding: 'utf8', windowsHide: true },
  );
  const text = (result.stdout ?? '').trim();
  if (result.status !== 0 || text === '') return null;
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : ms;
};

const collectHostPackages = () => {
  const packagesDir = path.join(root, 'packages');
  const rows = [];
  for (const name of fs.readdirSync(packagesDir)) {
    const dir = path.join(packagesDir, name);
    const distDir = path.join(dir, 'dist');
    if (!fs.existsSync(distDir)) continue;
    const builtMs = newestMtime(distDir);
    const sourceMs = newestMtime(path.join(dir, 'src'));
    rows.push({
      name,
      builtMs,
      sourceMs,
      stale: builtMs !== null && sourceMs !== null && sourceMs > builtMs,
    });
  }
  return rows;
};

const readInstallState = async (profileDir) => {
  if (!profileDir) {
    return {
      status: 'skipped',
      detail: '未设置 DSH_PROFILE_DIR，也没有传 --profile-dir <path>；跳过 profile 安装核对。',
    };
  }
  const verifierPath = path.join(root, 'packages', 'adapters', 'dist', 'profile-install.js');
  if (!fs.existsSync(verifierPath)) {
    return {
      status: 'skipped',
      detail: 'packages/adapters/dist 尚未构建，无法核对安装态；先 pnpm run build。',
    };
  }
  try {
    const verifier = await import(pathToFileURL(verifierPath).href);
    const verification = verifier.verifyProfileBundles({ profileDir });
    const manifest = verifier.readProfileManifest(profileDir);
    const bundleDeclared = manifest.bundles.includes(PLUGIN_PACKAGE_NAME);
    const ok = verification.missing.length === 0 && bundleDeclared;
    return {
      status: ok ? 'ok' : 'missing',
      profileDir,
      dependencyCount: verification.dependencies.length,
      missing: verification.missing,
      bundleDeclared,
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

// 全新 node 进程从 profile 目录 import 插件：模拟「重启后第一次加载」，但不启动宿主。
const probePluginImport = (profileDir) => {
  const script =
    "import(" + JSON.stringify(PLUGIN_PACKAGE_NAME) + ").then(" +
    "() => process.exit(0)," +
    "(error) => { console.error(error && (error.stack || error.message) || String(error)); process.exit(1); }" +
    ");";
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: profileDir,
    encoding: 'utf8',
    timeout: 20000,
    windowsHide: true,
  });
  if (result.error) return { status: 'failed', detail: result.error.message };
  if (result.status !== 0) {
    return { status: 'failed', detail: tail(result.stderr || result.stdout || 'import 失败且没有输出') };
  }
  return { status: 'ok' };
};

const describeInstall = (install) => {
  if (install.status === 'ok') {
    return 'OK · profile=' + install.profileDir + ' · ' + install.dependencyCount + ' 个声明依赖可解析';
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
  if (!flags.check) {
    if (!run(pnpm, ['run', 'build'])) return;
    if (!flags.hostOnly && !run(pnpm, ['run', 'build:ui'])) return;
  }

  const hostPackages = collectHostPackages();
  const pluginDir = path.join(root, 'packages', PLUGIN_PACKAGE_DIR);
  const uiBuilt = mtimeOf(path.join(pluginDir, 'ui', 'client.js'));
  const uiSource = newestMtime(path.join(pluginDir, 'ui', 'src'));
  const uiStale = uiBuilt !== null && uiSource !== null && uiSource > uiBuilt;
  const newestHost = hostPackages.reduce((max, row) => Math.max(max, row.builtMs ?? 0), 0);

  const profileDir = flags.profileDir || process.env.DSH_PROFILE_DIR || null;
  const install = await readInstallState(profileDir);
  const load =
    install.status === 'ok'
      ? probePluginImport(install.profileDir)
      : { status: 'skipped', detail: '安装态未通过，跳过磁盘加载探针' };
  const started = desktopStartMs();

  const state = decideDesktopState({
    install,
    build: { stale: hostPackages.filter((row) => row.stale).map((row) => row.name), uiStale },
    load,
    startedMs: started,
    hostPackages: hostPackages.map((row) => ({ name: row.name, builtMs: row.builtMs })),
    uiBuiltMs: uiBuilt,
  });

  console.log('');
  console.log('[desktop] 1/4 安装态      ' + describeInstall(install));
  console.log(
    '[desktop] 2/4 产物       宿主 dist 最新 ' +
      formatTime(newestHost === 0 ? null : newestHost) +
      '（' + hostPackages.length + ' 个包） · client.js ' +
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
  process.exitCode = state.ok ? 0 : 1;
};

await main();
