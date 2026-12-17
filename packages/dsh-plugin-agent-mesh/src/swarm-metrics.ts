import type { AcpPromptTurnResult, AcpTurnEvent } from '@agent-mesh/acp-core';
import type { SwarmMemberRecord, SwarmStore, SwarmTurnEnvelope } from '@agent-mesh/swarm';

function counters() {
  return {
    attempts: 0, completed: 0, cancelled: 0, failed: 0,
    failedToolCalls: 0, zeroUsageTurns: 0,
    startupMs: 0, startups: 0, dispatchMs: 0, dispatches: 0,
    firstEventMs: 0, firstEvents: 0, toolBusyMs: 0, toolTurns: 0,
    promptChars: 0, peakPromptChars: 0, bodyChars: 0, foldedBodyChars: 0,
    posts: 0, foldedPosts: 0, emptyDeltas: 0, sendMs: 0,
    usageTurns: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0,
  };
}

type Counters = ReturnType<typeof counters>;
function report(c: Counters) {
  const { inputTokens, outputTokens, totalTokens, ...counts } = c;
  return {
    ...counts,
    inFlight: c.attempts - c.completed - c.failed - c.cancelled,
    reportedUsage: c.usageTurns ? { inputTokens, outputTokens, totalTokens } : null,
  };
}

// Read accepted transitions, not notifications: duplicate MCP calls can replay the same post.
// Rebuild only on explicit queries. The board includes archived history before a cold resume.
export function reviewStats(store: Pick<SwarmStore, 'readBoardStats' | 'readBoard'>) {
  const { headSeq } = store.readBoardStats();
  const pending = new Map<number, { start: number; rework: boolean }>();
  let assigned = 0, submitted = 0, returned = 0, passed = 0, firstPass = 0, undelivered = 0;
  let timed = 0, elapsed = 0, scanned = 0;
  for (let fromSeq = 1; fromSeq <= headSeq;) {
    const page = store.readBoard({ fromSeq, toSeq: headSeq, limit: 200 });
    if (!page.length) break;
    for (const post of page) {
      scanned++;
      fromSeq = post.seq + 1;
      if (post.reviewUndelivered) { undelivered++; continue; }
      if (!post.review) continue;
      const { action, taskSeq } = post.review;
      if (action === 'assign') {
        pending.set(taskSeq, { start: Date.parse(post.createdAt), rework: false });
        assigned++;
        continue;
      }
      const task = pending.get(taskSeq);
      if (!task) continue;
      if (action === 'submit') submitted++;
      if (action === 'changes') { returned++; task.rework = true; }
      if (action === 'pass') {
        passed++;
        if (!task.rework) firstPass++;
        const ms = Date.parse(post.createdAt) - task.start;
        if (ms >= 0) { elapsed += ms; timed++; }
        pending.delete(taskSeq);
      }
    }
  }
  return {
    headSeq, completeHistory: scanned === headSeq, assigned, submitted, returned, undelivered,
    passed, firstPass, passedAfterRework: passed - firstPass, pending: pending.size,
    meanAssignmentToPassMs: timed ? Math.round(elapsed / timed) : null,
  };
}

// One accumulator per member, never a transcript or an unbounded list of turn samples.
export class SwarmMetrics {
  private readonly members = new Map<string, { role: SwarmMemberRecord['role']; counts: Counters }>();
  private readonly totals = counters();
  private readonly startedAt = new Date().toISOString();

  constructor(private readonly clock: () => number = () => performance.now()) {}

  private targets(member: Pick<SwarmMemberRecord, 'name' | 'role'>): Counters[] {
    let row = this.members.get(member.name);
    if (!row) {
      row = { role: member.role, counts: counters() };
      this.members.set(member.name, row);
    }
    return [row.counts, this.totals];
  }

  // Time spent acquiring a usable session (including waiting for a warm slot), not background prewarm.
  recordStartup(member: Pick<SwarmMemberRecord, 'name' | 'role'>, ms: number): void {
    for (const c of this.targets(member)) {
      c.startupMs += Math.round(ms);
      c.startups++;
    }
  }

