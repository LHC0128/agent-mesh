import path from 'node:path';
import { defineOfficialAcpAdapter, type OfficialAcpAdapterSpec } from './official-acp.js';

export const CODEX_ACP_SPEC: OfficialAcpAdapterSpec = {
  id: 'codex',
  title: 'Codex (codex-acp)',
  shortName: 'Codex',
  binNames: ['codex-acp'],
  extraHomeCandidates: {
    win32: ['.cargo/bin/codex-acp.exe'],
    posix: ['.cargo/bin/codex-acp'],
  },
  args: [],
  missingNote: '需要安装官方 ACP 适配器 @agentclientprotocol/codex-acp（提供 codex-acp）。',
  readyNote:
    'Official ACP adapter (@agentclientprotocol/codex-acp); uses real HOME and native Codex config.',
  // Probe: 55 announced commands include a skill that exists only in the probed `.agents/skills`
  // source, for both the global and the project scope.
  nativeSkillSourceScopes: ['global', 'project'],
  quotaSupport: 'full',
  skillDirs: {
    global: {
      label: 'Codex (global)',
      resolveDir: (homeDir) => path.join(homeDir, '.codex', 'skills'),
      optional: true,
      protectedEntries: ['.system'],
      notes: 'Preserves built-in .system directory.',
    },
  },
};

export const codexAdapter = defineOfficialAcpAdapter(CODEX_ACP_SPEC);
