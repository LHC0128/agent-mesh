import {
  SWARM_COORDINATOR_NAME,
  SWARM_MAX_BODY_CHARS,
  type SwarmPermission,
  type SwarmWorkspaceMode,
} from '@agent-mesh/swarm';

import type { AgentMeshSettings } from './config-store.js';
import { toSwarmPermission } from './permissions.js';
import type { SwarmSlotPreference, TrackedSlotPreference } from './swarm-types.js';
import { trimToUndefined } from '@agent-mesh/wire';

/** User @Agent slot preferences: rendering into prompts and one-shot claiming per spawn. */

/**
 * Where a writing worker runs unless somebody chose otherwise: its own worktree, so parallel
 * workers never edit the same files. `defaultWorkspaceMode` is about the user's own conversations.
 */
export function memberWorkspaceMode(adapterOverride: SwarmWorkspaceMode | undefined): SwarmWorkspaceMode {
  return adapterOverride ?? 'worktree';
}

/**
 * Effective defaults a member inherits when the user (or the coordinator) leaves a field at
 * "follow the global default": the per-adapter override wins, then the global default. Without
 * `worktreesAvailable` (no Git, no commit yet) a default never picks a worktree that cannot exist.
 *
 * Members used to fall back to the raw CLI session default instead, so a member that was
 * configured as "跟随全局" silently ran with a different model/effort/workspace than the
 * conversation the user had just configured. Everything that spawns a member resolves here.
 */
export interface SwarmMemberDefaults {
  modelId?: string;
  reasoningEffort?: string;
  permission: SwarmPermission;
  workspaceMode: SwarmWorkspaceMode;
}

export function defaultMemberPermission(settings: AgentMeshSettings | undefined, adapterId: string): SwarmPermission {
  return toSwarmPermission(
    settings?.adapters?.[adapterId]?.permissionPolicy ?? settings?.defaultPermissionPolicy ?? 'ask_user',
  );
}

export function resolveMemberDefaults(
  settings: AgentMeshSettings | undefined,
  adapterId: string,
  worktreesAvailable: boolean,
): SwarmMemberDefaults {
  const override = settings?.adapters?.[adapterId];
  return {
    ...(override?.defaultModelId ? { modelId: override.defaultModelId } : {}),
    ...(override?.defaultReasoningEffort
      ? { reasoningEffort: override.defaultReasoningEffort }
      : {}),
    permission: defaultMemberPermission(settings, adapterId),
    workspaceMode: worktreesAvailable ? memberWorkspaceMode(override?.workspaceMode) : 'inherit',
  };
}

/**
 * Fills the fields that must be concrete before a swarm starts (prompt block, prewarm target and
 * the runtime all have to agree on permission/workspace). Model and reasoning effort stay empty on
 * purpose: empty or whitespace-only values are normalized away and mean "follow the global
 * default", resolved at spawn time; that keeps the explicit/default distinction available for
 * error reporting.
 */
export function resolveSlotDefaults(
  settings: AgentMeshSettings | undefined,
  slot: SwarmSlotPreference,
  worktreesAvailable: boolean,
): SwarmSlotPreference {
  const defaults = resolveMemberDefaults(settings, slot.adapterId?.trim() ?? '', worktreesAvailable);
  const permission = slot.permission ?? defaults.permission;
  const { model: rawModel, reasoningEffort: rawEffort, ...rest } = slot;
  const model = trimToUndefined(rawModel);
  const reasoningEffort = trimToUndefined(rawEffort);
  return {
    ...rest,
    ...(model ? { model } : {}),
    ...(reasoningEffort ? { reasoningEffort } : {}),
    permission,
    workspaceMode:
      permission === 'read_only' ? 'inherit' : slot.workspaceMode ?? defaults.workspaceMode,
  };
}

/**
 * Prompt rule for a vendor + parameter capsule: one @Agent pill is a template for any number of
 * homogeneous workers, not a one-worker cap. The first worker adopts a prewarmed slot; later
 * same-adapter workers cold-start in parallel and inherit the capsule's parameters.
 */
const FAN_OUT_RULE =
  'Dispatch rule (vendor + parameter preference, NOT a headcount cap): because the user explicitly assigned this @Agent capsule, delegate the task via swarm_spawn to at least one worker with this adapter_id instead of performing the work directly as coordinator—even for simple or single-step tasks; spawn as many homogeneous workers as the task needs by calling swarm_spawn repeatedly with the same adapter_id, distinct lowercase member names (e.g. worker-1, worker-2) in the same turn (same-turn spawns batch by default, so you are woken once after all finish); issue those calls together when your host supports parallel tool calls. This also applies when adapter_id matches your own adapter (e.g. dsh -> dsh). The first worker adopts the prewarmed slot when one exists; every later worker of this adapter cold-starts independently and inherits the capsule\'s model, reasoning_effort, permission and workspace_mode. Keep passing the capsule\'s permission on every swarm_spawn call (it is required); omit model or reasoning_effort only when this capsule should supply them.';

