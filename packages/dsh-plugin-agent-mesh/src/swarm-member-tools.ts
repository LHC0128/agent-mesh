import {
  SWARM_DEFAULT_ROLLOVER_SUGGEST_TURNS,
  SWARM_MAX_BODY_CHARS,
  SWARM_POST_KINDS,
  type SwarmMemberRecord,
  type SwarmPostKind,
  type SwarmPriority,
  type SwarmWorkspaceMode,
} from '@agent-mesh/swarm';
import type {
  SwarmMcpMemberContext,
  SwarmMcpPostInput,
  SwarmMcpReadBoardInput,
  SwarmMcpSpawnInput,
} from '@agent-mesh/swarm-mcp';

import { applyMemberPreferences, createMemberSession } from './swarm-members.js';
import { scheduleBoardRefresh } from './swarm-board-file.js';
import { matchSlotPreference, resolveMemberDefaults } from './swarm-slots.js';
import type { SwarmHost } from './swarm-host.js';
import { unbindToken } from './swarm-tokens.js';
import { afterPost, emitBudgetIfChanged, emitMember, scheduleWake, scheduleWakes } from './swarm-turns.js';
import type { SwarmGateIntentCache, SwarmRuntime, SwarmWarmSlot } from './swarm-types.js';
import { errorMessage } from './swarm-util.js';
import {
  formatGateEvidenceBlock,
  formatGateFailureBlocker,
  runWorktreeGate,
  type WorktreeGateReport,
} from './worktree-gate.js';

/**
 * Member-facing swarm MCP tools (`swarm_status`, `swarm_post`, `swarm_read_board`,
 * `swarm_spawn`): validation, host-gate evidence, board posting and worker spawn flow.
 */

export function resolveMemberToken(
  host: SwarmHost,
  token: string): SwarmMcpMemberContext | null {
  const record = host.tokens.get(token);
  if (!record?.swarmId || !record.memberName) return null;
  const rt = host.runtimes.get(record.swarmId);
  if (!rt || rt.closing) return null;
  let member: SwarmMemberRecord;
  try {
    member = rt.store.getMember(record.memberName);
  } catch {
    return null;
  }
  if (member.state === 'killed') return null;
  return {
    swarmId: rt.id,
    memberName: member.name,
    role: member.role,
    depth: member.depth,
  };
}

function requireMemberContext(
  host: SwarmHost,
  ctx: SwarmMcpMemberContext): SwarmRuntime {
  const rt = host.runtimes.get(ctx.swarmId);
  if (!rt) throw new Error(`Unknown swarm: ${ctx.swarmId}`);
  return rt;
}

export function memberStatus(
  host: SwarmHost,
  ctx: SwarmMcpMemberContext): unknown {
  const rt = requireMemberContext(host, ctx);
  const swarm = rt.store.readSwarmRecord();
  return {
    swarmId: swarm.id,
    title: swarm.title,
    goal: swarm.goal,
    ...(swarm.charter ? { charter: swarm.charter } : {}),
    status: swarm.status,
    attentionReason: swarm.attentionReason,
    boardHeadSeq: swarm.boardHeadSeq,
    budget: rt.store.readBudget(),
    joinGroups: rt.store.readJoinGroups().map((group) => ({
      id: group.id,
      owner: group.owner,
      pendingMembers: group.pendingMembers,
      completedMembers: group.completedMembers,
    })),
    you: { name: ctx.memberName, role: ctx.role, depth: ctx.depth },
    members: rt.store.readRoster().map((member) => ({
      name: member.name,
      role: member.role,
      depth: member.depth,
      adapterId: member.adapterId,
      model: member.model,
      permission: member.permission,
      workspaceMode: member.workspaceMode,
      state: member.state,
      worktreePath: member.worktreePath,
      branch: member.branch,
      sessionTurnCount: member.sessionTurnCount ?? 0,
      rolloverSuggested: (member.sessionTurnCount ?? 0) >= SWARM_DEFAULT_ROLLOVER_SUGGEST_TURNS,
      ...(member.scopeSummary ? { scopeSummary: member.scopeSummary } : {}),
      lastError: member.lastError,
    })),
    ...(ctx.role === 'coordinator'
      ? {
          allowedAdapters: swarm.allowedAdapters,
          permissionCeiling: swarm.permissionCeiling,
          maxActiveWorkers: swarm.maxActiveWorkers,
        }
      : {}),
  };
}

