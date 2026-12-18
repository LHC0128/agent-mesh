import * as fs from 'node:fs/promises';
import path from 'node:path';
import { SwarmMetrics } from './swarm-metrics.js';
import {
  SWARM_COORDINATOR_NAME,
  SwarmError,
  SwarmStore,
  hasPendingSwarmWake,
  type SwarmMemberRecord,
  type SwarmMemberState,
  type SwarmPlannedWake,
} from '@agent-mesh/swarm';
import { inspectRepo, type ManagedWorktree } from '@agent-mesh/worktree-manager';

import { toAcpPermission } from './permissions.js';
import type { MeshSessionView } from './service.js';
import { flushBoardRefresh, scheduleBoardRefresh } from './swarm-board-file.js';
import { legacyConversationId, reconnectConversation } from './swarm-conversation.js';
import { captureWorktreeCommit } from './swarm-history.js';
import type { SwarmHost } from './swarm-host.js';
import { bindMemberSession } from './swarm-members.js';
import { createSwarmMcpServerEntry } from './swarm-mcp-gateway.js';
import { assertRecoveredSwarmId } from './swarm-recovery.js';
import { createSwarmRuntime } from './swarm-runtime.js';
import { afterPost, emitBudgetIfChanged, emitMember, scheduleWake } from './swarm-turns.js';
import type {
  SwarmColdMemberResumeResult,
  SwarmDetailView,
  SwarmRuntime,
  SwarmWorktreeHealth,
} from './swarm-types.js';
import { DEFAULT_GATE_TIMEOUT_MS } from './worktree-gate.js';
import { errorMessage } from '@agent-mesh/wire';

/**
 * Explicit cold resume: mount an interrupted swarm state file back into an active runtime
 * WITHOUT starting any ACP process or sending any model prompt. Every non-terminal member is
 * normalized to `waiting`, old ACP attempts are archived into `sessionHistory`, each worktree is
 * verified and reported as `worktreeHealth`, and a member session is only created later, when the
 * operator explicitly clicks resume or sends that member a message.
 */

/** States a crash may have interrupted; they all become `waiting` on resume. */
const NON_TERMINAL_MEMBER_STATES: ReadonlySet<SwarmMemberState> = new Set<SwarmMemberState>([
  'spawning',
  'queued',
  'working',
  'waiting',
  'stopped',
  'proposed',
]);

function isDirectoryStat(stat: Awaited<ReturnType<typeof fs.stat>>): boolean {
  return stat.isDirectory();
}

/**
 * Validates one member's recorded worktree without touching it: a missing directory or a path that
 * is no longer a usable Git worktree on the expected branch is reported instead of silently
 * falling back to the project root. `null` means the member does not use a worktree at all.
 */
async function inspectWorktreeHealth(
  member: SwarmMemberRecord,
  projectRoot: string,
): Promise<SwarmWorktreeHealth | null> {
  if (member.workspaceMode !== 'worktree') return null;
  const worktreePath = member.worktreePath?.trim() ?? '';
  if (!worktreePath) {
    return {
      state: 'missing',
      message: 'the state file records no worktree path for a worktree-mode member',
    };
  }
  // A worktree member must never silently run in the project root: that is exactly the
  // fallback this guard exists to refuse.
  if (path.resolve(worktreePath) === path.resolve(projectRoot)) {
    return {
      state: 'invalid',
      message: `worktree path ${worktreePath} is the project root, not an isolated worktree`,
    };
  }
  if (!member.branch) {
    return {
      state: 'invalid',
      message: 'the state file records no branch for a worktree-mode member; refusing to create a replacement worktree',
    };
  }
  let stat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stat = await fs.stat(worktreePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { state: 'missing', message: `worktree directory ${worktreePath} no longer exists` };
    }
    return {
      state: 'invalid',
      message: `cannot inspect worktree ${worktreePath}: ${errorMessage(error)}`,
    };
  }
  if (!isDirectoryStat(stat)) {
    return { state: 'invalid', message: `worktree path ${worktreePath} is not a directory` };
  }
  try {
    const inspection = await inspectRepo(worktreePath);
    if (member.branch && inspection.currentBranch !== member.branch) {
      return {
        state: 'invalid',
        message:
          `worktree ${worktreePath} is on branch "${inspection.currentBranch}", ` +
          `expected "${member.branch}"`,
      };
    }
    return { state: 'ok', message: null };
  } catch (error) {
    return {
      state: 'invalid',
      message: `worktree ${worktreePath} is not a usable Git worktree: ${errorMessage(error)}`,
    };
  }
}

