import fs from 'node:fs/promises';
import path from 'node:path';
import { errorMessage, isRecord } from '@agent-mesh/wire';

import { ValidationError } from './mesh-errors.js';
import { assertVerifyCommandsRunnable, gitOutput } from './worktree-gate.js';

/** Settings the user keeps per project directory: validation, normalization and lookup. */

/** What the host does in a worker's new worktree before the worker's first turn. */
export interface WorktreeSetup {
  /** Git-ignored files or folders to copy in, relative to the repository root. */
  files: string[];
  /** Commands run after the copy, in order; the first failure stops the rest. */
  commands: string[];
  /** `false` turns off the install the host otherwise runs by lock file when `commands` is empty. */
  autoInstall?: false;
}

export interface ProjectSettings {
  /**
   * Project directory -> commands the host runs in a worker's worktree before its review_request or
   * result wakes anyone. The one source for every swarm (panel, external CLI, cold resume), read
   * when the gate runs.
   */
  verifyCommands: Record<string, string[]>;
  /** Project directory -> preparation of a worker's new worktree; read when the worker starts. */
  worktreeSetup: Record<string, WorktreeSetup>;
}

function assertProject(setting: string, project: string): void {
  if (!path.isAbsolute(project)) {
    throw new ValidationError(`${setting}: "${project}" is not an absolute directory.`);
  }
}

function assertRunnable(commands: readonly unknown[]): void {
  try {
    assertVerifyCommandsRunnable(commands as readonly string[]);
  } catch (error) {
    throw new ValidationError(errorMessage(error));
  }
}

/** A path below the repository root, outside its Git data. */
function isCopyablePath(file: unknown): boolean {
  if (typeof file !== 'string' || !file.trim() || path.isAbsolute(file) || /^[a-z]:/i.test(file)) return false;
  const [first = '.', ...rest] = path.normalize(file.trim()).split(/[\\/]/).filter(Boolean);
  return first !== '.' && first.toLowerCase() !== '.git' && ![first, ...rest].includes('..');
}

/** Rejects a patch the host could not carry out, so a typo fails at save time and not in a worker. */
export function assertProjectSettings(patch: { verifyCommands?: unknown; worktreeSetup?: unknown }): void {
  const { verifyCommands = {}, worktreeSetup = {} } = patch;
  if (!isRecord(verifyCommands)) {
    throw new ValidationError('verifyCommands must map a project directory to a command list.');
  }
  for (const [project, commands] of Object.entries(verifyCommands)) {
    assertProject('verifyCommands', project);
    if (!Array.isArray(commands)) throw new ValidationError(`verifyCommands: "${project}" needs a command list.`);
    assertRunnable(commands);
  }
  if (!isRecord(worktreeSetup)) {
    throw new ValidationError('worktreeSetup must map a project directory to its files and commands.');
  }
  for (const [project, setup] of Object.entries(worktreeSetup)) {
    assertProject('worktreeSetup', project);
    if (!isRecord(setup) || !Array.isArray(setup.files) || !Array.isArray(setup.commands)) {
      throw new ValidationError(`worktreeSetup: "${project}" needs a file list and a command list.`);
    }
    if (setup.autoInstall !== undefined && typeof setup.autoInstall !== 'boolean') {
      throw new ValidationError(`worktreeSetup: autoInstall of "${project}" must be true or false.`);
    }
    for (const file of setup.files) {
      if (!isCopyablePath(file)) {
        throw new ValidationError(`worktreeSetup: "${String(file)}" must be a path inside the repository, relative to its root.`);
      }
    }
    assertRunnable(setup.commands);
  }
}

function textList(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value]).map((entry) => String(entry));
}

/**
 * Reads the settings from disk or a validated patch. An unusable command stays in the list: the
 * gate then fails closed on it, where dropping it would turn the project's gate off without a word.
 */
export function normalizeProjectSettings(
  value: { verifyCommands?: unknown; worktreeSetup?: unknown },
  fallback: ProjectSettings,
): ProjectSettings {
  const settings: ProjectSettings = { verifyCommands: {}, worktreeSetup: {} };
  if (value.verifyCommands === undefined) {
    settings.verifyCommands = fallback.verifyCommands;
  } else if (isRecord(value.verifyCommands)) {
    for (const [project, commands] of Object.entries(value.verifyCommands)) {
      const list = textList(commands);
      if (list.length > 0) settings.verifyCommands[project] = list;
    }
  }
  if (value.worktreeSetup === undefined) {
    settings.worktreeSetup = fallback.worktreeSetup;
  } else if (isRecord(value.worktreeSetup)) {
    for (const [project, setup] of Object.entries(value.worktreeSetup)) {
      if (!isRecord(setup)) continue;
      const files = textList(setup.files ?? []);
      const commands = textList(setup.commands ?? []);
      const off = setup.autoInstall === false;
      if (off || files.length + commands.length > 0) {
        settings.worktreeSetup[project] = { files, commands, ...(off ? { autoInstall: false as const } : {}) };
      }
    }
  }
  return settings;
}

/**
 * One key per directory on disk: an 8.3 short name, junction or mapped drive is the project Git reports
 * under its real path. A directory that cannot be read keeps its written path, so one stale entry does
 * not block the other projects.
 */
async function projectKey(dir: string): Promise<string> {
  const written = path.resolve(dir);
  const resolved = await fs.realpath(written).catch(() => written);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** The entry of the project `root` belongs to; a subfolder or linked worktree counts as its main checkout. */
async function entryFor<T>(setting: Readonly<Record<string, T>>, root: string): Promise<T | undefined> {
  const byKey = new Map(
    await Promise.all(Object.entries(setting).map(async ([dir, entry]) => [await projectKey(dir), entry] as const)),
  );
  if (byKey.size === 0) return undefined;
  const direct = byKey.get(await projectKey(root));
  if (direct) return direct;
  const commonDir = (await gitOutput(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']))?.trim();
  if (!commonDir) throw new Error(`Cannot tell which project ${root} belongs to, so its project settings are unknown.`);
  return byKey.get(await projectKey(path.dirname(commonDir)));
}

export async function verifyCommandsFor(
  setting: ProjectSettings['verifyCommands'],
  root: string,
): Promise<string[]> {
  return (await entryFor(setting, root)) ?? [];
}

export async function worktreeSetupFor(
  setting: ProjectSettings['worktreeSetup'],
  root: string,
): Promise<WorktreeSetup | null> {
  return (await entryFor(setting, root)) ?? null;
}
