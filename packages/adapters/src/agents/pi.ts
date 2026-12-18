import { defineOfficialAcpAdapter, type OfficialAcpAdapterSpec } from './official-acp.js';

/**
 * pi has no ACP mode of its own (only text/json/rpc), so it is reached through the community
 * `pi-acp` bridge, which drives `pi --mode rpc` with the user's real pi install and config.
 */
export const PI_ACP_SPEC: OfficialAcpAdapterSpec = {
  id: 'pi',
  title: 'Pi (pi-acp)',
  shortName: 'Pi',
  binNames: ['pi-acp'],
  args: [],
  missingNote:
    '需要安装 pi（@earendil-works/pi-coding-agent）与社区 ACP 适配器 pi-acp（npm 包 pi-acp，提供 pi-acp 命令）。',
  readyNote: 'Community ACP adapter (pi-acp) over pi RPC mode; uses real HOME and native pi config.',
  install: {
    docsUrl: 'https://www.npmjs.com/package/pi-acp',
    commands: {
      win32: ['npm install -g @earendil-works/pi-coding-agent pi-acp'],
      posix: ['npm install -g @earendil-works/pi-coding-agent pi-acp'],
    },
    npmPackages: ['@earendil-works/pi-coding-agent', 'pi-acp'],
    loginCommand: 'pi',
  },
};

export const piAdapter = defineOfficialAcpAdapter(PI_ACP_SPEC);
