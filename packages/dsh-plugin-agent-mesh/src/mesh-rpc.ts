import type { CordisLikeContext } from './dsh-bridge.js';
import type { AgentMeshService } from './service.js';
import type { SwarmService } from './swarm-service.js';
import { HttpError, readJsonBody } from './web-http.js';
import { createApiHandler } from './web-router.js';
import { errorMessage } from '@agent-mesh/wire';

export const MESH_RPC_PATH = '/agent-mesh/rpc/call';
/** Keeps an idle long call (an agent turn) under undici's 300s body timeout. */
const RPC_HEARTBEAT_MS = 15_000;

/** Snapshot a remote client caches for the synchronous members of `MeshServiceBackend`. */
export interface MeshRpcSnapshot {
  settings: ReturnType<AgentMeshService['getSettings']>;
  discoveredAdapters: ReturnType<AgentMeshService['listDiscoveredAdapters']>;
  adapterDetails: ReturnType<AgentMeshService['listAdapterDetails']>;
}

type RpcHandler = (args: unknown[], signal: AbortSignal) => unknown;

function argAt<T>(args: unknown[], index: number): T {
  return args[index] as T;
}

/**
 * The method table a DSH plugin in client mode may call. Callback options (askUser, onEvent)
 * cannot cross the process boundary and are dropped by JSON; a dropped connection aborts the call.
 */
function rpcTable(service: AgentMeshService, swarm: SwarmService): Record<string, RpcHandler> {
  return {
    'service.snapshot': (): MeshRpcSnapshot => ({
      settings: service.getSettings(),
      discoveredAdapters: service.listDiscoveredAdapters(),
      adapterDetails: service.listAdapterDetails({ cloneCapabilities: false }),
    }),
    'service.listSessions': (args) => service.listSessions(argAt(args, 0)),
    'service.getBinding': (args) => service.getBinding(argAt(args, 0)),
    'service.getSession': (args) => service.getSession(argAt(args, 0), argAt(args, 1)),
    'service.spawnSession': (args) => service.spawnSession(argAt(args, 0)),
    'service.send': (args, signal) =>
      service.send(argAt(args, 0), argAt(args, 1), { ...(argAt<object | undefined>(args, 2) ?? {}), signal }),
    'service.quickAsk': (args, signal) => service.quickAsk({ ...argAt<Parameters<AgentMeshService['quickAsk']>[0]>(args, 0), signal }),
    'service.cancel': (args) => service.cancel(argAt(args, 0)),
    'service.diff': (args) => service.diff(argAt(args, 0), argAt(args, 1)),
    'service.merge': (args) => service.merge(argAt(args, 0), argAt(args, 1)),
    'service.closeSession': (args) => service.closeSession(argAt(args, 0), argAt(args, 1)),
    'swarm.list': () => swarm.list(),
    'swarm.listDetails': () => swarm.listDetails(),
    'swarm.start': (args) => swarm.start(argAt(args, 0)),
    'swarm.shutdown': (args) => swarm.shutdown(argAt(args, 0)),
  };
}

/**
 * Registers the standalone host's RPC entry: Bearer-only (never the browser cookie), loopback Host,
 * answered as NDJSON (heartbeat lines, then one `{result}` or `{error}` line).
 */
export function registerMeshRpc(
  ctx: CordisLikeContext,
  service: AgentMeshService,
  swarm: SwarmService,
  options: { onShutdown?: () => void } = {},
): Array<() => void> {
  if (!ctx.webServer) return [];
  const table = rpcTable(service, swarm);
  const { onShutdown } = options;
  // Graceful stop for a host without a console (hidden launcher): answered first, then stopped.
  if (onShutdown) {
    table['host.shutdown'] = () => {
      setImmediate(onShutdown);
      return { stopping: true };
    };
  }
  return [
    ctx.webServer.register({
      kind: 'prefix',
      path: '/agent-mesh/rpc',
      auth: 'required',
      handler: createApiHandler({
        trustedHosts: new Set(['127.0.0.1', 'localhost', '::1']),
        followHost: false,
        onUntypedError: (message) => ctx.logger?.warn?.('[agent-mesh-host] rpc error:', message),
        routes: [
          {
            method: 'POST',
            path: MESH_RPC_PATH,
            handler: async ({ req, res }) => {
              if (!/^Bearer\s+/i.test(req.headers.authorization ?? '')) {
                throw new HttpError(403, 'The Agent Mesh RPC entry accepts only the host token as a Bearer header.');
              }
              const body = await readJsonBody(req);
              const method = typeof body.method === 'string' ? body.method : '';
              const handler = table[method];
              if (!handler) throw new HttpError(404, `Unknown Agent Mesh RPC method: ${method || '(none)'}`);
              const args = Array.isArray(body.args) ? body.args : [];
              const abort = new AbortController();
              res.on('close', () => {
                if (!res.writableEnded) abort.abort();
              });
              res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
              const beat = setInterval(() => res.write('{"heartbeat":true}\n'), RPC_HEARTBEAT_MS);
              try {
                const result = await handler(args, abort.signal);
                res.end(`${JSON.stringify({ result: result ?? null })}\n`);
              } catch (error) {
                const status = error instanceof HttpError ? error.status : undefined;
                res.end(`${JSON.stringify({ error: errorMessage(error), status })}\n`);
              } finally {
                clearInterval(beat);
              }
            },
          },
        ],
      }),
    }),
  ];
}
