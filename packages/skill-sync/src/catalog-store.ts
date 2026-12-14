import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  SKILL_CATALOG_SCHEMA_VERSION,
  type SkillCatalogAdvertisement,
  type SkillCatalogEntry,
  type SkillCatalogEntryKind,
  type SkillCatalogEvidence,
  type SkillCatalogFile,
  type SkillCatalogSkill,
  type SkillConfidence,
  type SkillOriginScope,
} from './catalog-types.js';
import { discoverCatalogSkills, mergeSkills, normalizeSkillName } from './discover.js';

export interface SkillCatalogStoreOptions {
  /** Alternate home directory (tests, non-default profiles); defaults to os.homedir(). */
  homeDir?: string;
  /** Explicit cache file path; wins over homeDir. */
  catalogPath?: string;
  /** Receives non-fatal load/scan warnings instead of process.emitWarning. */
  onWarning?: (warning: string) => void;
}

export interface SkillCatalogSnapshot {
  file: SkillCatalogFile;
  warnings: string[];
}

export interface UpsertCatalogSkillsOptions extends SkillCatalogStoreOptions {
  adapterId: string;
  cwd: string;
  /** Advertised names exactly as received (`$v1-full` for codex). */
  skills: readonly SkillCatalogAdvertisement[];
  evidence: SkillCatalogEvidence;
  /** Optional scope when the caller already knows it; scan-derived entries always carry their own. */
  originScope?: SkillOriginScope;
  /** Injected for deterministic tests. */
  now?: () => Date;
}

export interface RefreshCatalogOptions extends SkillCatalogStoreOptions {
  /** Already-collected zero-inference probe advertisements, merged as `expected`. */
  probe?: readonly SkillCatalogAdvertisement[];
  /** Optional scope for the probe advertisements. */
  probeOriginScope?: SkillOriginScope;
  /** Default true: rescan the global/project `.agents/skills` layers. */
  scan?: boolean;
  /** Injected for deterministic tests. */
  now?: () => Date;
}

const WINDOWS_DRIVE_PREFIX = /^[A-Za-z]:/;

function describeError(error: unknown): string {
  const code = errorCode(error);
  const message = error instanceof Error ? error.message : String(error);
  return code ? `${code} (${message})` : message;
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const candidate = (error as { code?: unknown }).code;
  return typeof candidate === 'string' ? candidate : undefined;
}

/** ENOENT/ENOTDIR mean "no cache yet": expected, not a fault. */
function isMissingPathError(error: unknown): boolean {
  const code = errorCode(error);
  return code === 'ENOENT' || code === 'ENOTDIR';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
}

function isSkillConfidence(value: string): value is SkillConfidence {
  return value === 'confirmed' || value === 'expected' || value === 'scan-only';
}

function isOriginScope(value: unknown): value is SkillOriginScope {
  return value === 'global' || value === 'project';
}

function isCatalogEntryKind(value: unknown): value is SkillCatalogEntryKind {
  return value === 'command' || value === 'skill';
}

/** Resolve and normalize the cache file path (`~/.dsh/agent-mesh/skill-catalog.json`). */
export function resolveSkillCatalogPath(options: SkillCatalogStoreOptions = {}): string {
  if (options.catalogPath) return path.resolve(options.catalogPath);
  const homeDir = options.homeDir ? path.resolve(options.homeDir) : os.homedir();
  return path.join(homeDir, '.dsh', 'agent-mesh', 'skill-catalog.json');
}

