import os from 'node:os';
import path from 'node:path';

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
  const includeOptional = options.includeOptional ?? false;

  const builtIn: SkillTargetSpec[] =
    scope === 'project'
      ? [
          {
            id: 'dsh',
            label: 'DeepSeek Harness (project)',
            scope: 'project',
            targetDir: path.join(projectDir, '.dsh', 'skills'),
            optional: false,
            protectedEntries: [],
            notes: 'DSH also scans <project>/.agents/skills natively.',
          },
          {
            id: 'antigravity',
            label: 'Antigravity (project)',
            scope: 'project',
            targetDir: path.join(projectDir, '.gemini', 'skills'),
            optional: false,
            protectedEntries: [],
          },
          {
            id: 'qoder',
            label: 'Qoder CLI (project)',
            scope: 'project',
            targetDir: path.join(projectDir, '.qoder', 'skills'),
            optional: false,
            protectedEntries: [],
          },
          {
            id: 'claude',
            label: 'Claude Code (project)',
            scope: 'project',
            targetDir: path.join(projectDir, '.claude', 'skills'),
            optional: true,
            protectedEntries: [],
          },
        ]
      : [
          {
            id: 'dsh',
            label: 'DeepSeek Harness (global)',
            scope: 'global',
            targetDir: path.join(homeDir, '.dsh', 'skills'),
            optional: false,
            protectedEntries: [],
            notes: 'DSH also scans ~/.agents/skills natively.',
          },
          {
            id: 'antigravity',
            label: 'Antigravity (global)',
            scope: 'global',
            targetDir: path.join(homeDir, '.gemini', 'config', 'skills'),
            optional: false,
            protectedEntries: [],
          },
          {
            id: 'qoder',
            label: 'Qoder CLI CN (global)',
            scope: 'global',
            targetDir: path.join(homeDir, '.qoder-cn', 'skills'),
            optional: false,
            protectedEntries: [],
            notes: 'Qoder CLI CN also discovers ~/.agents/skills directly.',
          },
          {
            id: 'claude',
            label: 'Claude Code (global)',
            scope: 'global',
            targetDir: path.join(homeDir, '.claude', 'skills'),
            optional: true,
            protectedEntries: [],
          },
          {
            id: 'codex',
            label: 'Codex (global)',
            scope: 'global',
            targetDir: path.join(homeDir, '.codex', 'skills'),
            optional: true,
            protectedEntries: ['.system'],
            notes: 'Preserves built-in .system directory.',
          },
        ];

  const filterSet =
    options.targets && options.targets.length > 0 ? new Set(options.targets) : undefined;

  return builtIn.filter((spec) => {
    if (filterSet) {
      return filterSet.has(spec.id);
    }
    return includeOptional || !spec.optional;
  });
}
