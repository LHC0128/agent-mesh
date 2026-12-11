import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export interface ProfileInstallDeps {
  fileExists(target: string): boolean;
  readText(target: string): string;
  resolveBundledPnpm(): string | null;
  runPnpm(
    pnpmPath: string,
    args: string[],
    cwd: string,
  ): { status: number; stdout: string; stderr: string };
  isDshAppRunning(): boolean;
  resolveFrom(profileDir: string, specifier: string): boolean;
}

export interface ProfileInstallOptions {
  profileDir: string;
  /** pnpm entry script; must be the one DSH ships with unless `allowForeignPnpm` is set. */
  pnpmPath?: string;
  allowForeignPnpm?: boolean;
  deps?: Partial<ProfileInstallDeps>;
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
    isDshAppRunning: () => {
      if (process.platform !== 'win32') return false;
      try {
        const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq DeepSeek Harness.exe'], {
          encoding: 'utf8',
        });
        return out.includes('DeepSeek Harness.exe');
      } catch {
        return false;
      }
    },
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
  let manifest: {
    dependencies?: Record<string, unknown>;
    dsh?: { profile?: { bundles?: unknown } };
  };
  try {
    manifest = JSON.parse(d.readText(manifestPath)) as typeof manifest;
  } catch (error) {
    throw new ProfileInstallError(
      `Profile manifest ${manifestPath} is not valid JSON: ${(error as Error).message}`,
      'restore the manifest from a backup before touching the profile.',
    );
  }
  const bundles = manifest.dsh?.profile?.bundles;
  if (!Array.isArray(bundles) || bundles.length === 0) {
    throw new ProfileInstallError(
      `Profile manifest ${manifestPath} declares no dsh.profile.bundles.`,
      'check that you are pointing at a DSH profile and not at a package directory.',
    );
  }
  return {
    dependencies: Object.keys(manifest.dependencies ?? {}),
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

  if (d.isDshAppRunning()) {
    throw new ProfileInstallError(
      'DSH is running, so its profile files are locked.',
      'quit DSH completely (including the tray icon) and run this again; installing while DSH runs can leave node_modules half-emptied.',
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

  const install = d.runPnpm(pnpmPath, ['install'], options.profileDir);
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
