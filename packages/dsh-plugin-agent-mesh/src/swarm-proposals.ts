/**
 * Operator approval plane: proposal edits, batch approve (start / park), discard-with-feedback and
 * autonomy switching. Nothing here is reachable from the member MCP tools, so the tool surface
 * stays the same four swarm tools regardless of autonomy mode.
 */
import type { SwarmMemberRecord, SwarmProposalUpdateInput, SwarmRecord } from '@agent-mesh/swarm';
import { SwarmError, assertAutonomyMode, hasPendingSwarmWake } from '@agent-mesh/swarm';

import type { SwarmHost } from './swarm-host.js';
import { scheduleBoardRefresh } from './swarm-board-file.js';
import { bindMemberSession, createMemberSession, failMemberSession } from './swarm-members.js';
import { emitBudgetIfChanged, emitMember } from './swarm-emit.js';
import { afterPost, scheduleWake, scheduleWakes } from './swarm-turns.js';
import type {
  SwarmApproveProposalsInput,
  SwarmApproveProposalsResult,
  SwarmDiscardProposalsInput,
  SwarmDiscardProposalsResult,
  SwarmRuntime,
  SwarmWarmSlot,
} from './swarm-types.js';
import { requireRuntime } from './swarm-util.js';
import { releaseWhenPrepared } from './swarm-worktree-setup.js';
import { errorMessage } from '@agent-mesh/wire';

function requireOpenRuntime(host: SwarmHost, swarmId: string): SwarmRuntime {
  const rt = requireRuntime(host.runtimes, swarmId);
  if (rt.closing || host.isDisposed()) {
    throw new SwarmError('STATE_CONFLICT', `Swarm ${swarmId} is closing.`);
  }
  return rt;
}

/** A crash-parked worker may also have a brief. Only the resume path owns it. */
function proposalNames(rt: SwarmRuntime, names: string[] | undefined): string[] | undefined {
  if (!rt.members.anyRecovered()) return names;
  if (names) {
    if (names.some((name) => rt.members.isRecovered(name.trim()))) {
      throw new SwarmError('STATE_CONFLICT', 'Recovered members must be resumed, not approved or discarded.');
    }
    return names;
  }
  // Never pass undefined for an empty selection: it means all candidates to the store.
  const targets = rt.store.listMembers().filter((member) => !rt.members.isRecovered(member.name) &&
    (member.state === 'proposed' || (member.state === 'waiting' && !member.sessionId && member.brief)));
  if (!targets.length) throw new SwarmError('STATE_CONFLICT', 'There is no pending proposal.');
  return targets.map(({ name }) => name);
}

interface ApprovedMemberOutcome {
  member: SwarmMemberRecord | null;
  name: string;
  error: string;
}

/**
 * Creates the ACP session of one approved member and settles its first ready state. A member the
 * host is still busy with (a turn or pause in flight) cannot start and fails like a failed spawn.
 */
async function startApprovedMember(
  host: SwarmHost,
  rt: SwarmRuntime,
  member: SwarmMemberRecord,
): Promise<ApprovedMemberOutcome> {
  const runtime = rt.members.ensure(member.name);
  let starting = false;
  let slot: SwarmWarmSlot | null = null;
  try {
    runtime.beginStart();
    starting = true;
    emitMember(host, rt, member);
    const created = await createMemberSession(host, rt, member);
    slot = created.slot;
    const ready = await bindMemberSession(host, rt, member.name, created);
    starting = false;
    let returned = false;
    await releaseWhenPrepared(host, rt, ready.name, created.view.worktree, () => {
      runtime.endStart();
      const current = rt.store.getMember(ready.name);
      emitMember(host, rt, current);
      // A directive may have arrived while the standby ACP session was being attached. A release
      // after the approval returned also owns the brief's wake, which was held back until now.
      if ((member.standby || returned) && hasPendingSwarmWake(current)) scheduleWake(host, rt, ready.name, 0);
    });
    returned = true;
    return { member: ready, name: ready.name, error: '' };
  } catch (error) {
    if (starting) runtime.endStart();
    const message = errorMessage(error);
    // The warm entry goes back to the pool so the next member of this adapter can use it.
    if (slot) {
      slot.reserved = false;
      slot.claimed = false;
    }
    await failMemberSession(host, rt, member.name, message);
    return { member: null, name: member.name, error: message };
  }
}

/**
 * Approves pending proposals. start creates every session in parallel (reusing warm slots),
 * publishes the briefs and then releases the planned first wakes; waiting parks the members
 * so no session, worktree or first turn is created.
 */
