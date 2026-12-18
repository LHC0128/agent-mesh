import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { errorMessage, isRecord, parseJson } from '@agent-mesh/wire';

export interface ProfileInstallDeps {
  fileExists(target: string): boolean;
  readText(target: string): string;
  resolveBundledPnpm(): string | null;
  runPnpm(
    pnpmPath: string,
    args: string[],
    cwd: string,
  ): { status: number; stdout: string; stderr: string };
  /** Tri-state DSH probe: anything except `not_running` must block the install by default. */
  isDshAppRunning(): DshAppState;
  resolveFrom(profileDir: string, specifier: string): boolean;
}

export interface ProfileInstallOptions {
  profileDir: string;
  /** pnpm entry script; must be the one DSH ships with unless `allowForeignPnpm` is set. */
  pnpmPath?: string;
  allowForeignPnpm?: boolean;
  /** Operator attestation that DSH is closed; only an explicit `true` overrides a running/unknown probe. */
  assumeDshClosed?: boolean;
  /** Pass `--prefer-offline` to `pnpm install` to avoid unnecessary registry staleness checks. */
  preferOffline?: boolean;
  deps?: Partial<ProfileInstallDeps>;
}

export interface EnsureProfileBundlesOptions extends ProfileInstallOptions {
  /** Force running `pnpm install` even when every declared dependency already resolves. */
  force?: boolean;
}

export interface EnsureProfileBundlesResult {
  skipped: boolean;
  pnpmVersion: string | null;
  installed: number;
  bundlesNotDeclared: string[];
}

export interface ProfileManifest {
  dependencies: string[];
  bundles: string[];
}

export interface ProfileVerification {
  dependencies: string[];
  bundles: string[];
  /** Declared dependencies that cannot be resolved from the profile directory. */
  missing: string[];
  /** Bundles that are not declared as profile dependencies; DSH may ship them itself. */
  bundlesNotDeclared: string[];
}

export class ProfileInstallError extends Error {
  readonly remedy: string;

  constructor(message: string, remedy: string) {
    super(`${message}\nCorrect approach: ${remedy}`);
    this.name = 'ProfileInstallError';
    this.remedy = remedy;
  }
}

export type DshAppState = 'running' | 'not_running' | 'unknown';

/** Environment the DSH process probe reads; injectable so the mapping is testable off-Windows. */
export interface DshAppProbeEnv {
  platform: string;
  runTasklist(): unknown;
}

const DSH_IMAGE_NAME = 'DeepSeek Harness.exe';

function classifyTasklistOutput(output: unknown): DshAppState {
  if (typeof output !== 'string' || output.trim() === '') return 'unknown';
  return output.includes(DSH_IMAGE_NAME) ? 'running' : 'not_running';
}

function defaultDshAppProbe(): DshAppProbeEnv {
  return {
    platform: process.platform,
    runTasklist: () =>
      execFileSync('tasklist', ['/FI', `IMAGENAME eq ${DSH_IMAGE_NAME}`], {
        encoding: 'utf8',
        windowsHide: true,
      }),
  };
}

/**
 * Only a successful `tasklist` run that definitely does not list DSH may report `not_running`;
 * an unsupported platform or a failed/unparseable run is `unknown`, which callers must treat as
 * "possibly running", never as "closed".
 */
export function isDshAppRunning(env: DshAppProbeEnv = defaultDshAppProbe()): DshAppState {
  if (env.platform !== 'win32') return 'unknown';
  try {
    return classifyTasklistOutput(env.runTasklist());
  } catch {
    return 'unknown';
  }
}

