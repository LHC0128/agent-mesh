import os from 'node:os';
import path from 'node:path';
import { listAdapterDefinitions } from '@agent-mesh/adapters';

export type SkillSyncScope = 'global' | 'project';

export interface SkillTargetSpec {
  id: string;
  label: string;
  scope: SkillSyncScope;
  targetDir: string;
  optional: boolean;
  protectedEntries: string[];
  notes?: string;
}

export interface ResolveTargetsOptions {
  scope?: SkillSyncScope;
  homeDir?: string;
  projectDir?: string;
  sourceDir?: string;
  targets?: string[];
  includeOptional?: boolean;
}

export function resolveSourceDir(options: ResolveTargetsOptions = {}): string {
  if (options.sourceDir) {
    return path.resolve(options.sourceDir);
  }
  const scope = options.scope ?? 'global';
  if (scope === 'project') {
    const projectDir = options.projectDir ? path.resolve(options.projectDir) : process.cwd();
    return path.join(projectDir, '.agents', 'skills');
  }
  const homeDir = options.homeDir ? path.resolve(options.homeDir) : os.homedir();
  return path.join(homeDir, '.agents', 'skills');
}

export function resolveTargetSpecs(options: ResolveTargetsOptions = {}): SkillTargetSpec[] {
  const scope = options.scope ?? 'global';
  const homeDir = options.homeDir ? path.resolve(options.homeDir) : os.homedir();
  const projectDir = options.projectDir ? path.resolve(options.projectDir) : process.cwd();
  const baseDir = scope === 'project' ? projectDir : homeDir;
  const includeOptional = options.includeOptional ?? false;

  const builtIn: SkillTargetSpec[] = [];
  for (const definition of listAdapterDefinitions()) {
    const entry = definition.skillDirs?.[scope];
    if (!entry) continue;
    builtIn.push({
      id: definition.id,
      label: entry.label,
      scope,
      targetDir: entry.resolveDir(baseDir),
      optional: entry.optional ?? !definition.primary,
      protectedEntries: [...(entry.protectedEntries ?? [])],
      ...(entry.notes ? { notes: entry.notes } : {}),
    });
  }

  const filterSet =
    options.targets && options.targets.length > 0 ? new Set(options.targets) : undefined;

  return builtIn.filter((spec) => {
    if (filterSet) {
      return filterSet.has(spec.id);
    }
    return includeOptional || !spec.optional;
  });
}
