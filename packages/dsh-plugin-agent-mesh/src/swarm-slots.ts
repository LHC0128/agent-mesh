import {
  SWARM_COORDINATOR_NAME,
  SWARM_MAX_BODY_CHARS,
  type SwarmPermission,
  type SwarmWorkspaceMode,
} from '@agent-mesh/swarm';

import type { AgentMeshSettings } from './config-store.js';
import { toSwarmPermission } from './permissions.js';
import type { SwarmSlotPreference, TrackedSlotPreference } from './swarm-types.js';

/** User @Agent slot preferences: rendering into prompts and one-shot claiming per spawn. */

/**
 * Effective defaults a member inherits when the user (or the coordinator) leaves a field at
 * "follow the global default": the per-adapter override wins, then the workspace-wide setting.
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

export function resolveMemberDefaults(
  settings: AgentMeshSettings | undefined,
  adapterId: string,
): SwarmMemberDefaults {
  const override = settings?.adapters?.[adapterId];
  return {
    ...(override?.defaultModelId ? { modelId: override.defaultModelId } : {}),
    ...(override?.defaultReasoningEffort
      ? { reasoningEffort: override.defaultReasoningEffort }
      : {}),
    permission: toSwarmPermission(override?.permissionPolicy ?? settings?.defaultPermissionPolicy ?? 'ask_user'),
    workspaceMode: override?.workspaceMode ?? settings?.defaultWorkspaceMode ?? 'inherit',
  };
}

/**
 * Fills the fields that must be concrete before a swarm starts (prompt block, prewarm target and
 * the runtime all have to agree on permission/workspace). Model and reasoning effort stay empty on
 * purpose: an empty value still means "follow the global default" and is resolved at spawn time,
 * which keeps the explicit/default distinction available for error reporting.
 */
export function resolveSlotDefaults(
  settings: AgentMeshSettings | undefined,
  slot: SwarmSlotPreference,
): SwarmSlotPreference {
  const defaults = resolveMemberDefaults(settings, slot.adapterId?.trim() ?? '');
  const permission = slot.permission ?? defaults.permission;
  return {
    ...slot,
    permission,
    workspaceMode:
      permission === 'read_only' ? 'inherit' : slot.workspaceMode ?? defaults.workspaceMode,
  };
}

function formatSlotPreferencesBlock(slots: SwarmSlotPreference[] | undefined): string {
  if (!slots || slots.length === 0) return '';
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
  lines.push(
    'Spawn a separate worker via swarm_spawn for each entry above (including when adapter_id matches your own adapter, e.g. dsh -> dsh), using distinct member names.',
  );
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
  for (let i = preferences.length - 1; i >= 0; i -= 1) {
    if (preferences[i].adapterId === adapterId) return preferences[i];
  }
  return undefined;
}
