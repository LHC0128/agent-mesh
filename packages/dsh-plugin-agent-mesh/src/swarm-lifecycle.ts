import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { SwarmMetrics } from './swarm-metrics.js';
import { SWARM_COORDINATOR_NAME, SwarmError, SwarmStore, assertAutonomyMode } from '@agent-mesh/swarm';
import { isGitWorktree } from '@agent-mesh/worktree-manager';

import { toAcpPermission } from './permissions.js';
import type { MeshSessionView } from './service.js';
import type { SwarmHost } from './swarm-host.js';
import { flushBoardRefresh, scheduleBoardRefresh, swarmBoardRelativePath } from './swarm-board-file.js';
import { releaseWarmSlots, restorePreferences, startPrewarm } from './swarm-members.js';
import { appendSlotBlock, resolveSlotDefaults, toTrackedSlotPreference } from './swarm-slots.js';
import { bindSessionToken, unbindToken } from './swarm-tokens.js';
import { afterPost, clearNativeSubagentTracking, emitMember, scheduleWakes } from './swarm-turns.js';
import type {
  SwarmDetailView,
  SwarmRuntime,
  SwarmRetireResult,
  SwarmShutdownResult,
  SwarmStartInput,
} from './swarm-types.js';
import { currentModelId, errorMessage, requireRuntime } from './swarm-util.js';
import { DEFAULT_GATE_TIMEOUT_MS, assertVerifyCommandsRunnable } from './worktree-gate.js';

/**
 * Swarm lifecycle: start (coordinator attach + state file + prewarm), retire, shutdown teardown
 * and the abandoned-start rollback path. Owns no state; every step goes through `SwarmHost`.
 */

