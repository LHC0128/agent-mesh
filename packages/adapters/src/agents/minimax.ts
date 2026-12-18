import path from 'node:path';
import type { AcpLaunchSpec } from '@agent-mesh/acp-core';
import { executableCandidates, executableFileNames } from '../bin-dirs.js';
import { firstExisting } from '../helpers.js';
import type { AdapterDefinition, AdapterDiscoveryContext } from '../types.js';

export const minimaxAdapter: AdapterDefinition = {
  id: 'minimax',
  title: 'MiniMax Code (mcode)',
  shortName: 'MiniMax Code',
  tier: 'native-acp',
  primary: false,
  quotaSupport: 'full',
  install: {
    docsUrl: 'https://www.npmjs.com/package/@minimax-ai/code',
    commands: {
      win32: ['npm install -g @minimax-ai/code'],
      posix: ['npm install -g @minimax-ai/code'],
    },
    npmPackages: ['@minimax-ai/code'],
    loginCommand: 'mcode',
  },
  skillDirs: {
    global: {
      label: 'MiniMax Code (global)',
      resolveDir: (homeDir) => path.join(homeDir, '.minimax', 'skills'),
      optional: true,
      protectedEntries: [],
    },
    project: {
      label: 'MiniMax Code (project)',
      resolveDir: (projectDir) => path.join(projectDir, '.minimax', 'skills'),
      optional: true,
      protectedEntries: [],
    },
  },
  discover(ctx: AdapterDiscoveryContext) {
    const installDir = ctx.env.MCODE_INSTALL_DIR?.trim();
    const names = executableFileNames(['mcode'], ctx.platform);
    // An explicit MCODE_INSTALL_DIR outranks PATH; the installer's ~/.minimax-code outranks globals.
    const explicit = installDir
      ? names.flatMap((name) => [path.join(installDir, name), path.join(installDir, 'bin', name)])
      : [];
    const native = names.flatMap((name) => [
      path.join(ctx.homeDir, '.minimax-code', name),
      path.join(ctx.homeDir, '.minimax-code', 'bin', name),
    ]);
    const searchedPaths = [...new Set([...explicit, ...executableCandidates(['mcode'], ctx, native)])];
    const command = firstExisting(searchedPaths);

    if (!command) {
      return {
        found: false,
        searchedPaths,
        notes: '需要安装 MiniMax Code CLI（@minimax-ai/code，提供 mcode 命令）。',
      };
    }

    return {
      found: true,
      searchedPaths,
      spec: this.buildLaunchSpec(command, ctx),
    };
  },
  buildLaunchSpec(command: string): AcpLaunchSpec {
    return {
      id: 'minimax',
      title: 'MiniMax Code (mcode)',
      tier: 'native-acp',
      command,
      args: ['acp'],
      notes: 'Native MiniMax Code ACP server (mcode acp); uses real HOME and native config.',
    };
  },
};
