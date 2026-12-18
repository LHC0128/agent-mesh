import path from 'node:path';
import type { AcpLaunchSpec } from '@agent-mesh/acp-core';
import { executableCandidates } from '../bin-dirs.js';
import { firstExisting } from '../helpers.js';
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
  install: {
    docsUrl: 'https://docs.qoder.cn',
    commands: {
      win32: ['irm https://qoder.com.cn/install.ps1 | iex', 'npm install -g @qodercn-ai/qoderclicn'],
      posix: ['curl -fsSL https://qoder.com.cn/install | bash', 'npm install -g @qodercn-ai/qoderclicn'],
    },
    npmPackages: ['@qodercn-ai/qoderclicn'],
    // Sign in from the CLI's own prompt with /login.
    loginCommand: 'qoderclicn',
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
    const exe = ctx.platform === 'win32' ? '.exe' : '';
    // Qoder CN: the official installer's ~/.qoder-cn/bin layout, or npm @qodercn-ai/qoderclicn.
    const cn = executableCandidates(['qoderclicn'], ctx, [
      path.join(ctx.homeDir, '.qoder-cn', 'bin', 'qoderclicn', `qoderclicn${exe}`),
      path.join(ctx.homeDir, '.qoder-cn', 'bin', `qoderclicn${exe}`),
    ]);
    // The international Qoder CLI (npm @qoder-ai/qodercli) serves the same `--acp` mode. Its
    // ~/.qoder/bin location mirrors the CN installer and is not measured on a real install.
    const international = executableCandidates(['qodercli'], ctx, [
      path.join(ctx.homeDir, '.qoder', 'bin', 'qodercli', `qodercli${exe}`),
    ]);
    const searchedPaths = [...new Set([...cn, ...international])];
    const command = firstExisting(searchedPaths);

    if (!command) {
      return { found: false, searchedPaths };
    }

    return {
      found: true,
      searchedPaths,
      ...(cn.includes(command)
        ? {}
        : { notes: 'International Qoder CLI (qodercli); skill dirs still follow the CN layout.' }),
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
