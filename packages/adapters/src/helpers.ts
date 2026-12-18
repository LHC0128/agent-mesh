import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AdapterDiscoveryContext } from './types.js';

export function existsFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * Checks whether a path exists regardless of whether Electron's ASAR fs patch
 * reports an `.asar` archive as a file or a directory.
 */
export function existsPath(targetPath: string): boolean {
  try {
    fs.statSync(targetPath);
    return true;
  } catch {
    return false;
  }
}

export function findInPath(
  names: string[],
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const rawPath = env.PATH ?? '';
  const dirs = rawPath.split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (existsFile(candidate)) return candidate;
    }
  }
  return undefined;
}

export function firstExisting(candidates: string[]): string | undefined {
  for (const candidate of candidates) {
    if (candidate && existsFile(candidate)) return candidate;
  }
  return undefined;
}

export function createDiscoveryContext(
  overrides?: Partial<AdapterDiscoveryContext>,
): AdapterDiscoveryContext {
  const env = overrides?.env ?? process.env;
  const homeDir = overrides?.homeDir ?? os.homedir();
  const localAppData =
    overrides?.localAppData ?? env.LOCALAPPDATA ?? path.join(homeDir, 'AppData', 'Local');
  return {
    platform: overrides?.platform ?? process.platform,
    homeDir,
    localAppData,
    env,
    hostExecPath: overrides?.hostExecPath ?? process.execPath,
    hostEntry: overrides?.hostEntry ?? process.argv[1],
  };
}