export async function start(
  host: SwarmHost,
  input: SwarmStartInput): Promise<SwarmDetailView> {
  if (host.isDisposed()) throw new Error('SwarmService has been disposed.');
  const goal = (input.goal ?? '').trim();
  if (!goal) throw new Error('A swarm needs a non-empty goal.');

  // Validate the host gate commands up front: shell syntax must never reach spawn(), and a bad
  // list must fail before a coordinator is spawned or swarm state is written.
  let verifyCommands: string[];
  try {
    verifyCommands = assertVerifyCommandsRunnable(input.verifyCommands);
  } catch (error) {
    throw new SwarmError(
      'INVALID_REQUEST',
      error instanceof Error ? error.message : String(error),
    );
  }

  let view: MeshSessionView | undefined;
  const metrics = new SwarmMetrics();
  let autoSpawnedCoordinatorId: string | null = null;

  if (input.coordinatorSessionId?.trim()) {
    view = host.service.getSession(input.coordinatorSessionId.trim());
    if (!view) {
      throw new Error(`Agent Mesh session not found: ${input.coordinatorSessionId}`);
    }
    if (view.session.status === 'closed') {
      throw new Error(`Agent Mesh session ${input.coordinatorSessionId} is closed.`);
    }
  } else if (input.coordinatorAdapterId?.trim()) {
    const effectiveCwd =
      input.cwd?.trim() || host.service.getSettings().defaultCwd.trim() || process.cwd();
    const policy =
      input.coordinatorPermissionPolicy ??
      toAcpPermission(input.permissionCeiling ?? 'workspace_full');
    const started = performance.now();
    view = await host.service.spawnSession({
      adapterId: input.coordinatorAdapterId.trim(),
      metadata: { swarmCoordinator: true },
      cwd: effectiveCwd,
      workspaceMode: 'inherit',
      permissionPolicy: policy,
      ...(input.coordinatorModelId ? { modelId: input.coordinatorModelId } : {}),
      ...(input.coordinatorReasoningEffort
        ? { reasoningEffort: input.coordinatorReasoningEffort }
        : {}),
      ...(input.coordinatorModeId ? { modeId: input.coordinatorModeId } : {}),
    });
    metrics.recordStartup({ name: SWARM_COORDINATOR_NAME, role: 'coordinator' }, performance.now() - started);
    autoSpawnedCoordinatorId = view.session.id;
  } else {
    throw new Error('Swarm start requires either coordinatorSessionId or coordinatorAdapterId.');
  }

  const cleanupAutoSpawned = async (): Promise<void> => {
    if (autoSpawnedCoordinatorId) {
      await host.service
        .closeSession(autoSpawnedCoordinatorId)
        .catch((error) =>
          host.service.reportCleanupFailure('close-auto-spawned-coordinator', error),
        );
    }
  };

  for (const existing of host.runtimes.values()) {
    if (existing.memberSessions.get(SWARM_COORDINATOR_NAME) === view.session.id) {
      await cleanupAutoSpawned();
      throw new Error(
        `Agent Mesh session ${view.session.id} already coordinates swarm ${existing.id}.`,
      );
    }
  }
  const coordinatorToken = host.sessionTokens.get(view.session.id);
  if (!coordinatorToken || !host.tokens.has(coordinatorToken)) {
    await cleanupAutoSpawned();
    throw new Error(
      `Swarm cannot start: session ${view.session.id} has no Agent Mesh swarm MCP endpoint, so the swarm_* ` +
        'tools can never become visible to it. Start a new session from Agent Mesh (sessions created there carry ' +
        'the swarm endpoint) and run the swarm from that session.',
    );
  }

  // Resolve "跟随全局" once, up front, so the prompt block, the prewarm target and the runtime all
  // agree on permission/workspace instead of each layer inventing its own default.
  const settings = host.service.getSettings();
  const slots = (input.slots ?? [])
    .filter((slot) => slot && slot.adapterId?.trim())
    .map((slot) => resolveSlotDefaults(settings, slot));
  const allowedAdapters = Array.from(
    new Set([
      view.session.adapterId,
      ...(input.allowedAdapters ?? defaultAllowedAdapters(host)),
      ...slots.map((slot) => slot.adapterId.trim()),
    ]),
).filter((id) => id.trim().length > 0);

  const swarmId = `swarm_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const filePath = path.join(host.swarmDir, `${swarmId}.json`);
  await fs.mkdir(host.swarmDir, { recursive: true });

  let store: SwarmStore;
  try {
    store = await SwarmStore.create(
      { filePath, now: host.now },
      {
        id: swarmId,
        projectId: view.session.cwd,
        hostSessionId: view.session.acpSessionId,
        coordinatorAdapterId: view.session.adapterId,
        coordinatorModel: currentModelId(view.session),
        title: input.title ?? null,
        goal,
        ...(input.charter !== undefined ? { charter: input.charter } : {}),
        ...(input.permissionCeiling ? { permissionCeiling: input.permissionCeiling } : {}),
        allowedAdapters,
        autonomyMode:
          input.autonomyMode === undefined ? 'autonomous' : assertAutonomyMode(input.autonomyMode),
        ...(input.maxActiveWorkers ? { maxActiveWorkers: input.maxActiveWorkers } : {}),
        ...(input.loopPolicy ? { loopPolicy: input.loopPolicy } : {}),
      },
    );
  } catch (error) {
    await cleanupAutoSpawned();
    throw error;
  }

  const verifyTimeoutMs =
    typeof input.verifyTimeoutMs === 'number' &&
    Number.isFinite(input.verifyTimeoutMs) &&
    input.verifyTimeoutMs > 0
      ? Math.floor(input.verifyTimeoutMs)
      : DEFAULT_GATE_TIMEOUT_MS;

  const slotPreferences = slots.map(toTrackedSlotPreference);

  const rt: SwarmRuntime = {
    metrics,
    id: swarmId,
    filePath,
    store,
    projectRoot: view.session.cwd,
    coordinatorSessionId: view.session.id,
    conversationId: input.conversationId,
    verifyCommands,
    verifyTimeoutMs,
    gateIntents: new Map(),
    boardRelativePath: swarmBoardRelativePath(swarmId),
    protocolSentSessions: new Set(),
    pendingHandoffs: new Map(),
    slotPreferences,
    tokens: new Set(),
    memberSessions: new Map(),
    warmSlots: new Map(),
    timers: new Map(),
    spawningMembers: new Set(),
    inFlight: new Set(),
    waitingToolCalls: new Map(),
    nativeSubagentSpawns: new Map(),
    nativeSubagentBalance: new Map(),
    turnNativeSubagentSpawns: new Map(),
    unblockingWait: new Set(),
    turns: new Set(),
    pausingMembers: new Set(),
    gates: new Map(),
    restores: [],
    lastBudgetKey: '',
    closing: false,
  };
  host.runtimes.set(swarmId, rt);

  try {
    // Worktree prewarm only makes sense inside a Git working tree. Outside one, probing once
    // keeps every unassigned adapter from failing createWorktree and warning the operator.
    const worktreesAvailable = await isGitWorktree(rt.projectRoot);
    // Fire and forget: the coordinator's first turn must never wait for worker processes.
    startPrewarm(host, rt, allowedAdapters, slots, { worktreesAvailable });
    await attachCoordinator(host, rt, view);

    const posted = await rt.store.post({
      caller: null,
      kind: 'brief',
      body: appendSlotBlock(goal, slots),
      mentions: [SWARM_COORDINATOR_NAME],
    });
    const swarm = rt.store.readSwarmRecord();
    // Bind before scheduling the first wake, even when the browser disconnects during startup.
    if (input.conversationId) {
      const binding = host.service.getBinding(input.conversationId);
      const prompt = binding?.messages.at(-1);
      if (binding?.adapterId !== view.session.adapterId || prompt?.role !== 'user' || prompt.text !== goal) {
        throw new SwarmError('STATE_CONFLICT', '对话已变更或未保存，请刷新后重新发起协同。');
      }
      await host.service.upsertBinding(input.conversationId, {
        adapterId: binding.adapterId, acpSessionId: view.session.id, cwd: swarm.projectId,
      });
    }
    host.emit({
      type: 'swarm_started',
      swarmId,
      swarm,
      members: rt.store.listMembers(),
      budget: rt.store.readBudget(),
      coordinatorSessionId: rt.coordinatorSessionId,
      timestamp: host.timestamp(),
    });
    afterPost(host, rt, posted);
    scheduleBoardRefresh(host, rt);
    return host.detail(swarmId);
  } catch (error) {
    await abandonRuntime(host, rt);
    await cleanupAutoSpawned();
    throw error;
  }
}

function defaultAllowedAdapters(
  host: SwarmHost,
): string[] {
  return host.service
    .listAdapterDetails()
    .filter((adapter) => adapter.found && adapter.enabled)
    .map((adapter) => adapter.id);
}

async function attachCoordinator(
  host: SwarmHost,
  rt: SwarmRuntime, view: MeshSessionView): Promise<void> {
  const existingToken = host.sessionTokens.get(view.session.id);
  if (!existingToken || !host.tokens.has(existingToken)) {
    throw new Error(
      `Swarm cannot start: session ${view.session.id} has no Agent Mesh swarm MCP endpoint.`,
    );
  }
  bindSessionToken(host, existingToken, rt, SWARM_COORDINATOR_NAME);
  rt.coordinatorSessionId = view.session.id;
  rt.memberSessions.set(SWARM_COORDINATOR_NAME, view.session.id);
  await rt.store.setMemberSession(SWARM_COORDINATOR_NAME, { sessionId: view.session.id });
}

async function abandonRuntime(
  host: SwarmHost,
  rt: SwarmRuntime): Promise<void> {
  for (const entry of rt.timers.values()) clearTimeout(entry.timer);
  rt.timers.clear();
  if (rt.boardTimer) {
    clearTimeout(rt.boardTimer);
    rt.boardTimer = null;
  }
  rt.waitingToolCalls.clear();
  rt.nativeSubagentSpawns.clear();
  rt.nativeSubagentBalance.clear();
  rt.turnNativeSubagentSpawns.clear();
  rt.unblockingWait.clear();
  rt.pausingMembers.clear();
  for (const token of Array.from(rt.tokens)) unbindToken(host, token);
  rt.tokens.clear();
  host.runtimes.delete(rt.id);
  await releaseWarmSlots(host, rt);
  await rt.store
    .close()
    .catch((error) => host.service.reportCleanupFailure('close-swarm-store', error));
  host.notifyIdleChanged();
}

export async function retireMember(
  host: SwarmHost,
  swarmId: string, memberName: string): Promise<SwarmRetireResult> {
  const rt = requireRuntime(host.runtimes, swarmId);
  if (rt.closing || host.isDisposed()) {
    throw new SwarmError('STATE_CONFLICT', `Swarm ${swarmId} is closing.`);
  }
  if (memberName === SWARM_COORDINATOR_NAME) {
    throw new SwarmError(
      'INVALID_REQUEST',
      'Cannot retire the coordinator; use shutdown() to close the swarm.',
    );
  }

  rt.store.getMember(memberName);
  const { killed, releasedWakes } = await rt.store.killMember(memberName);
  const retiredNames = killed.map((m) => m.name);
  const retiredSet = new Set(retiredNames);

  await Promise.all(retiredNames.map((name) => host.waitForMemberIdle(rt, name)));

  const closedSessions: string[] = [];
  const keptWorktrees: string[] = [];
  const closes: Array<Promise<void>> = [];

  for (const killedMember of killed) {
    rt.pendingHandoffs.delete(killedMember.name);
    clearNativeSubagentTracking(rt, killedMember.name);
    if (killedMember.worktreePath) keptWorktrees.push(killedMember.worktreePath);
    const sessionId = rt.memberSessions.get(killedMember.name) ?? killedMember.sessionId;
    rt.memberSessions.delete(killedMember.name);
    if (sessionId) {
      rt.protocolSentSessions.delete(sessionId);
      closes.push(
        host.service.closeSession(sessionId).then(
          () => {
            closedSessions.push(sessionId);
          },
          (error) => {
            host.emitWarning(
              rt.id,
              `Failed to close retired session ${sessionId} of "${killedMember.name}": ${errorMessage(error)}`,
            );
          },
        ),
      );
    }
    emitMember(host, rt, killedMember);
  }

  for (const token of Array.from(rt.tokens)) {
    const record = host.tokens.get(token);
    if (record?.memberName && retiredSet.has(record.memberName)) {
      unbindToken(host, token);
    }
  }

  await Promise.all(closes);
  if (releasedWakes.length > 0) scheduleWakes(host, rt, releasedWakes);
  scheduleBoardRefresh(host, rt);

  return {
    swarmId: rt.id,
    retired: retiredNames,
    closedSessions,
    keptWorktrees,
  };
}

export async function shutdown(
  host: SwarmHost,
  swarmId: string): Promise<SwarmShutdownResult> {
  const rt = requireRuntime(host.runtimes, swarmId);
  if (rt.shutdownPromise) return rt.shutdownPromise;
  rt.closing = true;
  rt.coldAbort?.abort();
  rt.shutdownPromise = performShutdown(host, rt);
  return rt.shutdownPromise;
}

async function performShutdown(
  host: SwarmHost,
  rt: SwarmRuntime): Promise<SwarmShutdownResult> {
  for (const entry of rt.timers.values()) clearTimeout(entry.timer);
  rt.timers.clear();
  host.notifyIdleChanged();

  await Promise.allSettled(
    Array.from(rt.inFlight, (memberName) => {
      const sessionId = rt.memberSessions.get(memberName);
      return sessionId ? host.service.cancel(sessionId) : Promise.resolve();
    }),
);
  await Promise.allSettled(Array.from(rt.turns));
  if (rt.coldStarts) await Promise.allSettled(rt.coldStarts.values());

  const { restored, failures } = await restorePreferences(host, rt);
  rt.restores = [];

  const closedSessions: string[] = [];
  const keptWorktrees: string[] = [];
  const closes: Array<Promise<void>> = [];
  for (const [memberName, sessionId] of Array.from(rt.memberSessions.entries())) {
    const member = (() => {
      try {
        return rt.store.getMember(memberName);
      } catch {
        return null;
      }
    })();
    if (member?.worktreePath) keptWorktrees.push(member.worktreePath);
    // The host entry conversation owns a normally started coordinator; a cold-resumed
    // coordinator session was spawned by this runtime, so shutdown must close it too.
    if (memberName === SWARM_COORDINATOR_NAME && !rt.coldResumedAt) continue;
    closes.push(
      host.service.closeSession(sessionId).then(
        () => {
          closedSessions.push(sessionId);
        },
        (error) => {
          host.emitWarning(
            rt.id,
            `Failed to close session ${sessionId} of "${memberName}": ${errorMessage(error)}`,
          );
        },
      ),
    );
  }
  // Tearing a process tree down costs a fixed ~400ms on Windows, so every close runs at once,
  // and the unclaimed prewarm leftovers are reclaimed while those closes are in flight.
  const slotCleanup = releaseWarmSlots(host, rt);
  await Promise.all(closes);

  for (const token of Array.from(rt.tokens)) unbindToken(host, token);
  rt.tokens.clear();
  rt.memberSessions.clear();
  rt.waitingToolCalls.clear();
  rt.nativeSubagentSpawns.clear();
  rt.nativeSubagentBalance.clear();
  rt.turnNativeSubagentSpawns.clear();
  rt.unblockingWait.clear();
  rt.pausingMembers.clear();
  rt.gates.clear();
  await slotCleanup;

  // The final roster view (every state after the closes) must reach disk before the store closes;
  // a broken board path only surfaces as a warning, it must not fail the shutdown.
  await flushBoardRefresh(host, rt);

  let storeClosed = true;
  try {
    await rt.store.close();
  } catch (error) {
    storeClosed = false;
    host.emitWarning(rt.id, `Failed to close the swarm store: ${errorMessage(error)}`);
  }

  host.runtimes.delete(rt.id);

  const result: SwarmShutdownResult = {
    swarmId: rt.id,
    closedSessions,
    keptWorktrees,
    restored,
    restoreFailures: failures,
    storeClosed,
  };
  host.emit({ type: 'swarm_shutdown', swarmId: rt.id, result, timestamp: host.timestamp() });
  return result;
}
