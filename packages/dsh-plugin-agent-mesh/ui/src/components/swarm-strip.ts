/** The swarm line above a conversation: its state, its size and the ways into the work graph. */
import { h, React } from '../runtime.js';
import type { SwarmDetailView } from '../contracts.js';
import { shorten, StatusPill } from './common.js';
import { lostContext, swarmAsleep } from './runtime-phase.js';
import { tr } from '../i18n/index.js';

export interface SwarmStripProps {
  detail: SwarmDetailView;
  /** No member is running although the swarm is active. */
  idle: boolean;
  /** Inside the split pane the graph is already next to the conversation. */
  inPane: boolean;
  onOpen: (tab: string) => void;
}

export function SwarmStrip({ detail, idle, inPane, onOpen }: SwarmStripProps) {
  const { swarm, members, budget, board } = detail;
  const coordinator = members.find((member) => member.role === 'coordinator');
  // Said until its first turn in the new session is over; the member card keeps saying it.
  const startedOver = Boolean(coordinator && lostContext(coordinator) && (coordinator.sessionTurnCount ?? 0) <= 1);
  const open = (tab: string, label: string) =>
    h('button', { type: 'button', className: 'am-btn tiny', onClick: () => onOpen(tab) }, label);
  return h(
    React.Fragment,
    null,
    inPane
      ? null
      : h(
          'div',
          { className: 'am-swarm-strip' },
          h(
            'div',
            { className: 'am-swarm-strip-main' },
            h(StatusPill, {
              status: swarm.status === 'active' && idle ? 'waiting' : swarm.status,
              ...(swarmAsleep(detail) ? { label: tr('swarm.archiveSleeping'), title: tr('chat.phaseParkedTitle') } : {}),
            }),
            h('strong', null, shorten(swarm.title || swarm.goal || tr('chat.swarmFallbackTitle'), 36)),
            h(
              'span',
              { className: 'am-dim' },
              tr('swarm.swarmBarMeta', { count: members.length, used: budget?.used ?? 0, limit: budget?.limit ?? 0 }),
            ),
          ),
          h(
            'div',
            { className: 'am-ctrl-group' },
            open('graph', tr('chat.collaborationGraph')),
            open('board', tr('chat.boardCount', { count: Math.max(swarm.boardHeadSeq || 0, (board || []).length) })),
            open('activity', tr('chat.subAgentActivity')),
          ),
        ),
    startedOver
      ? h('div', { className: 'am-notice-row', 'data-severity': 'warning', 'data-role': 'context-lost' }, tr('swarm.contextLost'))
      : null,
  );
}
