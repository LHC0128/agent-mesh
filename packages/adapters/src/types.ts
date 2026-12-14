import type { AcpAdapterTier, AcpAgentId, AcpLaunchSpec } from '@agent-mesh/acp-core';
import type { AdapterQuotaSupport } from './quota-types.js';

export interface AdapterSkillDirEntry {
  label: string;
  resolveDir: (baseDir: string) => string;
  optional?: boolean;
  protectedEntries?: readonly string[];
  notes?: string;
}

export interface AdapterSkillDirs {
  global?: AdapterSkillDirEntry;
  project?: AdapterSkillDirEntry;
}

/**
 * Scope in which the CLI discovers `<scope>/.agents/skills` by itself, without any link.
 * Linking such a target would register the very same skill twice inside that CLI, so the flag
 * may only be declared for scopes proven by a real probe (docs/ADAPTER_MATRIX.md).
 */
export type NativeSkillSourceScope = 'global' | 'project';

/**
 * Host-side quirks observed outside ACP capability negotiation.
 * Runtime capabilities (modes/models/MCP/loadSession) are still negotiated live via ACP.
 */
export interface AdapterQuirks {
  /** True when `session/set_model` or `session/set_config_option` mutates the user's persisted default model. */
  persistsModelPreference?: boolean;
  /** False when the CLI ignores stdin EOF and requires process-tree termination. */
  exitOnStdinEof?: boolean;
  notes?: string;
}

export interface AdapterDiscoveryContext {
  platform: NodeJS.Platform;
  homeDir: string;
  localAppData: string;
  env: NodeJS.ProcessEnv;
}

export interface AdapterDiscoveryResult {
  found: boolean;
  spec?: AcpLaunchSpec;
  searchedPaths: string[];
  notes?: string;
}

/**
 * Single source of truth for an ACP agent adapter.
 *
 * Keep every adapter definition strictly thin:
 * - how to locate the native executable on disk,
 * - how to launch it in ACP mode without crippling native tools or faking user env,
 * - where its native skill directories live,
 * - any verified host-side quirks.
 *
 * Never put prompt wrapping, tool proxying, or private RPC shims in an adapter definition.
 */
export interface AdapterDefinition {
  readonly id: AcpAgentId;
  readonly title: string;
  readonly shortName?: string;
  readonly tier: AcpAdapterTier;
  readonly primary: boolean;
  readonly notes?: string;
  readonly quirks?: AdapterQuirks;
  readonly skillDirs?: AdapterSkillDirs;
  /** Scopes where the CLI already reads `<scope>/.agents/skills` on its own. */
  readonly nativeSkillSourceScopes?: readonly NativeSkillSourceScope[];
  /**
   * False only when a real probe proved the agent announces no `available_commands_update`
   * (0 commands); readers treat an absent flag as true. Never guess `false` from docs.
   */
  readonly advertisesSkillCommands?: boolean;
  /** Subscription quota data available via official read-only CLI mechanisms. */
  readonly quotaSupport?: AdapterQuotaSupport;
  discover(ctx: AdapterDiscoveryContext): AdapterDiscoveryResult;
  buildLaunchSpec(command: string, ctx: AdapterDiscoveryContext): AcpLaunchSpec;
}

export interface DiscoveredAcpAdapter {
  id: AcpAgentId;
  title: string;
  shortName?: string;
  tier: AcpAdapterTier;
  primary: boolean;
  found: boolean;
  spec?: AcpLaunchSpec;
  searchedPaths: string[];
  notes?: string;
  quirks?: AdapterQuirks;
  /** Mirrors {@link AdapterDefinition.advertisesSkillCommands}; absent means unknown (true). */
  advertisesSkillCommands?: boolean;
  /** Mirrors {@link AdapterDefinition.quotaSupport}; defaults to 'unsupported'. */
  quotaSupport?: AdapterQuotaSupport;
}