function worktreeWarning(memberName: string, health: SwarmWorktreeHealth): string {
  const detail = health.message ?? 'no diagnostic';
  return `Worktree of member "${memberName}" is ${health.state}: ${detail}`;
}

/**
 * The agent-side session of the member's last attempt. A cold resume reattaches it natively
 * (`session/resume`, else `session/load`) so the agent keeps its own conversation context.
 */
function nativeSessionToReattach(member: SwarmMemberRecord): string | null {
  const active = member.sessionHistory?.find((entry) => entry.version === member.activeVersion);
  return active?.nativeSessionId ?? null;
}

/** The existing worktree of a member, shaped for `spawnSession` so no new worktree is created. */
function existingWorktree(rt: SwarmRuntime, member: SwarmMemberRecord): ManagedWorktree | undefined {
  if (member.workspaceMode !== 'worktree') return undefined;
  if (!member.worktreePath || !member.branch) return undefined;
  return {
    id: path.basename(member.worktreePath),
    repoRoot: rt.projectRoot,
    worktreePath: member.worktreePath,
    branch: member.branch,
    baseCommit: 'HEAD',
    createdAt: member.createdAt,
  };
}

/**
 * Mounts an interrupted swarm into an active runtime. Validates the file name/id shape, requires
 * the recorded project root to still be a directory, archives every old ACP attempt into
 * `sessionHistory`, parks every non-terminal member in `waiting` and records per-worktree health.
 * Zero ACP side effects: no prewarm, no coordinator attach, no spawn, no prompt.
 */
