import {
  SWARM_MAX_BODY_CHARS,
  SWARM_POST_KINDS,
  hasPendingSwarmWake,
  normalizeMaxActiveWorkers,
  type SwarmJoinGroup,
  type SwarmMemberRecord,
  type SwarmPostKind,
  type SwarmPriority,
  type SwarmSpawnBase,
  type SwarmWorkspaceMode,
} from '@agent-mesh/swarm';
import {
  defaultSwarmWake,
  type SwarmMcpMemberContext,
  type SwarmMcpPostInput,
  type SwarmMcpReadBoardInput,
  type SwarmMcpSpawnInput,
  type SwarmWakeMode,
} from '@agent-mesh/swarm-mcp';
import { canCreateWorktree, resolveCommit } from '@agent-mesh/worktree-manager';

import { scheduleBoardRefresh } from './swarm-board-file.js';
import { bindMemberSession, createMemberSession, failMemberSession } from './swarm-members.js';
import { matchSlotPreference, resolveMemberDefaults } from './swarm-slots.js';
import type { SwarmHost } from './swarm-host.js';
import { emitBoardPost, emitBudgetIfChanged, emitMember } from './swarm-emit.js';
import { toExternalMessage } from './swarm-external-channel.js';
import { startParkedTargets } from './swarm-external-resume.js';
import { cappedBody, storeReport } from './swarm-reports.js';
import { deliverVerified } from './swarm-deliveries.js';
import { afterPost, scheduleWake, scheduleWakes } from './swarm-turns.js';
import type { SwarmGateIntentCache, SwarmRuntime, SwarmWarmSlot } from './swarm-types.js';
import { memberContext } from './swarm-util.js';
import { newWorktreeNote, releaseWhenPrepared } from './swarm-worktree-setup.js';
import { NotFoundError } from './mesh-errors.js';
import { verifyCommandsFor } from './project-settings.js';
import {
  formatGateEvidenceBlock,
  formatGateFailureBlocker,
  hasUnmergedChanges,
  runWorktreeGate,
  type WorktreeGateReport,
} from './worktree-gate.js';
import { errorMessage, trimToUndefined } from '@agent-mesh/wire';

/**
 * Member-facing swarm MCP tools (`swarm_status`, `swarm_post`, `swarm_read_board`,
 * `swarm_spawn`): validation, host-gate evidence, board posting and worker spawn flow.
 */

export function resolveMemberToken(
  host: SwarmHost,
  token: string): SwarmMcpMemberContext | null {
  const record = host.tokens.lookup(token);
  if (!record?.swarmId || !record.memberName) return null;
  const rt = host.runtimes.get(record.swarmId);
  if (!rt || rt.closing) return null;
  const member = rt.store.findMember(record.memberName);
  if (!member) return null;
  if (member.state === 'killed') return null;
  return memberContext(rt, member);
}

export function requireMemberContext(
  host: SwarmHost,
  ctx: SwarmMcpMemberContext): SwarmRuntime {
  const rt = host.runtimes.get(ctx.swarmId);
  if (!rt) throw new NotFoundError(`Unknown swarm: ${ctx.swarmId}`);
  return rt;
}

function resolveWakeMode(
  value: SwarmWakeMode | undefined,
  fallback: SwarmWakeMode,
): SwarmWakeMode {
  if (value === undefined) return fallback;
  if (value === 'each' || value === 'all') return value;
  throw new Error(`Unknown wake "${String(value)}". Allowed: each, all.`);
}

/** Runtime-owned batch id: wake="all" dispatches in the same owner turn share one barrier. */
function wakeBatchIdFor(rt: SwarmRuntime, owner: string, wake: SwarmWakeMode): string | undefined {
  return wake === 'all' ? rt.members.ensure(owner).wakeBatchForDispatch() : undefined;
}

function findWakeBatch(
  rt: SwarmRuntime,
  owner: string,
  wakeBatchId: string | undefined,
): SwarmJoinGroup | undefined {
  if (!wakeBatchId) return undefined;
  return rt.store.readJoinGroups().find((group) => group.owner === owner && group.id === wakeBatchId);
}

