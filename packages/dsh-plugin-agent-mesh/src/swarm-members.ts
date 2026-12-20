import type { AcpPrewarmedSession, McpServer } from '@agent-mesh/acp-core';
import { getAdapterDefinition } from '@agent-mesh/adapters';
import type { SwarmMemberRecord, SwarmWorkspaceMode } from '@agent-mesh/swarm';
import { hasPendingSwarmWake } from '@agent-mesh/swarm';
import { createWorktree, refreshUnusedWorktree, removeWorktree, type ManagedWorktree } from '@agent-mesh/worktree-manager';

import { toAcpPermission } from './permissions.js';
import { isContextWindowConfigId, isValidContextLimit, supportsContextLimit } from './context-limit.js';
import { offersValue } from './session-preferences.js';
import type { MeshSessionView } from './service.js';
import type { SwarmHost } from './swarm-host.js';
import { createSwarmMcpServerEntry } from './swarm-mcp-gateway.js';
import { emitMember } from './swarm-emit.js';
import { scheduleWakes } from './swarm-turns.js';
import type {
  SwarmPendingRestore,
  SwarmRestoreFailure,
  SwarmRuntime,
  SwarmSlotPreference,
  SwarmWarmSlot,
} from './swarm-types.js';
import { WARM_WORKTREE_LABEL } from './swarm-types.js';
import { ConflictError } from './mesh-errors.js';
import { currentModelId } from './swarm-util.js';
import { errorMessage } from '@agent-mesh/wire';
/**
 * Member ACP sessions: warm-slot prewarming/claiming, worktree hand-off, model/reasoning-effort
 * application and restore bookkeeping. Tokens go through `host.tokens`, bound sessions through
 * `rt.members`; the service owns the process lifecycle.
 */

/**
 * Pre-creates warm worker slots (worktree for coders, and inherit when requested by slot
 * preferences or read-only ceilings). Nothing here is awaited by `start()`: a member that
 * arrives before its slot is warm cold-starts explicitly.
 */
export function startPrewarm(
  host: SwarmHost,
  rt: SwarmRuntime,
  adapterIds: string[],
  slots: SwarmSlotPreference[] = [],
  options: { worktreesAvailable?: boolean } = {},
): void {
  const worktreesAvailable = options.worktreesAvailable ?? true;
  const requestedAdapters = new Set<string>();
  const requestedInherit = new Set<string>();
  const requestedWorktree = new Set<string>();
  for (const pref of slots) {
    const id = pref.adapterId.trim();
    if (!id) continue;
    requestedAdapters.add(id);
    if (pref.workspaceMode === 'inherit' || pref.permission === 'read_only') {
      requestedInherit.add(id);
    } else {
      requestedWorktree.add(id);
    }
  }

  const adaptersToWarm =
    requestedAdapters.size > 0
      ? Array.from(requestedAdapters).filter((id) => adapterIds.includes(id))
      : adapterIds;

  const targets: Array<{ adapterId: string; workspaceMode: SwarmWorkspaceMode }> = [];
  const swarm = rt.store.readSwarmRecord();
  for (const adapterId of adaptersToWarm) {
    if (swarm.permissionCeiling === 'read_only') {
      targets.push({ adapterId, workspaceMode: 'inherit' });
      continue;
    }
    if (requestedInherit.has(adapterId) && !requestedWorktree.has(adapterId)) {
      targets.push({ adapterId, workspaceMode: 'inherit' });
      continue;
    }
    if (!worktreesAvailable) {
      // A worktree cannot exist outside a Git working tree: skip the speculative slot instead
      // of failing createWorktree once per adapter. An explicit inherit preference is still
      // worth warming; an explicit worktree spawn fails loudly at createWorktree later.
      if (requestedInherit.has(adapterId)) {
        targets.push({ adapterId, workspaceMode: 'inherit' });
      }
      continue;
    }
    targets.push({ adapterId, workspaceMode: 'worktree' });
    if (requestedInherit.has(adapterId)) {
      targets.push({ adapterId, workspaceMode: 'inherit' });
    }
  }

  for (const { adapterId, workspaceMode } of targets) {
    const slotKey = `${adapterId}:${workspaceMode}`;
    if (rt.warmSlots.has(slotKey)) continue;
    const slot: SwarmWarmSlot = {
      adapterId,
      workspaceMode,
      ready: Promise.resolve(),
      token: null,
      worktree: null,
      mcpServers: null,
      entry: null,
      reserved: false,
      claimed: false,
      failed: false,
    };
    slot.ready = (async () => {
      try {
        const baseUrl = await host.ensureGateway();
        const worktree =
          workspaceMode === 'worktree'
            ? await createWorktree(rt.projectRoot, { label: WARM_WORKTREE_LABEL })
            : null;
        slot.worktree = worktree;
        const token = host.tokens.issue({
          swarmId: null, memberName: null,
          initialTools: adapterId === 'qoder' && swarm.permissionCeiling === 'read_only' ? 'readonly-worker' : undefined,
        });
        slot.token = token;
        slot.mcpServers = [
          createSwarmMcpServerEntry({ baseUrl, token, adapterId }),
        ];
        slot.entry = await host.service.prewarmSession({
          adapterId,
          cwd: worktree ? worktree.worktreePath : rt.projectRoot,
          mcpServers: slot.mcpServers,
        });
      } catch (error) {
        slot.failed = true;
        const failedToken = slot.token;
        const failedWorktree = slot.worktree;
        slot.token = null;
        slot.worktree = null;
        slot.mcpServers = null;
        if (failedToken) host.tokens.revoke(failedToken);
        host.emitWarning(
          rt.id,
          `Prewarm for '${adapterId}' failed; its members cold-start instead: ${errorMessage(error)}`,
        );
        if (failedWorktree) {
          await removeWorktree(failedWorktree, { deleteBranch: true, force: true }).catch(
            (cleanupError) =>
              host.service.reportCleanupFailure('remove-failed-warm-slot-worktree', cleanupError),
          );
        }
      }
    })();
    rt.warmSlots.set(slotKey, slot);
  }
}

