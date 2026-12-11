#!/usr/bin/env node
import * as os from 'node:os';
import * as path from 'node:path';
import {
  ProfileInstallError,
  installProfileBundles,
  verifyProfileBundles,
} from './profile-install.js';

function argValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

const args = process.argv.slice(2);
const profileDir =
  argValue(args, '--dir') ??
  path.join(os.homedir(), '.dsh', 'profiles', argValue(args, '--profile') ?? 'desktop');
const verifyOnly = args.includes('--verify');

try {
  if (verifyOnly) {
    const { dependencies, missing, bundlesNotDeclared } = verifyProfileBundles({ profileDir });
    if (missing.length > 0) {
      console.error(
        `${missing.length} of ${dependencies.length} declared dependencies cannot be resolved from ${profileDir}:`,
      );
      for (const specifier of missing) console.error(`  - ${specifier}`);
      console.error('Correct approach: run this command without --verify while DSH is closed.');
      process.exitCode = 1;
    } else {
      console.log(`All ${dependencies.length} declared dependencies resolve from ${profileDir}.`);
      if (bundlesNotDeclared.length > 0) {
        console.log(
          `${bundlesNotDeclared.length} bundles are not profile dependencies (DSH ships them): ${bundlesNotDeclared.join(', ')}`,
        );
      }
    }
  } else {
    const result = installProfileBundles({ profileDir });
    console.log(
      `pnpm ${result.pnpmVersion} installed ${result.installed} declared dependencies into ${profileDir}.`,
    );
    if (result.bundlesNotDeclared.length > 0) {
      console.log(
        `${result.bundlesNotDeclared.length} bundles are not profile dependencies (DSH ships them): ${result.bundlesNotDeclared.join(', ')}`,
      );
    }
  }
} catch (error) {
  if (error instanceof ProfileInstallError) {
    console.error(error.message);
    process.exitCode = 1;
  } else {
    throw error;
  }
}