export async function mountRecoveredSwarm(
  host: SwarmHost,
  swarmId: string,
): Promise<SwarmDetailView> {
  if (host.isDisposed()) throw new SwarmError('STATE_CONFLICT', 'SwarmService has been disposed.');
  const id = assertRecoveredSwarmId(swarmId);
  const live = host.runtimes.get(id);
  if (live) {
    if (live.closing) throw new SwarmError('STATE_CONFLICT', `Swarm ${id} is closing.`);
    if (live.coldResumedAt) return host.detail(id);
    throw new SwarmError(
      'STATE_CONFLICT',
      `Swarm ${id} is already running; explicit cold resume only mounts interrupted state files.`,
    );
  }

  const filePath = path.join(host.swarmDir, `${id}.json`);
  let store: SwarmStore;
  try {
    store = await SwarmStore.open({ filePath, now: host.now });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new SwarmError('NOT_FOUND', `No interrupted swarm state file at ${filePath}.`);
    }
    throw error;
  }

  const record = store.readSwarmRecord();
  if (record.id !== id) {
    throw new SwarmError(
      'STATE_CONFLICT',
      `State file ${filePath} belongs to swarm "${record.id}", not "${id}"; refusing to mount it under another id.`,
    );
  }
  if (record.status === 'closed') {
    throw new SwarmError(
      'STATE_CONFLICT',
      `Swarm ${id} was closed on disk; only an interrupted or hibernated swarm can be resumed.`,
    );
  }
  const projectRoot = record.projectId?.trim() ?? '';
  if (!projectRoot) {
    throw new SwarmError('STATE_CONFLICT', `Swarm ${id} records no project root; refusing to mount it.`);
  }
  let projectStat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    projectStat = await fs.stat(projectRoot);
  } catch (error) {
    throw new SwarmError(
      'STATE_CONFLICT',
      `Project root ${projectRoot} of swarm ${id} is not reachable: ${errorMessage(error)}`,
    );
  }
  if (!isDirectoryStat(projectStat)) {
    throw new SwarmError(
      'STATE_CONFLICT',
      `Project root ${projectRoot} of swarm ${id} is not a directory; refusing to mount it.`,
    );
  }

  const rt = createSwarmRuntime({
    metrics: new SwarmMetrics(),
    id,
    filePath,
    store,
    projectRoot,
    // The previous coordinator ACP session died with the host; only an explicit operator action
    // may open a new one, so the runtime starts without a coordinator session.
    coordinatorSessionId: '',
    conversationId: record.conversationId ?? legacyConversationId(host, store),
    verifyCommands: [],
    verifyTimeoutMs: DEFAULT_GATE_TIMEOUT_MS,
    slotPreferences: [],
  });

  let archivedSessions = 0;
  for (const member of store.listMembers()) {
    const previousState = member.state;
    // One record per roster entry, in roster order: health and parked views iterate it.
    const runtime = rt.members.ensure(member.name);
    const health = await inspectWorktreeHealth(member, projectRoot);
    if (health) {
      runtime.worktreeHealth = health;
      if (health.state !== 'ok') host.emitWarning(id, worktreeWarning(member.name, health));
    }
    if (member.sessionId) {
      // The ACP process is gone with the host: archive the attempt before clearing the pointer,
      // so the transcript metadata stays addressable and no dead session id is revived.
      const worktreeCommit = await captureWorktreeCommit(host, rt, member, member.worktreePath);
      const sealed = await store.archiveActiveSession(member.name, {
        worktreeCommit,
        reason: 'cold_resume',
      });
      if (sealed) archivedSessions += 1;
    }
    if (NON_TERMINAL_MEMBER_STATES.has(previousState)) {
      // Every non-terminal member is parked in `waiting`, including a pre-crash pause and a
      // pending proposal. Nothing is started here; a restart does not preserve the pause, so
      // the operator pauses again if needed.
      await store.setMemberState(member.name, 'waiting');
      runtime.recovered = true;
      // A proposal's brief never reached the board before the crash: the explicit resume
      // publishes it first, exactly like #3 approve-and-start.
      if (previousState === 'proposed') runtime.pendingBrief = true;
    }
  }

  if (host.isDisposed()) throw new SwarmError('STATE_CONFLICT', 'SwarmService has been disposed.');
  if (record.status === 'paused' &&
      (record.attentionReason === 'hibernated' || record.attentionReason === 'hibernating')) {
    // Restore admission, not execution. Never rewind delivery cursors or replay a pending turn.
    if (record.epochWakeCount >= record.epochWakeLimit) {
      await store.setStatus('needs_attention', 'EPOCH_WAKE_BUDGET_EXHAUSTED');
    } else {
      await store.setStatus('active');
    }
  }
  if (host.isDisposed()) throw new SwarmError('STATE_CONFLICT', 'SwarmService has been disposed.');
  const mounted = store.readSwarmRecord();
  rt.coldResumedAt = host.timestamp();
  rt.coldResumeArchivedSessions = archivedSessions;
  host.mountRuntime(rt);

  const worktreeHealth = rt.members.worktreeHealthView();
  host.emit({
    type: 'swarm_started',
    swarmId: id,
    conversationId: rt.conversationId,
    memberPhases: Object.fromEntries(rt.members.recoveredNames().map((name) => [name, 'parked' as const])),
    swarm: mounted,
    members: store.listMembers(),
    budget: store.readBudget(),
    coordinatorSessionId: '',
    ...(Object.keys(worktreeHealth).length > 0 ? { worktreeHealth } : {}),
    coldResume: { resumedAt: rt.coldResumedAt, archivedSessions },
    timestamp: host.timestamp(),
  });
  scheduleBoardRefresh(host, rt);
  // Flush now so the operator sees the parked roster on disk immediately, not after the debounce.
  await flushBoardRefresh(host, rt);
  if (mounted.status !== 'active') {
    host.emitWarning(
      id,
      `Swarm ${id} is ${mounted.status}; its roster is mounted but new work stays blocked until it is reactivated.`,
    );
  }
  return host.detail(id);
}

