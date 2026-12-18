#!/usr/bin/env node
import * as os from 'node:os';
import * as path from 'node:path';
import {
  ProfileInstallError,
  ensureProfileBundles,
  verifyProfileBundles,
} from './profile-install.js';

const KNOWN_FLAGS = new Set([
  '--dir',
  '--profile',
  '--verify',
  '--apply',
  '--assume-dsh-closed',
  '--force',
  '--online',
]);

function argValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

function fail(message: string): number {
  console.error(message);
  return 1;
}

function main(argv: string[]): number {
  for (const arg of argv) {
    if (arg.startsWith('--') && !KNOWN_FLAGS.has(arg)) {
      return fail(
        "Unknown flag '" + arg + "'. Known flags: " + [...KNOWN_FLAGS].join(', ') + '. Refusing to guess.',
      );
    }
  }

  const explicitDir = argValue(argv, '--dir');
  const profileArg = argValue(argv, '--profile');
  const verifyOnly = argv.includes('--verify');
  const apply = argv.includes('--apply');
  const assumeDshClosed = argv.includes('--assume-dsh-closed');
  const force = argv.includes('--force');
  const preferOffline = !argv.includes('--online');

  const profileName = profileArg?.trim() ?? '';
  if (!explicitDir && !profileName) {
    return fail(
      'Missing required --profile <name> (or --dir <path>). Refusing to default to the desktop profile: ' +
        'pass the profile explicitly after confirming which DSH profile may be modified.',
    );
  }
  if (!explicitDir && profileName.toLowerCase() === 'desktop') {
    return fail(
      "Refusing to modify the user's desktop DSH profile via --profile desktop. " +
        'After explicit user approval, pass --dir "<explicit desktop profile path>".',
    );
  }

  const profileDir =
    explicitDir ?? path.join(os.homedir(), '.dsh', 'profiles', profileName);

  if (!verifyOnly && !apply) {
    console.log(
      '[dry-run] Would install declared profile dependencies into: ' +
        profileDir +
        '\n[dry-run] DSH must be closed. Pass --apply to execute (or --verify to only check).' +
        '\n[dry-run] --apply refuses to run unless the DSH running-state probe reports not_running;' +
        ' pass --assume-dsh-closed only after confirming DSH is closed.',
    );
    return 0;
  }

  if (verifyOnly) {
    const { dependencies, missing, bundlesNotDeclared } = verifyProfileBundles({ profileDir });
    if (missing.length > 0) {
      console.error(
        missing.length + ' of ' + dependencies.length + ' declared dependencies cannot be resolved from ' + profileDir + ':',
      );
      for (const specifier of missing) console.error('  - ' + specifier);
      console.error('Correct approach: run this command with --apply while DSH is closed.');
      return 1;
    }
    console.log('All ' + dependencies.length + ' declared dependencies resolve from ' + profileDir + '.');
    if (bundlesNotDeclared.length > 0) {
      console.log(
        bundlesNotDeclared.length + ' bundles are not profile dependencies (DSH ships them): ' + bundlesNotDeclared.join(', '),
      );
    }
    return 0;
  }

  const result = ensureProfileBundles({ profileDir, assumeDshClosed, force, preferOffline });
  if (result.skipped) {
    console.log(
      'All ' +
        result.installed +
        ' declared dependencies already resolve in ' +
        profileDir +
        '; skipped pnpm install (pass --force to reinstall).',
    );
  } else {
    console.log(
      'pnpm ' +
        result.pnpmVersion +
        ' installed ' +
        result.installed +
        ' declared dependencies into ' +
        profileDir +
        '.',
    );
  }
  if (result.bundlesNotDeclared.length > 0) {
    console.log(
      result.bundlesNotDeclared.length + ' bundles are not profile dependencies (DSH ships them): ' + result.bundlesNotDeclared.join(', '),
    );
  }
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  if (error instanceof ProfileInstallError) {
    console.error(error.message);
    process.exitCode = 1;
  } else {
    throw error;
  }
}
