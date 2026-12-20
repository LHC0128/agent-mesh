import { isDshAgentsContext, NativeHandoffStage, registerNativeHandoffInjection } from './native-handoff.js';
import {
  registerDshMeshTools,
  registerDshSubagentProviders,
  registerDshSystemPrompt,
  type CordisLikeContext,
  type DshSessionQueryLike,
  type DshSessionStoreLike,
} from './dsh-bridge.js';
import { registerDshSwarmCommand } from './dsh-commands.js';
import { AgentMeshService, type AgentMeshPluginConfig } from './service.js';
import { SwarmService } from './swarm-service.js';
import { registerDshWebPanel } from './web-panel.js';
import { OwnerLock, OwnerLockHeldError, ownerLockPath } from './owner-lock.js';
import { registerOwnerElsewhereNotice } from './owner-notice.js';
import { applyClientMode } from './client-mode.js';

export const name = 'agent-mesh';
export const inject: string[] = [];
export const provide: string[] = ['agentMesh'];

export * from './config-store.js';
export * from './service.js';
export * from './dsh-bridge.js';
export * from './dsh-commands.js';
export * from './handoff.js';
export * from './web-panel.js';
export * from './swarm-mcp-gateway.js';
export * from './swarm-service.js';
export * from './worktree-gate.js';
export { verifyCommandsFor, worktreeSetupFor } from './project-settings.js';
export * from './owner-lock.js';

function isDshSessionStore(value: unknown): value is DshSessionStoreLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { get?: unknown }).get === 'function'
  );
}

function isDshSessionQuery(value: unknown): value is DshSessionQueryLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { readSurface?: unknown }).readSurface === 'function'
  );
}

function attachDisposers(
  targetCtx: CordisLikeContext,
  disposers: Array<() => void>,
  onError: (scope: string, error: unknown) => void,
): void {
  if (disposers.length === 0) return;
  targetCtx.on('dispose', () => {
    for (const dispose of disposers.splice(0)) {
      try {
        dispose();
      } catch (error) {
        onError('dispose-extension', error);
      }
    }
  });
}

/**
 * DSH entry. The plugin owns the Agent Mesh state only while it holds the owner lock. When the
 * standalone host (`agent-mesh-host`) owns it, the plugin runs as that host's client (proxied panel,
 * integrations over RPC); another DSH owner only gets a notice page. Either way no second process
 * writes the state, and apply returns undefined (there is no local service).
 */
export function apply(ctx: CordisLikeContext, config: AgentMeshPluginConfig = {}): AgentMeshService | undefined {
  const lockFile = ownerLockPath(config.configFile);
  let lock: OwnerLock | null = null;
  if (lockFile) {
    try {
      lock = OwnerLock.acquire(lockFile, {
        kind: 'dsh-embedded',
        onError: (error) => ctx.logger?.warn?.('[agent-mesh] owner lock heartbeat failed:', error),
      });
    } catch (error) {
      if (!(error instanceof OwnerLockHeldError)) throw error;
      if (error.holder.kind === 'daemon' && error.holder.apiUrl && error.holder.apiToken) {
        applyClientMode(ctx, config, lockFile);
        return undefined;
      }
      ctx.logger?.warn?.('[agent-mesh]', error.message);
      const notices = registerOwnerElsewhereNotice(ctx, error.holder);
      ctx.on('dispose', () => {
        for (const dispose of notices.splice(0)) dispose();
      });
      return undefined;
    }
  }
  try {
    return applyOwner(ctx, config, lock);
  } catch (error) {
    lock?.release();
    throw error;
  }
}