/** Releases the ACP side of a failed lazy start and keeps the member parked for a retry. */
async function releaseFailedResume(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  view: MeshSessionView | null,
  token: string | null,
  error: unknown,
): Promise<void> {
  const message = errorMessage(error);
  host.emitWarning(
    rt.id,
    `Resume of member "${memberName}" failed; it stays parked and no session stays bound: ${message}`,
  );
  if (token) host.tokens.unbindMember(token);
  const bound = rt.members.unbindSession(memberName);
  const sessionId = view?.session.id ?? bound ?? null;
  if (memberName === SWARM_COORDINATOR_NAME) rt.coordinatorSessionId = '';
  if (sessionId) {
    host.tokens.unbindSession(sessionId);
    await host.service
      .closeSession(sessionId)
      .catch((cleanupError) =>
        host.service.reportCleanupFailure('close-failed-cold-resume-session', cleanupError),
      );
  }
  // Never leave a dead session id behind: the next operator resume starts from a clean slot.
  try {
    const current = rt.store.getMember(memberName);
    if (current.state === 'killed') return;
    if (current.sessionId) await rt.store.setMemberSession(memberName, { sessionId: null });
    const parked = await rt.store.setMemberState(memberName, 'waiting', message);
    emitMember(host, rt, parked);
  } catch (cleanupError) {
    host.service.reportCleanupFailure('reset-failed-cold-resume-member', cleanupError);
  }
}

/**
 * Publishes the brief of a member whose pending proposal never reached the board before the
 * crash. This is the #3 approve-and-start board effect (brief post + approved topology event),
 * so the resumed member receives its assignment through the normal board cursor instead of a
 * synthesized prompt. A member whose brief was already posted is a no-op.
 */
async function publishPendingBrief(
  host: SwarmHost,
  rt: SwarmRuntime,
  member: SwarmMemberRecord,
): Promise<void> {
  const pending = rt.members.peek(member.name);
  if (!pending?.pendingBrief) return;
  const body = member.brief?.trim();
  if (!body) {
    pending.pendingBrief = false;
    return;
  }
  const senderName = member.spawnedBy ?? SWARM_COORDINATOR_NAME;
  const sender = (() => {
    try {
      const candidate = rt.store.getMember(senderName);
      return candidate.state === 'killed' ? null : candidate;
    } catch {
      // A parent that no longer exists must not block the brief: post it as the operator.
      return null;
    }
  })();
  const posted = await rt.store.post({
    caller: sender ? senderName : null,
    kind: 'brief',
    body,
    mentions: [member.name],
    ...(sender && member.joinGroup ? { joinGroup: member.joinGroup } : {}),
  });
  pending.pendingBrief = false;
  await rt.store.recordStructureEvent({
    kind: 'approved',
    memberName: member.name,
    role: member.role,
    adapterId: member.adapterId,
    detail: 'approved: cold resume',
  });
  afterPost(host, rt, posted);
}

/**
 * Refuses to start a session when the member's recorded worktree is missing or unusable. Shared
 * by cold resume and retired-worker restart so neither can silently fall back to the project root.
 */
export async function assertMemberWorktreeUsable(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  member: SwarmMemberRecord,
  action: 'start' | 'restart',
  checkOwnership?: () => void,
): Promise<void> {
  const health = await inspectWorktreeHealth(member, rt.projectRoot);
  checkOwnership?.();
  if (health) {
    rt.members.ensure(memberName).worktreeHealth = health;
    if (health.state !== 'ok') {
      host.emitWarning(rt.id, worktreeWarning(memberName, health));
      throw new SwarmError(
        'STATE_CONFLICT',
        `Refusing to ${action} "${memberName}": ${health.message ?? 'its worktree is not usable'}. ` +
          'Repair the worktree; a missing one is never silently replaced by the project root.',
      );
    }
  }
  if (member.workspaceMode === 'worktree' && !existingWorktree(rt, member)) {
    throw new SwarmError(
      'STATE_CONFLICT',
      `Refusing to ${action} "${memberName}": its worktree is not usable, and a replacement is never created automatically.`,
    );
  }
}