export async function approveProposals(
  host: SwarmHost,
  swarmId: string,
  input: SwarmApproveProposalsInput,
): Promise<SwarmApproveProposalsResult> {
  const rt = requireOpenRuntime(host, swarmId);
  const mode = input.mode;
  if (mode !== 'start' && mode !== 'waiting') {
    throw new SwarmError('INVALID_REQUEST', `Unknown approval mode "${String(mode)}".`);
  }
  const result = await rt.store.approveProposedMembers(proposalNames(rt, input.names), mode);
  const boardHeadSeq = rt.store.readBoardStats().headSeq;
  for (const message of result.briefMessages) {
    host.emit({
      type: 'swarm_board_posted',
      swarmId: rt.id,
      message,
      plannedWakes: [],
      skipped: [],
      breakers: [],
      warnings: [],
      breakerMessages: [],
      boardHeadSeq,
      timestamp: host.timestamp(),
    });
  }

  const members: SwarmMemberRecord[] = [];
  const failed: Array<{ name: string; error: string }> = [];
  const startedNames = new Set<string>();
  if (mode === 'start') {
    const outcomes = await Promise.all(
      result.approved.map((member) => startApprovedMember(host, rt, member)),
    );
    for (const outcome of outcomes) {
      if (outcome.member) {
        members.push(outcome.member);
        startedNames.add(outcome.member.name);
      } else {
        failed.push({ name: outcome.name, error: outcome.error });
      }
    }
    const wakes = result.plannedWakes.filter((wake) => startedNames.has(wake.memberName));
    if (wakes.length > 0) scheduleWakes(host, rt, wakes);
  } else {
    for (const member of result.approved) {
      members.push(member);
      emitMember(host, rt, member);
    }
  }
  emitBudgetIfChanged(host, rt);
  // Approved members changed the roster (started sessions or parked proposals): refresh the
  // read-only live board once, coalesced with the other triggers (#9).
  scheduleBoardRefresh(host, rt);
  return { ...result, mode, members, failed };
}

/** Discards proposals atomically; attached feedback is posted back to the proposer as a directive. */
export async function discardProposals(
  host: SwarmHost,
  swarmId: string,
  input: SwarmDiscardProposalsInput,
): Promise<SwarmDiscardProposalsResult> {
  const rt = requireOpenRuntime(host, swarmId);
  const result = await rt.store.discardProposedMembers(proposalNames(rt, input.names), input.feedback ?? null);
  if (result.directiveMessage) {
    afterPost(host, rt, {
      message: result.directiveMessage,
      plannedWakes: result.plannedWakes,
      skipped: result.skipped,
      breakers: [],
      warnings: [],
      breakerMessages: [],
    });
  }
  // Discarding removed members from the roster: refresh the live board (#9).
  scheduleBoardRefresh(host, rt);
  return { ...result, discardedNames: result.discarded.map((member) => member.name) };
}

/**
 * Deletes exactly one proposed ghost card. The targeted route is intentionally narrower than the
 * batch discard: only 'proposed' members are eligible, so a parked or running member can never be
 * removed by a stale single-card click.
 */
export async function discardProposal(
  host: SwarmHost,
  swarmId: string,
  memberName: string,
): Promise<SwarmDiscardProposalsResult> {
  const rt = requireOpenRuntime(host, swarmId);
  const result = await rt.store.discardProposedMember(memberName);
  // The roster changed: refresh the read-only live board, coalesced with the other triggers (#9).
  scheduleBoardRefresh(host, rt);
  return { ...result, discardedNames: result.discarded.map((member) => member.name) };
}

/** Edits a still-unapproved proposal (brief, adapter, model, effort, permission, workspace). */
export async function updateProposal(
  host: SwarmHost,
  swarmId: string,
  memberName: string,
  patch: SwarmProposalUpdateInput,
): Promise<SwarmMemberRecord> {
  const rt = requireOpenRuntime(host, swarmId);
  const member = await rt.store.updateProposedMember(memberName, patch);
  emitMember(host, rt, member);
  // Brief/adapter/model/permission edits change the displayed division of labor (#9).
  scheduleBoardRefresh(host, rt);
  return member;
}

/** Switches the autonomy gate for every later swarm_spawn in this swarm. */
export async function setAutonomyMode(
  host: SwarmHost,
  swarmId: string,
  mode: unknown,
): Promise<SwarmRecord> {
  const rt = requireOpenRuntime(host, swarmId);
  const swarm = await rt.store.setAutonomyMode(assertAutonomyMode(mode));
  host.emit({ type: 'swarm_autonomy', swarmId: rt.id, swarm, timestamp: host.timestamp() });
  return swarm;
}
