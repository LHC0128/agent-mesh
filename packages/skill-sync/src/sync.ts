import * as fs from 'node:fs/promises';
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
}

export interface SkillSyncInspectionReport {
  scope: SkillSyncScope;
  sourceDir: string;
  sourceExists: boolean;
  skills: DiscoveredSkill[];
  targets: TargetInspectionReport[];
}

export interface SyncSkillsOptions extends ResolveTargetsOptions {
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
  actions: SyncActionRecord[];
  inspectionAfter: SkillSyncInspectionReport;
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

async function safeRealpath(targetPath: string): Promise<string> {
  try {
    return await fs.realpath(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

async function safeLstat(targetPath: string) {
  try {
    return await fs.lstat(targetPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

export async function discoverSourceSkills(sourceDir: string): Promise<{
  exists: boolean;
  skills: DiscoveredSkill[];
}> {
  const resolvedSource = path.resolve(sourceDir);
  const rootStat = await safeLstat(resolvedSource);
  if (!rootStat) {
    return { exists: false, skills: [] };
  }

  let entries;
  try {
    entries = await fs.readdir(resolvedSource, { withFileTypes: true });
  } catch {
    return { exists: false, skills: [] };
  }

  const skills: DiscoveredSkill[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const candidateDir = path.join(resolvedSource, entry.name);
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;

    try {
      const dirStat = await fs.stat(candidateDir);
      if (!dirStat.isDirectory()) continue;
      const skillMdPath = path.join(candidateDir, 'SKILL.md');
      const mdStat = await fs.stat(skillMdPath);
      if (!mdStat.isFile()) continue;

      const realPath = await safeRealpath(candidateDir);
      skills.push({
        name: entry.name,
        sourcePath: candidateDir,
        realPath,
      });
    } catch {
      // Skip non-skill entries or broken links in sourceDir.
    }
  }

  skills.sort((a, b) => a.name.localeCompare(b.name));
  return { exists: true, skills };
}

async function inspectTarget(
  target: SkillTargetSpec,
  sourceDir: string,
  skills: DiscoveredSkill[],
): Promise<TargetInspectionReport> {
  const counts: Record<SkillEntryState, number> = {
    linked: 0,
    missing: 0,
    conflict: 0,
    dangling: 0,
  };
  const entries: SkillEntryStatus[] = [];
  const protectedSet = new Set(target.protectedEntries);

  const dirStat = await safeLstat(target.targetDir);
  const exists = Boolean(dirStat);
  const existingNames = new Set<string>();

  if (exists) {
    try {
      const children = await fs.readdir(target.targetDir);
      for (const child of children) existingNames.add(child);
    } catch {
      // Unreadable targetDir handled below via missing/conflict checks.
    }
  }

  const sourceByName = new Map(skills.map((s) => [s.name, s]));

  for (const skill of skills) {
    const linkPath = path.join(target.targetDir, skill.name);
    const stat = await safeLstat(linkPath);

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
      const resolvedTarget = await fs.realpath(linkPath).catch(() => undefined);
      if (!resolvedTarget) {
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

      if (normalizeForCompare(resolvedTarget) === normalizeForCompare(skill.realPath)) {
        counts.linked += 1;
        entries.push({
          name: skill.name,
          state: 'linked',
          linkPath,
          sourcePath: skill.sourcePath,
          existingTarget: resolvedTarget,
        });
      } else {
        counts.conflict += 1;
        entries.push({
          name: skill.name,
          state: 'conflict',
          linkPath,
          sourcePath: skill.sourcePath,
          existingTarget: resolvedTarget,
          reason: `Symlink points to ${resolvedTarget} instead of ${skill.realPath}.`,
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
    const stat = await safeLstat(linkPath);
    if (!stat || !stat.isSymbolicLink()) continue;

    let rawTarget: string | undefined;
    try {
      rawTarget = await fs.readlink(linkPath);
    } catch {
      rawTarget = undefined;
    }
    if (!rawTarget) continue;

    const resolvedRaw = path.resolve(target.targetDir, rawTarget);
    const broken = !(await fs.stat(linkPath).then(() => true).catch(() => false));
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
  return { target, exists, entries, counts };
}

export async function inspectSkillSync(
  options: ResolveTargetsOptions = {},
): Promise<SkillSyncInspectionReport> {
  const scope = options.scope ?? 'global';
  const sourceDir = resolveSourceDir(options);
  const { exists: sourceExists, skills } = await discoverSourceSkills(sourceDir);
  const targets = resolveTargetSpecs(options);

  const reports = await Promise.all(
    targets.map((target) => inspectTarget(target, sourceDir, skills)),
  );

  return {
    scope,
    sourceDir,
    sourceExists,
    skills,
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
    actions,
    inspectionAfter,
  };
}