  async measure(
    member: Pick<SwarmMemberRecord, 'name' | 'role'>,
    envelope: SwarmTurnEnvelope,
    promptChars: number,
    send: (observe: (event: AcpTurnEvent) => void) => Promise<AcpPromptTurnResult>,
    interrupted: () => boolean,
    scheduledAt?: number,
  ): Promise<AcpPromptTurnResult> {
    const bodyChars = envelope.messages.reduce((n, m) => n + m.body.length, 0);
    const targets = this.targets(member);
    for (const c of targets) {
      c.attempts++;
      c.promptChars += promptChars;
      c.peakPromptChars = Math.max(c.peakPromptChars, promptChars);
      c.bodyChars += bodyChars;
      c.foldedBodyChars += envelope.foldedBodyChars ?? 0;
      c.posts += envelope.messages.length;
      c.foldedPosts += envelope.foldedCount;
      if (!envelope.messages.length && !envelope.structureEvents?.length &&
          !envelope.joinCompletions?.length) c.emptyDeltas++;
    }
    const start = this.clock();
    const active = new Set<string>();
    let first: number | undefined;
    let busySince = 0;
    let busy = 0;
    let hasTools = false;
    const observe = (event: AcpTurnEvent): void => {
      if (event.type === 'text_delta' || event.type === 'thought_delta') {
        if (event.text && first === undefined) first = this.clock();
        return;
      }
      if (event.type !== 'tool_call' && event.type !== 'tool_update') return;
      const now = this.clock();
      first ??= now;
      const { status, toolCallId } = event;
      if (!toolCallId) return;
      if (status === 'completed' || status === 'failed') {
        if (active.delete(toolCallId) && !active.size) busy += now - busySince;
      } else if (event.type === 'tool_call' || status === 'in_progress' || status === 'pending') {
        if (!active.size) busySince = now;
        hasTools = true;
        active.add(toolCallId);
      }
    };
    try {
      const turn = await send(observe);
      const usage = turn.usage;
      const failedTools = turn.toolCalls?.filter(call => call.status === 'failed').length ?? 0;
      for (const c of targets) {
        c.failedToolCalls += failedTools;
        if (turn.stopReason === 'cancelled') c.cancelled++;
        else c.completed++;
        if (usage && [usage.inputTokens, usage.outputTokens, usage.totalTokens].every(
          (value) => Number.isSafeInteger(value) && value >= 0,
        )) {
          // Some adapters return a zero placeholder even for a non-empty prompt and reply.
          if (usage.totalTokens === 0) {
            if (!usage.inputTokens && !usage.outputTokens) c.zeroUsageTurns++;
            continue;
          }
          c.usageTurns++;
          c.inputTokens += usage.inputTokens;
          c.outputTokens += usage.outputTokens;
          c.totalTokens += usage.totalTokens;
        }
      }
      return turn;
    } catch (error) {
      const outcome = interrupted() ? 'cancelled' : 'failed';
      for (const c of targets) c[outcome]++;
      throw error;
    } finally {
      const end = this.clock();
      // Union within a turn: overlapping calls count once. Interrupted spans stop at turn end.
      if (active.size) busy += end - busySince;
      for (const c of targets) {
        c.sendMs += Math.round(end - start);
        if (scheduledAt !== undefined) { c.dispatchMs += Math.round(start - scheduledAt); c.dispatches++; }
        if (first !== undefined) { c.firstEventMs += Math.round(first - start); c.firstEvents++; }
        if (hasTools) { c.toolBusyMs += Math.round(busy); c.toolTurns++; }
      }
    }
  }

  snapshot() {
    return {
      startedAt: this.startedAt,
      totals: report(this.totals),
      members: Array.from(this.members, ([name, row]) => ({ name, role: row.role, ...report(row.counts) })),
    };
  }
}