function appendGateEvidence(body: string, report: WorktreeGateReport): string {
  const block = formatGateEvidenceBlock(report);
  const combined = `${body.trim()}\n\n${block}`;
  if (combined.length <= SWARM_MAX_BODY_CHARS) return combined;
  const available = SWARM_MAX_BODY_CHARS - body.trim().length - 2;
  if (available < 80) return body;
  return `${body.trim()}\n\n${block.slice(0, available - 18)}\n</host_gate_evidence>`;
}

export async function memberPost(
  host: SwarmHost,
  ctx: SwarmMcpMemberContext, input: SwarmMcpPostInput): Promise<unknown> {
  const rt = requireMemberContext(host, ctx);
  if (!(SWARM_POST_KINDS as readonly string[]).includes(input.kind)) {
    throw new Error(`Unknown post kind "${input.kind}". Allowed: ${SWARM_POST_KINDS.join(', ')}.`);
  }
  if (input.priority !== undefined && input.priority !== 'normal' && input.priority !== 'urgent') {
    throw new Error(`Unknown priority "${input.priority}". Allowed: normal, urgent.`);
  }

  const kind = input.kind as SwarmPostKind;
  const rawMentions = input.mentions ?? [];
  const member = rt.store.getMember(ctx.memberName);
  const shouldGate =
    rt.verifyCommands.length > 0 &&
    (kind === 'review_request' || kind === 'result') &&
    Boolean(member.worktreePath);

  let effectiveBody = input.body;
  let effectiveMentions = rawMentions;
  let gateReport: WorktreeGateReport | null = null;
  let cachedGate: SwarmGateIntentCache | undefined;
  const intentCacheKey = input.idempotency_key ? `${ctx.memberName}:${input.idempotency_key}` : null;

  if (shouldGate && member.worktreePath) {
    const existing = intentCacheKey ? rt.gateIntents.get(intentCacheKey) : undefined;
    if (
      existing &&
      existing.rawKind === kind &&
      existing.rawBody === input.body &&
      JSON.stringify(existing.rawMentions) === JSON.stringify(rawMentions)
    ) {
      cachedGate = existing;
      effectiveBody = existing.effectiveBody;
      effectiveMentions = existing.effectiveMentions;
      gateReport = existing.report;
    } else if (!existing) {
      gateReport = await runWorktreeGate({
        cwd: member.worktreePath,
        commands: rt.verifyCommands,
        timeoutMs: rt.verifyTimeoutMs,
      });
      host.emit({
        type: 'swarm_gate',
        swarmId: rt.id,
        memberName: ctx.memberName,
        kind,
        passed: gateReport.passed,
        durationMs: gateReport.durationMs,
        failedCommand: gateReport.failedCommand,
        ...(gateReport.error ? { error: gateReport.error } : {}),
        timestamp: host.timestamp(),
      });
      if (gateReport.passed) {
        effectiveBody = appendGateEvidence(input.body, gateReport);
      } else {
        // Suppress downstream wakes on gate failure: zero Reviewer/Coordinator tokens spent.
        effectiveMentions = [];
      }
    }
  }

  const result = await rt.store.post({
    caller: ctx.memberName,
    kind,
    body: effectiveBody,
    mentions: effectiveMentions,
    ...(input.priority ? { priority: input.priority as SwarmPriority } : {}),
    ...(input.reply_to_seq !== undefined ? { replyToSeq: input.reply_to_seq } : {}),
    ...(input.join_group !== undefined ? { joinGroup: input.join_group } : {}),
    idempotencyKey: input.idempotency_key,
  });
  afterPost(host, rt, result);

  let blockerSeq: number | null = cachedGate?.blockerSeq ?? null;
  if (gateReport && !gateReport.passed && !cachedGate) {
    const blockerBody = formatGateFailureBlocker(gateReport, kind, result.message.seq);
    const blocker = await rt.store.post({
      caller: null,
      kind: 'blocker',
      priority: 'urgent',
      body: blockerBody.slice(0, SWARM_MAX_BODY_CHARS),
      mentions: [ctx.memberName],
      replyToSeq: result.message.seq,
    });
    afterPost(host, rt, blocker);
    blockerSeq = blocker.message.seq;
  }

  if (gateReport && intentCacheKey && !cachedGate) {
    rt.gateIntents.set(intentCacheKey, {
      rawKind: kind,
      rawBody: input.body,
      rawMentions: [...rawMentions],
      effectiveBody,
      effectiveMentions: [...effectiveMentions],
      report: gateReport,
      blockerSeq,
    });
  }

  const activeJoinGroup = input.join_group?.trim()
    ? rt.store
        .readJoinGroups()
        .find((group) => group.owner === ctx.memberName && group.id === input.join_group?.trim())
    : undefined;

  return {
    seq: result.message.seq,
    plannedWakes: result.plannedWakes,
    skipped: result.skipped,
    breakers: result.breakers,
    warnings: result.warnings,
    ...(activeJoinGroup
      ? {
          joinGroup: {
            id: activeJoinGroup.id,
            pendingMembers: activeJoinGroup.pendingMembers,
            completedMembers: activeJoinGroup.completedMembers,
          },
        }
      : {}),
    ...(result.plannedWakes.length > 0
      ? {
          nextStep: activeJoinGroup
            ? `Join group "${activeJoinGroup.id}" is waiting on [${activeJoinGroup.pendingMembers.join(', ')}]. End your turn now (0-token sleep; do not call wait_agent or poll for swarm replies) and you will be woken once when all complete.`
            : 'Mentioned member(s) scheduled asynchronously. End your turn now (do not call wait_agent or poll for swarm replies) so the swarm runtime can wake you immediately when they reply.',
        }
      : {}),
    ...(gateReport
      ? {
          gate: {
            passed: gateReport.passed,
            durationMs: gateReport.durationMs,
            failedCommand: gateReport.failedCommand,
            ...(gateReport.error ? { error: gateReport.error } : {}),
            ...(blockerSeq !== null ? { blockerSeq } : {}),
            ...(!gateReport.passed
              ? {
                  outputTail: gateReport.commands[gateReport.commands.length - 1]?.outputTail ?? '',
                }
              : {}),
          },
        }
      : {}),
  };
}

