import path from 'node:path';
import type { AcpLaunchSpec } from '@agent-mesh/acp-core';
import { findInPath, firstExisting } from '../helpers.js';
import type { AdapterDefinition, AdapterDiscoveryContext } from '../types.js';

export const minimaxAdapter: AdapterDefinition = {
  id: 'minimax',
  title: 'MiniMax Code (mcode)',
  shortName: 'MiniMax Code',
  tier: 'native-acp',
  primary: false,
  quotaSupport: 'unsupported',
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
    const candidates: string[] = [];

    if (ctx.platform === 'win32') {
      const appData = ctx.env.APPDATA ?? path.join(ctx.homeDir, 'AppData', 'Roaming');
      if (installDir) {
        candidates.push(
          path.join(installDir, 'mcode.exe'),
          path.join(installDir, 'mcode.cmd'),
          path.join(installDir, 'bin', 'mcode.exe'),
          path.join(installDir, 'bin', 'mcode.cmd'),
        );
      }
      candidates.push(
        findInPath(['mcode.exe', 'mcode.cmd'], ctx.env) ?? '',
        path.join(ctx.homeDir, '.minimax-code', 'mcode.exe'),
        path.join(ctx.homeDir, '.minimax-code', 'mcode.cmd'),
        path.join(ctx.homeDir, '.minimax-code', 'bin', 'mcode.exe'),
        path.join(ctx.homeDir, '.minimax-code', 'bin', 'mcode.cmd'),
        path.join(appData, 'npm', 'mcode.cmd'),
        path.join(ctx.localAppData, 'pnpm', 'mcode.cmd'),
        path.join(ctx.homeDir, '.local', 'bin', 'mcode.exe'),
        path.join(ctx.homeDir, '.local', 'bin', 'mcode.cmd'),
      );
    } else {
      if (installDir) {
        candidates.push(
          path.join(installDir, 'mcode'),
          path.join(installDir, 'bin', 'mcode'),
        );
      }
      candidates.push(
        findInPath(['mcode'], ctx.env) ?? '',
        path.join(ctx.homeDir, '.minimax-code', 'mcode'),
        path.join(ctx.homeDir, '.minimax-code', 'bin', 'mcode'),
        path.join(ctx.homeDir, '.local', 'bin', 'mcode'),
        '/usr/local/bin/mcode',
      );
    }

    const searchedPaths = [...new Set(candidates.filter(Boolean))];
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
