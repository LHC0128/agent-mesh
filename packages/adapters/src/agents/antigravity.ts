import path from 'node:path';
import type { AcpLaunchSpec } from '@agent-mesh/acp-core';
import { executableCandidates } from '../bin-dirs.js';
import { firstExisting } from '../helpers.js';
import type { AdapterDefinition, AdapterDiscoveryContext } from '../types.js';

export const antigravityAdapter: AdapterDefinition = {
  id: 'antigravity',
  title: 'Antigravity CLI (agy)',
  shortName: 'Antigravity',
  tier: 'native-acp',
  primary: true,
  quotaSupport: 'full',
  // Probe: 47 announced commands include a skill that exists only in the probed `.agents/skills`
  // source, for both the global and the project scope.
  nativeSkillSourceScopes: ['global', 'project'],
  quirks: {
    exitOnStdinEof: false,
    notes: 'Requires AGY_CLI_DISABLE_AUTO_UPDATE=true to prevent background auto-update popups.',
  },
  install: {
    docsUrl: 'https://antigravity.google/docs/getting-started/',
    commands: {
      win32: ['irm https://antigravity.google/cli/install.ps1 | iex'],
      posix: ['curl -fsSL https://antigravity.google/cli/install.sh | bash'],
    },
    loginCommand: 'agy login',
  },
  skillDirs: {
    global: {
      label: 'Antigravity (global)',
      resolveDir: (homeDir) => path.join(homeDir, '.gemini', 'config', 'skills'),
      optional: false,
      protectedEntries: [],
    },
    project: {
      label: 'Antigravity (project)',
      resolveDir: (projectDir) => path.join(projectDir, '.gemini', 'skills'),
      optional: false,
      protectedEntries: [],
    },
  },
  discover(ctx: AdapterDiscoveryContext) {
    // The official installers put agy in %LOCALAPPDATA%/agy/bin (Windows) or ~/.local/bin (POSIX,
    // covered by the global bin dirs); WinGet links and PATH are covered there as well.
    const native =
      ctx.platform === 'win32'
        ? [
            path.join(ctx.localAppData, 'agy', 'bin', 'agy.exe'),
            path.join(ctx.localAppData, 'Programs', 'Antigravity', 'bin', 'agy.exe'),
          ]
        : [];
    const searchedPaths = executableCandidates(['agy'], ctx, native);
    const command = firstExisting(searchedPaths);

    if (!command) {
      return { found: false, searchedPaths };
    }

    return {
      found: true,
      searchedPaths,
      spec: this.buildLaunchSpec(command, ctx),
    };
  },
  buildLaunchSpec(command: string): AcpLaunchSpec {
    return {
      id: 'antigravity',
      title: 'Antigravity CLI (agy)',
      tier: 'native-acp',
      command,
      args: ['acp', '--stdio'],
      env: { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
      notes: 'Uses real HOME and default customizations; disables background auto-updater.',
    };
  },
};