export interface ExistingMemberSessionOptions {
  /** Extra metadata merged into the managed session record (e.g. `coldResume` or `restart`). */
  metadata: Record<string, unknown>;
  /** Throws when the attempt lost ownership (member retired, swarm closing). */
  checkOwnership: () => void;
  /** Warning emitted when the member has no recorded agent session to reattach. */
  missingSessionWarning: string;
  /** Builds the warning emitted when the native reattach fails and a fresh session starts. */
  failedReattachWarning: (detail: string) => string;
}

/**
 * Creates the replacement ACP session of an existing member: reuses its recorded worktree,
 * issues a fresh swarm MCP token and prefers a native reattach of the previous agent session.
 * Shared by explicit cold resume and retired-worker restart; the caller binds the returned
 * session through `bindMemberSession`. A failed spawn cleans its own token/session and rethrows.
 */
export async function startExistingMemberSession(
  host: SwarmHost,
  rt: SwarmRuntime,
  member: SwarmMemberRecord,
  options: ExistingMemberSessionOptions,
): Promise<{ view: MeshSessionView; token: string; reattached: boolean }> {
  options.checkOwnership();
  let baseUrl: string;
  try {
    baseUrl = await host.ensureGateway();
  } catch (error) {
    throw new SwarmError(
      'STATE_CONFLICT',
      `Cannot start "${member.name}": the swarm MCP gateway is unavailable: ${errorMessage(error)}`,
    );
  }
  options.checkOwnership();
  const token = host.tokens.issue({ swarmId: rt.id, memberName: member.name });
  let view: MeshSessionView | null = null;
  let reattached = false;
  const worktree = existingWorktree(rt, member);
  const started = performance.now();
  try {
    const spawn = (resumeSessionId: string | null) => host.service.spawnSession({
      signal: rt.coldAbort?.signal,
      adapterId: member.adapterId,
      cwd: rt.projectRoot,
      workspaceMode: member.workspaceMode,
      ...(worktree ? { worktree } : {}),
      label: `swarm-${member.name}`,
      permissionPolicy: toAcpPermission(member.permission),
      mcpServers: [createSwarmMcpServerEntry({ baseUrl, token, adapterId: member.adapterId })],
      ...(resumeSessionId ? { resumeSessionId, resumeStrategy: 'resume-or-load' as const } : {}),
      metadata: {
        swarmId: rt.id,
        memberName: member.name,
        ...options.metadata,
        ...(resumeSessionId ? { reattachedFrom: resumeSessionId } : {}),
      },
      // Model / reasoning effort are applied by the swarm itself, exactly like a rollover.
      applySessionPreferences: false,
    });
    // Native reattach first: the agent's own persisted context survives the interruption, so
    // the member keeps its version. Only when that is impossible does it start over in an
    // empty context, on a new version, and it says so.
    const native = nativeSessionToReattach(member);
    if (native) {
      try {
        view = await spawn(native);
        reattached = true;
      } catch (error) {
        options.checkOwnership();
        if (rt.coldAbort?.signal.aborted) throw error;
        host.emitWarning(rt.id, options.failedReattachWarning(errorMessage(error)));
      }
    } else {
      host.emitWarning(rt.id, options.missingSessionWarning);
    }
    view ??= await spawn(null);
    options.checkOwnership();
    rt.metrics.recordStartup(member, performance.now() - started);
    return { view, token, reattached };
  } catch (error) {
    host.tokens.unbindMember(token);
    if (view) {
      await host.service
        .closeSession(view.session.id)
        .catch((cleanupError) =>
          host.service.reportCleanupFailure('close-failed-start-session', cleanupError),
        );
    }
    throw error;
  }
}

