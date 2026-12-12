import * as fs from 'node:fs/promises';
import type { Dirent, Stats } from 'node:fs';
import path from 'node:path';
import {
  resolveSourceDir,
  resolveTargetSpecs,
  type ResolveTargetsOptions,
  type SkillSyncScope,
  type SkillTargetSpec,
} from './targets.js';

export interface DiscoveredSkill {
  name: string;
  sourcePath: string;
  realPath: string;
}

export type SkillEntryState = 'linked' | 'missing' | 'conflict' | 'dangling';

export interface SkillEntryStatus {
  name: string;
  state: SkillEntryState;
  linkPath: string;
  sourcePath?: string;
  existingTarget?: string;
  reason?: string;
}

export interface TargetInspectionReport {
  target: SkillTargetSpec;
  exists: boolean;
  entries: SkillEntryStatus[];
  counts: Record<SkillEntryState, number>;
  /** Unreadable/unexpected paths met while inspecting this target (path + reason). */
  warnings: string[];
}

export interface SkillSyncInspectionReport {
  scope: SkillSyncScope;
  sourceDir: string;
  sourceExists: boolean;
  skills: DiscoveredSkill[];
  /** Aggregated scan warnings (source discovery + every target inspection), path + reason included. */
  warnings: string[];
  targets: TargetInspectionReport[];
}

export type SkillSyncFsOperation = 'stat' | 'lstat' | 'readdir' | 'realpath' | 'readlink';

/**
 * Deterministic fault-injection seam for tests: invoked before every filesystem probe used while
 * scanning/inspecting. Throwing simulates an unreadable entry on any platform; production callers
 * never set it. Scan code treats every injected failure the same way it treats a real one.
 */
export interface SkillSyncFsHooks {
  beforeFsOperation?: (operation: SkillSyncFsOperation, targetPath: string) => void;
}

export interface DiscoverSourceSkillsOptions {
  fsHooks?: SkillSyncFsHooks;
}

export interface SkillSyncInspectionOptions extends ResolveTargetsOptions {
  fsHooks?: SkillSyncFsHooks;
}

export interface SyncSkillsOptions extends SkillSyncInspectionOptions {
  dryRun?: boolean;
  prune?: boolean;
  createMissingTargetDirs?: boolean;
}

export interface SyncActionRecord {
  targetId: string;
  skillName: string;
  action: 'linked' | 'would_link' | 'pruned' | 'would_prune' | 'skipped_conflict' | 'already_linked';
  linkPath: string;
  sourcePath?: string;
  reason?: string;
}

export interface SyncSkillsResult {
  dryRun: boolean;
  sourceDir: string;
  skills: DiscoveredSkill[];
  /** Warnings observed by the scan that drove this run (same content as inspection warnings). */
  warnings: string[];
  actions: SyncActionRecord[];
  inspectionAfter: SkillSyncInspectionReport;
}

export interface DiscoveredSourceSkills {
  exists: boolean;
  skills: DiscoveredSkill[];
  /** Unreadable source entries that were skipped (single entry never aborts the scan). */
  warnings: string[];
}

