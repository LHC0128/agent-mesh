import { SWARM_COORDINATOR_NAME } from '@agent-mesh/swarm';

import type { SwarmHost } from './swarm-host.js';
import type { SwarmRuntime } from './swarm-types.js';

/**
 * Notices a worker whose running turn went quiet. The host sees every ACP event of the session, so
 * this needs no heartbeat from the model. It only informs: a long build is quiet as well.
 */

const SILENT_AFTER_MS = 15 * 60_000;

export interface SilentMember {
  member: string;
  silentMinutes: number;
  /** The tool call that is still open, if any. */
  runningTool?: string;
  /** Changes as soon as the member sends something, so a later silence is a new one. */
  id: string;
}

function openToolCall(host: SwarmHost, sessionId: string): string | null {
  const open = new Map<string, string>();
  for (const event of host.service.getSession(sessionId, { includeEvents: true })?.session.recentEvents ?? []) {
    if (event.type !== 'tool_call' && event.type !== 'tool_update') continue;
    const title = event.title ?? open.get(event.toolCallId) ?? event.toolCallId;
    open.delete(event.toolCallId);
    if (event.status !== 'completed' && event.status !== 'failed') open.set(event.toolCallId, title);
  }
  return Array.from(open.values()).at(-1)?.replace(/\s+/g, ' ').slice(0, 120) ?? null;
}

/** `waiting` are members whose tool call waits for the user: they are quiet for a known reason. */
export function silentMembers(host: SwarmHost, rt: SwarmRuntime, waiting: ReadonlySet<string>, now: number): SilentMember[] {
  return rt.store.listMembers().flatMap(({ name }) => {
    const sessionId = rt.members.sessionOf(name);
    if (!sessionId || name === SWARM_COORDINATOR_NAME || waiting.has(name) || rt.members.phaseOf(name) !== 'working') return [];
    const lastEventAt = host.service.getSession(sessionId, { includeEvents: false })?.session.updatedAt;
    const quietMs = lastEventAt === undefined ? 0 : now - Date.parse(lastEventAt);
    if (quietMs < SILENT_AFTER_MS) return [];
    const runningTool = openToolCall(host, sessionId);
    return [{
      member: name,
      silentMinutes: Math.floor(quietMs / 60_000),
      ...(runningTool ? { runningTool } : {}),
      id: `silent:${name}:${lastEventAt}`,
    }];
  });
}

/** The same without the id, for a tool result. */
export function silenceView(silent: readonly SilentMember[]): { silent?: Array<Omit<SilentMember, 'id'>> } {
  return silent.length > 0 ? { silent: silent.map(({ id: _id, ...view }) => view) } : {};
}