function applyOwner(ctx: CordisLikeContext, config: AgentMeshPluginConfig, lock: OwnerLock | null): AgentMeshService {
  const service = new AgentMeshService(config, Boolean(ctx.get?.('userQuestions')));
  const swarmService = new SwarmService(service, {
    ...(config.swarmDir ? { swarmDir: config.swarmDir } : {}),
  });
  const removeSwarmProvider = service.addSessionMcpProvider(swarmService);
  // External CLIs (agent-mesh-mcp bridge) find the gateway through a file beside the config.
  void swarmService
    .enableExternalCallers()
    .catch((error) => service.reportCleanupFailure('enable-external-callers', error));
  if (typeof ctx.provide === 'function') {
    ctx.provide('agentMesh', service);
    ctx.provide('agentMeshSwarm', swarmService);
  } else {
    ctx.agentMesh = service;
    ctx.agentMeshSwarm = swarmService;
  }

  const disposers: Array<() => void> = [removeSwarmProvider];
  const nativeHandoffs = new NativeHandoffStage();
  let injectedSessions: DshSessionStoreLike | undefined;
  let injectedSessionQuery: DshSessionQueryLike | undefined;
  const readContextService = <T>(
    source: CordisLikeContext,
    key: 'sessions' | 'sessionQuery',
    guard: (value: unknown) => value is T,
  ): T | undefined => {
    const raw =
      typeof source.get === 'function'
        ? source.get(key)
        : key === 'sessions'
          ? source.sessions
          : source.sessionQuery;
    return guard(raw) ? raw : undefined;
  };
  const getDshSessions = (): DshSessionStoreLike | undefined =>
    injectedSessions ?? readContextService(ctx, 'sessions', isDshSessionStore);
  const getDshSessionQuery = (): DshSessionQueryLike | undefined =>
    injectedSessionQuery ?? readContextService(ctx, 'sessionQuery', isDshSessionQuery);

  if (typeof ctx.inject === 'function') {
    disposers.push(
      ctx.inject(['sessions'], (sessionCtx) => {
        const store =
          readContextService(sessionCtx, 'sessions', isDshSessionStore) ??
          (isDshSessionStore(sessionCtx.sessions) ? sessionCtx.sessions : undefined);
        injectedSessions = store;
        attachDisposers(
          sessionCtx,
          [
            () => {
              if (injectedSessions === store) injectedSessions = undefined;
            },
          ],
          (scope, error) => service.reportCleanupFailure(scope, error),
        );
      }),
      ctx.inject(['sessionQuery'], (queryCtx) => {
        const query =
          readContextService(queryCtx, 'sessionQuery', isDshSessionQuery) ??
          (isDshSessionQuery(queryCtx.sessionQuery) ? queryCtx.sessionQuery : undefined);
        injectedSessionQuery = query;
        attachDisposers(
          queryCtx,
          [
            () => {
              if (injectedSessionQuery === query) injectedSessionQuery = undefined;
            },
          ],
          (scope, error) => service.reportCleanupFailure(scope, error),
        );
      }),
      ctx.inject(['subagents'], (subCtx) => {
        attachDisposers(
          subCtx,
          registerDshSubagentProviders(subCtx, service, {
            permissionPolicy: config.defaultPermissionPolicy,
          }),
          (scope, error) => service.reportCleanupFailure(scope, error),
        );
      }),
      ctx.inject(['tools'], (toolCtx) => {
        attachDisposers(toolCtx, registerDshMeshTools(toolCtx, service), (scope, error) =>
          service.reportCleanupFailure(scope, error),
        );
      }),
      ctx.inject(['systemPrompt'], (spCtx) => {
        attachDisposers(spCtx, registerDshSystemPrompt(spCtx, service), (scope, error) =>
          service.reportCleanupFailure(scope, error),
        );
      }),
      ctx.inject(['commands'], (cmdCtx) => {
        attachDisposers(
          cmdCtx,
          registerDshSwarmCommand(cmdCtx, service, swarmService),
          (scope, error) => service.reportCleanupFailure(scope, error),
        );
      }),
      ctx.inject(['agents'], (agentsCtx) => {
        if (!isDshAgentsContext(agentsCtx)) return;
        attachDisposers(agentsCtx, registerNativeHandoffInjection(agentsCtx, nativeHandoffs), (scope, error) =>
          service.reportCleanupFailure(scope, error),
        );
      }),
      ctx.inject(['webServer'], (webCtx) => {
        attachDisposers(
          webCtx,
          registerDshWebPanel(webCtx, service, config, swarmService, {
            getDshSessionQuery,
            getDshSessions,
            nativeHandoffs,
          }),
          (scope, error) => service.reportCleanupFailure(scope, error),
        );
      }),
    );
  } else {
    disposers.push(
      ...registerDshSubagentProviders(ctx, service, {
        permissionPolicy: config.defaultPermissionPolicy,
      }),
      ...registerDshMeshTools(ctx, service),
      ...registerDshSystemPrompt(ctx, service),
      ...registerDshSwarmCommand(ctx, service, swarmService),
      ...registerDshWebPanel(ctx, service, config, swarmService, {
        getDshSessionQuery,
        getDshSessions,
      }),
    );
  }

  ctx.on('dispose', async () => {
    for (const dispose of disposers.splice(0)) {
      try {
        dispose();
      } catch (error) {
        service.reportCleanupFailure('dispose-extension', error);
      }
    }
    await swarmService
      .dispose()
      .catch((error) => service.reportCleanupFailure('dispose-swarm-service', error));
    await service.dispose();
    lock?.release();
  });

  return service;
}
