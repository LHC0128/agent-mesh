import type { MeshSessionView, SwarmDetailView, SwarmMemberRecord } from './contracts.js';
import type { PortraitScene } from './portraits/scenes.js';
import type { AmFeedInput } from './ui-composer-types.js';
import type { MeshStore } from './ui-types.js';

export function runningScene(last?: AmFeedInput): PortraitScene {
  if (last?.role === 'assistant' && last.streaming) return 'working';
  return last?.role === 'tool' && (last.status === 'pending' || last.status === 'in_progress')
    ? 'working' : 'thinking';
}

function liveScene(s: MeshStore | null | undefined, id: string | null | undefined, view?: MeshSessionView,
  phase: NonNullable<SwarmDetailView['memberPhases']>[string] | undefined = view?.phase): PortraitScene | undefined {
  if (view?.session.status === 'error' || phase === 'error' || phase === 'missing') return 'error';
  if (view?.session.status === 'closed' || phase === 'closed') return 'idle';
  if (phase === 'awaiting_approval' || (id && s?.pendingApprovals.some((ap) => ap.sessionId === id))) return 'waiting';
  if (phase === 'initializing' || phase === 'starting') return 'thinking';
  return undefined;
}

export function sessionScene(s: MeshStore, id?: string, pair?: string): PortraitScene {
  const view = id ? s.sessions.find((v) => v.session.id === id) : undefined;
  const state = liveScene(s, id, view);
  if (state) return state;
  const last = (pair ? s.messagesByPair.get(pair) : undefined)?.at(-1) ?? (id ? s.sessionFeedBySessionId.get(id)?.at(-1) : undefined);
  if ((pair && s.busyPairs.has(pair)) || view?.session.status === 'running' || view?.phase === 'running') {
    return runningScene(last);
  }
  if (last?.role === 'error') return 'error';
  return last?.role === 'assistant' && !last.streaming ? 'done' : 'idle';
}

export function memberScene(s: MeshStore | null | undefined, detail: SwarmDetailView | null | undefined,
  member: SwarmMemberRecord): PortraitScene {
  if (member.state === 'failed') return 'error';
  if (member.state === 'proposed') return 'waiting';
  if (member.state === 'stopped' || member.state === 'killed') return 'idle';
  const id = member.sessionId;
  const view = id ? s?.sessions?.find((v) => v.session.id === id) : undefined;
  const phase = view?.phase ?? detail?.memberPhases?.[member.name];
  const state = liveScene(s, id, view, phase);
  if (state) return state;
  if (member.state === 'spawning' || member.state === 'queued') return 'thinking';
  if (member.state === 'working' || phase === 'running' || view?.session.status === 'running') {
    const last = id ? s?.sessionFeedBySessionId?.get(id)?.at(-1) : undefined;
    return last?.role === 'thought' && last.streaming ? 'thinking' : 'working';
  }
  // A parked worker, a join barrier or a question to the coordinator is not a human approval.
  if (!id || phase === 'parked' || member.pendingWakeSeq > member.deliveredSeq) return 'idle';
  const board = detail?.board ?? [];
  for (let i = board.length - 1; i >= 0; i--) {
    const post = board[i];
    if (post?.sender === member.name) return post.kind === 'result' ? 'done' : 'idle';
  }
  return 'idle';
}