/** Takes the warm entry of this member's adapter + workspaceMode, or null when the member must cold-start. */
async function takeWarmSlot(
  host: SwarmHost,
  rt: SwarmRuntime,
  member: SwarmMemberRecord,
): Promise<{
  entry: AcpPrewarmedSession;
  slot: SwarmWarmSlot;
  token: string;
  worktree: ManagedWorktree | null;
  mcpServers: McpServer[];
} | null> {
  if (rt.closing || host.isDisposed()) return null;
  const slotKey = `${member.adapterId}:${member.workspaceMode}`;
  const slot = rt.warmSlots.get(slotKey);
  if (!slot || slot.reserved || slot.claimed) return null;
  // Reserve synchronously before awaiting `slot.ready` so concurrent spawns of the same
  // adapter never contend on the same warm slot; extra spawns cold-start in parallel.
  slot.reserved = true;
  await slot.ready;
  if (rt.closing || host.isDisposed()) {
    slot.reserved = false;
    return null;
  }
  const { entry, token, mcpServers } = slot;
  let { worktree } = slot;
  if (slot.failed || !entry || !token || !mcpServers) {
    slot.reserved = false;
    return null;
  }
  if (member.workspaceMode === 'worktree' && !worktree) {
    slot.reserved = false;
    return null;
  }
  if (!host.tokens.has(token)) {
    slot.reserved = false;
    return null;
  }
  if (worktree) {
    // The slot was warmed when the swarm started; the project may have new commits since then.
    try {
      worktree = await refreshUnusedWorktree(worktree, member.baseCommit ?? undefined);
      slot.worktree = worktree;
    } catch (error) {
      slot.reserved = false;
      host.emitWarning(rt.id, `The prewarmed worktree for '${member.adapterId}' is not usable; "${member.name}" starts in a new one: ${errorMessage(error)}`);
      return null;
    }
    if (rt.closing || host.isDisposed()) {
      slot.reserved = false;
      return null;
    }
  }
  const acquired = host.service.acquireWarmSession({
    adapterId: member.adapterId,
    cwd: worktree ? worktree.worktreePath : rt.projectRoot,
    mcpServers,
  });
  if (!acquired) {
    slot.reserved = false;
    return null;
  }
  slot.claimed = true;
  host.tokens.bindMember(token, rt.id, member.name);
  return { entry: acquired, slot, token, worktree, mcpServers };
}

