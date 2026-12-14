import path from 'node:path';
import type { AcpLaunchSpec } from '@agent-mesh/acp-core';
import { findInPath, firstExisting } from '../helpers.js';
import type { AdapterDefinition, AdapterDiscoveryContext } from '../types.js';

export const qoderAdapter: AdapterDefinition = {
  id: 'qoder',
  title: 'Qoder CLI CN',
  shortName: 'Qoder CLI',
  tier: 'native-acp',
  primary: true,
  quotaSupport: 'account-only',
  // Probe: 43 global + 44 project-scope announced commands both include a skill that exists only
  // in the probed `.agents/skills` source, while ~/.qoder-cn/skills does not exist at all, so
  // linking either scope would only add a duplicate source.
  nativeSkillSourceScopes: ['global', 'project'],
  quirks: {
    persistsModelPreference: true,
    exitOnStdinEof: false,
    notes: 'session/set_model and session/set_config_option mutate Qoder persisted default model.',
  },
  skillDirs: {
    global: {
      label: 'Qoder CLI CN (global)',
      resolveDir: (homeDir) => path.join(homeDir, '.qoder-cn', 'skills'),
      optional: false,
      protectedEntries: [],
      notes: 'Qoder CLI CN also discovers ~/.agents/skills directly.',
    },
    project: {
      label: 'Qoder CLI (project)',
      resolveDir: (projectDir) => path.join(projectDir, '.qoder', 'skills'),
      optional: false,
      protectedEntries: [],
    },
  },
  discover(ctx: AdapterDiscoveryContext) {
    const candidates =
      ctx.platform === 'win32'
        ? [
            path.join(ctx.homeDir, '.qoder-cn', 'bin', 'qoderclicn', 'qoderclicn.exe'),
            path.join(ctx.homeDir, '.qoder-cn', 'bin', 'qoderclicn.exe'),
            findInPath(['qoderclicn.exe', 'qoderclicn.cmd', 'qodercli.exe'], ctx.env) ?? '',
          ]
        : [
            path.join(ctx.homeDir, '.qoder-cn', 'bin', 'qoderclicn', 'qoderclicn'),
            findInPath(['qoderclicn', 'qodercli'], ctx.env) ?? '',
          ];

    const searchedPaths = candidates.filter(Boolean);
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
      id: 'qoder',
      title: 'Qoder CLI CN',
      tier: 'native-acp',
      command,
      args: ['--acp'],
      notes: 'Native tools enabled (never passes --tools "").',
    };
  },
};
