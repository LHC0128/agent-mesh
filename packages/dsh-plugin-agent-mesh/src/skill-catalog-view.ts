import { normalizeCatalogCwd, type SkillCatalogEntry } from '@agent-mesh/skill-sync';

/**
 * Response body shared by GET /skills/catalog and POST /skills/catalog/refresh.
 * `advertisesCommands` is adapter-declared (only a measured `false` hides it) and is never cached.
 */
export function buildSkillCatalogPayload(
  adapterId: string,
  cwd: string,
  advertisesCommands: boolean,
  entry: SkillCatalogEntry | null,
): Record<string, unknown> {
  return {
    adapterId,
    // The cache key uses the same normalization, so the echoed cwd round-trips into it.
    cwd: normalizeCatalogCwd(cwd),
    updatedAt: entry?.updatedAt ?? null,
    advertisesCommands,
    skills: entry?.skills ?? [],
  };
}
