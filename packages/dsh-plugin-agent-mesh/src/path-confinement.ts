import os from 'node:os';
import path from 'node:path';

import type { MeshSessionView } from './service-contracts.js';

/** Filesystem-confinement primitives for project-file listing. Error messages stay at the call
 * sites so each feature keeps its own actionable guidance. */

/**
 * True when `target` is `root` itself or lives underneath it (case-insensitive on Windows via
 * path.relative).
 */
export function isWithinRoots(target: string, roots: readonly string[]): boolean {
  for (const root of roots) {
    const relative = path.relative(root, target);
    if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
      return true;
    }
  }
  return false;
}

export function isBroadRoot(resolvedPath: string): boolean {
  if (resolvedPath === path.parse(resolvedPath).root) return true;
  return path.relative(path.resolve(os.homedir()), resolvedPath) === '';
}

export function allowedProjectRoots(
  configFile: string | null | undefined,
  configuredDefaultCwd: string,
  sessions: readonly MeshSessionView[],
  extraRoots: readonly string[] = [],
): string[] {
  const roots = [path.resolve(os.tmpdir())];
  if (configFile !== null && configFile !== undefined) {
    roots.push(path.dirname(path.resolve(configFile)));
  }
  const defaultCwd = configuredDefaultCwd.trim();
  if (defaultCwd) roots.push(path.resolve(defaultCwd));
  for (const view of sessions) {
    if (view.session.cwd.trim()) roots.push(path.resolve(view.session.cwd));
    const worktreePath = view.worktree?.worktreePath;
    if (worktreePath?.trim()) roots.push(path.resolve(worktreePath));
  }
  for (const candidate of extraRoots) {
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    const resolved = path.resolve(trimmed);
    if (!isBroadRoot(resolved)) roots.push(resolved);
  }
  return roots;
}
