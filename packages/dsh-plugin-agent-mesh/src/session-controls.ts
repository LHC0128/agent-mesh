import type {
  AcpAgentId,
  AcpPromptTurnOptions,
  AcpSessionManager,
  AcpSteerOptions,
  AcpSteerResult,
  AgentCapabilities,
  ManagedAcpSession,
} from '@agent-mesh/acp-core';
import type { AdapterFeatureFlags } from './config-store.js';
import { isAcpPermissionPolicy } from './permissions.js';
import type { MeshSessionView, MeshSpawnOptions } from './service-contracts.js';
import { ConflictError, NotFoundError } from './mesh-errors.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Extracts protocol-advertised capability flags from `initialize` results without probing
 * or guessing. Absent declarations stay undefined rather than false.
 */
export function extractAdapterFeatures(
  initMeta?: Record<string, unknown> | null,
  agentCapabilities?: AgentCapabilities,
): AdapterFeatureFlags | undefined {
  const out: AdapterFeatureFlags = {};
  if (isRecord(initMeta) && isRecord(initMeta.steering) && initMeta.steering.supported === true) {
    out.steering = true;
  }
  if (agentCapabilities?.sessionCapabilities?.fork) {
    out.fork = true;
  }
  const acMeta = agentCapabilities?._meta;
  if (isRecord(acMeta) && isRecord(acMeta.qoder) && acMeta.qoder.promptQueueing === true) {
    out.promptQueueing = true;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Extracts an optional subscription tier name advertised in ACP session metadata (zero PII). */
export function extractAccountTier(sessionMeta?: Record<string, unknown> | null): string | undefined {
  if (!isRecord(sessionMeta)) return undefined;
  const agy = isRecord(sessionMeta.antigravity) ? sessionMeta.antigravity : undefined;
  const tier = agy && isRecord(agy.tier) ? agy.tier : undefined;
  if (typeof tier?.name !== 'string') return undefined;
  const trimmed = tier.name.trim();
  return trimmed ? trimmed : undefined;
}

export interface SessionControlDeps {
  sessionManager: AcpSessionManager;
  getSession(sessionId: string, options?: { includeEvents?: boolean }): MeshSessionView | undefined;
  spawnSession(options: MeshSpawnOptions): Promise<MeshSessionView>;
  resolveLaunchSpec(adapterId: AcpAgentId): unknown;
}

export async function steerManagedSession(
  deps: SessionControlDeps,
  sessionId: string,
  prompt: string,
  options?: AcpSteerOptions & Pick<AcpPromptTurnOptions, 'content'>,
): Promise<AcpSteerResult> {
  return deps.sessionManager.steer(sessionId, prompt, options);
}

export async function rewindManagedSession(
  deps: SessionControlDeps,
  sessionId: string,
  cursorId: string,
): Promise<ManagedAcpSession> {
  return deps.sessionManager.rewindToCursor(sessionId, cursorId);
}

export async function forkManagedSession(
  deps: SessionControlDeps,
  sessionId: string,
  options?: { cursorId?: string },
): Promise<MeshSessionView> {
  const view = deps.getSession(sessionId, { includeEvents: false });
  if (!view) {
    throw new NotFoundError(`Managed session not found: ${sessionId}`);
  }
  if (view.session.agentCapabilities?.loadSession !== true) {
    throw new ConflictError(
      `Adapter '${view.session.adapterId}' cannot open a forked session independently (loadSession !== true).`,
    );
  }
  const forked = await deps.sessionManager.forkSessionId(sessionId, {
    ...(options?.cursorId ? { cursorId: options.cursorId } : {}),
  });
  const rawPolicy = view.session.metadata?.permissionPolicy;
  const permissionPolicy = isAcpPermissionPolicy(rawPolicy) ? rawPolicy : undefined;
  return deps.spawnSession({
    adapterId: view.session.adapterId,
    cwd: view.session.cwd,
    workspaceMode: 'inherit',
    ...(permissionPolicy ? { permissionPolicy } : {}),
    resumeSessionId: forked.sessionId,
    applySessionPreferences: false,
  });
}
