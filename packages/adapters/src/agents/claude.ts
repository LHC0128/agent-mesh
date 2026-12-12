import path from 'node:path';
import type { AcpLaunchSpec } from '@agent-mesh/acp-core';
import { findInPath, firstExisting } from '../helpers.js';
import type { AdapterDefinition, AdapterDiscoveryContext } from '../types.js';

const MISSING_CLAUDE_ACP_NOTE =
  '需要安装官方 ACP 适配器 @agentclientprotocol/claude-agent-acp（提供 claude-agent-acp）。';
const READY_CLAUDE_ACP_NOTE =
  'Official ACP adapter (@agentclientprotocol/claude-agent-acp); uses real HOME and native Claude Code config.';

export const claudeAdapter: AdapterDefinition = {
  id: 'claude',
  title: 'Claude Code (claude-agent-acp)',
  shortName: 'Claude Code',
  tier: 'official-acp-adapter',
  primary: false,
  skillDirs: {
    global: {
      label: 'Claude Code (global)',
      resolveDir: (homeDir) => path.join(homeDir, '.claude', 'skills'),
      optional: true,
      protectedEntries: [],
    },
    project: {
      label: 'Claude Code (project)',
      resolveDir: (projectDir) => path.join(projectDir, '.claude', 'skills'),
      optional: true,
      protectedEntries: [],
    },
  },
  discover(ctx: AdapterDiscoveryContext) {
    const appData = ctx.env.APPDATA ?? path.join(ctx.homeDir, 'AppData', 'Roaming');
    const candidates =
      ctx.platform === 'win32'
        ? [
            findInPath(['claude-agent-acp.exe', 'claude-agent-acp.cmd'], ctx.env) ?? '',
            path.join(appData, 'npm', 'claude-agent-acp.cmd'),
            path.join(ctx.localAppData, 'pnpm', 'claude-agent-acp.cmd'),
            path.join(ctx.homeDir, '.local', 'bin', 'claude-agent-acp.exe'),
            path.join(ctx.homeDir, '.local', 'bin', 'claude-agent-acp.cmd'),
          ]
        : [
            findInPath(['claude-agent-acp'], ctx.env) ?? '',
            path.join(ctx.homeDir, '.local', 'bin', 'claude-agent-acp'),
            '/usr/local/bin/claude-agent-acp',
          ];

    const searchedPaths = [...new Set(candidates.filter(Boolean))];
    const command = firstExisting(searchedPaths);

    if (!command) {
      return {
        found: false,
        searchedPaths,
        notes: MISSING_CLAUDE_ACP_NOTE,
      };
    }

    return {
      found: true,
      searchedPaths,
      notes: READY_CLAUDE_ACP_NOTE,
      spec: this.buildLaunchSpec(command, ctx),
    };
  },
  buildLaunchSpec(command: string): AcpLaunchSpec {
    return {
      id: 'claude',
      title: 'Claude Code (claude-agent-acp)',
      tier: 'official-acp-adapter',
      command,
      args: [],
      notes: READY_CLAUDE_ACP_NOTE,
    };
  },
};