/**
 * Starts the ACP session of ONE cold-resumed member, reusing its existing worktree (never creating
 * a new one) and binding the swarm MCP token. Refuses rather than falling back to the project root
 * when the worktree is missing/invalid. Only an explicit operator action reaches this function.
 */
async function resumeColdMember(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
): Promise<SwarmColdMemberResumeResult> {
  if (rt.closing || host.isDisposed()) {
    throw new SwarmError('STATE_CONFLICT', `Swarm ${rt.id} is closing.`);
  }
  if (!rt.coldResumedAt) {
    throw new SwarmError(
      'STATE_CONFLICT',
      `Swarm ${rt.id} was not mounted by cold resume; nothing was parked to resume.`,
    );
  }
  if (!rt.members.isRecovered(memberName)) {
    const known = rt.store.readRoster().find((entry) => entry.name === memberName);
    if (!known) {
      throw new SwarmError('NOT_FOUND', `Unknown member "${memberName}" in swarm ${rt.id}.`);
    }
    throw new SwarmError(
      'STATE_CONFLICT',
      `Member "${memberName}" is ${known.state} and cannot be resumed by cold resume.`,
    );
  }
  // Keep the sealed version: binding the new attempt mutates the store's live member.
  const member = rt.store.readMember(memberName);
  if (member.sessionId || rt.members.sessionOf(memberName)) {
    throw new SwarmError('STATE_CONFLICT', `Member "${memberName}" already has a live session.`);
  }
  if (member.state !== 'waiting') {
    throw new SwarmError(
      'STATE_CONFLICT',
      `Member "${memberName}" is ${member.state}; only a parked (waiting) member can be resumed.`,
    );
  }
  const checkOwnership = (): void => {
    if (rt.closing || host.isDisposed() || rt.store.getMember(memberName).state === 'killed') {
      throw new SwarmError('STATE_CONFLICT', `Resume of ${memberName} was cancelled.`);
    }
  };
  await assertMemberWorktreeUsable(host, rt, memberName, member, 'start', checkOwnership);
  // A proposal's brief must reach the board before the session starts, so the first turn
  // carries the assignment through the normal delta path.
  await publishPendingBrief(host, rt, member);
  checkOwnership();
  let view: MeshSessionView | null = null;
  let token: string | null = null;
  try {
    const started = await startExistingMemberSession(host, rt, member, {
      metadata: { coldResume: true },
      checkOwnership,
      missingSessionWarning:
        `No agent session of "${memberName}" was recorded to reattach; it continues in a new, empty context.`,
      failedReattachWarning: (detail) =>
        `Could not reattach the previous session of "${memberName}"; it continues in a new, empty context: ${detail}`,
    });
    view = started.view;
    token = started.token;
    checkOwnership();
    const bound = await bindMemberSession(host, rt, member.name, {
      view,
      token,
      ...(started.reattached ? { continueVersion: true } : { reason: 'cold_restart' }),
    });
    checkOwnership();
    if (member.name === SWARM_COORDINATOR_NAME) {
      rt.coordinatorSessionId = view.session.id;
      await reconnectConversation(host, rt, member);
      checkOwnership();
    }
    emitMember(host, rt, bound);
    scheduleBoardRefresh(host, rt);
    emitBudgetIfChanged(host, rt);
    return {
      swarmId: rt.id,
      member: bound,
      sessionId: view.session.id,
      worktreePath: bound.worktreePath,
      branch: bound.branch,
    };
  } catch (error) {
    await releaseFailedResume(host, rt, memberName, view, token, error);
    throw new SwarmError(
      'STATE_CONFLICT',
      `Failed to resume member "${memberName}": ${errorMessage(error)}`,
    );
  }
}

