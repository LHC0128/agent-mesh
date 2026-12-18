import {
  registerDshMeshTools,
  registerDshSubagentProviders,
  registerDshSystemPrompt,
  type CordisLikeContext,
} from './dsh-bridge.js';
import { registerDshSwarmCommand } from './dsh-commands.js';
import { RemoteMesh } from './mesh-client.js';
import { registerMeshProxy } from './mesh-proxy.js';
import type { AgentMeshPluginConfig } from './service.js';

type Registrar = (target: CordisLikeContext, remote: RemoteMesh) => Array<() => void>;

/**
 * DSH plugin while `agent-mesh-host` owns the state: the panel is proxied to the host, and the
 * subagent providers, agent_* tools, system prompt and /swarm command run against the host over
 * RPC. Not available in this mode: native DSH questions from agents, native handoff into a DSH
 * session, and the `agentMesh` service object for other DSH plugins.
 */
export function applyClientMode(ctx: CordisLikeContext, config: AgentMeshPluginConfig, lockFile: string): void {
  const warn = (message: string, error?: unknown): void => {
    ctx.logger?.warn?.(`[agent-mesh] client mode: ${message}`, ...(error === undefined ? [] : [error]));
  };
  const remote = new RemoteMesh(lockFile, warn);
  const ready = remote.connect();
  ctx.logger?.info?.('[agent-mesh] state is owned by agent-mesh-host; running as its client.');

  /** Registers once the host snapshot is loaded; a target disposed earlier never registers. */
  const integrate = (target: CordisLikeContext, register: Registrar): (() => void) => {
    let local: Array<() => void> = [];
    let gone = false;
    ready.then(
      () => {
        if (!gone) local = register(target, remote);
      },
      (error: unknown) => warn('the host did not answer; DSH integrations stay unregistered until the plugin reloads', error),
    );
    return () => {
      gone = true;
      for (const dispose of local.splice(0)) dispose();
    };
  };

  const integrations: Array<[string, Registrar]> = [
    ['subagents', (target, mesh) => registerDshSubagentProviders(target, mesh.service, { permissionPolicy: config.defaultPermissionPolicy })],
    ['tools', (target, mesh) => registerDshMeshTools(target, mesh.service)],
    ['systemPrompt', (target, mesh) => registerDshSystemPrompt(target, mesh.service)],
    ['commands', (target, mesh) => registerDshSwarmCommand(target, mesh.service, mesh.swarm)],
  ];

  const disposers: Array<() => void> = [];
  if (typeof ctx.inject === 'function') {
    for (const [dep, register] of integrations) {
      disposers.push(
        ctx.inject([dep], (depCtx) => {
          const dispose = integrate(depCtx, register);
          depCtx.on('dispose', dispose);
        }),
      );
    }
    disposers.push(
      ctx.inject(['webServer'], (webCtx) => {
        const routes = registerMeshProxy(webCtx, config, lockFile);
        webCtx.on('dispose', () => {
          for (const dispose of routes.splice(0)) dispose();
        });
      }),
    );
  } else {
    for (const [, register] of integrations) disposers.push(integrate(ctx, register));
    disposers.push(...registerMeshProxy(ctx, config, lockFile));
  }

  ctx.on('dispose', () => {
    for (const dispose of disposers.splice(0)) dispose();
    remote.dispose();
  });
}
