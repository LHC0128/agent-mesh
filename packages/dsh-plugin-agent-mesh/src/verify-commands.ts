import path from 'node:path';
import { errorMessage, isRecord } from '@agent-mesh/wire';

import { ValidationError } from './mesh-errors.js';
import { assertVerifyCommandsRunnable, gitOutput } from './worktree-gate.js';

/** The per-project `verifyCommands` setting: validation, normalization and lookup. */

/** Rejects a patch the gate could not run, so a typo fails at save time and not at the first gate. */
export function assertVerifyCommandSettings(value: unknown): void {
  if (value === undefined) return;
  if (!isRecord(value)) throw new ValidationError('verifyCommands must map a project directory to a command list.');
  for (const [project, commands] of Object.entries(value)) {
    if (!path.isAbsolute(project)) {
      throw new ValidationError(`verifyCommands: "${project}" is not an absolute directory.`);
    }
    if (!Array.isArray(commands)) throw new ValidationError(`verifyCommands: "${project}" needs a command list.`);
    try {
      assertVerifyCommandsRunnable(commands);
    } catch (error) {
      throw new ValidationError(errorMessage(error));
    }
  }
}

/**
 * Reads the setting from disk or a validated patch. An unusable command stays in the list: the gate
 * then fails closed on it, where dropping it would turn the project's gate off without a word.
 */
export function normalizeVerifyCommands(value: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!isRecord(value)) return out;
  for (const [project, commands] of Object.entries(value)) {
    const list = (Array.isArray(commands) ? commands : [commands]).map((command) => String(command));
    if (list.length > 0) out[project] = list;
  }
  return out;
}

function projectKey(dir: string): string {
  const resolved = path.resolve(dir);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** Commands of the project `root` belongs to; a subfolder or linked worktree counts as its main checkout. */
export async function verifyCommandsFor(
  setting: Readonly<Record<string, string[]>>,
  root: string,
): Promise<string[]> {
  const byKey = new Map(Object.entries(setting).map(([dir, commands]) => [projectKey(dir), commands]));
  if (byKey.size === 0) return [];
  const direct = byKey.get(projectKey(root));
  if (direct) return direct;
  const commonDir = (await gitOutput(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']))?.trim();
  if (!commonDir) throw new Error(`Cannot tell which project ${root} belongs to, so its verify commands are unknown.`);
  return byKey.get(projectKey(path.dirname(commonDir))) ?? [];
}
