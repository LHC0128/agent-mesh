import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AcpAdapterTier, AcpAgentId, AcpLaunchSpec } from '@agent-mesh/acp-core';

export interface DiscoveredAcpAdapter {
  id: AcpAgentId;
  title: string;
  tier: AcpAdapterTier;
  primary: boolean;
  found: boolean;
  spec?: AcpLaunchSpec;
  searchedPaths: string[];
  notes?: string;
}

function existsFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function existsPath(targetPath: string): boolean {
  try {
    fs.statSync(targetPath);
    return true;
  } catch {
    return false;
  }
}

function findInPath(names: string[]): string | undefined {
  const rawPath = process.env.PATH ?? '';
  const dirs = rawPath.split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (existsFile(candidate)) return candidate;
    }
  }
  return undefined;
}

function firstExisting(candidates: string[]): string | undefined {
  for (const candidate of candidates) {
    if (candidate && existsFile(candidate)) return candidate;
  }
  return undefined;
}

export function discoverDshAdapter(): DiscoveredAcpAdapter {
  const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
  const dshAppDir = path.join(localAppData, 'Programs', 'DeepSeek Harness');
  const electronExe = path.join(dshAppDir, 'DeepSeek Harness.exe');
  const appAsar = path.join(dshAppDir, 'resources', 'app.asar');
  const cliJs = path.join(
    appAsar,
    'dsh',
    'node_modules',
    '@deepseek-ai',
    'dsh-desktop-host',
    'lib',
    'cli.js',
  );
  const cmdFallback = path.join(dshAppDir, 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd');
  const pathFallback = findInPath(process.platform === 'win32' ? ['dsh.cmd', 'dsh.exe', 'dsh'] : ['dsh']);

  const searchedPaths = [electronExe, appAsar, cmdFallback, ...(pathFallback ? [pathFallback] : [])];

  if (process.platform === 'win32' && existsFile(electronExe) && existsPath(appAsar)) {
    return {
      id: 'dsh',
      title: 'DeepSeek Harness (ACP)',
      tier: 'native-acp',
      primary: true,
      found: true,
      searchedPaths,
      spec: {
        id: 'dsh',
        title: 'DeepSeek Harness (ACP)',
        tier: 'native-acp',
        command: electronExe,
        args: ['--expose-internals', cliJs, '--profile', 'acp'],
        env: { ELECTRON_RUN_AS_NODE: '1' },
        notes: 'Direct ELECTRON_RUN_AS_NODE launch (avoids cmd.exe wrapper).',
      },
    };
  }

  const fallback = firstExisting([cmdFallback, pathFallback ?? '']);
  if (fallback) {
    return {
      id: 'dsh',
      title: 'DeepSeek Harness (ACP)',
      tier: 'native-acp',
      primary: true,
      found: true,
      searchedPaths,
      spec: {
        id: 'dsh',
        title: 'DeepSeek Harness (ACP)',
        tier: 'native-acp',
        command: fallback,
        args: ['--profile', 'acp'],
      },
    };
  }

  return {
    id: 'dsh',
    title: 'DeepSeek Harness (ACP)',
    tier: 'native-acp',
    primary: true,
    found: false,
    searchedPaths,
  };
}

export function discoverQoderAdapter(): DiscoveredAcpAdapter {
  const home = os.homedir();
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(home, '.qoder-cn', 'bin', 'qoderclicn', 'qoderclicn.exe'),
          path.join(home, '.qoder-cn', 'bin', 'qoderclicn.exe'),
          findInPath(['qoderclicn.exe', 'qoderclicn.cmd', 'qodercli.exe']) ?? '',
        ]
      : [
          path.join(home, '.qoder-cn', 'bin', 'qoderclicn', 'qoderclicn'),
          findInPath(['qoderclicn', 'qodercli']) ?? '',
        ];

  const searchedPaths = candidates.filter(Boolean);
  const command = firstExisting(searchedPaths);

  if (!command) {
    return {
      id: 'qoder',
      title: 'Qoder CLI CN',
      tier: 'native-acp',
      primary: true,
      found: false,
      searchedPaths,
    };
  }

  return {
    id: 'qoder',
    title: 'Qoder CLI CN',
    tier: 'native-acp',
    primary: true,
    found: true,
    searchedPaths,
    spec: {
      id: 'qoder',
      title: 'Qoder CLI CN',
      tier: 'native-acp',
      command,
      args: ['--acp'],
      notes: 'Native tools enabled (never passes --tools "").',
    },
  };
}

