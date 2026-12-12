import path from 'node:path';
import type { AcpLaunchSpec } from '@agent-mesh/acp-core';
import { findInPath, firstExisting } from '../helpers.js';
import type { AdapterDefinition, AdapterDiscoveryContext } from '../types.js';

const MISSING_CODEX_ACP_NOTE =
  '需要安装官方 ACP 适配器 @agentclientprotocol/codex-acp（提供 codex-acp）。';
const READY_CODEX_ACP_NOTE =
  'Official ACP adapter (@agentclientprotocol/codex-acp); uses real HOME and native Codex config.';

export const codexAdapter: AdapterDefinition = {
  id: 'codex',
  title: 'Codex (codex-acp)',
  shortName: 'Codex',
  tier: 'official-acp-adapter',
  primary: false,
  skillDirs: {
    global: {
      label: 'Codex (global)',
      resolveDir: (homeDir) => path.join(homeDir, '.codex', 'skills'),
      optional: true,
      protectedEntries: ['.system'],
      notes: 'Preserves built-in .system directory.',
    },
  },
  discover(ctx: AdapterDiscoveryContext) {
    const appData = ctx.env.APPDATA ?? path.join(ctx.homeDir, 'AppData', 'Roaming');
    const candidates =
      ctx.platform === 'win32'
        ? [
            findInPath(['codex-acp.exe', 'codex-acp.cmd'], ctx.env) ?? '',
            path.join(appData, 'npm', 'codex-acp.cmd'),
            path.join(ctx.localAppData, 'pnpm', 'codex-acp.cmd'),
            path.join(ctx.homeDir, '.local', 'bin', 'codex-acp.exe'),
            path.join(ctx.homeDir, '.local', 'bin', 'codex-acp.cmd'),
            path.join(ctx.homeDir, '.cargo', 'bin', 'codex-acp.exe'),
          ]
        : [
            findInPath(['codex-acp'], ctx.env) ?? '',
            path.join(ctx.homeDir, '.local', 'bin', 'codex-acp'),
            path.join(ctx.homeDir, '.cargo', 'bin', 'codex-acp'),
            '/usr/local/bin/codex-acp',
          ];

    const searchedPaths = [...new Set(candidates.filter(Boolean))];
    const command = firstExisting(searchedPaths);

    if (!command) {
      return {
        found: false,
        searchedPaths,
        notes: MISSING_CODEX_ACP_NOTE,
      };
    }

    return {
      found: true,
      searchedPaths,
      notes: READY_CODEX_ACP_NOTE,
      spec: this.buildLaunchSpec(command, ctx),
    };
  },
  buildLaunchSpec(command: string): AcpLaunchSpec {
    return {
      id: 'codex',
      title: 'Codex (codex-acp)',
      tier: 'official-acp-adapter',
      command,
      args: [],
      notes: READY_CODEX_ACP_NOTE,
    };
  },
};
