/**
 * Build freshness: what the plugin's `dist` looked like when this process imported it, versus
 * what is on disk right now.
 *
 * The host imports `dist/index.js` once, when the bundle activates; rebuilding the package does
 * not replace the running code. Without this module the only visible clue is the process start
 * time, which misses plugin-page reloads and cannot see new build output at all. The newest mtime
 * under `dist` is the cheap, honest fingerprint: it moves on every build, and the snapshot taken
 * at import time pins the version actually loaded.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Walk bound: `dist` is shallow in practice, the cap only stops a runaway directory loop. */
const MAX_WALK_DEPTH = 8;

export interface BuildDirSummary {
  root: string;
  /** Path relative to `root`, so the API does not publish absolute machine paths. */
  newestFile: string | null;
  newestMtimeMs: number | null;
  fileCount: number;
}

export type BuildStatus = 'current' | 'stale' | 'unknown';

export interface BuildInfo {
  status: BuildStatus;
  loadedAt: string;
  distRoot: string;
  loadedNewestFile: string | null;
  loadedNewestMtimeMs: number | null;
  diskNewestFile: string | null;
  diskNewestMtimeMs: number | null;
}

interface WalkAccumulator {
  newestFile: string | null;
  newestMtimeMs: number | null;
  fileCount: number;
}

function walk(dir: string, relative: string, acc: WalkAccumulator, depth: number): void {
  if (depth > MAX_WALK_DEPTH) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    // A directory that vanished mid-walk contributes nothing; the caller reports what it has.
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = relative === '' ? entry.name : relative + '/' + entry.name;
    if (entry.isDirectory()) {
      walk(full, rel, acc, depth + 1);
      continue;
    }
    if (!entry.isFile()) continue;
    const stat = fs.statSync(full, { throwIfNoEntry: false });
    if (stat === undefined) continue;
    acc.fileCount += 1;
    if (acc.newestMtimeMs === null || stat.mtimeMs > acc.newestMtimeMs) {
      acc.newestMtimeMs = stat.mtimeMs;
      acc.newestFile = rel;
    }
  }
}

export function summarizeBuildDir(root: string): BuildDirSummary {
  const acc: WalkAccumulator = { newestFile: null, newestMtimeMs: null, fileCount: 0 };
  walk(root, '', acc, 0);
  return { root, newestFile: acc.newestFile, newestMtimeMs: acc.newestMtimeMs, fileCount: acc.fileCount };
}

/**
 * Pure verdict so the shell and the panel share one rule: `stale` means the newest file in `dist`
 * is newer than the newest file at import time. Equal times stay `current` — a rebuild that
 * writes nothing does not make the loaded code wrong.
 */
export function evaluateBuildInfo(
  loaded: BuildDirSummary,
  disk: BuildDirSummary,
  loadedAt: string,
): BuildInfo {
  const status: BuildStatus =
    loaded.newestMtimeMs === null || disk.newestMtimeMs === null
      ? 'unknown'
      : disk.newestMtimeMs > loaded.newestMtimeMs
        ? 'stale'
        : 'current';
  return {
    status,
    loadedAt,
    distRoot: loaded.root,
    loadedNewestFile: loaded.newestFile,
    loadedNewestMtimeMs: loaded.newestMtimeMs,
    diskNewestFile: disk.newestFile,
    diskNewestMtimeMs: disk.newestMtimeMs,
  };
}

function resolveDistRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.basename(here) === 'dist' ? here : path.join(here, '..', 'dist');
}

const LOADED_AT = new Date().toISOString();
const DIST_ROOT = resolveDistRoot();
const LOADED = summarizeBuildDir(DIST_ROOT);

/** Loaded-build snapshot against a fresh disk read; the only per-request cost is a stat walk. */
export function readBuildInfo(): BuildInfo {
  return evaluateBuildInfo(LOADED, summarizeBuildDir(DIST_ROOT), LOADED_AT);
}
