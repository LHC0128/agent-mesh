import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { SwarmMetrics } from './swarm-metrics.js';
import {
  SWARM_COORDINATOR_NAME,
  SwarmError,
  SwarmStore,
  assertAutonomyMode,
  type SwarmPermission,
} from '@agent-mesh/swarm';
import { isGitWorktree } from '@agent-mesh/worktree-manager';

import { toAcpPermission } from './permissions.js';
import type { MeshSessionView } from './service.js';
import type { SwarmHost } from './swarm-host.js';
import { journalUser } from './swarm-journal.js';
import { flushBoardRefresh, scheduleBoardRefresh } from './swarm-board-file.js';
import { releaseWarmSlots, restorePreferences, startPrewarm } from './swarm-members.js';
import { createSwarmRuntime } from './swarm-runtime.js';
import { appendSlotBlock, resolveSlotDefaults, toTrackedSlotPreference } from './swarm-slots.js';
import { afterPost, emitMember, scheduleWakes } from './swarm-turns.js';
import { attachExternalChannel, type ExternalCoordinatorChannel } from './swarm-external-channel.js';
import type {
  SwarmDetailView,
  SwarmRuntime,
  SwarmRetireResult,
  SwarmShutdownResult,
  SwarmStartInput,
} from './swarm-types.js';
import { ConflictError, NotFoundError, ValidationError } from './mesh-errors.js';
import { currentModelId, requireRuntime } from './swarm-util.js';
import { DEFAULT_GATE_TIMEOUT_MS, assertVerifyCommandsRunnable } from './worktree-gate.js';
import { errorMessage } from '@agent-mesh/wire';

/**
 * Swarm lifecycle: start (coordinator attach + state file + prewarm), retire, shutdown teardown
 * and the abandoned-start rollback path. Owns no state; every step goes through `SwarmHost`.
 */

