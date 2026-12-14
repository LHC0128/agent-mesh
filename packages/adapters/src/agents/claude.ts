import path from 'node:path';
import { defineOfficialAcpAdapter, type OfficialAcpAdapterSpec } from './official-acp.js';

export const CLAUDE_ACP_SPEC: OfficialAcpAdapterSpec = {
  id: 'claude',
  title: 'Claude Code (claude-agent-acp)',
  shortName: 'Claude Code',
  binNames: ['claude-agent-acp'],
  args: [],
  missingNote:
    '需要安装官方 ACP 适配器 @agentclientprotocol/claude-agent-acp（提供 claude-agent-acp）。',
  readyNote:
    'Official ACP adapter (@agentclientprotocol/claude-agent-acp); uses real HOME and native Claude Code config.',
  quotaSupport: 'account-only',
  // No nativeSkillSourceScopes on purpose: the probes found 71 commands in both the global and the
  // project scope, and none of them was a skill that exists only in `.agents/skills`, so Claude Code
  // needs the ~/.claude/skills and <project>/.claude/skills links.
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
};

export const claudeAdapter = defineOfficialAcpAdapter(CLAUDE_ACP_SPEC);