function findBundledPnpm(homeDir = os.homedir()): string | null {
  const runtimes = path.join(homeDir, '.dsh', 'dsh-runtimes');
  if (!fs.existsSync(runtimes)) return null;
  for (const entry of fs.readdirSync(runtimes)) {
    const candidate = path.join(runtimes, entry, 'dependencies', 'pnpm', 'bin', 'pnpm.cjs');
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function defaultDeps(): ProfileInstallDeps {
  return {
    fileExists: (target) => fs.existsSync(target),
    readText: (target) => fs.readFileSync(target, 'utf8'),
    resolveBundledPnpm: () => findBundledPnpm(),
    runPnpm: (pnpmPath, args, cwd) => {
      try {
        const stdout = execFileSync(process.execPath, [pnpmPath, ...args], {
          cwd,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        return { status: 0, stdout, stderr: '' };
      } catch (error) {
        const err = error as { status?: number; stdout?: string; stderr?: string };
        return {
          status: err.status ?? 1,
          stdout: err.stdout ?? '',
          stderr: err.stderr ?? String(error),
        };
      }
    },
    isDshAppRunning: () => isDshAppRunning(),
    resolveFrom: (profileDir, specifier) =>
      fs.existsSync(
        path.join(profileDir, 'node_modules', ...specifier.split('/'), 'package.json'),
      ),
  };
}

function withDeps(deps?: Partial<ProfileInstallDeps>): ProfileInstallDeps {
  return { ...defaultDeps(), ...deps };
}

export function readProfileManifest(
  profileDir: string,
  deps?: Partial<ProfileInstallDeps>,
): ProfileManifest {
  const d = withDeps(deps);
  const manifestPath = path.join(profileDir, 'package.json');
  if (!d.fileExists(manifestPath)) {
    throw new ProfileInstallError(
      `No profile manifest at ${manifestPath}.`,
      'pass the absolute path of a DSH profile directory (the one containing package.json).',
    );
  }
  let manifest: unknown;
  try {
    manifest = parseJson(d.readText(manifestPath));
  } catch (error) {
    throw new ProfileInstallError(
      `Profile manifest ${manifestPath} is not valid JSON: ${errorMessage(error)}`,
      'restore the manifest from a backup before touching the profile.',
    );
  }
  if (!isRecord(manifest)) {
    throw new ProfileInstallError(
      `Profile manifest ${manifestPath} is not a JSON object.`,
      'restore the manifest from a backup before touching the profile.',
    );
  }
  const dsh = isRecord(manifest.dsh) ? manifest.dsh : undefined;
  const bundles = dsh && isRecord(dsh.profile) ? dsh.profile.bundles : undefined;
  if (!Array.isArray(bundles) || bundles.length === 0) {
    throw new ProfileInstallError(
      `Profile manifest ${manifestPath} declares no dsh.profile.bundles.`,
      'check that you are pointing at a DSH profile and not at a package directory.',
    );
  }
  return {
    dependencies: isRecord(manifest.dependencies) ? Object.keys(manifest.dependencies) : [],
    bundles: bundles.filter((entry): entry is string => typeof entry === 'string'),
  };
}

export function verifyProfileBundles(options: ProfileInstallOptions): ProfileVerification {
  const d = withDeps(options.deps);
  const { dependencies, bundles } = readProfileManifest(options.profileDir, options.deps);
  const declared = new Set(dependencies);
  return {
    dependencies,
    bundles,
    missing: dependencies.filter((specifier) => !d.resolveFrom(options.profileDir, specifier)),
    bundlesNotDeclared: bundles.filter((bundle) => !declared.has(bundle)),
  };
}

export function assertProfileBundles(options: ProfileInstallOptions): ProfileVerification {
  const verification = verifyProfileBundles(options);
  if (verification.missing.length > 0) {
    throw new ProfileInstallError(
      `${verification.missing.length} of ${verification.dependencies.length} declared profile dependencies cannot be resolved from ${options.profileDir}: ${verification.missing.join(', ')}.`,
      'reinstall with installProfileBundles while DSH is closed; if that still fails, restore package.json and pnpm-lock.yaml from a backup.',
    );
  }
  return verification;
}

export function installProfileBundles(options: ProfileInstallOptions): {
  pnpmVersion: string;
  installed: number;
  bundlesNotDeclared: string[];
} {
  const d = withDeps(options.deps);
  readProfileManifest(options.profileDir, options.deps);

  const dshState = d.isDshAppRunning();
  if (dshState !== 'not_running' && options.assumeDshClosed !== true) {
    throw new ProfileInstallError(
      dshState === 'running'
        ? 'DSH is running, so its profile files are locked.'
        : 'Cannot confirm DSH is closed before touching its profile: the running-state probe returned "unknown" (tasklist failed, returned unparseable output, or this is not Windows), so DSH may still be holding the files.',
      'quit DSH completely (including the tray icon), confirm in Task Manager that no "DeepSeek Harness.exe" process remains, then run this again; installing while DSH runs can leave node_modules half-emptied. Pass assumeDshClosed: true (CLI: --assume-dsh-closed) only after independently confirming DSH is closed.',
    );
  }

  const bundled = d.resolveBundledPnpm();
  const pnpmPath = options.pnpmPath ?? bundled;
  if (!pnpmPath) {
    throw new ProfileInstallError(
      'The pnpm that DSH ships with was not found under ~/.dsh/dsh-runtimes.',
      'pass pnpmPath explicitly, pointing at the pnpm DSH uses for plugin installs.',
    );
  }
  if (
    bundled &&
    path.resolve(pnpmPath) !== path.resolve(bundled) &&
    options.allowForeignPnpm !== true
  ) {
    throw new ProfileInstallError(
      `Refusing to install with ${pnpmPath}: it is not the pnpm DSH ships with (${bundled}).`,
      'use the bundled pnpm, or pass allowForeignPnpm only if you accept that a different pnpm may wipe and rebuild node_modules.',
    );
  }

  const version = d.runPnpm(pnpmPath, ['--version'], options.profileDir);
  if (version.status !== 0) {
    throw new ProfileInstallError(
      `pnpm --version failed: ${(version.stderr || version.stdout).trim()}`,
      'check that pnpmPath points at a runnable pnpm entry script.',
    );
  }

  const installArgs =
    options.preferOffline === true ? ['install', '--prefer-offline'] : ['install'];
  const install = d.runPnpm(pnpmPath, installArgs, options.profileDir);
  if (install.status !== 0) {
    throw new ProfileInstallError(
      `pnpm install failed: ${(install.stderr || install.stdout).trim().slice(-400)}`,
      'read the pnpm output above; do not retry blindly, an interrupted install can leave node_modules incomplete.',
    );
  }

  const verification = assertProfileBundles(options);
  return {
    pnpmVersion: version.stdout.trim(),
    installed: verification.dependencies.length,
    bundlesNotDeclared: verification.bundlesNotDeclared,
  };
}

/**
 * Idempotent fast-path for profile installation:
 * - First checks `verifyProfileBundles` read-only (<1ms).
 * - If every declared dependency already resolves and `force !== true`, skips both the DSH
 *   process gate and `pnpm install` completely (safe even while DSH is running).
 * - Otherwise delegates to `installProfileBundles`, preserving all fail-closed safety guards.
 */
export function ensureProfileBundles(
  options: EnsureProfileBundlesOptions,
): EnsureProfileBundlesResult {
  const force = options.force === true;
  if (!force) {
    const verification = verifyProfileBundles(options);
    if (verification.missing.length === 0) {
      return {
        skipped: true,
        pnpmVersion: null,
        installed: verification.dependencies.length,
        bundlesNotDeclared: verification.bundlesNotDeclared,
      };
    }
  }
  const result = installProfileBundles(options);
  return {
    skipped: false,
    ...result,
  };
}
