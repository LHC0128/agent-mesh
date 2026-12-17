/**
 * `pnpm web` / `pnpm desktop` 的宿主目标：哪个 profile、哪个进程、怎么重启。纯函数，不碰进程或文件。
 *
 * dsh web 与桌面 GUI 是同一个可执行文件 "DeepSeek Harness.exe"，只按进程名取最早启动的那个，
 * 会把桌面 GUI、dsh web、隔离验证实例（--profile agent-mesh）混为一谈。这里按命令行区分：
 *   web     = `... cli.js [web] ...`，profile 为 web（未传 --profile 时 dsh web 默认用 web）
 *   desktop = 不带 cli.js / runner.js / --type= 的主进程
 */

export const HOST_TARGETS = {
  web: {
    id: 'web',
    label: 'dsh web',
    profile: 'web',
    stop: (host) =>
      '在运行 dsh web 的终端按 Ctrl+C 停止' +
      (host?.pid ? '（或 taskkill /PID ' + host.pid + ' /T /F）' : '') +
      '，确认端口已释放。',
    start: (host) =>
      host?.restartCommand ? '用原命令重启：' + host.restartCommand : '用原来的 dsh web 命令重启。',
  },
  desktop: {
    id: 'desktop',
    label: 'DeepSeek Harness 桌面版',
    profile: 'desktop',
    stop: () => '完全退出 DeepSeek Harness（含托盘），确认任务管理器里没有桌面版 "DeepSeek Harness.exe"。',
    start: () => '重新启动 DeepSeek Harness 桌面版。',
  },
};

export function resolveHostTarget(id) {
  const target = HOST_TARGETS[id];
  if (!target) throw new Error('未知宿主目标 ' + id + '：只支持 ' + Object.keys(HOST_TARGETS).join(' / ') + '。');
  return target;
}

/** Splits a Windows command line into argv, honouring double quotes. */
export function splitCommandLine(commandLine) {
  const out = [];
  let current = '';
  let quoted = false;
  let started = false;
  for (const ch of String(commandLine ?? '')) {
    if (ch === '"') {
      quoted = !quoted;
      started = true;
      continue;
    }
    if (!quoted && /\s/.test(ch)) {
      if (started) out.push(current);
      current = '';
      started = false;
      continue;
    }
    current += ch;
    started = true;
  }
  if (started) out.push(current);
  return out;
}

const isCliScript = (arg) => /[\\/]cli\.js$/i.test(arg);
// Flags whose next argv entry is their value, so it can never be read as the subcommand.
const VALUE_FLAGS = new Set(['--profile', '--patch', '--port', '--host', '--public-url', '--trusted-host', '--cwd']);
const quoteArg = (arg) => (arg === '' || /[\s"]/.test(arg) ? '"' + arg.replace(/"/g, '\\"') + '"' : arg);

/** Classifies one "DeepSeek Harness.exe" command line; null for helper/child processes. */
export function classifyHostCommand(commandLine) {
  const argv = splitCommandLine(commandLine);
  if (argv.some((arg) => arg.startsWith('--type=') || /[\\/]runner\.js$/i.test(arg))) return null;
  const cliIndex = argv.findIndex(isCliScript);
  if (cliIndex < 0) return { kind: 'desktop', profile: 'desktop', args: [] };
  const args = argv.slice(cliIndex + 1);
  let profile = null;
  let subcommand = null;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--profile') {
      profile = args[i + 1] ?? null;
      i += 1;
    } else if (VALUE_FLAGS.has(arg)) {
      i += 1;
    } else if (arg.startsWith('--profile=')) {
      profile = arg.slice('--profile='.length);
    } else if (!arg.startsWith('-') && subcommand === null) {
      subcommand = arg;
      break;
    }
  }
  if (subcommand !== null && subcommand !== 'web') return null;
  return { kind: 'web', profile: profile ?? 'web', args };
}

/**
 * Picks the earliest process serving `targetId` with its own profile.
 * @param {'web'|'desktop'} targetId
 * @param {{pid: number, startMs: number|null, commandLine: string}[]} processes
 * @returns {{pid: number, startMs: number, restartCommand: string|null, count: number}|null}
 */
export function pickHostProcess(targetId, processes) {
  const target = resolveHostTarget(targetId);
  const matches = [];
  for (const proc of processes) {
    if (proc.startMs === null || Number.isNaN(proc.startMs)) continue;
    const info = classifyHostCommand(proc.commandLine);
    if (!info || info.kind !== target.id || info.profile !== target.profile) continue;
    matches.push({ proc, info });
  }
  if (matches.length === 0) return null;
  matches.sort((a, b) => a.proc.startMs - b.proc.startMs);
  const { proc, info } = matches[0];
  return {
    pid: proc.pid,
    startMs: proc.startMs,
    restartCommand: info.kind === 'web' ? ['dsh', ...info.args].map(quoteArg).join(' ') : null,
    count: matches.length,
  };
}
