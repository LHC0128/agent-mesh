/**
 * What each swarm member is doing and which way a loop edge points. Both are derived from the
 * snapshot only, so a stale pane cannot claim something the backend has not reported.
 */
import { SWARM_COORDINATOR } from './swarm-shared.js';
import type { AmMemberSignals, AmTopoEdge, MeshStore } from './ui-types.js';
import type { SwarmDetailView, SwarmMemberRecord } from './contracts.js';
import { tr } from './i18n/index.js';

export function memberSignals(
  member: SwarmMemberRecord,
  detail: SwarmDetailView,
  s: Pick<MeshStore, 'activityBySession' | 'pendingApprovals'> | null,
): AmMemberSignals {
  // The store is optional so a card can still render (state, branch, gate evidence) without live
  // session signals; every real pane passes it.
  const activity = (member.sessionId && s?.activityBySession.get(member.sessionId)) || null;
  const planEntry = (activity?.plan || []).find((entry) => entry.status === 'in_progress');
  const approval =
    s?.pendingApprovals.find((item) => item.sessionId === member.sessionId) || null;
  const board = detail.board || [];
  const undelivered = board.filter(
    (post) =>
      post.seq > member.deliveredSeq &&
      post.seq <= member.pendingWakeSeq &&
      post.sender !== member.name,
  );
  const lastUndelivered = undelivered[undelivered.length - 1] || null;
  const ownLast = [...board].reverse().find((post) => post.sender === member.name) || null;
  const asksCoordinator =
    member.state === 'waiting' &&
    ownLast &&
    (ownLast.kind === 'question' || ownLast.kind === 'blocker') &&
    (ownLast.mentions || []).includes(SWARM_COORDINATOR);
  return {
    doing: activity?.lastTool?.title || '',
    plan: planEntry?.content || '',
    blocked: approval ? tr('swarm.signalAwaitingApproval', { title: approval.title }) : asksCoordinator ? tr('swarm.signalAwaitingCoordinator') : '',
    waitingFor: lastUndelivered ? lastUndelivered.sender || tr('swarm.senderYou') : '',
  };
}

export function directedEdges(detail: SwarmDetailView): AmTopoEdge[] {
  const board = detail.board || [];
  const members = new Map<string, SwarmMemberRecord>(
    (detail.members || []).map((member) => [member.name, member] as const),
  );
  const latestPairs = new Set<string>();
  for (let index = board.length - 1; index >= 0; index -= 1) {
    const post = board[index];
    if (!post?.sender) continue;
    const targets = (post.mentions || []).filter(
      (name) => name && name !== 'all' && name !== post.sender && members.has(name),
    );
    if (targets.length === 0) continue;
    for (const target of targets) {
      latestPairs.add([post.sender, target].sort().join('|'));
    }
    break;
  }
  const result: AmTopoEdge[] = [];
  for (const edge of detail.edges || []) {
    const [a, b] = String(edge.pairKey || '').split('|');
    if (!a || !b) continue;
    let from = '';
    for (let index = board.length - 1; index >= 0; index -= 1) {
      const post = board[index];
      if (post?.sender === a && (post.mentions || []).includes(b)) {
        from = a;
        break;
      }
      if (post?.sender === b && (post.mentions || []).includes(a)) {
        from = b;
        break;
      }
    }
    if (!from) {
      if (members.get(b)?.spawnedBy === a) from = a;
      else if (members.get(a)?.spawnedBy === b) from = b;
    }
    result.push({
      pairKey: edge.pairKey,
      from: from || a,
      to: from === a ? b : from === b ? a : b,
      directed: Boolean(from),
      hops: edge.totalHops || 0,
      paused: Boolean(edge.paused),
      pauseReason: edge.pauseReason || '',
      latest: latestPairs.has(edge.pairKey),
    });
  }
  return result;
}