function wakeBatchView(group: SwarmJoinGroup): {
  pendingMembers: string[];
  completedMembers: string[];
} {
  return {
    pendingMembers: group.pendingMembers,
    completedMembers: group.completedMembers,
  };
}

export function memberStatus(
  host: SwarmHost,
  ctx: SwarmMcpMemberContext): unknown {
  const rt = requireMemberContext(host, ctx);
  const swarm = rt.store.readSwarmRecord();
  const activeWorkerCount = rt.store.readActiveWorkerCount();
  const maxActiveWorkers = normalizeMaxActiveWorkers(swarm.maxActiveWorkers);
  return {
    swarmId: swarm.id,
    title: swarm.title,
    goal: swarm.goal,
    focus: swarm.objective.focus,
    result: swarm.objective.result,
    goalRevision: swarm.objective.revision,
    goalLocked: swarm.objective.locked,
    ...(swarm.charter ? { charter: swarm.charter } : {}),
    autonomyMode: swarm.autonomyMode ?? 'autonomous',
    status: swarm.status,
    attentionReason: swarm.attentionReason,
    boardHeadSeq: swarm.boardHeadSeq,
    budget: rt.store.readBudget(),
    pendingProposals: rt.store
      .readRoster()
      .filter((member) => member.state === 'proposed')
      .map((member) => member.name),
    wakeBatches: rt.store.readJoinGroups().map((group) => ({
      owner: group.owner,
      pendingMembers: group.pendingMembers,
      completedMembers: group.completedMembers,
    })),
    you: { name: ctx.memberName, role: ctx.role, depth: ctx.depth },
    members: rt.store.readRoster().map((member) => ({
      name: member.name,
      role: member.role,
      depth: member.depth,
      spawnedBy: member.spawnedBy,
      adapterId: member.adapterId,
      model: member.model,
      permission: member.permission,
      workspaceMode: member.workspaceMode,
      state: member.state,
      worktreePath: member.worktreePath,
      branch: member.branch,
      sessionTurnCount: member.sessionTurnCount ?? 0,
      ...(member.scopeSummary ? { scopeSummary: member.scopeSummary } : {}),
      ...(member.joinGroup ? { wake: 'all' } : {}),
      ...(member.state === 'proposed' ? { proposed: true } : {}),
      lastError: member.lastError,
    })),
    ...(ctx.role === 'coordinator'
      ? {
          allowedAdapters: swarm.allowedAdapters,
          permissionCeiling: swarm.permissionCeiling,
          activeWorkerCount,
          maxActiveWorkers,
          workerQuotaHint: `Respect the worker concurrency quota: ${activeWorkerCount}/${maxActiveWorkers} active workers. A full quota rejects new spawns, approvals and restarts; retire one with swarm_retire to free a slot.`,
        }
      : {}),
  };
}

/**
 * Remembers the gate that just ran on one member's worktree (runtime only, never persisted on the
 * member). The node card shows its green Diff & Merge shortcut from this record, so it must say
 * exactly what the gate verified: a passed gate whose worktree still holds unmerged work.
 */
