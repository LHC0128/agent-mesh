/**
 * Auto-resolution of open blockers: when the user types directly into a member's ACP session,
 * the host appends ONE non-waking host ack to every still-open question/blocker that member
 * raised. The ack carries `replyToSeq`, so the inbox projection sees the item as answered and
 * the next `swarm_inbox` SSE frame drops it. Nothing else on the board is touched: a message to
 * one member never resolves another member's pending question.
 */
import type { SwarmHost } from './swarm-host.js';
import { afterPost } from './swarm-turns.js';
import {
  collectOpenBlockers,
  findInboxMemberForSession,
  toInboxSwarmSource,
} from './swarm-inbox.js';
import { errorMessage } from '@agent-mesh/wire';

export interface SwarmBlockersForSessionOptions {
  /**
   * Highest board sequence that existed before the operator's new message. A question the member
   * posts *during* that turn is newer than the cutoff and must stay open: the operator has not
   * seen it yet, so the host must not claim it was answered.
   */
  throughSeq?: number;
}

/** What one user message in one member session resolved. */
export interface SwarmBlockerResolution {
  swarmId: string;
  memberName: string;
  sessionId: string;
  /** Board sequences of the questions/blockers closed by this call. */
  resolvedSeqs: number[];
}

/** Deterministic ack body: it states why the item closed, without ever waking the member. */
export function buildBlockerAckBody(input: {
  memberName: string;
  kind: string;
  seq: number;
}): string {
  const label = input.kind === 'question' ? '提问' : '阻塞';
  return `操作者已在 @${input.memberName} 的会话中直接回复，本条${label} #${input.seq} 自动结案（host auto-ack）。`;
}

/**
 * Resolves every open blocker of the member that owns `sessionId`. Idempotent by construction:
 * each closed blocker gains a `replyToSeq` ack, so a repeated call finds nothing left to close.
 */
export async function resolveBlockersForSession(
  host: SwarmHost,
  sessionId: string,
  options: SwarmBlockersForSessionOptions = {},
): Promise<SwarmBlockerResolution[]> {
  const results: SwarmBlockerResolution[] = [];
  if (!sessionId || host.isDisposed()) return results;

  for (const rt of Array.from(host.runtimes.values())) {
    if (rt.closing) continue;
    const source = toInboxSwarmSource(rt);
    const member = findInboxMemberForSession(source, sessionId);
    if (!member) continue;
    const open = collectOpenBlockers(source).filter(
      (message) =>
        message.sender === member.name &&
        (options.throughSeq === undefined || message.seq <= options.throughSeq),
    );
    if (open.length === 0) continue;

    const resolvedSeqs: number[] = [];
    for (const blocker of open) {
      try {
        const posted = await rt.store.post({
          caller: null,
          kind: 'ack',
          body: buildBlockerAckBody({
            memberName: member.name,
            kind: blocker.kind,
            seq: blocker.seq,
          }),
          mentions: [member.name],
          replyToSeq: blocker.seq,
        });
        afterPost(host, rt, posted);
        resolvedSeqs.push(blocker.seq);
      } catch (error) {
        // A paused/closed swarm must not turn a delivered user message into an error; the failed
        // auto-ack stays observable as a warning and the next message retries.
        host.emitWarning(
          rt.id,
          `无法自动结案 @${member.name} 的阻塞 #${blocker.seq}：${errorMessage(error)}`,
        );
      }
    }
    if (resolvedSeqs.length > 0) {
      results.push({ swarmId: rt.id, memberName: member.name, sessionId, resolvedSeqs });
    }
  }
  return results;
}
