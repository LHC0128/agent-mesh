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

export function allowedProjectRoots(
  configFile: string | null | undefined,
  configuredDefaultCwd: string,
  sessions: readonly MeshSessionView[],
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
  return roots;
}
