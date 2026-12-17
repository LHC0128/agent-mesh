/**
 * Swarm data slice of the mesh store: the swarm requests and the SSE swarm-event reducer.
 */
import type { AmSwarmActionResponse, AmSwarmSpawnResult, MeshStore } from './ui-types.js';
import { apiJson } from './api.js';
import { mergeObjectiveSnapshot, newerObjective } from './swarm-objective.js';
import type { AmSwarmsResponse } from './ui-models.js';
import type { SwarmDetailView, SwarmInboxView, SwarmMemberRecord, SwarmProposalUpdateInput } from './contracts.js';
import { memberVersionKey } from './store-swarm-view.js';
import { tr } from './i18n/index.js';

function mergeSwarmMembers(
  existing: SwarmMemberRecord[],
  incoming: SwarmMemberRecord[],
): SwarmMemberRecord[] {
  if (existing.length === 0) return incoming;
  const byName = new Map<string, SwarmMemberRecord>();
  const order: string[] = [];
  for (const member of incoming) {
    if (!member?.name) continue;
    byName.set(member.name, member);
    order.push(member.name);
  }
  for (const member of existing) {
    if (!member?.name || byName.has(member.name)) continue;
    byName.set(member.name, member);
    order.push(member.name);
  }
  return order.map((name) => byName.get(name)!);
}

function finishStream<T extends { streaming?: boolean }>(rows: T[]): T[] {
  return rows.map((row) => row.streaming ? { ...row, streaming: false } : row);
}