async function recordMemberGate(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  kind: SwarmPostKind,
  report: WorktreeGateReport,
): Promise<void> {
  const member = rt.store.getMember(memberName);
  const worktreePath = member.worktreePath;
  const session = member.sessionId ? host.service.getSession(member.sessionId) : null;
  const unmerged = worktreePath
    ? await hasUnmergedChanges(worktreePath, session?.worktree?.baseCommit ?? null)
    : false;
  rt.gates.set(memberName, {
    kind,
    passed: report.passed,
    durationMs: report.durationMs,
    failedCommand: report.failedCommand,
    changedFiles: report.changedFiles.length,
    unmerged,
    at: host.timestamp(),
  });
  // Gate evidence lives outside the board: the inbox must be told explicitly, otherwise a
  // passed/unmerged deliverable would only appear on the next unrelated swarm event.
  host.notifyInboxChanged();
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
  ctx: SwarmMcpMemberContext, raw: SwarmMcpPostInput): Promise<unknown> {
  const rt = requireMemberContext(host, ctx);
  if (!(SWARM_POST_KINDS as readonly string[]).includes(raw.kind)) {
    throw new Error(`Unknown post kind "${raw.kind}". Allowed: ${SWARM_POST_KINDS.join(', ')}.`);
  }
  const input = await storeReport(rt, ctx.memberName, raw);
  if (input.priority !== undefined && input.priority !== 'normal' && input.priority !== 'urgent') {
    throw new Error(`Unknown priority "${input.priority}". Allowed: normal, urgent.`);
  }
  const wake = resolveWakeMode(input.wake, defaultSwarmWake({ op: 'post' }));
  const wakeBatchId = wakeBatchIdFor(rt, ctx.memberName, wake);

  const kind = input.kind as SwarmPostKind;
  const member = rt.store.getMember(ctx.memberName);
  // "I could not do it" submits no code; gating it would keep the failure from the coordinator.
  const submitsWork = kind === 'review_request' || (kind === 'result' && input.outcome !== 'failed');
  const verifyCommands = member.worktreePath && submitsWork
    ? await verifyCommandsFor(host.service.getSettings().verifyCommands, rt.projectRoot)
    : [];
  if (verifyCommands.length === 0) return submitPost(host, ctx, rt, input, wakeBatchId, []);
  const content = JSON.stringify([kind, input.body, input.mentions ?? []]);
  return deliverVerified(host, rt, ctx.memberName, input.idempotency_key, content, (signal) =>
    submitPost(host, ctx, rt, input, wakeBatchId, verifyCommands, signal));
}