/** resolution + uppercase drive letter + backslash separators, as fixed by the catalog contract. */
export function normalizeCatalogCwd(cwd: string): string {
  const resolved = path.resolve(cwd).replace(/\//g, '\\');
  return WINDOWS_DRIVE_PREFIX.test(resolved)
    ? `${resolved[0].toUpperCase()}${resolved.slice(1)}`
    : resolved;
}

export function catalogKey(adapterId: string, cwd: string): string {
  return `${adapterId}@${normalizeCatalogCwd(cwd)}`;
}

function emptyCatalog(): SkillCatalogFile {
  return { schemaVersion: SKILL_CATALOG_SCHEMA_VERSION, entries: {} };
}

function parseCatalogSkill(value: unknown): SkillCatalogSkill | undefined {
  if (!isRecord(value)) return undefined;
  const rawName = readString(value, 'rawName');
  const displayName = readString(value, 'displayName');
  const confidence = readString(value, 'confidence');
  if (!rawName || !displayName || !confidence || !isSkillConfidence(confidence)) return undefined;
  const originScope = value.originScope;
  if (originScope !== undefined && !isOriginScope(originScope)) return undefined;
  const inputHint = readString(value, 'inputHint')?.trim();
  const kind = value.kind;
  if (kind !== undefined && !isCatalogEntryKind(kind)) return undefined;
  return {
    rawName,
    displayName,
    description: readString(value, 'description') ?? '',
    ...(inputHint ? { inputHint } : {}),
    ...(isCatalogEntryKind(kind) ? { kind } : {}),
    confidence,
    ...(isOriginScope(originScope) ? { originScope } : {}),
  };
}

interface ParsedEntry {
  entry?: SkillCatalogEntry;
  warnings: string[];
}

function parseCatalogEntry(key: string, value: unknown): ParsedEntry {
  if (!isRecord(value)) return { warnings: [`entry "${key}" is not an object and was dropped`] };
  const adapterId = readString(value, 'adapterId');
  const cwd = readString(value, 'cwd');
  const updatedAt = readString(value, 'updatedAt');
  if (!adapterId || !cwd || !updatedAt) {
    return { warnings: [`entry "${key}" is missing adapterId/cwd/updatedAt and was dropped`] };
  }
  const rawSkills = value.skills;
  if (!Array.isArray(rawSkills)) {
    return { warnings: [`entry "${key}" has no skills array and was dropped`] };
  }
  const warnings: string[] = [];
  const skills: SkillCatalogSkill[] = [];
  for (const rawSkill of rawSkills) {
    const skill = parseCatalogSkill(rawSkill);
    if (!skill) {
      warnings.push(`entry "${key}" contains an invalid skill that was dropped`);
      continue;
    }
    skills.push(skill);
  }
  return { entry: { adapterId, cwd, updatedAt, skills }, warnings };
}

interface ParsedCatalog {
  file: SkillCatalogFile | null;
  warnings: string[];
}

function parseCatalogFile(filePath: string, text: string): ParsedCatalog {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      file: null,
      warnings: [
        `Skill catalog "${filePath}" is not valid JSON (${describeError(error)}); rebuilding from an empty catalog.`,
      ],
    };
  }
  if (!isRecord(parsed)) {
    return {
      file: null,
      warnings: [`Skill catalog "${filePath}" is not a JSON object; rebuilding from an empty catalog.`],
    };
  }
  if (parsed.schemaVersion !== SKILL_CATALOG_SCHEMA_VERSION) {
    return {
      file: null,
      warnings: [
        `Skill catalog "${filePath}" has schemaVersion ${String(parsed.schemaVersion)} (expected ${SKILL_CATALOG_SCHEMA_VERSION}); rebuilding from an empty catalog.`,
      ],
    };
  }
  if (!isRecord(parsed.entries)) {
    return {
      file: null,
      warnings: [`Skill catalog "${filePath}" has no entries object; rebuilding from an empty catalog.`],
    };
  }
  const entries: Record<string, SkillCatalogEntry> = {};
  const warnings: string[] = [];
  for (const [key, value] of Object.entries(parsed.entries)) {
    const parsedEntry = parseCatalogEntry(key, value);
    for (const warning of parsedEntry.warnings) {
      warnings.push(`Skill catalog "${filePath}": ${warning}.`);
    }
    if (parsedEntry.entry) entries[key] = parsedEntry.entry;
  }
  return { file: { schemaVersion: SKILL_CATALOG_SCHEMA_VERSION, entries }, warnings };
}

interface LoadedCatalog {
  file: SkillCatalogFile;
  warnings: string[];
}

async function loadCatalogFile(filePath: string): Promise<LoadedCatalog> {
  let text: string;
  try {
    text = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (isMissingPathError(error)) return { file: emptyCatalog(), warnings: [] };
    // Fail closed: never overwrite a cache we could not read (could destroy discoverable state).
    throw error;
  }
  const parsed = parseCatalogFile(filePath, text);
  return { file: parsed.file ?? emptyCatalog(), warnings: parsed.warnings };
}

function compareCatalogSkills(left: SkillCatalogSkill, right: SkillCatalogSkill): number {
  const byDisplayName = left.displayName.localeCompare(right.displayName);
  return byDisplayName !== 0 ? byDisplayName : left.rawName.localeCompare(right.rawName);
}

