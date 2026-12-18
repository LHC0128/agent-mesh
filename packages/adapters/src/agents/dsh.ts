import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AcpLaunchSpec } from '@agent-mesh/acp-core';
import { executableCandidates } from '../bin-dirs.js';
import { existsFile, existsPath, firstExisting } from '../helpers.js';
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

/**
 * The DSH CLI running this process, when it is the npm package's own entry (`node .../@deepseek-ai/dsh/lib/bin.js`).
 * npx starts it through a .bin link, so the entry is compared after resolving links.
 */
function runningDshCli(ctx: AdapterDiscoveryContext): { execPath: string; entry: string } | undefined {
  const { hostExecPath: execPath, hostEntry } = ctx;
  if (!execPath || !hostEntry || !/^node(?:\.exe)?$/i.test(path.basename(execPath))) return undefined;
  let entry: string;
  try {
    entry = fs.realpathSync(hostEntry);
  } catch {
    // The entry script vanished (npx cache cleaned): this fallback simply does not apply.
    return undefined;
  }
  if (!/[\\/]@deepseek-ai[\\/]dsh[\\/]lib[\\/]bin\.js$/i.test(entry)) return undefined;
  return existsFile(execPath) ? { execPath, entry } : undefined;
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
  install: {
    docsUrl: 'https://www.npmjs.com/package/@deepseek-ai/dsh',
    commands: {
      win32: ['npm install -g @deepseek-ai/dsh'],
      posix: ['npm install -g @deepseek-ai/dsh'],
    },
  },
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
    const desktopPatch = resolveDshDesktopPatchFile(ctx.env, ctx.homeDir);
    const programFiles = ctx.env.ProgramFiles?.trim() || ctx.env.PROGRAMFILES?.trim();
    // Desktop installs: per-user (default) and per-machine. Their Electron runtime is launched
    // directly so no cmd.exe wrapper sits between the mesh and the agent.
    const appDirs =
      ctx.platform === 'win32'
        ? [
            path.join(ctx.localAppData, 'Programs', 'DeepSeek Harness'),
            ...(programFiles ? [path.join(programFiles, 'DeepSeek Harness')] : []),
          ]
        : [];
    const searchedPaths: string[] = [];
    for (const appDir of appDirs) {
      const electronExe = path.join(appDir, 'DeepSeek Harness.exe');
      const appAsar = path.join(appDir, 'resources', 'app.asar');
      searchedPaths.push(electronExe, appAsar);
      if (existsFile(electronExe) && existsPath(appAsar)) {
        return { found: true, searchedPaths, spec: buildDshElectronSpec(electronExe, appAsar, desktopPatch) };
      }
    }
    const bundledCli = appDirs.map((appDir) => path.join(appDir, 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'));
    // npm i -g @deepseek-ai/dsh puts `dsh` on PATH or in a global bin dir.
    const cliCandidates = [...bundledCli, ...executableCandidates(['dsh'], ctx)];
    searchedPaths.push(...cliCandidates);
    const fallback = firstExisting(cliCandidates);
    if (fallback) {
      return { found: true, searchedPaths, spec: this.buildLaunchSpec(fallback, ctx) };
    }
    // `npx @deepseek-ai/dsh web` leaves no `dsh` anywhere: reuse the CLI that hosts this plugin.
    const host = runningDshCli(ctx);
    if (host) {
      searchedPaths.push(host.entry);
      return {
        found: true,
        searchedPaths,
        spec: {
          id: 'dsh',
          title: 'DeepSeek Harness (ACP)',
          tier: 'native-acp',
          command: host.execPath,
          args: [host.entry, '--profile', 'acp', ...(desktopPatch ? ['--patch', desktopPatch] : [])],
          notes: 'Runs the DSH CLI that hosts Agent Mesh (no dsh on PATH, e.g. started through npx).',
        },
      };
    }
    return { found: false, searchedPaths };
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
