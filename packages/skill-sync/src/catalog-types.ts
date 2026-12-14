/** Evidence quality behind one catalog skill entry. */
export type SkillConfidence = 'confirmed' | 'expected' | 'scan-only';

/** Where a skill was found on disk. Filled only by directory scanning. */
export type SkillOriginScope = 'global' | 'project';

/** Evidence source passed to `upsertCatalogSkills`. */
export type SkillCatalogEvidence = 'session' | 'probe';

export type SkillCatalogEntryKind = 'command' | 'skill';

/** A skill or native command advertised by an ACP session's `availableCommands` update. */
export interface SkillCatalogAdvertisement {
  /** Command name exactly as advertised; codex prefixes skill commands with `$`. */
  name: string;
  description?: string;
  inputHint?: string;
}

export interface SkillCatalogSkill {
  /** Name exactly as advertised (or the directory name for a scan-only entry). */
  rawName: string;
  /** User-facing name: leading `$` and `/` stripped; never empty. */
  displayName: string;
  description: string;
  inputHint?: string;
  kind?: SkillCatalogEntryKind;
  confidence: SkillConfidence;
  /** Present only when directory scanning proved the location. */
  originScope?: SkillOriginScope;
}

export interface SkillCatalogEntry {
  adapterId: string;
  /** Normalized cwd (resolved, drive letter uppercase, backslashes). */
  cwd: string;
  /** ISO-8601 timestamp of the last write for this adapter/cwd pair. */
  updatedAt: string;
  skills: SkillCatalogSkill[];
}

export const SKILL_CATALOG_SCHEMA_VERSION = 1;

export interface SkillCatalogFile {
  schemaVersion: typeof SKILL_CATALOG_SCHEMA_VERSION;
  entries: Record<string, SkillCatalogEntry>;
}