export async function releaseWarmSlots(
  host: SwarmHost,
  rt: SwarmRuntime): Promise<void> {
  const slots = Array.from(rt.warmSlots.values());
  rt.warmSlots.clear();
  await Promise.all(
    slots.map(async (slot) => {
      // A claimed slot belongs to a live member: its session and worktree are that member's.
      if (slot.claimed) return;
      await slot.ready;
      if (slot.token) host.tokens.revoke(slot.token);
      if (slot.entry) await host.service.destroyWarmSession(slot.entry);
      if (slot.worktree) {
        await removeWorktree(slot.worktree, { deleteBranch: true, force: true }).catch((error) =>
          host.service.reportCleanupFailure('remove-warm-slot-worktree', error),
        );
      }
    }),
);
}

export async function createMemberSession(
  host: SwarmHost,
  rt: SwarmRuntime,
  member: SwarmMemberRecord,
): Promise<{ view: MeshSessionView; token: string; slot: SwarmWarmSlot | null }> {
  const started = performance.now();
  if (rt.closing || host.isDisposed()) throw new ConflictError(`Swarm ${rt.id} is closing.`);
  const baseUrl = await host.ensureGateway();
  const warm = await takeWarmSlot(host, rt, member);
  if (warm) {
    const view = await host.service.spawnSession({
      signal: rt.coldAbort?.signal,
      adapterId: member.adapterId,
      cwd: rt.projectRoot,
      workspaceMode: member.workspaceMode,
      label: `swarm-${member.name}`,
      permissionPolicy: toAcpPermission(member.permission),
      mcpServers: warm.mcpServers,
      metadata: { swarmId: rt.id, memberName: member.name },
      // Model / reasoning effort are applied by the swarm itself so every change is
      // recorded and restored; never let the generic preference pass touch them.
      applySessionPreferences: false,
      prewarmed: warm.entry,
      ...(warm.worktree ? { worktree: warm.worktree } : {}),
    });
    rt.metrics.recordStartup(member, performance.now() - started);
    return { view, token: warm.token, slot: warm.slot };
  }

  if (rt.closing || host.isDisposed()) throw new ConflictError(`Swarm ${rt.id} is closing.`);
  const token = host.tokens.issue({ swarmId: rt.id, memberName: member.name });
  const view = await host.service.spawnSession({
    signal: rt.coldAbort?.signal,
    adapterId: member.adapterId,
    cwd: rt.projectRoot,
    workspaceMode: member.workspaceMode,
    ...(member.baseCommit ? { baseRef: member.baseCommit } : {}),
    label: `swarm-${member.name}`,
    permissionPolicy: toAcpPermission(member.permission),
    mcpServers: [createSwarmMcpServerEntry({ baseUrl, token, adapterId: member.adapterId })],
    metadata: { swarmId: rt.id, memberName: member.name },
    applySessionPreferences: false,
  });
  rt.metrics.recordStartup(member, performance.now() - started);
  return { view, token, slot: null };
}

/**
 * Binds a freshly created ACP session to its member (token, worktree, preferences) and settles
 * the member into its first ready state. Callers keep ownership of the spawn try/catch.
 */
export async function bindMemberSession(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  created: { view: MeshSessionView; token: string; reason?: string; continueVersion?: boolean },
  options: ApplyMemberPreferenceOptions = {},
): Promise<SwarmMemberRecord> {
  const { view, token, reason, continueVersion } = created;
  if (rt.closing || host.isDisposed()) {
    // A spawn can finish after the teardown took its session snapshot. Never register it then.
    await host.service.closeSession(view.session.id).catch((error) =>
      host.service.reportCleanupFailure('close-late-member', error),
    );
    throw new ConflictError(`Swarm ${rt.id} is closing.`);
  }
  host.tokens.bindSession(view.session.id, token);
  // Register before the store write so a persist failure can still close the live session.
  rt.members.bindSession(memberName, view.session.id);
  await rt.store.setMemberSession(memberName, {
    sessionId: view.session.id,
    nativeSessionId: view.session.acpSessionId,
    worktreePath: view.worktree?.worktreePath ?? null,
    branch: view.worktree?.branch ?? null,
    ...(reason ? { reason } : {}),
    ...(continueVersion ? { continueVersion } : {}),
  });
  await applyMemberPreferences(host, rt, memberName, view.session.id, options);
  const state = rt.store.getMember(memberName);
  const readyState = hasPendingSwarmWake(state) ? 'queued' : 'waiting';
  return rt.store.setMemberState(memberName, readyState);
}

/**
 * Releases the ACP side of a member whose session could not be created, then records the
 * failure and settles it out of any Fork-Join barrier so an owner wake is never lost.
 */
