import os from 'node:os';
import path from 'node:path';
import type {
  SkillCatalogSkill,
  SkillConfidence,
  SkillOriginScope,
} from './catalog-types.js';
import { discoverSourceSkills, type SkillSyncFsHooks } from './sync.js';
import { resolveSourceDir } from './targets.js';

export interface DiscoverCatalogSkillsOptions {
  /** Project directory whose `.agents/skills` is scanned; defaults to process.cwd(). */
  cwd?: string;
  /** Home directory whose `.agents/skills` is scanned; defaults to os.homedir(). */
  homeDir?: string;
  /** Deterministic fault-injection seam forwarded to the source scanner. */
  fsHooks?: SkillSyncFsHooks;
}

export interface CatalogScanResult {
  skills: SkillCatalogSkill[];
  warnings: string[];
}

const LEADING_COMMAND_MARKERS = /^[$/]+/;

const CONFIDENCE_RANK: Record<SkillConfidence, number> = {
  'scan-only': 0,
  expected: 1,
  confirmed: 2,
};

/** Strip the command sigils adapters prepend (`$` for codex, `/` for slash commands). */
export function normalizeSkillName(rawName: string): string {
  return rawName.trim().replace(LEADING_COMMAND_MARKERS, '').trim();
}

function compareCatalogSkills(left: SkillCatalogSkill, right: SkillCatalogSkill): number {
  const byDisplayName = left.displayName.localeCompare(right.displayName);
  return byDisplayName !== 0 ? byDisplayName : left.rawName.localeCompare(right.rawName);
}

function withFallbacks(winner: SkillCatalogSkill, loser: SkillCatalogSkill): SkillCatalogSkill {
  const originScope = winner.originScope ?? loser.originScope;
  const description = winner.description.length > 0 ? winner.description : loser.description;
  const inputHint =
    winner.inputHint && winner.inputHint.length > 0 ? winner.inputHint : loser.inputHint;
  const kind = winner.kind ?? loser.kind;
  return {
    rawName: winner.rawName,
    displayName: winner.displayName,
    description,
    ...(inputHint ? { inputHint } : {}),
    ...(kind ? { kind } : {}),
    confidence: winner.confidence,
    ...(originScope ? { originScope } : {}),
  };
}

function insertSkill(target: Map<string, SkillCatalogSkill>, skill: SkillCatalogSkill): void {
  // displayName is non-empty by construction; rawName keeps hand-edited/empty names distinct.
  const key = skill.displayName.length > 0 ? skill.displayName : skill.rawName;
  const current = target.get(key);
  if (!current) {
    target.set(key, withFallbacks(skill, skill));
    return;
  }
  const skillRank = CONFIDENCE_RANK[skill.confidence];
  const currentRank = CONFIDENCE_RANK[current.confidence];
  // Equal confidence still prefers the incoming entry: a fresher advertisement replaces an older one.
  target.set(key, skillRank >= currentRank ? withFallbacks(skill, current) : withFallbacks(current, skill));
}

/**
 * Pure merge used by both the scan path and the cache write path.
 * - Same displayName is the same skill, regardless of rawName decoration.
 * - Higher confidence wins metadata; equal confidence prefers `incoming` (fresher evidence).
 * - A losing entry still contributes originScope/description fallbacks.
 * - Entries that exist only on one side are kept, so directory-only skills survive as scan-only.
 */
export function mergeSkills(
  current: readonly SkillCatalogSkill[],
  incoming: readonly SkillCatalogSkill[],
): SkillCatalogSkill[] {
  const merged = new Map<string, SkillCatalogSkill>();
  for (const skill of current) insertSkill(merged, skill);
  for (const skill of incoming) insertSkill(merged, skill);
  return [...merged.values()].sort(compareCatalogSkills);
}

async function scanScope(
  scope: SkillOriginScope,
  sourceDir: string,
  fsHooks: SkillSyncFsHooks | undefined,
): Promise<CatalogScanResult> {
  const discovered = await discoverSourceSkills(sourceDir, fsHooks ? { fsHooks } : {});
  const skills = discovered.skills.map((skill): SkillCatalogSkill => {
    const declaredName = skill.declaredName ?? skill.name;
    const displayName = normalizeSkillName(declaredName);
    return {
      // rawName stays the on-disk directory name: there is no advertisement here to preserve.
      rawName: skill.name,
      displayName: displayName.length > 0 ? displayName : skill.name,
      description: skill.description ?? '',
      kind: 'skill',
      confidence: 'scan-only',
      originScope: scope,
    };
  });
  return { skills, warnings: discovered.warnings };
}

/** Scan both skill layers for one project and return scan-only catalog entries. */
export async function discoverCatalogSkills(
  options: DiscoverCatalogSkillsOptions = {},
): Promise<CatalogScanResult> {
  const homeDir = options.homeDir ? path.resolve(options.homeDir) : os.homedir();
  const cwd = options.cwd ? path.resolve(options.cwd) : process.cwd();
  const globalDir = resolveSourceDir({ scope: 'global', homeDir });
  const projectDir = resolveSourceDir({ scope: 'project', projectDir: cwd });
  const [globalScan, projectScan] = await Promise.all([
    scanScope('global', globalDir, options.fsHooks),
    scanScope('project', projectDir, options.fsHooks),
  ]);
  return {
    // Project wins ties: a nearer layer with the same name shadows the global one.
    skills: mergeSkills(globalScan.skills, projectScan.skills),
    warnings: [...globalScan.warnings, ...projectScan.warnings],
  };
}