function serializeCatalog(file: SkillCatalogFile): string {
  const entries: Record<string, SkillCatalogEntry> = {};
  for (const key of Object.keys(file.entries).sort((a, b) => a.localeCompare(b))) {
    const entry = file.entries[key];
    entries[key] = { ...entry, skills: [...entry.skills].sort(compareCatalogSkills) };
  }
  return `${JSON.stringify({ schemaVersion: file.schemaVersion, entries }, null, 2)}\n`;
}

/** Atomic write: serialize into a sibling temp file, then rename onto the cache path. */
async function writeCatalogFile(filePath: string, file: SkillCatalogFile): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(tempPath, serializeCatalog(file), 'utf8');
    await fs.rename(tempPath, filePath);
  } catch (error) {
    try {
      await fs.rm(tempPath, { force: true });
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        `Writing skill catalog "${filePath}" failed and temporary file "${tempPath}" could not be removed.`,
      );
    }
    throw error;
  }
}

/** Single-flight queue: read-modify-write cycles never interleave inside one process. */
let writeChain: Promise<unknown> = Promise.resolve();

function enqueueCatalogWrite<T>(task: () => Promise<T>): Promise<T> {
  const result = writeChain.then(task, task);
  writeChain = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

async function readCatalogAfterPendingWrites(filePath: string): Promise<LoadedCatalog> {
  await writeChain;
  return loadCatalogFile(filePath);
}

function reportWarnings(
  onWarning: ((warning: string) => void) | undefined,
  warnings: readonly string[],
): void {
  for (const warning of warnings) {
    if (onWarning) onWarning(warning);
    else process.emitWarning(warning, { type: 'SkillCatalogWarning' });
  }
}

/** Read the whole cache (with load warnings). Missing file is an empty catalog, not an error. */
export async function readSkillCatalog(
  options: SkillCatalogStoreOptions = {},
): Promise<SkillCatalogSnapshot> {
  const loaded = await readCatalogAfterPendingWrites(resolveSkillCatalogPath(options));
  return { file: loaded.file, warnings: loaded.warnings };
}

/** Contract read path: `null` when this adapter/cwd pair has never been discovered. */
export async function readCatalogEntry(
  adapterId: string,
  cwd: string,
  options: SkillCatalogStoreOptions = {},
): Promise<SkillCatalogEntry | null> {
  const snapshot = await readSkillCatalog(options);
  reportWarnings(options.onWarning, snapshot.warnings);
  return snapshot.file.entries[catalogKey(adapterId, cwd)] ?? null;
}

function validateAdapterId(adapterId: string): void {
  if (adapterId.trim().length === 0) {
    throw new Error('Skill catalog adapterId must not be empty.');
  }
  if (adapterId.includes('@')) {
    throw new Error(`Skill catalog adapterId "${adapterId}" must not contain "@" (reserved as the key separator).`);
  }
}

function validateCwd(cwd: string): void {
  if (cwd.trim().length === 0) throw new Error('Skill catalog cwd must not be empty.');
}

function buildAdvertisedSkills(
  skills: readonly SkillCatalogAdvertisement[],
  evidence: SkillCatalogEvidence,
  originScope: SkillOriginScope | undefined,
): SkillCatalogSkill[] {
  const confidence: SkillConfidence = evidence === 'session' ? 'confirmed' : 'expected';
  return skills.map((skill) => {
    if (skill.name.trim().length === 0) {
      throw new Error('Skill catalog advertisements require a non-empty name.');
    }
    const displayName = normalizeSkillName(skill.name);
    const inputHint = skill.inputHint?.trim();
    const kind: SkillCatalogEntryKind | undefined = skill.name.trim().startsWith('$')
      ? 'skill'
      : undefined;
    return {
      rawName: skill.name,
      displayName: displayName.length > 0 ? displayName : skill.name,
      description: skill.description ?? '',
      ...(inputHint ? { inputHint } : {}),
      ...(kind ? { kind } : {}),
      confidence,
      ...(originScope ? { originScope } : {}),
    };
  });
}

interface CatalogWriteRequest {
  adapterId: string;
  cwd: string;
  filePath: string;
  now: () => Date;
  onWarning: ((warning: string) => void) | undefined;
  extraWarnings: readonly string[];
}

async function writeMergedEntry(
  request: CatalogWriteRequest,
  buildSkills: (existing: SkillCatalogEntry | undefined) => SkillCatalogSkill[],
): Promise<SkillCatalogEntry> {
  return enqueueCatalogWrite(async () => {
    const loaded = await loadCatalogFile(request.filePath);
    const key = catalogKey(request.adapterId, request.cwd);
    const entry: SkillCatalogEntry = {
      adapterId: request.adapterId,
      cwd: normalizeCatalogCwd(request.cwd),
      updatedAt: request.now().toISOString(),
      skills: buildSkills(loaded.file.entries[key]),
    };
    await writeCatalogFile(request.filePath, {
      schemaVersion: SKILL_CATALOG_SCHEMA_VERSION,
      entries: { ...loaded.file.entries, [key]: entry },
    });
    reportWarnings(request.onWarning, [...loaded.warnings, ...request.extraWarnings]);
    return entry;
  });
}

/**
 * Pure cache write for high-frequency advertisement events: never scans, never deletes.
 * Same displayName (and therefore same rawName) is merged, so repeated events are idempotent;
 * cache rows that are not mentioned by `skills` (including scan-only rows) are preserved.
 */
export async function upsertCatalogSkills(
  options: UpsertCatalogSkillsOptions,
): Promise<SkillCatalogEntry> {
  validateAdapterId(options.adapterId);
  validateCwd(options.cwd);
  const incoming = buildAdvertisedSkills(options.skills, options.evidence, options.originScope);
  return writeMergedEntry(
    {
      adapterId: options.adapterId,
      cwd: options.cwd,
      filePath: resolveSkillCatalogPath(options),
      now: options.now ?? (() => new Date()),
      onWarning: options.onWarning,
      extraWarnings: [],
    },
    (existing) => mergeSkills(existing?.skills ?? [], incoming),
  );
}

/**
 * Refresh path for the catalog API: scan both `.agents/skills` layers, merge cached
 * advertisements (and optional pre-collected probe results), then write once atomically.
 * It never launches ACP processes itself; real session evidence arrives through
 * `upsertCatalogSkills`. Cached `confirmed`/`expected` rows survive a refresh.
 */
export async function refreshCatalog(
  adapterId: string,
  cwd: string,
  options: RefreshCatalogOptions = {},
): Promise<SkillCatalogEntry> {
  validateAdapterId(adapterId);
  validateCwd(cwd);
  const homeDir = options.homeDir ? path.resolve(options.homeDir) : os.homedir();
  const scan =
    options.scan === false
      ? { skills: [] as SkillCatalogSkill[], warnings: [] as string[] }
      : await discoverCatalogSkills({ cwd, homeDir });
  const probeSkills = buildAdvertisedSkills(
    options.probe ?? [],
    'probe',
    options.probeOriginScope,
  );
  return writeMergedEntry(
    {
      adapterId,
      cwd,
      filePath: resolveSkillCatalogPath(options),
      now: options.now ?? (() => new Date()),
      onWarning: options.onWarning,
      extraWarnings: scan.warnings,
    },
    (existing) => {
      // A clean scan is authoritative for everything the scanner proved: a skill that was
      // matched to a scan layer and is no longer there was deleted, so its advertisement
      // must expire instead of staying "confirmed" forever.
      const authoritativeScan = options.scan !== false && scan.warnings.length === 0;
      const scannedNames = new Set(scan.skills.map((skill) => skill.displayName));
      const advertised =
        existing?.skills
          .filter((skill) => skill.confidence !== 'scan-only')
          .filter(
            (skill) =>
              !authoritativeScan ||
              // Built-ins and CLI-native commands were never matched to a scanned
              // directory; the scanner cannot prove anything about them.
              skill.originScope === undefined ||
              scannedNames.has(skill.displayName),
          ) ?? [];
      const cachedScan =
        existing?.skills.filter((skill) => skill.confidence === 'scan-only') ?? [];
      // A scan with warnings is incomplete; keep cached scan rows instead of deleting them.
      const scanLayer =
        options.scan === false || scan.warnings.length > 0
          ? mergeSkills(cachedScan, scan.skills)
          : scan.skills;
      return mergeSkills(mergeSkills(advertised, scanLayer), probeSkills);
    },
  );
}
