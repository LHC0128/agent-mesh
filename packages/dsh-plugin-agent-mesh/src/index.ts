import {
  registerDshMeshTools,
  registerDshSubagentProviders,
  registerDshSystemPrompt,
  type CordisLikeContext,
} from './dsh-bridge.js';
import { AgentMeshService, type AgentMeshPluginConfig } from './service.js';
import { registerDshWebPanel } from './web-panel.js';

export const name = 'agent-mesh';
export const inject: string[] = [];
export const provide: string[] = ['agentMesh'];

export * from './config-store.js';
export * from './service.js';
export * from './dsh-bridge.js';
export * from './web-panel.js';

function attachDisposers(
  targetCtx: CordisLikeContext,
  disposers: Array<() => void>,
): void {
  if (disposers.length === 0) return;
  targetCtx.on('dispose', () => {
    for (const dispose of disposers.splice(0)) {
      try {
        dispose();
      } catch {
        // Ignore disposer errors during teardown.
      }
    }
  });
}

export function apply(ctx: CordisLikeContext, config: AgentMeshPluginConfig = {}): AgentMeshService {
  const service = new AgentMeshService(config);
  if (typeof ctx.provide === 'function') {
    ctx.provide('agentMesh', service);
  } else {
    ctx.agentMesh = service;
  }

  const disposers: Array<() => void> = [];

  if (typeof ctx.inject === 'function') {
    disposers.push(
      ctx.inject(['subagents'], (subCtx) => {
        attachDisposers(
          subCtx,
          registerDshSubagentProviders(subCtx, service, {
            permissionPolicy: config.defaultPermissionPolicy,
          }),
        );
      }),
      ctx.inject(['tools'], (toolCtx) => {
        attachDisposers(toolCtx, registerDshMeshTools(toolCtx, service));
      }),
      ctx.inject(['systemPrompt'], (spCtx) => {
        attachDisposers(spCtx, registerDshSystemPrompt(spCtx, service));
      }),
      ctx.inject(['webServer'], (webCtx) => {
        attachDisposers(webCtx, registerDshWebPanel(webCtx, service, config));
      }),
    );
  } else {
    disposers.push(
      ...registerDshSubagentProviders(ctx, service, {
        permissionPolicy: config.defaultPermissionPolicy,
      }),
      ...registerDshMeshTools(ctx, service),
      ...registerDshSystemPrompt(ctx, service),
      ...registerDshWebPanel(ctx, service, config),
    );
  }

  ctx.on('dispose', async () => {
    for (const dispose of disposers.splice(0)) {
      try {
        dispose();
      } catch {
        // Ignore disposer errors during teardown.
      }
    }
    await service.dispose();
  });

  return service;
}