export function discoverAntigravityAdapter(): DiscoveredAcpAdapter {
  const home = os.homedir();
  const localAppData = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local');
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(localAppData, 'agy', 'bin', 'agy.exe'),
          path.join(localAppData, 'Programs', 'Antigravity', 'bin', 'agy.exe'),
          'D:\\AntigravityCLI\\bin\\agy.exe',
          findInPath(['agy.exe', 'agy.cmd']) ?? '',
        ]
      : [
          path.join(home, '.local', 'bin', 'agy'),
          '/usr/local/bin/agy',
          findInPath(['agy']) ?? '',
        ];

  const searchedPaths = candidates.filter(Boolean);
  const command = firstExisting(searchedPaths);

  if (!command) {
    return {
      id: 'antigravity',
      title: 'Antigravity CLI (agy)',
      tier: 'native-acp',
      primary: true,
      found: false,
      searchedPaths,
    };
  }

  return {
    id: 'antigravity',
    title: 'Antigravity CLI (agy)',
    tier: 'native-acp',
    primary: true,
    found: true,
    searchedPaths,
    spec: {
      id: 'antigravity',
      title: 'Antigravity CLI (agy)',
      tier: 'native-acp',
      command,
      args: ['acp', '--stdio'],
      env: { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
      notes: 'Uses real HOME and default customizations; disables background auto-updater.',
    },
  };
}

export function discoverOptionalAdapter(
  id: 'codex' | 'claude',
  title: string,
  binNames: string[],
): DiscoveredAcpAdapter {
  const found = findInPath(binNames);
  return {
    id,
    title,
    tier: 'official-acp-adapter',
    primary: false,
    found: Boolean(found),
    searchedPaths: found ? [found] : [],
    ...(found
      ? {
          spec: {
            id,
            title,
            tier: 'official-acp-adapter',
            command: found,
            args: [],
          },
        }
      : {}),
  };
}

function scanAllAdapters(): DiscoveredAcpAdapter[] {
  return [
    discoverDshAdapter(),
    discoverQoderAdapter(),
    discoverAntigravityAdapter(),
    discoverOptionalAdapter(
      'codex',
      'Codex (codex-acp)',
      process.platform === 'win32' ? ['codex-acp.exe', 'codex-acp.cmd'] : ['codex-acp'],
    ),
    discoverOptionalAdapter(
      'claude',
      'Claude Code (claude-agent-acp)',
      process.platform === 'win32'
        ? ['claude-agent-acp.exe', 'claude-agent-acp.cmd']
        : ['claude-agent-acp'],
    ),
  ];
}

export interface DiscoverCacheStats {
  ttlMs: number;
  cached: boolean;
  ageMs: number | null;
  hits: number;
  misses: number;
  invalidations: number;
}

const DEFAULT_DISCOVER_TTL_MS = 60_000;

interface DiscoverSnapshot {
  entries: DiscoveredAcpAdapter[];
  storedAt: number;
}

let snapshot: DiscoverSnapshot | undefined;
let ttlMs = DEFAULT_DISCOVER_TTL_MS;
let hits = 0;
let misses = 0;
let invalidations = 0;

/**
 * A cached entry is shared by every caller, so it is frozen: mutating it would
 * silently corrupt later reads.
 */
function freezeAdapter(entry: DiscoveredAcpAdapter): DiscoveredAcpAdapter {
  if (entry.spec) {
    Object.freeze(entry.spec.args);
    if (entry.spec.env) {
      Object.freeze(entry.spec.env);
    }
    Object.freeze(entry.spec);
  }
  Object.freeze(entry.searchedPaths);
  return Object.freeze(entry);
}

function currentSnapshot(): DiscoveredAcpAdapter[] {
  const now = Date.now();
  if (snapshot && now - snapshot.storedAt < ttlMs) {
    hits += 1;
    return snapshot.entries;
  }
  misses += 1;
  const entries = scanAllAdapters().map(freezeAdapter);
  snapshot = { entries, storedAt: now };
  return entries;
}

/**
 * Process-level memoized discovery. The scan costs thousands of `statSync` calls, so
 * it is cached for `ttlMs` (default 60s) and shared with `findAdapter`.
 */
export function discoverAllAdapters(): DiscoveredAcpAdapter[] {
  return currentSnapshot().slice();
}

/** Reads from the same cached scan as `discoverAllAdapters`; never triggers a second scan. */
export function findAdapter(id: string): DiscoveredAcpAdapter | undefined {
  return currentSnapshot().find((entry) => entry.id === id);
}

/** Drops the cached scan so the next call re-scans the machine. */
export function invalidateAdapterCache(): void {
  if (snapshot) {
    invalidations += 1;
  }
  snapshot = undefined;
}

export function configureDiscoverCache(options: { ttlMs?: number }): void {
  if (options.ttlMs === undefined) return;
  if (!Number.isFinite(options.ttlMs) || options.ttlMs < 0) {
    throw new RangeError(
      `discover cache ttlMs must be a non-negative finite number, got ${options.ttlMs}`,
    );
  }
  ttlMs = options.ttlMs;
}

export function getDiscoverCacheStats(): DiscoverCacheStats {
  return {
    ttlMs,
    cached: snapshot !== undefined,
    ageMs: snapshot ? Date.now() - snapshot.storedAt : null,
    hits,
    misses,
    invalidations,
  };
}
