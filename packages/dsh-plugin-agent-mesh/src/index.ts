import {
  registerDshMeshTools,
  registerDshSubagentProviders,
  type CordisLikeContext,
} from './dsh-bridge.js';
import { AgentMeshService, type AgentMeshPluginConfig } from './service.js';

export const name = 'agent-mesh';
export const inject: string[] = [];

export * from './service.js';
export * from './dsh-bridge.js';

export function apply(ctx: CordisLikeContext, config: AgentMeshPluginConfig = {}): AgentMeshService {
  const service = new AgentMeshService(config);
  ctx.agentMesh = service;

  const disposers: Array<() => void> = [
    ...registerDshSubagentProviders(ctx, service, {
      permissionPolicy: config.defaultPermissionPolicy,
    }),
    ...registerDshMeshTools(ctx, service),
  ];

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
