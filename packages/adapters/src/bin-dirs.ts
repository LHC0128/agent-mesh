import * as fs from 'node:fs';
import path from 'node:path';
import { existsFile, findInPath } from './helpers.js';
import type { AdapterDiscoveryContext } from './types.js';

/**
 * Where the official install routes put user-level executables: npm/pnpm/bun/volta globals,
 * Node version managers, Scoop/WinGet/Homebrew and the ~/.local/bin native installers. A CLI
 * installed one of these ways is found here even when the host was started without the user's
 * shell PATH (a macOS desktop app, a Windows service, a terminal opened before the install).
 */

function envValue(env: NodeJS.ProcessEnv, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = env[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

function expandHome(value: string, homeDir: string): string {
  if (value === '~') return homeDir;
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(homeDir, value.slice(2));
  return value;
}

/** `prefix=` in ~/.npmrc: where `npm install -g` puts bins after `npm config set prefix <dir>`. */
export function readNpmrcPrefix(homeDir: string): string | undefined {
  const file = path.join(homeDir, '.npmrc');
  if (!existsFile(file)) return undefined;
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    // An unreadable ~/.npmrc only removes this one candidate directory; the others still apply.
    return undefined;
  }
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*prefix\s*=\s*(.+?)\s*$/.exec(line);
    const raw = match?.[1]?.replace(/^["']|["']$/g, '');
    if (raw) return expandHome(raw, homeDir);
  }
  return undefined;
}

/** `~/.nvm/versions/node/<v>/bin`, newest first: a GUI host never sources nvm.sh. */
function nvmBinDirs(ctx: AdapterDiscoveryContext): string[] {
  const nvmDir = envValue(ctx.env, 'NVM_DIR') ?? path.join(ctx.homeDir, '.nvm');
  const versionsDir = path.join(nvmDir, 'versions', 'node');
  let entries: string[];
  try {
    entries = fs.readdirSync(versionsDir);
  } catch {
    // No nvm installation: nothing to add.
    return [];
  }
  const parse = (name: string): number[] => name.replace(/^v/, '').split('.').map((part) => Number(part) || 0);
  return entries
    .filter((name) => /^v?\d+\.\d+\.\d+/.test(name))
    .sort((a, b) => {
      const [pa, pb] = [parse(a), parse(b)];
      for (let i = 0; i < 3; i += 1) {
        const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
        if (diff !== 0) return diff;
      }
      return 0;
    })
    .map((name) => path.join(versionsDir, name, 'bin'));
}

/** User-level global bin directories for the context's platform, most specific first. */
export function globalBinDirs(ctx: AdapterDiscoveryContext): string[] {
  const { env, homeDir, localAppData } = ctx;
  const npmPrefix = envValue(env, 'npm_config_prefix', 'NPM_CONFIG_PREFIX') ?? readNpmrcPrefix(homeDir);
  const pnpmHome = envValue(env, 'PNPM_HOME');
  const voltaHome = envValue(env, 'VOLTA_HOME');
  const dirs: (string | undefined)[] = [];
  if (ctx.platform === 'win32') {
    const appData = envValue(env, 'APPDATA') ?? path.join(homeDir, 'AppData', 'Roaming');
    const fnmDir = envValue(env, 'FNM_DIR') ?? path.join(appData, 'fnm');
    dirs.push(
      npmPrefix,
      path.join(appData, 'npm'),
      pnpmHome,
      path.join(localAppData, 'pnpm'),
      voltaHome ? path.join(voltaHome, 'bin') : path.join(localAppData, 'Volta', 'bin'),
      envValue(env, 'NVM_SYMLINK'),
      path.join(fnmDir, 'aliases', 'default'),
      path.join(homeDir, '.bun', 'bin'),
      path.join(envValue(env, 'SCOOP') ?? path.join(homeDir, 'scoop'), 'shims'),
      path.join(localAppData, 'Microsoft', 'WinGet', 'Links'),
      path.join(homeDir, '.local', 'bin'),
    );
  } else {
    const isMac = ctx.platform === 'darwin';
    const dataHome = envValue(env, 'XDG_DATA_HOME') ?? path.join(homeDir, '.local', 'share');
    const fnmDir =
      envValue(env, 'FNM_DIR') ??
      (isMac ? path.join(homeDir, 'Library', 'Application Support', 'fnm') : path.join(dataHome, 'fnm'));
    dirs.push(
      npmPrefix ? path.join(npmPrefix, 'bin') : undefined,
      path.join(homeDir, '.npm-global', 'bin'),
      pnpmHome,
      isMac ? path.join(homeDir, 'Library', 'pnpm') : path.join(dataHome, 'pnpm'),
      path.join(voltaHome ?? path.join(homeDir, '.volta'), 'bin'),
      envValue(env, 'NVM_BIN'),
      ...nvmBinDirs(ctx),
      path.join(fnmDir, 'aliases', 'default', 'bin'),
      path.join(homeDir, '.bun', 'bin'),
      path.join(homeDir, '.local', 'bin'),
      path.join(homeDir, 'bin'),
      isMac ? '/opt/homebrew/bin' : '/home/linuxbrew/.linuxbrew/bin',
      '/usr/local/bin',
    );
  }
  return [...new Set(dirs.filter((dir): dir is string => Boolean(dir)))];
}

/** File names a bare executable name takes on the platform (`.exe` binaries and npm `.cmd` shims on Windows). */
export function executableFileNames(names: readonly string[], platform: NodeJS.Platform): string[] {
  return platform === 'win32' ? names.flatMap((name) => [`${name}.exe`, `${name}.cmd`]) : [...names];
}

/**
 * Every place an executable may live, in lookup order: the first PATH hit (the user's own choice),
 * then the agent's native install locations, then the global bin directories. Deduplicated.
 */
export function executableCandidates(
  names: readonly string[],
  ctx: AdapterDiscoveryContext,
  nativeLocations: readonly string[] = [],
): string[] {
  const fileNames = executableFileNames(names, ctx.platform);
  const candidates = [
    findInPath(fileNames, ctx.env) ?? '',
    ...nativeLocations,
    ...globalBinDirs(ctx).flatMap((dir) => fileNames.map((fileName) => path.join(dir, fileName))),
  ];
  return [...new Set(candidates.filter(Boolean))];
}
