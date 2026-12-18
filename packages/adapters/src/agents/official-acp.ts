import path from 'node:path';
import type { AcpAdapterTier, AcpAgentId, AcpLaunchSpec } from '@agent-mesh/acp-core';
import { findInPath, firstExisting } from '../helpers.js';
import type { AdapterQuotaSupport } from '../quota-types.js';
import type {
  AdapterDefinition,
  AdapterDiscoveryContext,
  AdapterSkillDirs,
  NativeSkillSourceScope,
} from '../types.js';

/**
 * Declarative spec for an agent found only by bin name on PATH and the global npm/pnpm dirs:
 * either a separate ACP adapter binary (the default tier) or a CLI whose own ACP subcommand
 * needs nothing beyond that lookup (`tier: 'native-acp'`).
 */
export interface OfficialAcpAdapterSpec {
  readonly id: AcpAgentId;
  /** Defaults to 'official-acp-adapter'; the UI then labels a missing bin as a missing adapter. */
  readonly tier?: Exclude<AcpAdapterTier, 'shim'>;
  readonly title: string;
  readonly shortName: string;
  /** Bare executable names (no extension); Windows PATH lookup tries .exe and .cmd for each. */
  readonly binNames: readonly string[];
  /** Extra fixed candidates relative to homeDir, e.g. .cargo/bin/codex-acp.exe. */
  readonly extraHomeCandidates?: {
    readonly win32?: readonly string[];
    readonly posix?: readonly string[];
  };
  readonly args: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly missingNote: string;
  readonly readyNote: string;
  readonly skillDirs?: AdapterSkillDirs;
  readonly nativeSkillSourceScopes?: readonly NativeSkillSourceScope[];
  readonly advertisesSkillCommands?: boolean;
  readonly quotaSupport?: AdapterQuotaSupport;
}

function homeCandidates(relativePaths: readonly string[] | undefined, homeDir: string): string[] {
  if (!relativePaths) return [];
  return relativePaths.map((relativePath) => path.join(homeDir, ...relativePath.split('/')));
}

function candidatesFor(
  spec: OfficialAcpAdapterSpec,
  stem: string,
  ctx: AdapterDiscoveryContext,
): string[] {
  if (ctx.platform === 'win32') {
    const appData = ctx.env.APPDATA ?? path.join(ctx.homeDir, 'AppData', 'Roaming');
    const pathNames = spec.binNames.flatMap((name) => [`${name}.exe`, `${name}.cmd`]);
    return [
      findInPath(pathNames, ctx.env) ?? '',
      path.join(appData, 'npm', `${stem}.cmd`),
      path.join(ctx.localAppData, 'pnpm', `${stem}.cmd`),
      path.join(ctx.homeDir, '.local', 'bin', `${stem}.exe`),
      path.join(ctx.homeDir, '.local', 'bin', `${stem}.cmd`),
      ...homeCandidates(spec.extraHomeCandidates?.win32, ctx.homeDir),
    ];
  }
  return [
    findInPath([...spec.binNames], ctx.env) ?? '',
    path.join(ctx.homeDir, '.local', 'bin', stem),
    ...homeCandidates(spec.extraHomeCandidates?.posix, ctx.homeDir),
    `/usr/local/bin/${stem}`,
  ];
}

/**
 * Builds an official-acp-adapter definition from data alone, so adapters that differ
 * only in discovery locations, notes and skill dirs stay one table instead of copies.
 */
export function defineOfficialAcpAdapter(spec: OfficialAcpAdapterSpec): AdapterDefinition {
  const stem = spec.binNames[0];
  if (!stem) {
    throw new Error(`Official ACP adapter '${spec.id}' declares no binNames.`);
  }
  const tier = spec.tier ?? 'official-acp-adapter';
  return {
    id: spec.id,
    title: spec.title,
    shortName: spec.shortName,
    tier,
    primary: false,
    ...(spec.skillDirs ? { skillDirs: spec.skillDirs } : {}),
    ...(spec.nativeSkillSourceScopes
      ? { nativeSkillSourceScopes: spec.nativeSkillSourceScopes }
      : {}),
    ...(spec.advertisesSkillCommands !== undefined
      ? { advertisesSkillCommands: spec.advertisesSkillCommands }
      : {}),
    ...(spec.quotaSupport !== undefined ? { quotaSupport: spec.quotaSupport } : {}),
    discover(ctx: AdapterDiscoveryContext) {
      const searchedPaths = [...new Set(candidatesFor(spec, stem, ctx).filter(Boolean))];
      const command = firstExisting(searchedPaths);
      if (!command) {
        return { found: false, searchedPaths, notes: spec.missingNote };
      }
      return {
        found: true,
        searchedPaths,
        notes: spec.readyNote,
        spec: this.buildLaunchSpec(command, ctx),
      };
    },
    buildLaunchSpec(command: string): AcpLaunchSpec {
      return {
        id: spec.id,
        title: spec.title,
        tier,
        command,
        args: [...spec.args],
        ...(spec.env ? { env: { ...spec.env } } : {}),
        notes: spec.readyNote,
      };
    },
  };
}
