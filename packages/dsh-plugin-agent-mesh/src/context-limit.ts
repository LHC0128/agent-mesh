import type { AcpLaunchSpec } from '@agent-mesh/acp-core';

/** Agents whose native runtime has a context budget that Agent Mesh can drive. */
export const CONTEXT_LIMIT_ADAPTER_IDS = ['minimax', 'qoder', 'claude', 'codex'] as const;

const CONTEXT_LIMIT_ADAPTER_SET: ReadonlySet<string> = new Set(CONTEXT_LIMIT_ADAPTER_IDS);
const CONTEXT_WINDOW_CONFIG_ID_SET: ReadonlySet<string> = new Set([
  'contextWindow',
  'context_window',
  'context_size',
]);

/** Claude Code's autoCompactWindow rejects values below 100000 tokens. */
export const CLAUDE_MIN_AUTO_COMPACT_WINDOW = 100_000;

export function supportsContextLimit(adapterId: string): boolean {
  return CONTEXT_LIMIT_ADAPTER_SET.has(adapterId);
}

/** Config-option ids that represent a context budget rather than an unrelated model knob. */
export function isContextWindowConfigId(configId: string): boolean {
  return CONTEXT_WINDOW_CONFIG_ID_SET.has(configId);
}

export function isValidContextLimit(adapterId: string, value: unknown): value is number {
  if (
    !supportsContextLimit(adapterId) ||
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value <= 0
  ) {
    return false;
  }
  return adapterId !== 'claude' || value >= CLAUDE_MIN_AUTO_COMPACT_WINDOW;
}

/** Reads a persisted default; unsupported adapters and invalid values are dropped. */
export function parseContextLimit(adapterId: string, raw: unknown): number | undefined {
  return isValidContextLimit(adapterId, raw) ? raw : undefined;
}

function stripQoderContextWindowArgs(args: readonly string[]): string[] {
  const kept: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === undefined) continue;
    if (arg === '--context-window') {
      index += 1;
      continue;
    }
    if (arg.startsWith('--context-window=')) continue;
    kept.push(arg);
  }
  return kept;
}

function codexContextEnv(
  env: Readonly<Record<string, string>> | undefined,
  limit: number,
): Record<string, string> {
  const inherited = env?.CODEX_CONFIG ?? process.env.CODEX_CONFIG;
  const merged: Record<string, unknown> = {};
  if (inherited !== undefined && inherited.trim() !== '') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(inherited);
    } catch (error) {
      throw new Error(
        "Cannot apply the Codex context limit: the existing CODEX_CONFIG is not valid JSON.",
        { cause: error },
      );
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(
        'Cannot apply the Codex context limit: the existing CODEX_CONFIG must be a JSON object.',
      );
    }
    for (const [key, value] of Object.entries(parsed)) merged[key] = value;
  }
  merged.model_context_window = limit;
  return { ...(env ?? {}), CODEX_CONFIG: JSON.stringify(merged) };
}

/**
 * Maps the unified Agent Profile default onto the adapter's native launch mechanism:
 * Qoder --context-window, Claude Code auto-compact threshold, Codex model_context_window.
 * MiniMax is applied per session as its ACP contextWindow option, so its launch spec is unchanged.
 */
export function injectContextLimit(spec: AcpLaunchSpec, limit: number): AcpLaunchSpec {
  if (!supportsContextLimit(spec.id)) return spec;
  if (!isValidContextLimit(spec.id, limit)) {
    throw new Error(`Context limit ${String(limit)} is not valid for adapter '${spec.id}'.`);
  }
  switch (spec.id) {
    case 'minimax':
      return spec;
    case 'qoder':
      return {
        ...spec,
        args: [...stripQoderContextWindowArgs(spec.args), '--context-window', String(limit)],
      };
    case 'claude':
      return {
        ...spec,
        env: {
          ...(spec.env ?? {}),
          CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(limit),
        },
      };
    case 'codex':
      return {
        ...spec,
        env: codexContextEnv(spec.env, limit),
      };
    default:
      return spec;
  }
}
