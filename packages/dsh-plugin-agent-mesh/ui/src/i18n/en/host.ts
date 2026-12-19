import type { DictShape } from '../types.js';
import type { host as zh } from '../zh/host.js';

export const host: DictShape<typeof zh> = {
  nav: 'Agent Mesh',
  panel: 'Agent Mesh',
  newSession: 'New Session',
  standaloneLanguage: 'Chinese',
  standaloneLanguageHint: 'Switch the interface language',
  standaloneEmpty: 'The panel is not ready yet; reload the page.',
  standaloneViewConversations: 'Conversations',
  convFilterExternal: 'External',
  convFilterAll: 'All',
  convLive: 'Live',
  convHistory: 'History',
  convEmpty: 'No swarm matches yet.',
  convPick: 'Pick a swarm on the left to read its conversations.',
  convBoardTab: 'Coordination',
  convBoardPlaceholder: 'Post to the board; the coordinator receives it…',
  convOlderPosts: 'Older posts',
  convBroadcast: 'everyone',
  convLoading: 'Loading…',
  convReadOnly: 'This swarm has ended; it is read-only.',
  convSend: 'Send',
  convNoPosts: 'No posts on the board yet.',
};