/** Claim before the first await. Concurrent clicks and operator posts share one attempt. */
export async function resumeRecoveredMember(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  explicit = false,
  afterResume?: () => Promise<void>,
): Promise<SwarmColdMemberResumeResult> {
  const known = rt.members.peek(memberName);
  if (!rt.coldResumedAt || rt.closing || host.isDisposed() || known?.isPausing) {
    throw new SwarmError('STATE_CONFLICT', `Cannot resume ${memberName} now.`);
  }
  if (known?.coldStart) {
    if (!afterResume) return known.coldStart;
    return known.coldStart.then(async (res) => {
      await afterResume();
      return res;
    });
  }
  if (known?.phase === 'starting') {
    throw new SwarmError('STATE_CONFLICT', `Member ${memberName} is already starting.`);
  }
  const unpause = explicit && rt.store.getMember(memberName).state === 'stopped';
  const record = rt.members.ensure(memberName);
  record.beginStart();
  const attempt = Promise.resolve().then(async () => {
    if (unpause) emitMember(host, rt, await rt.store.resumeMember(memberName));
    try {
      const resumed = await resumeColdMember(host, rt, memberName);
      if (afterResume) await afterResume();
      return resumed;
    } catch (error) {
      if (unpause && rt.store.getMember(memberName).state !== 'killed') {
        try {
          emitMember(host, rt, await rt.store.pauseMember(memberName));
        } catch (restoreError) {
          host.service.reportCleanupFailure('restore-cold-pause', restoreError);
        }
      }
      throw error;
    }
  }).finally(() => {
    record.coldStart = null;
    record.endStart();
    const current = rt.store.getMember(memberName);
    if (current.sessionId && hasPendingSwarmWake(current)) {
      scheduleWake(host, rt, memberName, 0);
    }
    scheduleBoardRefresh(host, rt);
    host.notifyIdleChanged();
  });
  record.coldStart = attempt;
  return attempt;
}

/**
 * Lazily starts sessions for cold-resumed members that an operator message just woke without
 * blocking the HTTP `/send` response. Model posts never reach here (only the host `send` channel
 * calls it), so a recovered swarm can never spawn a process because one of its agents mentioned a
 * parked member.
 *
 * Returns only wakes for members whose session is already live; recovered targets are kicked off
 * synchronously (marking their runtime as `starting` before returning) and scheduled by
 * `resumeRecoveredMember`'s completion hook once their session is bound.
 */
export function startRecoveredTargets(
  host: SwarmHost,
  rt: SwarmRuntime,
  wakes: SwarmPlannedWake[],
  onCoordinatorReady?: () => Promise<void>,
): { immediateWakes: SwarmPlannedWake[]; resumingCoordinator: boolean } {
  if (!rt.members.anyRecovered()) {
    return { immediateWakes: wakes, resumingCoordinator: false };
  }
  const immediateWakes: SwarmPlannedWake[] = [];
  const attempted = new Set<string>();
  let resumingCoordinator = false;
  for (const wake of wakes) {
    const name = wake.memberName;
    if (!rt.members.isRecovered(name)) {
      immediateWakes.push(wake);
      continue;
    }
    const member = rt.store.readRoster().find((entry) => entry.name === name);
    if (!member || member.sessionId || rt.members.sessionOf(name)) {
      immediateWakes.push(wake);
      continue;
    }
    if (attempted.has(name)) continue;
    attempted.add(name);
    const isCoordinator = name === SWARM_COORDINATOR_NAME;
    if (isCoordinator) resumingCoordinator = true;
    void resumeRecoveredMember(
      host,
      rt,
      name,
      false,
      isCoordinator ? onCoordinatorReady : undefined,
    ).catch((error) => {
      // The board message stays unread (pendingWakeSeq advanced by the post), so the next
      // explicit resume of this member delivers it; no turn is scheduled without a session.
      host.emitWarning(
        rt.id,
        `Wake for "${name}" was deferred because its session could not start: ${errorMessage(error)}`,
      );
    });
  }
  return { immediateWakes, resumingCoordinator };
}
