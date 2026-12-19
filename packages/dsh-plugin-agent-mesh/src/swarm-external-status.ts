import { SWARM_COORDINATOR_NAME, normalizeMaxActiveWorkers } from '@agent-mesh/swarm';

import { adapterChoices, type AdapterChoices } from './adapter-choices.js';
import { silenceView, silentMembers } from './swarm-external-silence.js';
import { approvalsOf } from './swarm-external-watch.js';
import type { SwarmHost } from './swarm-host.js';
import type { SwarmRuntime } from './swarm-types.js';

/**
 * `swarm_status` for an external coordinator: a short table. It pays for this text each time, so
 * model catalogs are only listed for the one adapter it asks about.
 */

const GOAL_PREVIEW_CHARS = 200;

interface AdapterRow {
  id: string;
  defaultModel: string | null;
  /** `unprobed`: installed, but its models stay unknown until it ran once. */
  availability: 'ready' | 'unprobed';
}

/** Adapters a spawn may use now; the rest of the catalog is only named. */
export function adapterTable(host: SwarmHost, allowed?: readonly string[]): { adapters: AdapterRow[]; unavailable?: string[] } {
  const settings = host.service.getSettings();
  const adapters: AdapterRow[] = [];
  const unavailable: string[] = [];
  for (const adapter of host.service.listAdapterDetails({ cloneCapabilities: false })) {
    if (!adapter.found || !adapter.enabled || (allowed && !allowed.includes(adapter.id))) {
      unavailable.push(adapter.id);
      continue;
    }
    const { id, defaultModel, unprobed } = adapterChoices(adapter, settings.defaultWorkspaceMode);
    adapters.push({ id, defaultModel, availability: unprobed ? 'unprobed' : 'ready' });
  }
  return { adapters, ...(unavailable.length > 0 ? { unavailable } : {}) };
}

/** Everything a spawn may pass for one adapter, or why it cannot be used. */
export function adapterInDetail(host: SwarmHost, adapterId: string, allowed?: readonly string[]): AdapterChoices {
  const details = host.service.listAdapterDetails({ cloneCapabilities: false });
  const adapter = details.find(({ id }) => id === adapterId);
  if (!adapter) throw new Error(`Unknown adapter "${adapterId}". Known: ${details.map(({ id }) => id).join(', ')}.`);
  if (!adapter.found) throw new Error(`Adapter "${adapterId}" is not installed on this machine.`);
  if (!adapter.enabled) throw new Error(`Adapter "${adapterId}" is switched off in the Agent Mesh settings.`);
  if (allowed && !allowed.includes(adapterId)) throw new Error(`Adapter "${adapterId}" is not allowed in this swarm (allowed: ${allowed.join(', ')}).`);
  return adapterChoices(adapter, host.service.getSettings().defaultWorkspaceMode);
}

/** The caller's live swarm without what it wrote itself or does not need to decide the next step. */
export function externalSwarmStatus(host: SwarmHost, rt: SwarmRuntime): Record<string, unknown> {
  const swarm = rt.store.readSwarmRecord();
  const { focus, result, revision, locked } = swarm.objective;
  const goal = swarm.goal ?? '';
  const batches = rt.store.readJoinGroups()
    .filter((group) => group.owner === SWARM_COORDINATOR_NAME)
    .map((group) => ({ waitingOn: group.pendingMembers, done: group.completedMembers }));
  return {
    swarmId: swarm.id,
    title: swarm.title,
    status: swarm.status,
    ...(swarm.attentionReason ? { attentionReason: swarm.attentionReason } : {}),
    ...(goal ? { goal: goal.length > GOAL_PREVIEW_CHARS ? `${goal.slice(0, GOAL_PREVIEW_CHARS)}…` : goal } : {}),
    ...(focus ? { focus } : {}),
    ...(result ? { result } : {}),
    goalRevision: revision,
    ...(locked ? { goalLocked: true } : {}),
    ...(swarm.charter ? { charter: swarm.charter } : {}),
    ...((swarm.autonomyMode ?? 'autonomous') !== 'autonomous' ? { autonomyMode: swarm.autonomyMode } : {}),
    boardHeadSeq: swarm.boardHeadSeq,
    wakesLeft: rt.store.readBudget().remaining,
    permissionCeiling: swarm.permissionCeiling,
    activeWorkers: `${rt.store.readActiveWorkerCount()}/${normalizeMaxActiveWorkers(swarm.maxActiveWorkers)}`,
    members: rt.store.readRoster()
      .filter(({ name }) => name !== SWARM_COORDINATOR_NAME)
      .map((member) => ({
        name: member.name,
        adapterId: member.adapterId,
        ...(member.model ? { model: member.model } : {}),
        permission: member.permission,
        state: member.state,
        ...(member.worktreePath ? { worktreePath: member.worktreePath, branch: member.branch } : {}),
        ...(member.lastError ? { lastError: member.lastError } : {}),
      })),
    ...silenceView(silentMembers(host, rt, new Set(approvalsOf(host, rt).map(({ member }) => member)), host.now().getTime())),
    ...(batches.length > 0 ? { batches } : {}),
    ...adapterTable(host, swarm.allowedAdapters),
  };
}
