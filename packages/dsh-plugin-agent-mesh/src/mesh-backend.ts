import type { AgentMeshService } from './service.js';
import type { SwarmService } from './swarm-service.js';

type Awaitable<T> = T | Promise<T>;
type Method<K extends keyof AgentMeshService> = AgentMeshService[K] extends (...args: infer A) => infer R
  ? (...args: A) => Awaitable<Awaited<R>>
  : never;
type SwarmMethod<K extends keyof SwarmService> = SwarmService[K] extends (...args: infer A) => infer R
  ? (...args: A) => Awaitable<Awaited<R>>
  : never;

/**
 * What the DSH integrations (subagent providers, agent_* tools, system prompt, /swarm) need from
 * Agent Mesh. The in-process `AgentMeshService` satisfies it; in client mode a remote proxy of the
 * standalone host does. The synchronous members are snapshots a remote backend keeps cached.
 */
export interface MeshServiceBackend {
  getSettings: AgentMeshService['getSettings'];
  listDiscoveredAdapters: AgentMeshService['listDiscoveredAdapters'];
  listAdapterDetails: AgentMeshService['listAdapterDetails'];
  reportCleanupFailure: AgentMeshService['reportCleanupFailure'];
  listSessions: Method<'listSessions'>;
  getBinding: Method<'getBinding'>;
  getSession: Method<'getSession'>;
  spawnSession: Method<'spawnSession'>;
  send: Method<'send'>;
  quickAsk: Method<'quickAsk'>;
  cancel: Method<'cancel'>;
  diff: Method<'diff'>;
  merge: Method<'merge'>;
  closeSession: Method<'closeSession'>;
}

export interface MeshSwarmBackend {
  list: SwarmMethod<'list'>;
  listDetails: SwarmMethod<'listDetails'>;
  start: SwarmMethod<'start'>;
  shutdown: SwarmMethod<'shutdown'>;
}