/**
 * Prompt rule for several distinct configured slots: each entry maps to exactly one worker, so a
 * same-vendor list with different names/models/permissions must never be collapsed into one
 * template or cross-assigned between workers.
 */
const ONE_TO_ONE_RULE =
  'Dispatch rule (distinct configured slots, one worker per entry): each entry above maps to exactly one worker; delegate to every listed entry via swarm_spawn instead of answering directly without spawning. Spawn one worker per entry with its adapter_id and suggested_name (or a distinct lowercase name when the entry has none), passing that entry\'s model, reasoning_effort, permission and workspace_mode; never merge two entries into one worker or reuse another entry\'s parameters. Spawn them in the same turn so they batch by default and you are woken once after all finish; do not spawn extra homogeneous workers beyond the listed entries unless the task explicitly needs them.';

/** One slot signature, used only to tell duplicate vendor preferences from distinct slots. */
function slotPreferenceSignature(slot: SwarmSlotPreference): string {
  return JSON.stringify([
    slot.adapterId.trim(),
    slot.model ?? '',
    slot.reasoningEffort ?? '',
    slot.permission ?? '',
    slot.workspaceMode ?? '',
  ]);
}

/**
 * A single @Agent capsule (or several identical unnamed entries of the same adapter) is a vendor
 * + parameter preference that may fan out. Several entries are distinct slots as soon as a
 * suggested name or any agent parameter differs: then each entry maps to exactly one worker.
 */
function isFanOutSlotPreference(slots: SwarmSlotPreference[]): boolean {
  if (slots.length === 1) return true;
  if (slots.some((slot) => Boolean(slot.name?.trim()))) return false;
  return new Set(slots.map(slotPreferenceSignature)).size === 1;
}

function formatSlotPreferencesBlock(slots: SwarmSlotPreference[] | undefined): string {
  if (!slots || slots.length === 0) return '';
  const fanOut = isFanOutSlotPreference(slots);
  const lines = [
    '<user_assigned_agents>',
    'The user requested the following collaborator preferences when dispatching tasks via swarm_spawn:',
  ];
  for (const slot of slots) {
    const parts = [`adapter_id="${slot.adapterId}"`];
    if (slot.name) parts.push(`suggested_name="${slot.name}"`);
    if (slot.model) parts.push(`model="${slot.model}"`);
    if (slot.reasoningEffort) parts.push(`reasoning_effort="${slot.reasoningEffort}"`);
    if (slot.permission) parts.push(`permission="${slot.permission}"`);
    if (slot.workspaceMode) parts.push(`workspace_mode="${slot.workspaceMode}"`);
    lines.push(`- ${parts.join(' ')}`);
  }
  lines.push(fanOut ? FAN_OUT_RULE : ONE_TO_ONE_RULE);
  lines.push('</user_assigned_agents>');
  return lines.join('\n');
}

export function appendSlotBlock(body: string, slots: SwarmSlotPreference[] | undefined): string {
  const block = formatSlotPreferencesBlock(slots);
  if (!block) return body;
  const combined = `${body.trim()}\n\n${block}`;
  return combined.length <= SWARM_MAX_BODY_CHARS ? combined : body;
}

export function normalizeMemberName(raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .replace(/-+$/g, '')
    .slice(0, 24);
  if (!clean || clean === 'all' || clean === SWARM_COORDINATOR_NAME) return 'worker';
  return clean;
}

export function toTrackedSlotPreference(slot: SwarmSlotPreference): TrackedSlotPreference {
  const adapterId = slot.adapterId.trim();
  const rawName = slot.name?.trim();
  return {
    ...slot,
    adapterId,
    ...(rawName ? { name: rawName, normalizedName: normalizeMemberName(rawName) } : {}),
    claimed: false,
  };
}

export function matchSlotPreference(
  preferences: TrackedSlotPreference[],
  adapterId: string,
  memberName: string,
): TrackedSlotPreference | undefined {
  const normalizedTarget = normalizeMemberName(memberName);
  const byNameUnclaimed = preferences.find(
    (entry) => !entry.claimed && entry.adapterId === adapterId && entry.normalizedName === normalizedTarget,
  );
  if (byNameUnclaimed) return byNameUnclaimed;
  const byAdapterUnclaimed = preferences.find(
    (entry) => !entry.claimed && entry.adapterId === adapterId && !entry.normalizedName,
  );
  if (byAdapterUnclaimed) return byAdapterUnclaimed;
  const anyAdapterUnclaimed = preferences.find(
    (entry) => !entry.claimed && entry.adapterId === adapterId,
  );
  if (anyAdapterUnclaimed) return anyAdapterUnclaimed;
  return [...preferences].reverse().find((entry) => entry.adapterId === adapterId);
}