export async function failMemberSession(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  message: string,
): Promise<void> {
  const sessionId = rt.members.unbindSession(memberName);
  if (sessionId) {
    await host.service
      .closeSession(sessionId)
      .catch((error) => host.service.reportCleanupFailure('close-failed-spawn-session', error));
  }
  host.tokens.unbindSwarm(rt.id, (name) => name === memberName);
  // A cancelled spawn remains recoverable. Do not overwrite a newer mount from the old store.
  if (rt.closing || host.isDisposed()) return;
  const failed = await rt.store.setMemberState(memberName, 'failed', message).catch((error) => {
    host.service.reportCleanupFailure('mark-member-failed', error);
    return null;
  });
  if (failed) emitMember(host, rt, failed);
  const released = await rt.store.settleMemberJoinGroups(memberName).catch((error) => {
    host.service.reportCleanupFailure('release-join-groups', error);
    return [];
  });
  if (released.length > 0) scheduleWakes(host, rt, released);
  host.notifyIdleChanged();
}

export interface ApplyMemberPreferenceOptions {
  /**
   * Provenance of the reasoning effort. An explicit request (user slot or coordinator argument)
   * must fail loudly when the adapter cannot express it; a globally configured default only gets a
   * warning, so a stale adapter setting cannot make every member spawn fail.
   */
  effortSource?: 'explicit' | 'default';
}

export async function applyMemberPreferences(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  sessionId: string,
  options: ApplyMemberPreferenceOptions = {},
): Promise<void> {
  const member = rt.store.getMember(memberName);
  const session = host.service.getSession(sessionId)?.session;
  if (!session) throw new Error(`Managed session ${sessionId} disappeared.`);

  if (member.model) {
    const current = currentModelId(session);
    if (current !== member.model) {
      // Let the session choose: adapters that publish the model as a config option (e.g. dsh)
      // implement only `session/set_config_option`; `session/set_model` is an extension other
      // CLIs may not have. `auto` uses the advertised config option and falls back to the
      // extension only when there is none.
      await host.service.setModel(sessionId, member.model);
      recordRestore(host, rt, {
        swarmId: rt.id,
        memberName,
        sessionId,
        adapterId: member.adapterId,
        kind: 'model',
        previousValue: current,
        appliedValue: member.model,
        createdAt: host.timestamp(),
      });
    }
  }

  if (member.reasoningEffort) {
    const option = session.configOptions?.find(
      (opt) =>
        opt.category === 'thought_level' || /reason|thought|effort/i.test(opt.id),
    );
    if (!option) {
      if ((options.effortSource ?? 'explicit') === 'default') {
        host.emitWarning(
          rt.id,
          `Adapter "${member.adapterId}" exposes no reasoning-effort option; member "${memberName}" keeps ` +
            `the CLI default instead of the configured default "${member.reasoningEffort}".`,
        );
      } else {
        throw new ConflictError(
          `Adapter "${member.adapterId}" does not expose a reasoning-effort option; refusing to start ` +
            `"${memberName}" with reasoning_effort="${member.reasoningEffort}".`,
        );
      }
    }
    if (option && option.currentValue !== member.reasoningEffort) {
      await host.service.setConfigOption(sessionId, option.id, member.reasoningEffort);
      recordRestore(host, rt, {
        swarmId: rt.id,
        memberName,
        sessionId,
        adapterId: member.adapterId,
        kind: 'reasoning_effort',
        configId: option.id,
        previousValue: typeof option.currentValue === 'string' ? option.currentValue : null,
        appliedValue: member.reasoningEffort,
        createdAt: host.timestamp(),
      });
    }
  }
  await applyMemberConfigDefaults(host, rt, memberName, sessionId);
}

/**
 * Per-Agent defaults such as a context window, set in the Agent's profile card. Applied last
 * because they are scoped to the model chosen above; a value the session no longer offers is
 * skipped, exactly like an interactive session.
 */