export async function start(
  host: SwarmHost,
  input: SwarmStartInput): Promise<SwarmDetailView> {
  if (host.isDisposed()) throw new Error('SwarmService has been disposed.');
  const goal = (input.goal ?? '').trim();
  if (!goal) throw new ValidationError('A swarm needs a non-empty goal.');

  // Validate the host gate commands up front: shell syntax must never reach spawn(), and a bad
  // list must fail before a coordinator is spawned or swarm state is written.
  let verifyCommands: string[];
  try {
    verifyCommands = assertVerifyCommandsRunnable(input.verifyCommands);
  } catch (error) {
    throw new SwarmError(
      'INVALID_REQUEST',
      errorMessage(error),
    );
  }

  let view: MeshSessionView | undefined;
  const metrics = new SwarmMetrics();
  let autoSpawnedCoordinatorId: string | null = null;

  if (input.coordinatorSessionId?.trim()) {
    view = host.service.getSession(input.coordinatorSessionId.trim());
    if (!view) {
      throw new NotFoundError(`Agent Mesh session not found: ${input.coordinatorSessionId}`);
    }
    if (view.session.status === 'closed') {
      throw new ConflictError(`Agent Mesh session ${input.coordinatorSessionId} is closed.`);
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
    throw new ValidationError('Swarm start requires either coordinatorSessionId or coordinatorAdapterId.');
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
    if (existing.members.sessionOf(SWARM_COORDINATOR_NAME) === view.session.id) {
      await cleanupAutoSpawned();
      throw new ConflictError(
        `Agent Mesh session ${view.session.id} already coordinates swarm ${existing.id}.`,
      );
    }
  }
  if (!host.tokens.forSession(view.session.id)) {
    await cleanupAutoSpawned();
    throw new ConflictError(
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
        conversationId: input.conversationId,
        coordinatorAdapterId: view.session.adapterId,
        coordinatorModel: currentModelId(view.session),
        title: input.title ?? null,
        goal,
        ...(input.charter !== undefined ? { charter: input.charter } : {}),
        ...(input.permissionCeiling ? { permissionCeiling: input.permissionCeiling } : {}),
        allowedAdapters,
        autonomyMode:
          input.autonomyMode === undefined ? 'autonomous' : assertAutonomyMode(input.autonomyMode),
        maxActiveWorkers: input.maxActiveWorkers ?? settings.maxActiveWorkers,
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

  const rt = createSwarmRuntime({
    metrics,
    id: swarmId,
    filePath,
    store,
    projectRoot: view.session.cwd,
    coordinatorSessionId: view.session.id,
    conversationId: input.conversationId,
    verifyCommands,
    verifyTimeoutMs,
    slotPreferences,
  });
  host.mountRuntime(rt);

  try {
    // Worktree prewarm only makes sense inside a Git working tree. Outside one, probing once
    // keeps every unassigned adapter from failing createWorktree and warning the operator.
    const worktreesAvailable = await isGitWorktree(rt.projectRoot);
    // Fire and forget: the coordinator's first turn must never wait for worker processes.
    startPrewarm(host, rt, allowedAdapters, slots, { worktreesAvailable });
    await attachCoordinator(host, rt, view);
    const coordinatorHandoff = input.coordinatorHandoff?.trim();
    if (coordinatorHandoff) {
      rt.members.ensure(SWARM_COORDINATOR_NAME).handoff = coordinatorHandoff;
    }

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
      conversationId: rt.conversationId,
      swarm,
      members: rt.store.listMembers(),
      budget: rt.store.readBudget(),
      coordinatorSessionId: rt.coordinatorSessionId,
      timestamp: host.timestamp(),
    });
    await journalUser(host, rt, goal, posted);
    afterPost(host, rt, posted);
    scheduleBoardRefresh(host, rt);
    return host.detail(swarmId);
  } catch (error) {
    await abandonRuntime(host, rt);
    await cleanupAutoSpawned();
    throw error;
  }
}

/** Coordinator adapter id recorded for a swarm whose coordinator is a CLI outside the mesh. */
export const EXTERNAL_COORDINATOR_ADAPTER_ID = 'external';

export interface ExternalSwarmStartInput {
  /** Absolute project directory the external CLI runs in; workers start there. */
  cwd: string;
  goal: string;
  /** MCP clientInfo name of the caller (display only). */
  client: string;
  permissionCeiling: SwarmPermission;
  maxActiveWorkers?: number;
  channel: ExternalCoordinatorChannel;
}

/**
 * Starts a swarm whose coordinator is an external CLI. There is no coordinator ACP session: the
 * coordinator member exists on the roster (it posts, spawns, retires), and its wakes are delivered
 * to `channel` instead of a prompt. No prewarm: an external delegation pays only for the workers it
 * actually spawns.
 */
export async function startExternal(host: SwarmHost, input: ExternalSwarmStartInput): Promise<SwarmRuntime> {
  if (host.isDisposed()) throw new Error('SwarmService has been disposed.');
  const goal = input.goal.trim();
  if (!goal) throw new ValidationError('A swarm needs a non-empty goal.');
  if (!path.isAbsolute(input.cwd)) throw new ValidationError(`Working directory must be absolute: ${input.cwd}`);
  const stat = await fs.stat(input.cwd).catch((error: unknown) => {
    throw new ValidationError(`Working directory is not accessible: ${input.cwd} (${errorMessage(error)})`);
  });
  if (!stat.isDirectory()) throw new ValidationError(`Working directory is not a directory: ${input.cwd}`);

  const swarmId = `swarm_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const filePath = path.join(host.swarmDir, `${swarmId}.json`);
  await fs.mkdir(host.swarmDir, { recursive: true });
  const settings = host.service.getSettings();
  const store = await SwarmStore.create(
    { filePath, now: host.now },
    {
      id: swarmId,
      projectId: input.cwd,
      hostSessionId: '',
      coordinatorAdapterId: EXTERNAL_COORDINATOR_ADAPTER_ID,
      coordinatorModel: input.client,
      title: `${input.client} · ${(goal.split('\n')[0] ?? '').slice(0, 60)}`,
      goal,
      permissionCeiling: input.permissionCeiling,
      allowedAdapters: defaultAllowedAdapters(host),
      autonomyMode: 'autonomous',
      maxActiveWorkers: input.maxActiveWorkers ?? settings.maxActiveWorkers,
    },
  );
  const rt = createSwarmRuntime({
    metrics: new SwarmMetrics(),
    id: swarmId,
    filePath,
    store,
    projectRoot: input.cwd,
    coordinatorSessionId: '',
    verifyCommands: [],
    verifyTimeoutMs: DEFAULT_GATE_TIMEOUT_MS,
    slotPreferences: [],
  });
  attachExternalChannel(rt, input.channel);
  host.mountRuntime(rt);
  try {
    const swarm = rt.store.readSwarmRecord();
    host.emit({
      type: 'swarm_started',
      swarmId,
      swarm,
      members: rt.store.listMembers(),
      budget: rt.store.readBudget(),
      coordinatorSessionId: '',
      timestamp: host.timestamp(),
    });
    scheduleBoardRefresh(host, rt);
    return rt;
  } catch (error) {
    await abandonRuntime(host, rt);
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
  const existingToken = host.tokens.forSession(view.session.id);
  if (!existingToken) {
    throw new ConflictError(
      `Swarm cannot start: session ${view.session.id} has no Agent Mesh swarm MCP endpoint.`,
    );
  }
  host.tokens.bindMember(existingToken, rt.id, SWARM_COORDINATOR_NAME);
  rt.coordinatorSessionId = view.session.id;
  rt.members.bindSession(SWARM_COORDINATOR_NAME, view.session.id);
  await rt.store.setMemberSession(SWARM_COORDINATOR_NAME, {
    sessionId: view.session.id,
    nativeSessionId: view.session.acpSessionId,
  });
}

async function abandonRuntime(
  host: SwarmHost,
  rt: SwarmRuntime): Promise<void> {
  rt.members.disarmAll();
  if (rt.boardTimer) {
    clearTimeout(rt.boardTimer);
    rt.boardTimer = null;
  }
  rt.members.resetToolTracking();
  host.tokens.unbindSwarm(rt.id);
  host.unmountRuntime(rt);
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
    const runtime = rt.members.peek(killedMember.name);
    if (runtime) {
      runtime.handoff = null;
      runtime.clearSubagentTracking();
    }
    if (killedMember.worktreePath) keptWorktrees.push(killedMember.worktreePath);
    const sessionId = rt.members.unbindSession(killedMember.name) ?? killedMember.sessionId;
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

  host.tokens.unbindSwarm(rt.id, (name) => name !== null && retiredSet.has(name));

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
  return releaseRuntime(host, swarmId, 'close');
}

export async function hibernate(host: SwarmHost, swarmId: string): Promise<SwarmShutdownResult> {
  return releaseRuntime(host, swarmId, 'hibernate');
}

function releaseRuntime(
  host: SwarmHost,
  swarmId: string,
  mode: 'close' | 'hibernate',
): Promise<SwarmShutdownResult> {
  const rt = requireRuntime(host.runtimes, swarmId);
  if (rt.shutdownPromise) return rt.shutdownPromise;
  rt.closing = true;
  rt.coldAbort?.abort();
  rt.shutdownPromise = performShutdown(host, rt, mode).catch((error) => {
    // Keep the runtime frozen and addressable for an explicit retry; never restart old turns.
    delete rt.shutdownPromise;
    host.emitWarning(rt.id, `Failed to ${mode} swarm: ${errorMessage(error)}`);
    throw error;
  });
  return rt.shutdownPromise;
}

async function performShutdown(
  host: SwarmHost,
  rt: SwarmRuntime,
  mode: 'close' | 'hibernate',
): Promise<SwarmShutdownResult> {
  rt.members.disarmAll();
  host.notifyIdleChanged();

  await Promise.allSettled(
    Array.from(rt.members.entries(), ([memberName, member]) => {
      const sessionId = member.inTurn ? rt.members.sessionOf(memberName) : undefined;
      return sessionId ? host.service.cancel(sessionId) : Promise.resolve();
    }),
);
  await Promise.allSettled(Array.from(rt.turns));
  await Promise.allSettled(
    Array.from(rt.members.entries(), ([, member]) => member.coldStart ?? Promise.resolve()),
  );

  // A crash during teardown is an interruption, not a successful sleep. The first durable
  // checkpoint must precede ACP teardown, the final marker must follow every successful close.
  if (mode === 'hibernate') await rt.store.setStatus('paused', 'hibernating');

  const { restored, failures } = await restorePreferences(host, rt);
  rt.restores = [];

  const closedSessions = rt.releasedSessions ?? [];
  const closeFailures: string[] = [];
  const keptWorktrees: string[] = [];
  const closes: Array<Promise<void>> = [];
  const shared = new Set<string>();
  if (mode === 'hibernate') {
    for (const [id, binding] of Object.entries(host.service.listBindingSummaries())) {
      if (id !== rt.conversationId && binding.acpSessionId) shared.add(binding.acpSessionId);
    }
    for (const other of host.runtimes.values()) {
      if (other !== rt) for (const id of other.members.sessions.values()) shared.add(id);
    }
  }
  for (const [memberName, sessionId] of Array.from(rt.members.sessions.entries())) {
    const member = (() => {
      try {
        return rt.store.getMember(memberName);
      } catch {
        return null;
      }
    })();
    if (member?.worktreePath) keptWorktrees.push(member.worktreePath);
    // Ordinary shutdown leaves the entry session to its caller. Hibernation releases it too,
    // unless another conversation or swarm still owns the session.
    if (shared.has(sessionId)) continue;
    if (mode === 'close' && memberName === SWARM_COORDINATOR_NAME && !rt.coldResumedAt) continue;
    if (closedSessions.includes(sessionId)) continue;
    closes.push(
      host.service.closeSession(sessionId).then(
        () => {
          closedSessions.push(sessionId);
        },
        (error) => {
          closeFailures.push(`${sessionId}: ${errorMessage(error)}`);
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
  rt.releasedSessions = closedSessions;
  await Promise.all([...closes, releaseWarmSlots(host, rt)]);
  if (mode === 'hibernate' && closeFailures.length) {
    throw new Error(`Failed to close swarm sessions: ${closeFailures.join('; ')}`);
  }

  host.tokens.unbindSwarm(rt.id);
  rt.members.clearSessions();
  rt.members.resetToolTracking();
  rt.gates.clear();

  // The final roster view (every state after the closes) must reach disk before the store closes;
  // a broken board path only surfaces as a warning, it must not fail the shutdown.
  await flushBoardRefresh(host, rt);

  let storeClosed = false;
  if (mode === 'hibernate') {
    await rt.store.setStatus('paused', 'hibernated');
  } else {
    try {
      await rt.store.close();
      storeClosed = true;
    } catch (error) {
      host.emitWarning(rt.id, `Failed to close the swarm store: ${errorMessage(error)}`);
    }
  }

  host.unmountRuntime(rt);

  const result: SwarmShutdownResult = {
    swarmId: rt.id,
    closedSessions,
    keptWorktrees,
    restored,
    restoreFailures: failures,
    storeClosed,
    ...(mode === 'hibernate' ? { hibernated: true } : {}),
  };
  host.emit({ type: 'swarm_shutdown', swarmId: rt.id, result, timestamp: host.timestamp() });
  return result;
}