function normalizeForCompare(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isInsideDir(candidatePath: string, parentDir: string): boolean {
  const cand = normalizeForCompare(candidatePath);
  const parent = normalizeForCompare(parentDir);
  if (cand === parent) return false;
  const rel = path.relative(parent, cand);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function describeError(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  const message = error instanceof Error ? error.message : String(error);
  return typeof code === 'string' && code.length > 0 ? `${code} (${message})` : message;
}

/** ENOENT/ENOTDIR mean "the path is not there" (dangling link, raced deletion): expected, not a fault. */
function isMissingPathError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

function reportWarning(
  warnings: string[],
  action: string,
  targetPath: string,
  error: unknown,
): string {
  const message = `${action} "${targetPath}" failed: ${describeError(error)}`;
  warnings.push(message);
  return message;
}

function invokeFsHook(
  hooks: SkillSyncFsHooks | undefined,
  operation: SkillSyncFsOperation,
  targetPath: string,
): void {
  hooks?.beforeFsOperation?.(operation, targetPath);
}

async function probeLstat(
  targetPath: string,
  hooks: SkillSyncFsHooks | undefined,
): Promise<Stats | undefined> {
  invokeFsHook(hooks, 'lstat', targetPath);
  try {
    return await fs.lstat(targetPath);
  } catch (error) {
    if (isMissingPathError(error)) return undefined;
    throw error;
  }
}

async function probeStat(targetPath: string, hooks: SkillSyncFsHooks | undefined): Promise<Stats> {
  invokeFsHook(hooks, 'stat', targetPath);
  return fs.stat(targetPath);
}

async function probeReaddirEntries(
  directoryPath: string,
  hooks: SkillSyncFsHooks | undefined,
): Promise<Dirent[]> {
  invokeFsHook(hooks, 'readdir', directoryPath);
  return fs.readdir(directoryPath, { withFileTypes: true });
}

async function probeReaddirNames(
  directoryPath: string,
  hooks: SkillSyncFsHooks | undefined,
): Promise<string[]> {
  invokeFsHook(hooks, 'readdir', directoryPath);
  return fs.readdir(directoryPath);
}

async function probeRealpath(targetPath: string, hooks: SkillSyncFsHooks | undefined): Promise<string> {
  invokeFsHook(hooks, 'realpath', targetPath);
  return fs.realpath(targetPath);
}

async function probeReadlink(linkPath: string, hooks: SkillSyncFsHooks | undefined): Promise<string> {
  invokeFsHook(hooks, 'readlink', linkPath);
  return fs.readlink(linkPath);
}

type LinkResolution =
  | { kind: 'resolved'; path: string }
  | { kind: 'missing' }
  | { kind: 'failed'; error: string };

async function resolveLinkTarget(
  linkPath: string,
  hooks: SkillSyncFsHooks | undefined,
  warnings: string[],
): Promise<LinkResolution> {
  try {
    return { kind: 'resolved', path: await probeRealpath(linkPath, hooks) };
  } catch (error) {
    if (isMissingPathError(error)) {
      // Expected normal state for a dangling link; the caller classifies it as conflict/dangling.
      return { kind: 'missing' };
    }
    reportWarning(warnings, 'Resolving symlink', linkPath, error);
    return { kind: 'failed', error: describeError(error) };
  }
}

async function resolveSourceRealpath(
  candidateDir: string,
  hooks: SkillSyncFsHooks | undefined,
  warnings: string[],
): Promise<string> {
  try {
    return await probeRealpath(candidateDir, hooks);
  } catch (error) {
    if (!isMissingPathError(error)) {
      reportWarning(warnings, 'Resolving source skill path', candidateDir, error);
    }
    return path.resolve(candidateDir);
  }
}

/** True only when the symlink target is provably gone; unreadable targets are preserved (fail-safe). */
async function isLinkTargetMissing(
  linkPath: string,
  hooks: SkillSyncFsHooks | undefined,
  warnings: string[],
): Promise<boolean> {
  try {
    await probeStat(linkPath, hooks);
    return false;
  } catch (error) {
    if (isMissingPathError(error)) return true;
    warnings.push(
      `Inspecting symlink target "${linkPath}" failed: ${describeError(error)}; link is treated as valid and preserved.`,
    );
    return false;
  }
}

export async function discoverSourceSkills(
  sourceDir: string,
  options: DiscoverSourceSkillsOptions = {},
): Promise<DiscoveredSourceSkills> {
  const hooks = options.fsHooks;
  const warnings: string[] = [];
  const resolvedSource = path.resolve(sourceDir);

  let rootStat: Stats | undefined;
  try {
    rootStat = await probeLstat(resolvedSource, hooks);
  } catch (error) {
    reportWarning(warnings, 'Inspecting skills source directory', resolvedSource, error);
    return { exists: false, skills: [], warnings };
  }
  if (!rootStat) {
    return { exists: false, skills: [], warnings };
  }

  let entries: Dirent[];
  try {
    entries = await probeReaddirEntries(resolvedSource, hooks);
  } catch (error) {
    if (isMissingPathError(error)) {
      return { exists: false, skills: [], warnings };
    }
    reportWarning(warnings, 'Reading skills source directory', resolvedSource, error);
    return { exists: true, skills: [], warnings };
  }

  const skills: DiscoveredSkill[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const candidateDir = path.join(resolvedSource, entry.name);

    let dirStat: Stats;
    try {
      dirStat = await probeStat(candidateDir, hooks);
    } catch (error) {
      if (!isMissingPathError(error)) {
        reportWarning(warnings, 'Inspecting source entry', candidateDir, error);
      }
      continue;
    }
    if (!dirStat.isDirectory()) continue;

    const skillMdPath = path.join(candidateDir, 'SKILL.md');
    let mdStat: Stats;
    try {
      mdStat = await probeStat(skillMdPath, hooks);
    } catch (error) {
      if (!isMissingPathError(error)) {
        reportWarning(warnings, 'Inspecting source skill file', skillMdPath, error);
      }
      continue;
    }
    if (!mdStat.isFile()) continue;

    skills.push({
      name: entry.name,
      sourcePath: candidateDir,
      realPath: await resolveSourceRealpath(candidateDir, hooks, warnings),
    });
  }

  skills.sort((a, b) => a.name.localeCompare(b.name));
  return { exists: true, skills, warnings };
}

async function inspectTarget(
  target: SkillTargetSpec,
  sourceDir: string,
  skills: DiscoveredSkill[],
  hooks: SkillSyncFsHooks | undefined,
): Promise<TargetInspectionReport> {
  const warnings: string[] = [];
  const counts: Record<SkillEntryState, number> = {
    linked: 0,
    missing: 0,
    conflict: 0,
    dangling: 0,
  };
  const entries: SkillEntryStatus[] = [];
  const protectedSet = new Set(target.protectedEntries);

  let dirStat: Stats | undefined;
  try {
    dirStat = await probeLstat(target.targetDir, hooks);
  } catch (error) {
    reportWarning(warnings, 'Inspecting target directory', target.targetDir, error);
    dirStat = undefined;
  }
  const exists = Boolean(dirStat);
  const existingNames = new Set<string>();

  if (exists) {
    try {
      const children = await probeReaddirNames(target.targetDir, hooks);
      for (const child of children) existingNames.add(child);
    } catch (error) {
      reportWarning(warnings, 'Reading target directory', target.targetDir, error);
    }
  }

  const sourceByName = new Map(skills.map((s) => [s.name, s]));

  for (const skill of skills) {
    const linkPath = path.join(target.targetDir, skill.name);
    let stat: Stats | undefined;
    try {
      stat = await probeLstat(linkPath, hooks);
    } catch (error) {
      reportWarning(warnings, 'Inspecting target entry', linkPath, error);
      continue;
    }

    if (!stat) {
      counts.missing += 1;
      entries.push({
        name: skill.name,
        state: 'missing',
        linkPath,
        sourcePath: skill.sourcePath,
      });
      continue;
    }

    if (stat.isSymbolicLink()) {
      const resolved = await resolveLinkTarget(linkPath, hooks, warnings);
      if (resolved.kind === 'missing') {
        counts.conflict += 1;
        entries.push({
          name: skill.name,
          state: 'conflict',
          linkPath,
          sourcePath: skill.sourcePath,
          reason: 'Existing symlink points to a missing target.',
        });
        continue;
      }
      if (resolved.kind === 'failed') {
        counts.conflict += 1;
        entries.push({
          name: skill.name,
          state: 'conflict',
          linkPath,
          sourcePath: skill.sourcePath,
          reason: `Existing symlink could not be resolved (${resolved.error}); preserved.`,
        });
        continue;
      }

      if (normalizeForCompare(resolved.path) === normalizeForCompare(skill.realPath)) {
        counts.linked += 1;
        entries.push({
          name: skill.name,
          state: 'linked',
          linkPath,
          sourcePath: skill.sourcePath,
          existingTarget: resolved.path,
        });
      } else {
        counts.conflict += 1;
        entries.push({
          name: skill.name,
          state: 'conflict',
          linkPath,
          sourcePath: skill.sourcePath,
          existingTarget: resolved.path,
          reason: `Symlink points to ${resolved.path} instead of ${skill.realPath}.`,
        });
      }
      continue;
    }

    counts.conflict += 1;
    entries.push({
      name: skill.name,
      state: 'conflict',
      linkPath,
      sourcePath: skill.sourcePath,
      reason: 'Existing non-symlink directory or file at target location (preserved).',
    });
  }

  // Detect dangling symlinks inside targetDir pointing into sourceDir for skills no longer present
  for (const name of existingNames) {
    if (sourceByName.has(name) || protectedSet.has(name) || name.startsWith('.')) continue;
    const linkPath = path.join(target.targetDir, name);
    let stat: Stats | undefined;
    try {
      stat = await probeLstat(linkPath, hooks);
    } catch (error) {
      reportWarning(warnings, 'Inspecting target entry', linkPath, error);
      continue;
    }
    if (!stat || !stat.isSymbolicLink()) continue;

    let rawTarget: string;
    try {
      rawTarget = await probeReadlink(linkPath, hooks);
    } catch (error) {
      if (!isMissingPathError(error)) {
        reportWarning(warnings, 'Reading symlink target', linkPath, error);
      }
      continue;
    }

    const resolvedRaw = path.resolve(target.targetDir, rawTarget);
    const broken = await isLinkTargetMissing(linkPath, hooks, warnings);
    if (isInsideDir(resolvedRaw, sourceDir) && broken) {
      counts.dangling += 1;
      entries.push({
        name,
        state: 'dangling',
        linkPath,
        existingTarget: resolvedRaw,
        reason: 'Dangling symlink whose source skill no longer exists.',
      });
    }
  }

  entries.sort((a, b) => a.name.localeCompare(b.name));
  return { target, exists, entries, counts, warnings };
}

export async function inspectSkillSync(
  options: SkillSyncInspectionOptions = {},
): Promise<SkillSyncInspectionReport> {
  const scope = options.scope ?? 'global';
  const sourceDir = resolveSourceDir(options);
  const discovered = await discoverSourceSkills(sourceDir, { fsHooks: options.fsHooks });
  const targets = resolveTargetSpecs(options);

  const reports = await Promise.all(
    targets.map((target) => inspectTarget(target, sourceDir, discovered.skills, options.fsHooks)),
  );
  const warnings = discovered.warnings.concat(...reports.map((report) => report.warnings));

  return {
    scope,
    sourceDir,
    sourceExists: discovered.exists,
    skills: discovered.skills,
    warnings,
    targets: reports,
  };
}

export async function syncSkills(options: SyncSkillsOptions = {}): Promise<SyncSkillsResult> {
  // Safe default: only an explicit `dryRun: false` (CLI: --apply) may touch user directories.
  const dryRun = options.dryRun !== false;
  const prune = options.prune ?? false;
  const createMissingTargetDirs = options.createMissingTargetDirs ?? true;
  const before = await inspectSkillSync(options);
  const actions: SyncActionRecord[] = [];
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';

  for (const report of before.targets) {
    const protectedSet = new Set(report.target.protectedEntries);
    const hasMissing = report.entries.some((e) => e.state === 'missing');
    if (!dryRun && hasMissing && !report.exists && createMissingTargetDirs) {
      await fs.mkdir(report.target.targetDir, { recursive: true });
    }

    for (const entry of report.entries) {
      if (protectedSet.has(entry.name)) continue;

      if (entry.state === 'linked') {
        actions.push({
          targetId: report.target.id,
          skillName: entry.name,
          action: 'already_linked',
          linkPath: entry.linkPath,
          sourcePath: entry.sourcePath,
        });
        continue;
      }

      if (entry.state === 'conflict') {
        actions.push({
          targetId: report.target.id,
          skillName: entry.name,
          action: 'skipped_conflict',
          linkPath: entry.linkPath,
          sourcePath: entry.sourcePath,
          reason: entry.reason,
        });
        continue;
      }

      if (entry.state === 'missing' && entry.sourcePath) {
        if (!report.exists && !createMissingTargetDirs) {
          actions.push({
            targetId: report.target.id,
            skillName: entry.name,
            action: 'skipped_conflict',
            linkPath: entry.linkPath,
            sourcePath: entry.sourcePath,
            reason: 'Target directory does not exist and createMissingTargetDirs=false.',
          });
          continue;
        }
        if (dryRun) {
          actions.push({
            targetId: report.target.id,
            skillName: entry.name,
            action: 'would_link',
            linkPath: entry.linkPath,
            sourcePath: entry.sourcePath,
          });
        } else {
          await fs.symlink(entry.sourcePath, entry.linkPath, linkType);
          actions.push({
            targetId: report.target.id,
            skillName: entry.name,
            action: 'linked',
            linkPath: entry.linkPath,
            sourcePath: entry.sourcePath,
          });
        }
        continue;
      }

      if (entry.state === 'dangling' && prune) {
        if (dryRun) {
          actions.push({
            targetId: report.target.id,
            skillName: entry.name,
            action: 'would_prune',
            linkPath: entry.linkPath,
            reason: entry.reason,
          });
        } else {
          await fs.unlink(entry.linkPath);
          actions.push({
            targetId: report.target.id,
            skillName: entry.name,
            action: 'pruned',
            linkPath: entry.linkPath,
            reason: entry.reason,
          });
        }
      }
    }
  }

  const inspectionAfter = dryRun ? before : await inspectSkillSync(options);
  return {
    dryRun,
    sourceDir: before.sourceDir,
    skills: before.skills,
    warnings: before.warnings,
    actions,
    inspectionAfter,
  };
}