async function applyMemberConfigDefaults(
  host: SwarmHost,
  rt: SwarmRuntime,
  memberName: string,
  sessionId: string,
): Promise<void> {
  const member = rt.store.getMember(memberName);
  const override = host.service.getSettings().adapters[member.adapterId];
  const contextLimit = override?.defaultContextLimit;
  if (
    contextLimit !== undefined &&
    member.adapterId === 'minimax' &&
    isValidContextLimit(member.adapterId, contextLimit)
  ) {
    const value = String(contextLimit);
    const option = host.service.getSession(sessionId)?.session.configOptions?.find(
      (opt) => isContextWindowConfigId(opt.id) && opt.type === 'select',
    );
    if (
      option &&
      option.type === 'select' &&
      option.currentValue !== value &&
      offersValue(option.options, value)
    ) {
      await host.service.setConfigOption(sessionId, option.id, value);
      recordRestore(host, rt, {
        swarmId: rt.id,
        memberName,
        sessionId,
        adapterId: member.adapterId,
        kind: 'config_option',
        configId: option.id,
        previousValue: typeof option.currentValue === 'string' ? option.currentValue : null,
        appliedValue: value,
        createdAt: host.timestamp(),
      });
    }
  }
  const defaults = override?.defaultConfigOptions ?? {};
  for (const [configId, value] of Object.entries(defaults)) {
    if (
      contextLimit !== undefined &&
      supportsContextLimit(member.adapterId) &&
      isValidContextLimit(member.adapterId, contextLimit) &&
      isContextWindowConfigId(configId)
    ) {
      continue;
    }
    const option = host.service.getSession(sessionId)?.session.configOptions?.find((opt) => opt.id === configId);
    if (!option || option.type !== 'select' || option.currentValue === value || !offersValue(option.options, value)) continue;
    await host.service.setConfigOption(sessionId, configId, value);
    recordRestore(host, rt, {
      swarmId: rt.id,
      memberName,
      sessionId,
      adapterId: member.adapterId,
      kind: 'config_option',
      configId,
      previousValue: typeof option.currentValue === 'string' ? option.currentValue : null,
      appliedValue: value,
      createdAt: host.timestamp(),
    });
  }
}

export function recordRestore(
  host: SwarmHost,
  rt: SwarmRuntime, restore: SwarmPendingRestore): void {
  // Closing the worker already releases a session-local model. Only skip the write
  // for explicitly verified adapters. Unknown adapters keep the existing restore path.
  if (
    restore.kind === 'model' &&
    getAdapterDefinition(restore.adapterId)?.quirks?.persistsModelPreference === false
  ) return;
  rt.restores.push(restore);
  host.emit({
    type: 'swarm_restores',
    swarmId: rt.id,
    pendingRestores: [...rt.restores],
    timestamp: host.timestamp(),
  });
}

export async function restorePreferences(
  host: SwarmHost,
  rt: SwarmRuntime,
): Promise<{ restored: SwarmPendingRestore[]; failures: SwarmRestoreFailure[] }> {
  const restored: SwarmPendingRestore[] = [];
  const failures: SwarmRestoreFailure[] = [];
  const groups = new Map<string, SwarmPendingRestore[]>();
  for (const restore of rt.restores) {
    const key = `${restore.kind}:${restore.adapterId}:${restore.configId ?? ''}`;
    const bucket = groups.get(key) ?? [];
    bucket.push(restore);
    groups.set(key, bucket);
  }

  for (const bucket of groups.values()) {
    const first = bucket[0];
    if (first === undefined) continue;
    const liveSessionId = bucket
      .map((entry) => entry.sessionId)
      .find((sessionId) => {
        const view = host.service.getSession(sessionId);
        return Boolean(view && view.session.status !== 'closed');
      });

    if (!liveSessionId) {
      failures.push(
        ...bucket.map((restore) => ({
          restore,
          error: 'No live session is left to restore the original value.',
        })),
      );
      continue;
    }
    if (first.previousValue === null) {
      failures.push(
        ...bucket.map((restore) => ({
          restore,
          error: 'The original value was unknown, so it cannot be restored.',
        })),
      );
      continue;
    }

    try {
      if (first.kind === 'model') {
        await host.service.setModel(liveSessionId, first.previousValue);
      } else if (first.configId) {
        await host.service.setConfigOption(liveSessionId, first.configId, first.previousValue);
      } else {
        throw new Error(`Missing config option id for the ${first.kind} restore.`);
      }
      restored.push(...bucket);
    } catch (error) {
      failures.push(...bucket.map((restore) => ({ restore, error: errorMessage(error) })));
    }
  }

  if (restored.length > 0 || failures.length > 0) {
    host.emit({
      type: 'swarm_restores',
      swarmId: rt.id,
      pendingRestores: failures.map((failure) => failure.restore),
      timestamp: host.timestamp(),
    });
  }
  return { restored, failures };
}