export function memberReadBoard(
  host: SwarmHost,
  ctx: SwarmMcpMemberContext, input: SwarmMcpReadBoardInput): unknown {
  const rt = requireMemberContext(host, ctx);
  return rt.store.readBoard({
    ...(input.from_seq !== undefined ? { fromSeq: input.from_seq } : {}),
    ...(input.to_seq !== undefined ? { toSeq: input.to_seq } : {}),
    ...(input.limit !== undefined ? { limit: input.limit } : {}),
    ...(input.sender !== undefined ? { sender: input.sender } : {}),
    ...(input.mentions_me ? { mentionsMe: ctx.memberName } : {}),
  });
}

export async function memberSpawn(
  host: SwarmHost,
  ctx: SwarmMcpMemberContext, input: SwarmMcpSpawnInput): Promise<unknown> {
  const rt = requireMemberContext(host, ctx);
  if (input.permission !== 'read_only' && input.permission !== 'workspace_full') {
    throw new Error(`Unknown permission "${input.permission}". Allowed: read_only, workspace_full.`);
  }
  if (
    input.workspace_mode !== undefined &&
    input.workspace_mode !== 'inherit' &&
    input.workspace_mode !== 'worktree'
) {
    throw new Error(`Unknown workspace_mode "${input.workspace_mode}". Allowed: inherit, worktree.`);
  }

  const pref = matchSlotPreference(rt.slotPreferences, input.adapter_id, input.name);
  // "Follow the global default" is resolved here, not left to the CLI session: an empty
  // model/effort/workspace means the adapter override (or the workspace setting), never
  // "whatever this CLI happens to start with".
  const defaults = resolveMemberDefaults(host.service.getSettings(), input.adapter_id);
  const requestedEffort = input.reasoning_effort ?? pref?.reasoningEffort ?? undefined;
  const effectiveModel = input.model ?? pref?.model ?? defaults.modelId ?? null;
  const effectiveEffort = requestedEffort ?? defaults.reasoningEffort ?? null;
  const prefWorkspaceMode = input.workspace_mode ? undefined : pref?.workspaceMode;
  const effectiveWorkspaceMode: SwarmWorkspaceMode =
    input.permission === 'read_only' && !input.workspace_mode
      ? 'inherit'
      : (input.workspace_mode as SwarmWorkspaceMode | undefined) ??
        prefWorkspaceMode ??
        defaults.workspaceMode;
  const claimedPref = pref && !pref.claimed ? pref : null;
  if (claimedPref) claimedPref.claimed = true;

  let spawned;
  try {
    spawned = await rt.store.spawnMember({
      caller: ctx.memberName,
      name: input.name,
      brief: input.brief,
      adapterId: input.adapter_id,
      model: effectiveModel,
      reasoningEffort: effectiveEffort,
      permission: input.permission,
      workspaceMode: effectiveWorkspaceMode,
      ...(input.join_group !== undefined ? { joinGroup: input.join_group } : {}),
      idempotencyKey: input.idempotency_key,
    });
  } catch (error) {
    if (claimedPref) claimedPref.claimed = false;
    throw error;
  }

  rt.spawningMembers.add(spawned.member.name);
  emitMember(host, rt, spawned.member);

  let createdSessionId: string | null = null;
  let slot: SwarmWarmSlot | null = null;
  try {
    const created = await createMemberSession(host, rt, spawned.member);
    slot = created.slot;
    const { view, token } = created;
    createdSessionId = view.session.id;
    host.sessionTokens.set(view.session.id, token);
    const record = host.tokens.get(token);
    if (record) record.sessionId = view.session.id;
    await rt.store.setMemberSession(spawned.member.name, {
      sessionId: view.session.id,
      worktreePath: view.worktree?.worktreePath ?? null,
      branch: view.worktree?.branch ?? null,
    });
    rt.memberSessions.set(spawned.member.name, view.session.id);
    await applyMemberPreferences(host, rt, spawned.member.name, view.session.id, {
      effortSource: requestedEffort ? 'explicit' : 'default',
    });
    const readyState =
      rt.store.getMember(spawned.member.name).pendingWakeSeq >
      rt.store.getMember(spawned.member.name).deliveredSeq
        ? 'queued'
        : 'waiting';
    const member = await rt.store.setMemberState(spawned.member.name, readyState);
    rt.spawningMembers.delete(spawned.member.name);
    emitMember(host, rt, member);
    scheduleWakes(host, rt, spawned.plannedWakes);
    // Also drain any wake that arrived while the member was still spawning.
    if (member.pendingWakeSeq > member.deliveredSeq) {
      scheduleWake(host, rt, member.name, 0);
    }
    emitBudgetIfChanged(host, rt);
    const activeJoinGroup = input.join_group?.trim()
      ? rt.store
          .readJoinGroups()
          .find((group) => group.owner === ctx.memberName && group.id === input.join_group?.trim())
      : undefined;
    return {
      name: member.name,
      depth: member.depth,
      adapterId: member.adapterId,
      permission: member.permission,
      workspaceMode: member.workspaceMode,
      worktreePath: member.worktreePath,
      branch: member.branch,
      state: member.state,
      briefSeq: spawned.briefMessage.seq,
      ...(activeJoinGroup
        ? {
            joinGroup: {
              id: activeJoinGroup.id,
              pendingMembers: activeJoinGroup.pendingMembers,
              completedMembers: activeJoinGroup.completedMembers,
            },
          }
        : {}),
      nextStep: activeJoinGroup
        ? `Worker scheduled in join group "${activeJoinGroup.id}" (waiting on [${activeJoinGroup.pendingMembers.join(', ')}]). After dispatching all workers in this group, end your turn (0-token sleep; do not call wait_agent or poll for swarm replies) to wake once when all complete.`
        : 'Worker scheduled asynchronously. End your turn now (do not call wait_agent or poll for swarm replies) so the swarm runtime can wake you immediately when it posts back.',
    };
  } catch (error) {
    rt.spawningMembers.delete(spawned.member.name);
    const message = errorMessage(error);
    const sessionId = createdSessionId ?? rt.memberSessions.get(spawned.member.name);
    if (sessionId) {
      rt.memberSessions.delete(spawned.member.name);
      await host.service
        .closeSession(sessionId)
        .catch((error) => host.service.reportCleanupFailure('close-failed-spawn-session', error));
    }
    for (const token of Array.from(rt.tokens)) {
      const record = host.tokens.get(token);
      if (record?.memberName === spawned.member.name) unbindToken(host, token);
    }
    // The warm entry went back to the pool and the token is unbound again, so the slot
    // stays usable for the next member of this adapter.
    if (slot) {
      slot.reserved = false;
      slot.claimed = false;
    }
    if (claimedPref) claimedPref.claimed = false;
    const failed = await rt.store
      .setMemberState(spawned.member.name, 'failed', message)
      .catch((error) => {
        host.service.reportCleanupFailure('mark-member-failed', error);
        return null;
      });
    if (failed) emitMember(host, rt, failed);
    const released = await rt.store.settleMemberJoinGroups(spawned.member.name).catch((error) => {
      host.service.reportCleanupFailure('release-join-groups', error);
      return [];
    });
    if (released.length > 0) scheduleWakes(host, rt, released);
    host.notifyIdleChanged();
    throw error;
  } finally {
    // The roster changed (spawned/ready/failed): refresh the read-only board once, coalesced.
    scheduleBoardRefresh(host, rt);
  }
}
