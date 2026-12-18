import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_CONFIG_FILE } from './config-store.js';
import type { CordisLikeContext } from './dsh-bridge.js';
import { OwnerLock, ownerLockPath } from './owner-lock.js';
import { registerMeshRpc } from './mesh-rpc.js';
import { AgentMeshService, type AgentMeshPluginConfig } from './service.js';
import { registerStandalonePanel } from './standalone-panel.js';
import { StandaloneWebHost } from './standalone-web-host.js';
import { SwarmService } from './swarm-service.js';
import { sendJson } from './web-http.js';
import { registerDshWebPanel } from './web-panel.js';
import { createApiHandler } from './web-router.js';

export interface MeshHostOptions {
  /** Config file whose directory holds the Agent Mesh state (default `~/.dsh/agent-mesh/config.json`). */
  configFile?: string;
  /** Loopback port of the panel/API (0 = any free port). */
  port?: number;
  /** When `port` is taken, fall back to any free port instead of failing (the CLI default port). */
  portFallback?: boolean;
  log?: (level: 'info' | 'warn' | 'error', ...args: unknown[]) => void;
  /** Called when an RPC caller holding the host token asks the host to stop (`agent-mesh-host stop`). */
  onShutdownRequest?: () => void;
  /** Shown in the panel's host page (the CLI's `--log` file). */
  logFile?: string;
  /** Extra service options (tests inject fake adapters through `customSpecs`). */
  serviceConfig?: Omit<AgentMeshPluginConfig, 'configFile'>;
}

export interface MeshHost {
  readonly service: AgentMeshService;
  readonly swarm: SwarmService;
  readonly panelUrl: string;
  readonly loginUrl: string;
  readonly lockFile: string;
  readonly externalEntry: string | null;
  stop(): Promise<void>;
}

/**
 * Standalone Agent Mesh owner: the same service, swarm runtime, external-caller gateway and web
 * panel the DSH plugin hosts, in their own process. It takes the owner lock first, so it refuses
 * to start while a DSH-embedded instance owns the state (and vice versa).
 */
export const HOST_TOKEN_FILE_NAME = 'host-token';

/** How an external CLI registers this host (`claude mcp add …`), with this checkout's bridge path. */
function bridgeCommand(): string | null {
  try {
    const entry = fileURLToPath(import.meta.resolve('@agent-mesh/swarm-mcp'));
    const bridge = path.join(path.dirname(entry), 'cli-mcp-bridge.js');
    return `node "${bridge}"`;
  } catch (error) {
    if (error instanceof Error) return null;
    throw error;
  }
}

/** `GET /agent-mesh/api/host`: only the standalone host serves it; the panel shows its host page then. */
function registerHostInfoRoute(web: StandaloneWebHost, info: () => Record<string, unknown>): () => void {
  return web.register({
    kind: 'prefix',
    path: '/agent-mesh/api/host',
    auth: 'required',
    handler: createApiHandler({
      trustedHosts: new Set(['127.0.0.1', 'localhost', '::1']),
      followHost: false,
      routes: [{ method: 'GET', path: '/agent-mesh/api/host', handler: ({ res }) => sendJson(res, 200, info()) }],
    }),
  });
}

/**
 * The panel login token, kept beside the state (owner-only file) so a restart does not sign the
 * browser out. Delete the file to rotate it.
 */
function loadHostToken(stateDir: string): string {
  const file = path.join(stateDir, HOST_TOKEN_FILE_NAME);
  try {
    const saved = fs.readFileSync(file, 'utf8').trim();
    if (/^[0-9a-f]{48}$/.test(saved)) return saved;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const token = randomBytes(24).toString('hex');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(file, `${token}\n`, { encoding: 'utf8', mode: 0o600 });
  return token;
}

async function listenWithFallback(web: StandaloneWebHost, port: number, fallback: boolean, log: NonNullable<MeshHostOptions['log']>): Promise<string> {
  try {
    return await web.listen(port);
  } catch (error) {
    if (!fallback || port === 0 || (error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
    log('warn', `[agent-mesh-host] port ${port} is in use; using a free port instead (bookmarks to :${port} will not reach this host).`);
    return web.listen(0);
  }
}

export async function startMeshHost(options: MeshHostOptions = {}): Promise<MeshHost> {
  const configFile = path.resolve(options.configFile ?? DEFAULT_CONFIG_FILE);
  const log = options.log ?? (() => undefined);
  const lockFile = ownerLockPath(configFile) as string;
  const lock = OwnerLock.acquire(lockFile, {
    kind: 'daemon',
    onError: (error) => log('warn', '[agent-mesh-host] owner lock heartbeat failed:', error),
  });
  const config: AgentMeshPluginConfig = { ...options.serviceConfig, configFile };
  let service: AgentMeshService | null = null;
  let swarm: SwarmService | null = null;
  let web: StandaloneWebHost | null = null;
  const disposers: Array<() => void> = [];

  const stop = async (): Promise<void> => {
    for (const dispose of disposers.splice(0)) {
      try {
        dispose();
      } catch (error) {
        log('warn', '[agent-mesh-host] dispose failed:', error);
      }
    }
    await web?.close().catch((error: unknown) => log('warn', '[agent-mesh-host] web close failed:', error));
    await swarm?.dispose().catch((error: unknown) => log('warn', '[agent-mesh-host] swarm dispose failed:', error));
    await service?.dispose().catch((error: unknown) => log('warn', '[agent-mesh-host] service dispose failed:', error));
    lock.release();
  };

  try {
    service = new AgentMeshService(config);
    swarm = new SwarmService(service);
    disposers.push(service.addSessionMcpProvider(swarm));
    web = new StandaloneWebHost(
      (error) => log('error', '[agent-mesh-host] web request failed:', error),
      loadHostToken(path.dirname(configFile)),
    );
    const ctx: CordisLikeContext = {
      on: () => () => undefined,
      logger: {
        info: (...args) => log('info', ...args),
        warn: (...args) => log('warn', ...args),
        error: (...args) => log('error', ...args),
      },
      webServer: web,
    };
    disposers.push(...registerDshWebPanel(ctx, service, config, swarm));
    disposers.push(...registerStandalonePanel(web));
    disposers.push(...registerMeshRpc(ctx, service, swarm, { onShutdown: options.onShutdownRequest }));
    const running = { service, swarm, web };
    const startedAt = new Date().toISOString();
    disposers.push(
      registerHostInfoRoute(web, () => ({
        kind: 'standalone',
        pid: process.pid,
        startedAt,
        panelUrl: `${running.web.baseUrl}/agent-mesh/`,
        port: Number(new URL(running.web.baseUrl).port),
        requestedPort: options.port ?? 0,
        stateDir: path.dirname(configFile),
        configFile,
        lockFile,
        tokenFile: path.join(path.dirname(configFile), HOST_TOKEN_FILE_NAME),
        logFile: options.logFile ? path.resolve(options.logFile) : null,
        externalCallerCeiling: running.service.getSettings().externalCallerCeiling,
        externalEntryFile: running.swarm.externalEntryFile(),
        bridgeCommand: bridgeCommand(),
      })),
    );
    const baseUrl = await listenWithFallback(web, options.port ?? 0, options.portFallback ?? false, log);
    lock.update({ apiUrl: baseUrl, apiToken: web.accessToken });
    const externalEntry = await swarm.enableExternalCallers();
    return {
      service,
      swarm,
      panelUrl: `${baseUrl}/agent-mesh/`,
      loginUrl: web.loginUrl,
      lockFile,
      externalEntry,
      stop,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}
