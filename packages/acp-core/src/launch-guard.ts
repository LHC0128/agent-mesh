import type { AcpLaunchSpec } from './types.js';

/** Flags that cripple the agent or fake its environment, in any spelling/case/=/pair form. */
const FORBIDDEN_FLAGS = new Set(['--strict-mcp-config', '--include-default-customizations']);
const FORBIDDEN_ENV_KEYS = new Set([
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'XDG_CONFIG_HOME',
]);

function splitFlag(arg: string): { name: string; inlineValue: string | undefined } {
  const eq = arg.indexOf('=');
  if (eq < 0) {
    return { name: arg, inlineValue: undefined };
  }
  return { name: arg.slice(0, eq), inlineValue: arg.slice(eq + 1) };
}

function reasonForFlag(name: string): string | undefined {
  const lower = name.toLowerCase();
  if (FORBIDDEN_FLAGS.has(lower)) {
    return `'${name}' is forbidden: agents must run with the user's real environment and native customizations`;
  }
  return undefined;
}

/**
 * Returns why a launch spec would cripple the agent or fake its environment,
 * or undefined when the spec keeps the agent's native tools and real environment.
 *
 * Canonicalizes before matching: case, --flag=value and --flag value forms are all caught.
 */
export function findLaunchSpecViolation(spec: AcpLaunchSpec): string | undefined {
  for (let i = 0; i < spec.args.length; i += 1) {
    const arg = spec.args[i]!;
    const { name, inlineValue } = splitFlag(arg);
    const flagReason = reasonForFlag(name);
    if (flagReason) return flagReason;

    if (name.toLowerCase() === '--tools') {
      const value = inlineValue !== undefined ? inlineValue : spec.args[i + 1];
      if (value === undefined || value.trim() === '') {
        return `'--tools ""' would disable the agent's native tools`;
      }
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
