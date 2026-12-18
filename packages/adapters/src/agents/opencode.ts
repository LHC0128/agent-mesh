import { defineOfficialAcpAdapter, type OfficialAcpAdapterSpec } from './official-acp.js';

/** OpenCode speaks ACP itself (`opencode acp`, verified on @opencode/cli 2.6.3 and opencode-ai 1.15.11). */
export const OPENCODE_ACP_SPEC: OfficialAcpAdapterSpec = {
  id: 'opencode',
  tier: 'native-acp',
  title: 'OpenCode (opencode acp)',
  shortName: 'OpenCode',
  binNames: ['opencode'],
  args: ['acp'],
  missingNote: '需要安装 OpenCode CLI（npm 包 @opencode/cli 或 opencode-ai，提供 opencode 命令）。',
  readyNote: 'Native OpenCode ACP server (opencode acp); uses real HOME and native OpenCode config.',
  // OpenCode Go 5h/weekly/monthly meters via `opencode api experimental.usage.limits` (quota.ts).
  quotaSupport: 'full',
  // The v2 installer script puts the binary in ~/.opencode/bin unless told otherwise.
  extraHomeCandidates: { posix: ['.opencode/bin/opencode'] },
  install: {
    docsUrl: 'https://opencode.ai/docs',
    commands: {
      win32: ['npm install -g @opencode/cli'],
      posix: ['curl -fsSL https://opencode.ai/v2/install | bash', 'npm install -g @opencode/cli'],
    },
    npmPackages: ['@opencode/cli'],
    loginCommand: 'opencode',
  },
};

export const opencodeAdapter = defineOfficialAcpAdapter(OPENCODE_ACP_SPEC);