export const swarmSlice = {
  /** One request for every swarm; the detail is inlined, so there is no per-swarm follow-up. */
  async refreshSwarms() {
    try {
      const data = await apiJson<AmSwarmsResponse>('/agent-mesh/api/swarms');
      this.swarms = mergeObjectiveSnapshot(this.swarms, data.swarms || []);
      this.recovered = data.recovered || [];
      this.pruneSwarmFocus();
      this.notify();
      this.clearErrors(tr('swarm.sourceLoadSwarm'));
    } catch (error) {
      this.reportError(tr('swarm.sourceLoadSwarm'), error, { retry: () => this.refreshSwarms() });
    }
  },

  /**
   * One plain GET, never a poll: SSE pushes every later projection, this only primes a panel
   * that was opened while no swarm event was flowing.
   */
  async refreshInbox() {
    try {
      this.inbox = await apiJson<SwarmInboxView>('/agent-mesh/api/inbox');
      this.notify();
      this.clearErrors(tr('swarm.sourceLoadInbox'));
    } catch (error) {
      this.reportError(tr('swarm.sourceLoadInbox'), error, { retry: () => this.refreshInbox() });
    }
  },

  async startSwarm(input) {
    const detail = await apiJson<SwarmDetailView>('/agent-mesh/api/swarms', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    this.upsertSwarm(detail);
    this.notify();
    return detail;
  },

  /**
   * Explicit cold resume of one interrupted swarm. The POST is the only thing that mounts it:
   * the scan itself never starts a process, and the returned detail replaces the recovered row.
   */
  async resumeRecoveredSwarm(swarmId, forSessionId) {
    const detail = await apiJson<SwarmDetailView>(
      `/agent-mesh/api/swarms/recovered/${encodeURIComponent(swarmId)}/resume`,
      { method: 'POST', body: JSON.stringify({}) },
    );
    this.recovered = this.recovered.filter((entry) => entry.swarmId !== swarmId);
    this.upsertSwarm(detail);
    this.setRightPaneState({
      mode: 'swarm',
      swarmId: detail.swarm.id,
      tab: 'graph',
      memberName: null,
      ...(forSessionId ? { forSessionId } : {}),
    });
    this.notify();
    return detail;
  },

  async swarmAction(swarmId, suffix, payload) {
    return apiJson<AmSwarmActionResponse>(`/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}${suffix}`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    });
  },

  async spawnSwarmMember(swarmId, payload) {
    const result = await apiJson<AmSwarmSpawnResult>(
      `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    if (this.sseState !== 'open') await this.refreshSwarms();
    return result;
  },

  /** Persists one operator edit of a proposed ghost card (#4). */
  async updateSwarmProposal(
    swarmId: string,
    memberName: string,
    patch: SwarmProposalUpdateInput,
  ) {
    const data = await apiJson<{ member: SwarmMemberRecord }>(
      `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members/${encodeURIComponent(memberName)}/proposal`,
      { method: 'PATCH', body: JSON.stringify(patch) },
    );
    return data.member;
  },

  /** Single-card delete of one proposed ghost; the endpoint is proposed-only by design. */
  async deleteSwarmProposal(swarmId: string, memberName: string) {
    return apiJson<{ discardedNames: string[] }>(
      `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members/${encodeURIComponent(memberName)}/proposal`,
      { method: 'DELETE' },
    );
  },

  findSwarmForSession(dshSessionId) {
    if (!dshSessionId) return null;
    const candidateIds = new Set<string>();
    const target = this.targetBySession.get(dshSessionId);
    if (target) {
      const bound = this.boundSessionByPair.get(`${dshSessionId}:${target}`);
      if (bound) candidateIds.add(bound);
    }
    for (const [pair, sid] of this.boundSessionByPair.entries()) {
      if (pair.startsWith(`${dshSessionId}:`)) candidateIds.add(sid);
    }
    const live = this.swarms.find((entry) => candidateIds.has(entry.coordinatorSessionId) ||
      entry.members.some((m) => m.sessionId && candidateIds.has(m.sessionId)));
    if (live || candidateIds.size) return live ?? null;
    // A cold mount has no running ACP id. Never infer ownership from the visible graph or cwd.
    const matches = this.swarms.filter((entry) => entry.conversationId === dshSessionId &&
      (!target || entry.members.some((m) => m.role === 'coordinator' && m.adapterId === target)));
    return matches.length === 1 ? matches[0] : null;
  },

  selectedSwarmForSession(dshSessionId) {
    const byId = (id: string | null | undefined) => (
      id ? this.swarms.find((entry) => entry.swarm.id === id) || null : null
    );
    if (!dshSessionId) return byId(this.rightSwarmId) || this.swarms[0] || null;
    const pinned = byId(this.rightSwarmBySession.get(dshSessionId));
    if (pinned) return pinned;
    const linked = this.findSwarmForSession(dshSessionId);
    if (linked) return linked;
    // A legacy/shared selection (no owner) remains usable for callers without a DSH session.
    // Once a session owns the shared pick it must never appear in another conversation's dock.
    const shared = byId(this.rightSwarmId);
    if (shared && (!this.rightSwarmOwnerSessionId || this.rightSwarmOwnerSessionId === dshSessionId)) {
      return shared;
    }
    return null;
  },

  upsertSwarm(detail) {
    if (!detail?.swarm?.id) return;
    const index = this.swarms.findIndex((entry) => entry.swarm.id === detail.swarm.id);
    if (index < 0) {
      this.swarms = [...this.swarms, detail];
      return;
    }
    const next = this.swarms.slice();
    next[index] = { ...detail, swarm: newerObjective(detail.swarm, next[index]?.swarm) };
    this.swarms = next;
  },

  patchSwarm(swarmId, patch) {
    const index = this.swarms.findIndex((entry) => entry.swarm.id === swarmId);
    if (index < 0) return false;
    const next = this.swarms.slice();
    next[index] = { ...next[index], ...patch };
    this.swarms = next;
    return true;
  },

  patchSwarmMember(swarmId, member) {
    const entry = this.swarms.find((item) => item.swarm.id === swarmId);
    if (!entry || !member?.name) return false;
    const index = entry.members.findIndex((item) => item.name === member.name);
    const members =
      index < 0
        ? [...entry.members, member]
        : entry.members.map((item, position) => (position === index ? member : item));
    const memberPhases = { ...entry.memberPhases };
    if (member.sessionId && ['parked', 'starting'].includes(memberPhases[member.name] ?? '')) {
      delete memberPhases[member.name];
    }
    return this.patchSwarm(swarmId, { members, memberPhases,
      ...(member.role === 'coordinator' && member.sessionId ? { coordinatorSessionId: member.sessionId } : {}),
    });
  },

  /** Merges a swarm event into the snapshot; false when the swarm is unknown. */
  applySwarmEvent(ev) {
    if (ev.type === 'swarm_inbox') {
      this.inbox = ev.inbox;
      this.scheduleNotify();
      return true;
    }
    const swarmId = ev.swarmId;
    const entry = this.swarms.find((item) => item.swarm.id === swarmId);
    if (ev.type === 'swarm_started') {
      // A cold-resumed mount carries its worktree diagnostics and zero-ACP marker; never drop
      // them when the roster event replaces the inlined detail. Also merge already-known
      // members by name so a late swarm_started frame cannot erase a member_state update.
      const coldResume = ev.coldResume ?? entry?.coldResume;
      const worktreeHealth = ev.worktreeHealth ?? entry?.worktreeHealth;
      const mergedMembers = mergeSwarmMembers(entry?.members || [], ev.members || []);
      this.upsertSwarm({
        swarm: ev.swarm,
        members: mergedMembers,
        memberPhases: ev.memberPhases ?? entry?.memberPhases,
        budget: ev.budget,
        edges: entry?.edges || [],
        board: entry?.board || [],
        pendingRestores: entry?.pendingRestores || [],
        joinGroups: entry?.joinGroups || [],
        coordinatorSessionId: ev.coordinatorSessionId,
        conversationId: ev.conversationId ?? entry?.conversationId,
        filePath: entry?.filePath || '',
        ...(coldResume ? { coldResume } : {}),
        ...(worktreeHealth ? { worktreeHealth } : {}),
      });
      this.scheduleNotify();
      return true;
    }
    if (!entry) return false;

    if (ev.type === 'swarm_turn' && ev.phase !== 'started') {
      const sessionId = ev.sessionId ?? entry.members.find((m) => m.name === ev.memberName)?.sessionId;
      if (sessionId) {
        const feed = this.sessionFeedBySessionId.get(sessionId);
        if (feed) this.sessionFeedBySessionId.set(sessionId, finishStream(feed));
        const pair = this.findPairByBoundSession(sessionId);
        const messages = pair && this.messagesByPair.get(pair);
        if (pair && messages) this.messagesByPair.set(pair, finishStream(messages));
      }
    } else if (ev.type === 'swarm_member_state') {
      if (!this.patchSwarmMember(swarmId, ev.member)) return false;
    } else if (ev.type === 'swarm_member_rollover') {
      // A rollover changes the active version and rewrites the old archive: drop the pinned
      // read-only selection and its cached transcript so the member returns to the live view.
      if (!this.patchSwarmMember(swarmId, ev.member)) return false;
      const key = memberVersionKey(swarmId, ev.member.name);
      this.memberVersionSelection.delete(key);
      for (const transcriptKey of Array.from(this.memberVersionTranscripts.keys())) {
        if (transcriptKey.startsWith(`${key}:`)) this.memberVersionTranscripts.delete(transcriptKey);
      }
    } else if (ev.type === 'swarm_board_posted') {
      const seen = new Set(entry.board.map((post) => post.seq));
      const added = [ev.message, ...(ev.breakerMessages || [])].filter(
        (post) => post && !seen.has(post.seq),
      );
      this.patchSwarm(swarmId, {
        board: [...entry.board, ...added],
        swarm: { ...entry.swarm, boardHeadSeq: ev.boardHeadSeq ?? entry.swarm.boardHeadSeq },
      });
    } else if (ev.type === 'swarm_goal') {
      const swarm = newerObjective(entry.swarm, ev.swarm);
      if (swarm === entry.swarm) return true;
      this.patchSwarm(swarmId, { swarm });
    } else if (ev.type === 'swarm_autonomy') {
      this.patchSwarm(swarmId, { swarm: newerObjective(ev.swarm, entry.swarm) });
    } else if (ev.type === 'swarm_edges') {
      this.patchSwarm(swarmId, { swarm: newerObjective(ev.swarm, entry.swarm), edges: ev.edges });
    } else if (ev.type === 'swarm_budget') {
      this.patchSwarm(swarmId, {
        budget: ev.budget,
        swarm: { ...entry.swarm, status: ev.status, attentionReason: ev.attentionReason },
      });
    } else if (ev.type === 'swarm_restores') {
      this.patchSwarm(swarmId, { pendingRestores: ev.pendingRestores || [] });
    } else if (ev.type === 'swarm_warning') {
      const list = this.swarmWarnings.get(swarmId) || [];
      this.swarmWarnings.set(swarmId, [...list, ev.message].slice(-3));
    } else if (ev.type === 'swarm_shutdown') {
      this.swarms = this.swarms.filter((item) => item.swarm.id !== swarmId);
      this.swarmWarnings.delete(swarmId);
    }
    // A closed swarm or a vanished member must release the left pane back to the coordinator.
    this.pruneSwarmFocus();
    this.scheduleNotify();
    return true;
  },
} satisfies Partial<MeshStore> & ThisType<MeshStore>;
