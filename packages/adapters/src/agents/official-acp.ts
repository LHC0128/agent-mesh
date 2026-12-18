import path from 'node:path';
import type { AcpAdapterTier, AcpAgentId, AcpLaunchSpec } from '@agent-mesh/acp-core';
import { executableCandidates } from '../bin-dirs.js';
import { firstExisting } from '../helpers.js';
import type { AdapterQuotaSupport } from '../quota-types.js';
import type {
  AdapterDefinition,
  AdapterDiscoveryContext,
  AdapterInstallGuide,
  AdapterSkillDirs,
  NativeSkillSourceScope,
} from '../types.js';

/**
 * Declarative spec for an agent found only by bin name on PATH and the global bin dirs:
 * either a separate ACP adapter binary (the default tier) or a CLI whose own ACP subcommand
 * needs nothing beyond that lookup (`tier: 'native-acp'`).
 */
export interface OfficialAcpAdapterSpec {
  readonly id: AcpAgentId;
  /** Defaults to 'official-acp-adapter'; the UI then labels a missing bin as a missing adapter. */
  readonly tier?: Exclude<AcpAdapterTier, 'shim'>;
  readonly title: string;
  readonly shortName: string;
  /** Bare executable names (no extension); Windows lookup tries .exe and .cmd for each. */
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
  readonly install?: AdapterInstallGuide;
}

function homeCandidates(relativePaths: readonly string[] | undefined, homeDir: string): string[] {
  if (!relativePaths) return [];
  return relativePaths.map((relativePath) => path.join(homeDir, ...relativePath.split('/')));
}

function candidatesFor(spec: OfficialAcpAdapterSpec, ctx: AdapterDiscoveryContext): string[] {
  const extras = ctx.platform === 'win32' ? spec.extraHomeCandidates?.win32 : spec.extraHomeCandidates?.posix;
  return executableCandidates(spec.binNames, ctx, homeCandidates(extras, ctx.homeDir));
}

/**
 * Builds an official-acp-adapter definition from data alone, so adapters that differ
 * only in discovery locations, notes and skill dirs stay one table instead of copies.
 */
export function defineOfficialAcpAdapter(spec: OfficialAcpAdapterSpec): AdapterDefinition {
  if (spec.binNames.length === 0) {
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
    ...(spec.install ? { install: spec.install } : {}),
    discover(ctx: AdapterDiscoveryContext) {
      const searchedPaths = candidatesFor(spec, ctx);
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