/** Puts a validated post on the board, after the project's verify commands when it has any. */
async function submitPost(
  host: SwarmHost,
  ctx: SwarmMcpMemberContext,
  rt: SwarmRuntime,
  input: SwarmMcpPostInput,
  wakeBatchId: string | undefined,
  verifyCommands: string[],
  signal?: AbortSignal,
): Promise<unknown> {
  const kind = input.kind as SwarmPostKind;
  const rawMentions = input.mentions ?? [];
  const member = rt.store.getMember(ctx.memberName);

  let effectiveBody = input.body;
  let effectiveMentions = rawMentions;
  let gateReport: WorktreeGateReport | null = null;
  let cachedGate: SwarmGateIntentCache | undefined;
  const intentCacheKey = input.idempotency_key ? `${ctx.memberName}:${input.idempotency_key}` : null;

  if (verifyCommands.length > 0 && member.worktreePath) {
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
      gateReport = await runWorktreeGate({ cwd: member.worktreePath, commands: verifyCommands, ...(signal ? { signal } : {}) });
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
    ...(gateReport && !gateReport.passed ? { gateFailed: true } : {}),
    ...(input.priority ? { priority: input.priority as SwarmPriority } : {}),
    ...(input.reply_to_seq !== undefined ? { replyToSeq: input.reply_to_seq } : {}),
    ...(wakeBatchId !== undefined ? { joinGroup: wakeBatchId } : {}),
    // A result the host gate refused is not delivered, so it has no outcome yet.
    ...(kind === 'result' && input.outcome && gateReport?.passed !== false ? { outcome: input.outcome } : {}),
    idempotencyKey: input.idempotency_key,
  });
  // Any post starts the parked members it wakes; the coordinator also learns how each came back.
  const parked = member.role === 'coordinator' ? startParkedTargets(host, rt, result.plannedWakes) : null;
  afterPost(host, rt, parked ? { ...result, plannedWakes: parked.immediateWakes } : result);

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

  if (gateReport && !cachedGate) {
    try {
      await recordMemberGate(host, rt, ctx.memberName, kind, gateReport);
    } catch (error) {
      // The post already landed; gate bookkeeping must never turn a delivered result into an
      // error, but a badge that cannot be refreshed has to stay observable.
      host.emitWarning(
        rt.id,
        `Could not record the worktree gate evidence of "${ctx.memberName}"; its node badge may be stale: ${errorMessage(error)}`,
      );
    }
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

  const wakeBatch = findWakeBatch(rt, ctx.memberName, wakeBatchId);
  const activeWakeBatch = wakeBatch &&
    result.plannedWakes.some((planned) =>
      wakeBatch.pendingMembers.includes(planned.memberName) ||
      wakeBatch.completedMembers.includes(planned.memberName))
    ? wakeBatch
    : undefined;
  const memberStarts = await parked?.outcomes() ?? [];

  return {
    seq: result.message.seq,
    ...(memberStarts.length > 0 ? { memberStarts } : {}),
    plannedWakes: result.plannedWakes,
    skipped: result.skipped,
    breakers: result.breakers,
    warnings: result.warnings,
    ...(activeWakeBatch ? { wakeBatch: wakeBatchView(activeWakeBatch) } : {}),
    ...(result.plannedWakes.length > 0
      ? {
          nextStep: ctx.host === 'external'
            ? EXTERNAL_COLLECT_HINT
            : activeWakeBatch
            ? `Wake batch (wake="all") is waiting on [${activeWakeBatch.pendingMembers.join(', ')}]. End your turn now (0-token sleep; do not call wait_agent or poll for swarm replies) and you will be woken once when all complete.`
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

/** Per message of a board range read by an external coordinator. */
const HISTORY_BODY_MAX_CHARS = 600;

export function memberReadBoard(
  host: SwarmHost,
  ctx: SwarmMcpMemberContext, input: SwarmMcpReadBoardInput): unknown {
  const rt = requireMemberContext(host, ctx);
  const messages = rt.store.readBoard({
    ...(input.from_seq !== undefined ? { fromSeq: input.from_seq } : {}),
    ...(input.to_seq !== undefined ? { toSeq: input.to_seq } : {}),
    ...(input.limit !== undefined ? { limit: input.limit } : {}),
    ...(input.sender !== undefined ? { sender: input.sender } : {}),
    ...(input.mentions_me ? { mentionsMe: ctx.memberName } : {}),
  });
  if (ctx.host !== 'external') return messages;
  // Looking one message up returns all of it; a range is an overview.
  const single = input.from_seq !== undefined && input.from_seq === input.to_seq;
  return messages.map((message) => ({
    ...toExternalMessage(message),
    body: single ? message.body : cappedBody(message, HISTORY_BODY_MAX_CHARS),
  }));
}

/** Resolves `base_ref` before anything is created, so a typo fails the call and not the worker. */
async function resolveSpawnBase(rt: SwarmRuntime, input: SwarmMcpSpawnInput): Promise<SwarmSpawnBase | undefined> {
  const ref = input.base_ref?.trim();
  if (!ref) return undefined;
  if (input.permission === 'read_only' || input.workspace_mode === 'inherit') {
    throw new Error('base_ref needs a worker with its own worktree: use permission "workspace_full" and omit workspace_mode.');
  }
  const commit = await resolveCommit(rt.projectRoot, ref);
  if (!commit) throw new Error(`base_ref "${ref}" names no commit in ${rt.projectRoot}.`);
  return { ref, commit };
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
  const wake = resolveWakeMode(
    input.wake,
    defaultSwarmWake({ op: 'spawn', standby: input.standby === true }),
  );
  const wakeBatchId = wakeBatchIdFor(rt, ctx.memberName, wake);
  const base = await resolveSpawnBase(rt, input);

  const pref = matchSlotPreference(rt.slotPreferences, input.adapter_id, input.name);
  // "Follow the global default" is resolved here, not left to the CLI session: an empty
  // model/effort/workspace means the adapter override (or the workspace setting), never
  // "whatever this CLI happens to start with".
  const chosenWorkspaceMode = (input.workspace_mode as SwarmWorkspaceMode | undefined) ??
    (input.permission === 'read_only' ? 'inherit' : base ? 'worktree' : pref?.workspaceMode);
  // Probe Git only when the answer decides something: a slower spawn joins its wake batch later.
  const worktreesAvailable = chosenWorkspaceMode === undefined && await canCreateWorktree(rt.projectRoot);
  const defaults = resolveMemberDefaults(host.service.getSettings(), input.adapter_id, worktreesAvailable);
  const requestedEffort =
    trimToUndefined(input.reasoning_effort) ?? trimToUndefined(pref?.reasoningEffort);
  const effectiveModel =
    trimToUndefined(input.model) ?? trimToUndefined(pref?.model) ?? defaults.modelId ?? null;
  const effectiveEffort = requestedEffort ?? defaults.reasoningEffort ?? null;
  const effectiveWorkspaceMode = chosenWorkspaceMode ?? defaults.workspaceMode;
  // Counted before the spawn: what is uncommitted now is what the new worktree does not have.
  const projectNote = effectiveWorkspaceMode === 'worktree' ? await newWorktreeNote(rt, base?.commit) : null;
  // Supervised / manual_step gate: swarm_spawn is recorded as a proposal and returns before any
  // session, worktree, warm-slot claim or wake exists. The MCP tool surface is unchanged.
  if ((rt.store.readSwarmRecord().autonomyMode ?? 'autonomous') !== 'autonomous') {
    const proposal = await rt.store.proposeMember({
      caller: ctx.memberName,
      name: input.name,
      brief: input.brief,
      adapterId: input.adapter_id,
      model: effectiveModel,
      reasoningEffort: effectiveEffort,
      permission: input.permission,
      workspaceMode: effectiveWorkspaceMode,
      ...(base ? { base } : {}),
      ...(input.standby !== undefined ? { standby: input.standby } : {}),
      ...(wakeBatchId !== undefined ? { joinGroup: wakeBatchId } : {}),
      idempotencyKey: input.idempotency_key,
    });
    emitMember(host, rt, proposal.member);
    // The roster changed even though nothing was started: refresh the live board (#9).
    scheduleBoardRefresh(host, rt);
    return {
      name: proposal.member.name,
      depth: proposal.member.depth,
      adapterId: proposal.member.adapterId,
      permission: proposal.member.permission,
      workspaceMode: proposal.member.workspaceMode,
      ...(base ? { baseCommit: base.commit } : {}),
      state: proposal.member.state,
      proposed: true,
      ...(proposal.member.standby ? { standby: true } : {}),
      ...(proposal.joinGroup ? { wake: 'all' } : {}),
      ...(projectNote ? { projectNote } : {}),
      nextStep:
        'Proposal recorded, not started: no ACP session, worktree or wake exists yet. The operator must approve it on the work graph; end your turn now.',
    };
  }

  const claimedPref = pref && !pref.claimed ? pref : null;
  if (claimedPref) claimedPref.claimed = true;

  // A replay must be decided before any host-side work: remember whether this name was already on
  // the roster before the kernel can create it (#12). The kernel itself deduplicates by intent.
  const existedBeforeSpawn = rt.store
    .readRoster()
    .some((member) => member.name === input.name);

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
      ...(base ? { base } : {}),
      ...(input.standby !== undefined ? { standby: input.standby } : {}),
      ...(wakeBatchId !== undefined ? { joinGroup: wakeBatchId } : {}),
      idempotencyKey: input.idempotency_key,
    });
  } catch (error) {
    if (claimedPref) claimedPref.claimed = false;
    throw error;
  }

  // Idempotent replay (#12): the kernel only returns here when this request replays an earlier
  // spawn of the same key/payload, so a name that already existed before this call means an
  // earlier attempt created it. That attempt may still sit between the kernel write and
  // bindMemberSession (state 'spawning', sessionId null) or may already have failed (state
  // 'failed', sessionId null); retrying must never pull a second ACP session, worktree or wake.
  // The member's `starting` phase is the second guard for that concurrent window.
  if (existedBeforeSpawn || rt.members.phaseOf(spawned.member.name) === 'starting') {
    const liveMember = rt.store.getMember(spawned.member.name);
    scheduleBoardRefresh(host, rt);
    return memberSpawnView(rt, ctx, liveMember, spawned.briefMessage.seq, wake, wakeBatchId, true);
  }

  const runtime = rt.members.ensure(spawned.member.name);
  runtime.beginStart();
  let starting = true;
  emitMember(host, rt, spawned.member);
  // Publish the persisted brief exactly once. Wakes must still wait for session binding.
  emitBoardPost(host, rt, {
    message: spawned.briefMessage,
    plannedWakes: spawned.plannedWakes,
    skipped: spawned.skipped,
    breakers: [],
    warnings: [],
    breakerMessages: [],
  });

  let slot: SwarmWarmSlot | null = null;
  try {
    const created = await createMemberSession(host, rt, spawned.member);
    slot = created.slot;
    const member = await bindMemberSession(host, rt, spawned.member.name, created, {
      effortSource: requestedEffort ? 'explicit' : 'default',
    });
    starting = false;
    await releaseWhenPrepared(host, rt, member.name, created.view.worktree, () => {
      runtime.endStart();
      const current = rt.store.getMember(member.name);
      emitMember(host, rt, current);
      scheduleWakes(host, rt, spawned.plannedWakes);
      // Also drain any wake that arrived while the member was still spawning.
      if (hasPendingSwarmWake(current)) scheduleWake(host, rt, member.name, 0);
    });
    emitBudgetIfChanged(host, rt);
    return {
      ...memberSpawnView(rt, ctx, member, spawned.briefMessage.seq, wake, wakeBatchId),
      ...(projectNote ? { projectNote } : {}),
    };
  } catch (error) {
    if (starting) runtime.endStart();
    // The warm entry goes back to the pool and the token is unbound, so the slot stays usable.
    if (slot) {
      slot.reserved = false;
      slot.claimed = false;
    }
    if (claimedPref) claimedPref.claimed = false;
    await failMemberSession(host, rt, spawned.member.name, errorMessage(error));
    throw error;
  } finally {
    // The roster changed (spawned/ready/failed): refresh the read-only board once, coalesced.
    scheduleBoardRefresh(host, rt);
  }
}

/** Result shape of one `swarm_spawn`; the idempotent replay path reuses it with live member state. */
/** External coordinators are never woken: they collect replies by calling swarm_wait. */
const EXTERNAL_COLLECT_HINT =
  'Dispatched. For a long task run waitCommand in a background shell and stop calling tools: it exits with one line when there is something to collect with swarm_wait. For a short task call swarm_wait directly.';

function memberSpawnView(
  rt: SwarmRuntime,
  ctx: SwarmMcpMemberContext,
  member: SwarmMemberRecord,
  briefSeq: number,
  wake: SwarmWakeMode,
  wakeBatchId: string | undefined,
  replayed = false,
): Record<string, unknown> {
  const wakeBatch = wake === 'all' && wakeBatchId
    ? findWakeBatch(rt, ctx.memberName, wakeBatchId)
    : undefined;
  const activeWakeBatch = wakeBatch &&
    (wakeBatch.pendingMembers.includes(member.name) || wakeBatch.completedMembers.includes(member.name))
    ? wakeBatch
    : undefined;
  return {
    name: member.name,
    depth: member.depth,
    spawnedBy: member.spawnedBy,
    adapterId: member.adapterId,
    permission: member.permission,
    workspaceMode: member.workspaceMode,
    worktreePath: member.worktreePath,
    branch: member.branch,
    ...(member.baseCommit ? { baseCommit: member.baseCommit } : {}),
    state: member.state,
    briefSeq,
    ...(member.standby ? { standby: true } : {}),
    ...(replayed ? { replayed: true } : {}),
    ...(activeWakeBatch ? { wakeBatch: wakeBatchView(activeWakeBatch) } : {}),
    nextStep: ctx.host === 'external' && !replayed && !member.standby
      ? EXTERNAL_COLLECT_HINT
      : replayed
      ? `Idempotent replay: "${member.name}" already exists in state "${member.state}"; no new session or wake was created. Do not spawn it again.`
      : member.standby
        ? 'Role saved without a wake. Dispatch the actual task now.'
        : activeWakeBatch
        ? `Worker scheduled in the wake="all" batch (waiting on [${activeWakeBatch.pendingMembers.join(', ')}]). Spawn any other workers of this batch, then end your turn now (0-token sleep; do not call wait_agent or poll for swarm replies) to be woken once when all complete.`
        : 'Worker scheduled asynchronously. End your turn now (do not call wait_agent or poll for swarm replies) so the swarm runtime can wake you immediately when it posts back.',
  };
}
