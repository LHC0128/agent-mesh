import type { AcpLaunchSpec } from './types.js';

const FORBIDDEN_ARGS = new Set(['--strict-mcp-config', '--include-default-customizations=false']);
const FORBIDDEN_ENV_KEYS = new Set([
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'XDG_CONFIG_HOME',
]);

/**
 * Returns why a launch spec would cripple the agent or fake its environment,
 * or undefined when the spec keeps the agent's native tools and real environment.
 */
export function findLaunchSpecViolation(spec: AcpLaunchSpec): string | undefined {
  for (let i = 0; i < spec.args.length; i += 1) {
    const arg = spec.args[i]!;
    if (FORBIDDEN_ARGS.has(arg)) {
      return `'${arg}' is forbidden: agents must run with the user's real environment and native customizations`;
    }
    if (arg === '--include-default-customizations' && spec.args[i + 1]?.toLowerCase() === 'false') {
      return `'--include-default-customizations false' is forbidden: native customizations must stay enabled`;
    }
    if (arg === '--tools' && (spec.args[i + 1] === undefined || spec.args[i + 1]!.trim() === '')) {
      return `'--tools ""' would disable the agent's native tools`;
    }
    if (arg.startsWith('--tools=') && arg.slice('--tools='.length).trim() === '') {
      return `'--tools=' would disable the agent's native tools`;
    }
  }
  if (spec.env) {
    for (const key of Object.keys(spec.env)) {
      if (FORBIDDEN_ENV_KEYS.has(key.toUpperCase())) {
        return `env override '${key}' is forbidden: agents must inherit the user's real home and config directories`;
      }
    }
  }
  return undefined;
}
