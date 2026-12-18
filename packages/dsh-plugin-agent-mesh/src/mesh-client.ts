import type { MeshServiceBackend, MeshSwarmBackend } from './mesh-backend.js';
import { MESH_RPC_PATH, type MeshRpcSnapshot } from './mesh-rpc.js';
import { isOwnerLive, readOwnerLock } from './owner-lock.js';
import type { AgentMeshService } from './service.js';
import type { SwarmService } from './swarm-service.js';
import { errorMessage, isRecord, parseJson } from '@agent-mesh/wire';

/** How often the cached snapshot (settings, adapters) is refreshed from the host. */
const SNAPSHOT_REFRESH_MS = 30_000;

export interface MeshHostEndpoint {
  apiUrl: string;
  apiToken: string;
  pid: number;
}

/**
 * The standalone host's endpoint, re-read from the owner lock on every use: a restarted host
 * publishes a new port and token there, and a dead host must fail fast instead of hanging.
 */
export function readHostEndpoint(lockFile: string): MeshHostEndpoint {
  const record = readOwnerLock(lockFile);
  if (!record || record.kind !== 'daemon' || !record.apiUrl || !record.apiToken || !isOwnerLive(record)) {
    throw new Error('The Agent Mesh host (agent-mesh-host) is not running. Start it, or reload the plugin to run Agent Mesh inside DSH.');
  }
  return { apiUrl: record.apiUrl, apiToken: record.apiToken, pid: record.pid };
}

type Args<F> = F extends (...args: infer A) => unknown ? A : never;
type Result<F> = F extends (...args: never[]) => infer R ? Awaited<R> : never;

/**
 * DSH-side stand-in for the in-process service while `agent-mesh-host` owns the state. Calls go to
 * the host's RPC entry; the synchronous members answer from a snapshot refreshed in the background.
 * Native DSH questions (askUser) cannot cross the process boundary and are not forwarded.
 */
export class RemoteMesh {
  private snapshot: MeshRpcSnapshot | null = null;
  private timer: NodeJS.Timeout | null = null;
  readonly service: MeshServiceBackend;
  readonly swarm: MeshSwarmBackend;

  constructor(
    private readonly lockFile: string,
    private readonly warn: (message: string, error?: unknown) => void,
  ) {
    const call = <K extends keyof AgentMeshService>(name: K) =>
      (...args: Args<AgentMeshService[K]>): Promise<Result<AgentMeshService[K]>> =>
        this.call(`service.${String(name)}`, args);
    const swarmCall = <K extends keyof SwarmService>(name: K) =>
      (...args: Args<SwarmService[K]>): Promise<Result<SwarmService[K]>> => this.call(`swarm.${String(name)}`, args);
    this.service = {
      getSettings: () => this.requireSnapshot().settings,
      listDiscoveredAdapters: () => this.requireSnapshot().discoveredAdapters,
      listAdapterDetails: () => this.requireSnapshot().adapterDetails,
      reportCleanupFailure: (scope, error) => this.warn(`cleanup failed (${scope})`, error),
      listSessions: call('listSessions'),
      getBinding: call('getBinding'),
      getSession: call('getSession'),
      spawnSession: call('spawnSession'),
      send: (sessionId, prompt, options = {}) => {
        const { signal, askUser: _askUser, onEvent: _onEvent, ...rest } = options;
        return this.call('service.send', [sessionId, prompt, rest], signal);
      },
      quickAsk: (options) => {
        const { signal, askUser: _askUser, ...rest } = options;
        return this.call('service.quickAsk', [rest], signal);
      },
      cancel: call('cancel'),
      diff: call('diff'),
      merge: call('merge'),
      closeSession: call('closeSession'),
    };
    this.swarm = {
      list: swarmCall('list'),
      listDetails: swarmCall('listDetails'),
      start: swarmCall('start'),
      shutdown: swarmCall('shutdown'),
    };
  }

  /** Loads the first snapshot (integrations register per adapter) and keeps it fresh. */
  async connect(): Promise<void> {
    this.snapshot = await this.call<MeshRpcSnapshot>('service.snapshot', []);
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.call<MeshRpcSnapshot>('service.snapshot', []).then(
        (next) => {
          this.snapshot = next;
        },
        (error: unknown) => this.warn('snapshot refresh failed', error),
      );
    }, SNAPSHOT_REFRESH_MS);
    this.timer.unref();
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private requireSnapshot(): MeshRpcSnapshot {
    if (!this.snapshot) throw new Error('Agent Mesh host snapshot is not loaded yet.');
    return this.snapshot;
  }

  async call<T>(method: string, args: unknown[], signal?: AbortSignal): Promise<T> {
    const endpoint = readHostEndpoint(this.lockFile);
    let res: Response;
    try {
      res = await fetch(`${endpoint.apiUrl}${MESH_RPC_PATH}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${endpoint.apiToken}` },
        body: JSON.stringify({ method, args }),
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new Error(`Agent Mesh host at ${endpoint.apiUrl} is unreachable: ${errorMessage(error)}`);
    }
    const text = await res.text();
    if (!res.ok) {
      let message = text;
      try {
        const body = parseJson(text);
        if (isRecord(body) && typeof body.error === 'string') message = body.error;
      } catch (parseError) {
        if (!(parseError instanceof SyntaxError)) throw parseError;
      }
      throw new Error(`Agent Mesh host rejected ${method} (HTTP ${res.status}): ${message}`);
    }
    const last = text
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => parseJson(line))
      .filter((line) => !(isRecord(line) && line.heartbeat === true))
      .at(-1);
    if (!isRecord(last)) throw new Error(`Agent Mesh host closed ${method} without a result.`);
    if (last.error !== undefined) throw new Error(typeof last.error === 'string' ? last.error : JSON.stringify(last.error));
    // The host's RPC table fixes the result type per method; the caller names it.
    return last.result as T;
  }
}
