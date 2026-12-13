#!/usr/bin/env node
/**
 * pnpm desktop — 把当前工作树构建成桌面版能直接加载的产物，并说明下一步要不要重载。
 *
 * 背景：desktop profile 用 `link:` 指向本仓库，宿主进程只在启动/重组时 import
 * dist/index.js，浏览器只读 ui/client.js。改完源码必须 (1) 构建，(2) 让进程重载；
 * 漏掉任一步的现象完全一样（界面没变化），所以这里把两件事都显式打出来。
 *
 * 用法：
 *   pnpm desktop              构建宿主 + 客户端，然后核对新鲜度
 *   pnpm desktop --check      只核对，不构建
 *   pnpm desktop --host-only  只构建宿主（只改了 packages/<pkg>/src 下的 TS）
 *
 * 不做自动重启：那会杀掉当前正在跑的会话（本命令通常就在该进程里执行）。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWindows = process.platform === 'win32';
const pnpm = isWindows ? 'pnpm.cmd' : 'pnpm';
const flags = new Set(process.argv.slice(2));
const checkOnly = flags.has('--check');
const hostOnly = flags.has('--host-only');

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

// 读取桌面进程启动时刻：宿主代码只在启动时 import，所以这是「进程里的代码有多旧」的上界。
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

const main = () => {
  if (!checkOnly) {
    if (!run(pnpm, ['run', 'build'])) return;
    if (!hostOnly && !run(pnpm, ['run', 'build:ui'])) return;
  }

  const packagesDir = path.join(root, 'packages');
  const hostRows = [];
  for (const name of fs.readdirSync(packagesDir)) {
    const dir = path.join(packagesDir, name);
    const distDir = path.join(dir, 'dist');
    if (!fs.existsSync(distDir)) continue;
    const built = newestMtime(distDir);
    const source = newestMtime(path.join(dir, 'src'));
    hostRows.push({
      name,
      built,
      stale: built !== null && source !== null && source > built,
    });
  }

  const pluginDir = path.join(packagesDir, 'dsh-plugin-agent-mesh');
  const uiBuilt = mtimeOf(path.join(pluginDir, 'ui', 'client.js'));
  const uiSource = newestMtime(path.join(pluginDir, 'ui', 'src'));
  const uiStale = uiBuilt !== null && uiSource !== null && uiSource > uiBuilt;
  const newestHost = hostRows.reduce((max, row) => Math.max(max, row.built ?? 0), 0);
  const newestArtifact = Math.max(newestHost, uiBuilt ?? 0);
  const started = desktopStartMs();

  const staleHost = hostRows.filter((row) => row.stale).map((row) => row.name);

  console.log('');
  console.log('[desktop] 产物新鲜度');
  console.log('  宿主 dist         ' + formatTime(newestHost === 0 ? null : newestHost) + '（' + hostRows.length + ' 个包）');
  console.log('  客户端 client.js   ' + formatTime(uiBuilt));
  console.log('  桌面进程启动       ' + formatTime(started));

  let failed = false;
  if (staleHost.length > 0) {
    failed = true;
    console.error('[desktop] 源码比产物新：' + staleHost.join(', '));
  }
  if (uiStale) {
    failed = true;
    console.error('[desktop] ui/src 比 ui/client.js 新，客户端产物过期。');
  }

  console.log('');
  if (failed) {
    console.error('[desktop] 结论：产物不完整，去掉 --check 再跑一次 pnpm desktop。');
    process.exitCode = 1;
  } else if (started !== null && started < newestArtifact) {
    console.log('[desktop] 结论：产物 (%s) 比进程 (%s) 新 —— 当前进程跑的是旧代码，需要重载。', formatTime(newestArtifact), formatTime(started));
  } else if (started !== null) {
    console.log('[desktop] 结论：进程启动晚于产物，构建内容已进入进程；界面仍旧就先刷新页面。');
  } else {
    console.log('[desktop] 结论：没检测到桌面进程，无法判断进程新旧；启动后按需重载即可。');
  }
  console.log('  重载宿主：完全退出 DeepSeek Harness 再启动（宿主代码只在启动/重组时 import）。');
  console.log('            或在插件页把 Agent Mesh 这行关掉再打开（该安装启用 HMR 时免重启）。');
  console.log('  重载客户端：刷新页面。若你刚在插件页重载过，上面「需要重载」可以忽略——脚本只能看进程启动时间。');
};

main();
