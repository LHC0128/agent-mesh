import os from 'node:os';
import path from 'node:path';
import type { AcpLaunchSpec } from '@agent-mesh/acp-core';
import { existsFile, existsPath, findInPath, firstExisting } from '../helpers.js';
import type { AdapterDefinition, AdapterDiscoveryContext } from '../types.js';

export function resolveDshDesktopPatchFile(
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir(),
): string | undefined {
  const dshHome = env.DSH_HOME?.trim() || path.join(homeDir, '.dsh');
  const desktopPatch = path.join(dshHome, 'profiles', 'desktop', 'cordis.patch.yml');
  return existsFile(desktopPatch) ? desktopPatch : undefined;
}

function buildDshElectronSpec(
  electronExe: string,
  appAsar: string,
  desktopPatch: string | undefined,
): AcpLaunchSpec {
  const cliJs = path.join(
    appAsar,
    'dsh',
    'node_modules',
    '@deepseek-ai',
    'dsh-desktop-host',
    'lib',
    'cli.js',
  );
  const patchArgs = desktopPatch ? ['--patch', desktopPatch] : [];
  return {
    id: 'dsh',
    title: 'DeepSeek Harness (ACP)',
    tier: 'native-acp',
    command: electronExe,
    args: ['--expose-internals', cliJs, '--profile', 'acp', ...patchArgs],
    env: { ELECTRON_RUN_AS_NODE: '1' },
    notes: desktopPatch
      ? 'Direct ELECTRON_RUN_AS_NODE launch with read-only desktop cordis.patch.yml overlay.'
      : 'Direct ELECTRON_RUN_AS_NODE launch (avoids cmd.exe wrapper).',
  };
}

export const dshAdapter: AdapterDefinition = {
  id: 'dsh',
  title: 'DeepSeek Harness (ACP)',
  shortName: 'DeepSeek Harness',
  tier: 'native-acp',
  primary: true,
  quotaSupport: 'unsupported',
  quirks: {
    // Verified with two real DSH sessions and a fresh probe after shutdown. The initial
    // model may disappear from the select options as soon as another model is chosen.
    persistsModelPreference: false,
  },
  // ~/.dsh/skills is empty while DSH sessions list every ~/.agents/skills entry, so the CLI reads
  // the shared source itself. The ACP probe announces no commands at all, so project scope stays
  // link-based until it is measured (docs/ADAPTER_MATRIX.md marks this row as 未实测).
  nativeSkillSourceScopes: ['global'],
  // Measured: a real ACP probe returned 0 announced commands, so DSH cannot advertise native
  // skill commands to the catalog. Other adapters stay silent (unknown => treated as true).
  advertisesSkillCommands: false,
  skillDirs: {
    global: {
      label: 'DeepSeek Harness (global)',
      resolveDir: (homeDir) => path.join(homeDir, '.dsh', 'skills'),
      optional: false,
      protectedEntries: [],
      notes: 'DSH also scans ~/.agents/skills natively.',
    },
    project: {
      label: 'DeepSeek Harness (project)',
      resolveDir: (projectDir) => path.join(projectDir, '.dsh', 'skills'),
      optional: false,
      protectedEntries: [],
      notes: 'DSH also scans <project>/.agents/skills natively.',
    },
  },
  discover(ctx: AdapterDiscoveryContext) {
    const dshAppDir = path.join(ctx.localAppData, 'Programs', 'DeepSeek Harness');
    const electronExe = path.join(dshAppDir, 'DeepSeek Harness.exe');
    const appAsar = path.join(dshAppDir, 'resources', 'app.asar');
    const cmdFallback = path.join(dshAppDir, 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd');
    const pathFallback = findInPath(
      ctx.platform === 'win32' ? ['dsh.cmd', 'dsh.exe', 'dsh'] : ['dsh'],
      ctx.env,
    );
    const desktopPatch = resolveDshDesktopPatchFile(ctx.env, ctx.homeDir);

    const searchedPaths = [
      electronExe,
      appAsar,
      cmdFallback,
      ...(pathFallback ? [pathFallback] : []),
    ];

    if (ctx.platform === 'win32' && existsFile(electronExe) && existsPath(appAsar)) {
      return {
        found: true,
        searchedPaths,
        spec: buildDshElectronSpec(electronExe, appAsar, desktopPatch),
      };
    }

    const fallback = firstExisting([cmdFallback, pathFallback ?? '']);
    if (fallback) {
      return {
        found: true,
        searchedPaths,
        spec: this.buildLaunchSpec(fallback, ctx),
      };
    }

    return {
      found: false,
      searchedPaths,
    };
  },
  buildLaunchSpec(command: string, ctx: AdapterDiscoveryContext): AcpLaunchSpec {
    const desktopPatch = resolveDshDesktopPatchFile(ctx.env, ctx.homeDir);
    if (
      ctx.platform === 'win32' &&
      path.basename(command).toLowerCase() === 'deepseek harness.exe'
    ) {
      const siblingAsar = path.join(path.dirname(command), 'resources', 'app.asar');
      if (existsPath(siblingAsar)) {
        return buildDshElectronSpec(command, siblingAsar, desktopPatch);
      }
    }
    const patchArgs = desktopPatch ? ['--patch', desktopPatch] : [];
    return {
      id: 'dsh',
      title: 'DeepSeek Harness (ACP)',
      tier: 'native-acp',
      command,
      args: ['--profile', 'acp', ...patchArgs],
    };
  },
};
