import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { SWARM_COORDINATOR_NAME } from '@agent-mesh/swarm';
import {
  EXTERNAL_CALLER_CLOSED_METHOD,
  EXTERNAL_SWARM_MCP_TOOLS,
  SWARM_WAIT_MAX_SECONDS,
  callSwarmTool,
  validateToolArgs,
  waitHoldMs,
  type ExternalGatewayDiscovery,
  type SwarmMcpBackend,
  type SwarmMcpMemberContext,
  type SwarmMcpWaitInput,
} from '@agent-mesh/swarm-mcp';

import type { ExternalCallerCeiling } from './config-store.js';
import type { SwarmHost } from './swarm-host.js';
import type { ExternalDelivery } from './swarm-external-channel.js';
import { startExternal } from './swarm-lifecycle.js';
import type { SwarmMcpGatewayRoute, SwarmMcpJsonRpcMessage } from './swarm-mcp-gateway.js';
import type { SwarmRuntime } from './swarm-types.js';
import { adapterChoices, type AdapterChoices } from './adapter-choices.js';
import { errorMessage } from '@agent-mesh/wire';

/** Identity the stdio bridge sends with the external token (decoded header values). */
export interface ExternalCallerMeta {
  callerId?: string;
  cwd?: string;
  client?: string;
}

/** Concurrent swarms owned by external callers; a runaway or recursive caller hits this first. */
export const MAX_EXTERNAL_SWARMS = 4;
/** A caller whose client hung up keeps its swarm this long (reconnects after a CLI compaction). */
export const EXTERNAL_CLOSE_GRACE_MS = 2 * 60_000;
/** A caller that stopped calling and has nothing in flight is wound down after this. */
export const EXTERNAL_IDLE_TTL_MS = 30 * 60_000;
const SWEEP_INTERVAL_MS = 60_000;
const WAIT_RECHECK_MS = 500;

const ACTIVE_PHASES = new Set(['scheduled', 'working', 'starting', 'pausing', 'draining']);

interface ExternalCaller {
  id: string;
  cwd: string;
  client: string;
  swarmId: string | null;
  creating: Promise<SwarmRuntime> | null;
  mailbox: ExternalDelivery[];
  notifiers: Set<() => void>;
  lastSeen: number;
  closedAt: number | null;
}

export interface ExternalCallerHubOptions {
  host: SwarmHost;
  backend: SwarmMcpBackend;
  ceiling: () => ExternalCallerCeiling;
  shutdown: (swarmId: string) => Promise<unknown>;
  now?: () => number;
}

function toolText(id: SwarmMcpJsonRpcMessage['id'], value: unknown, isError = false): Record<string, unknown> {
  return {
    jsonrpc: '2.0',
    id,
    result: {
      content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
      isError,
    },
  };
}

/**
 * Serves CLIs outside the mesh that reach the gateway through the `agent-mesh-mcp` stdio bridge.
 * One bridge process = one caller = at most one live swarm, created by its first `swarm_spawn`,
 * in which the caller is the depth-0 coordinator. Wakes of that coordinator land in the caller's
 * mailbox and are collected with `swarm_wait`.
 */
export class ExternalCallerHub {
  private readonly host: SwarmHost;
  private readonly backend: SwarmMcpBackend;
  private readonly ceiling: () => ExternalCallerCeiling;
  private readonly shutdownSwarm: (swarmId: string) => Promise<unknown>;
  private readonly now: () => number;
  private readonly callers = new Map<string, ExternalCaller>();
  private readonly token = randomBytes(24).toString('hex');
  private discoveryFile: string | null = null;
  private published: { gatewayBaseUrl: string; discoveryFile: string } | null = null;
  private sweepTimer: NodeJS.Timeout | null = null;

  constructor(options: ExternalCallerHubOptions) {
    this.host = options.host;
    this.backend = { ...options.backend, wait: (ctx, input) => this.wait(ctx, input) };
    this.ceiling = options.ceiling;
    this.shutdownSwarm = options.shutdown;
    this.now = options.now ?? Date.now;
  }

  /**
   * Writes the discovery file the bridge reads. Skipped while external callers are `off`; the
   * target is remembered so `reconcile` can publish or withdraw it when the setting changes.
   */
  async publish(gatewayBaseUrl: string, discoveryFile: string): Promise<boolean> {
    this.published = { gatewayBaseUrl, discoveryFile };
    if (this.ceiling() === 'off') return false;
    const record: ExternalGatewayDiscovery = {
      version: 1,
      url: `${gatewayBaseUrl.replace(/\/+$/, '')}/mcp`,
      token: this.token,
      pid: process.pid,
      writtenAt: new Date(this.now()).toISOString(),
    };
    await fs.mkdir(path.dirname(discoveryFile), { recursive: true });
    const temp = `${discoveryFile}.${process.pid}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(record, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await fs.rename(temp, discoveryFile);
    this.discoveryFile = discoveryFile;
    if (!this.sweepTimer) {
      this.sweepTimer = setInterval(() => void this.sweep(), SWEEP_INTERVAL_MS);
      this.sweepTimer.unref();
    }
    return true;
  }

  /** The discovery file while the external entry is published, else null. */
  get entryFile(): string | null {
    return this.discoveryFile;
  }

  /** Follows a changed `externalCallerCeiling`: `off` withdraws the entry, anything else publishes it. */
  async reconcile(): Promise<void> {
    const target = this.published;
    if (!target) return;
    if (this.ceiling() === 'off') {
      await this.withdraw();
    } else if (!this.discoveryFile) {
      await this.publish(target.gatewayBaseUrl, target.discoveryFile);
    }
  }

  async dispose(): Promise<void> {
    this.published = null;
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.sweepTimer = null;
    await this.withdraw();
  }

  /** Disconnects callers and removes the discovery file only if it is still ours. */
  private async withdraw(): Promise<void> {
    for (const caller of this.callers.values()) this.notify(caller);
    this.callers.clear();
    const file = this.discoveryFile;
    this.discoveryFile = null;
    if (!file) return;
    const current = await fs.readFile(file, 'utf8').catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
      throw error;
    });
    if (current.includes(this.token)) await fs.rm(file, { force: true });
  }

  /** `null` when the token is not the external one (the member router handles it). */
  route(token: string, meta: ExternalCallerMeta): SwarmMcpGatewayRoute | null {
    if (token !== this.token) return null;
    if (this.ceiling() === 'off' || !meta.callerId) return { kind: 'unauthorized' };
    const callerId = meta.callerId;
    return {
      kind: 'bound',
      memberName: `external:${callerId.slice(0, 8)}`,
      dispatch: (message) => this.dispatch(callerId, meta, message),
      notify: (message) => {
        if (message.method !== EXTERNAL_CALLER_CLOSED_METHOD) return;
        const caller = this.callers.get(callerId);
        if (caller) caller.closedAt = this.now();
      },
    };
  }

  private caller(callerId: string, meta: ExternalCallerMeta): ExternalCaller {
    let caller = this.callers.get(callerId);
    if (!caller) {
      caller = {
        id: callerId,
        cwd: meta.cwd ?? '',
        client: meta.client?.trim() || 'external',
        swarmId: null,
        creating: null,
        mailbox: [],
        notifiers: new Set(),
        lastSeen: this.now(),
        closedAt: null,
      };
      this.callers.set(callerId, caller);
    }
    caller.lastSeen = this.now();
    caller.closedAt = null;
    return caller;
  }

  private async dispatch(
    callerId: string,
    meta: ExternalCallerMeta,
    message: SwarmMcpJsonRpcMessage,
  ): Promise<Record<string, unknown>> {
    const id = message.id;
    switch (message.method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion:
              typeof message.params?.protocolVersion === 'string' ? message.params.protocolVersion : '2025-06-18',
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'agent-mesh', version: '1' },
          },
        };
      case 'ping':
        return { jsonrpc: '2.0', id, result: {} };
      case 'tools/list':
        return { jsonrpc: '2.0', id, result: { tools: EXTERNAL_SWARM_MCP_TOOLS } };
      case 'tools/call':
        break;
      default:
        return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${message.method ?? '(none)'}` } };
    }
    const caller = this.caller(callerId, meta);
    const name = typeof message.params?.name === 'string' ? message.params.name : '';
    const args: unknown = message.params?.arguments ?? {};
    try {
      let rt = this.liveRuntime(caller);
      if (!rt && name === 'swarm_status') return toolText(id, this.preflightStatus(caller));
      if (!rt && name === 'swarm_spawn') {
        // Reject bad arguments before the first spawn creates a live swarm as a side effect.
        const spawnTool = EXTERNAL_SWARM_MCP_TOOLS.find((tool) => tool.name === name);
        if (!spawnTool) throw new Error('swarm_spawn is not served to external callers.');
        rt = await this.ensureSwarm(caller, validateToolArgs(spawnTool, args));
      }
      if (!rt) {
        throw new Error('You have no Agent Mesh swarm yet: call swarm_spawn to start a sub-agent first.');
      }
      const result = await callSwarmTool(this.backend, this.contextOf(rt), name, args);
      if (name === 'swarm_status' && result && typeof result === 'object') {
        const allowed = rt.store.readSwarmRecord().allowedAdapters;
        return toolText(id, { ...result, adapterChoices: this.adapterChoices(allowed) });
      }
      return toolText(id, result);
    } catch (error) {
      return toolText(id, errorMessage(error), true);
    }
  }

  private contextOf(rt: SwarmRuntime): SwarmMcpMemberContext {
    return { swarmId: rt.id, memberName: SWARM_COORDINATOR_NAME, role: 'coordinator', depth: 0, host: 'external' };
  }

  /** The caller's runtime while it is live; a swarm closed from the panel frees the caller. */
  private liveRuntime(caller: ExternalCaller): SwarmRuntime | undefined {
    if (!caller.swarmId) return undefined;
    const rt = this.host.runtimes.get(caller.swarmId);
    if (rt && !rt.closing) return rt;
    caller.swarmId = null;
    caller.mailbox = [];
    return undefined;
  }

  /** Per-adapter models, reasoning efforts and defaults a coordinator may pass to swarm_spawn. */
  private adapterChoices(allowed?: readonly string[]): AdapterChoices[] {
    const settings = this.host.service.getSettings();
    return this.host.service
      .listAdapterDetails({ cloneCapabilities: false })
      .filter((adapter) => adapter.found && adapter.enabled && (!allowed || allowed.includes(adapter.id)))
      .map((adapter) => adapterChoices(adapter, settings.defaultWorkspaceMode));
  }

  private preflightStatus(caller: ExternalCaller): unknown {
    const adapters = this.adapterChoices();
    return {
      swarm: null,
      cwd: caller.cwd || null,
      permissionCeiling: this.ceiling(),
      maxActiveWorkers: this.host.service.getSettings().maxActiveWorkers,
      adapters,
      nextStep:
        'Call swarm_spawn with one of these adapter ids and a brief; it creates your swarm in cwd. ' +
        'model / reasoning_effort must be values listed for that adapter (omit them to use its defaults).',
    };
  }

  private ensureSwarm(caller: ExternalCaller, args: Record<string, unknown>): Promise<SwarmRuntime> {
    if (caller.creating) return caller.creating;
    const ceiling = this.ceiling();
    if (ceiling === 'off') return Promise.reject(new Error('External callers are disabled in Agent Mesh settings.'));
    if (!caller.cwd) {
      return Promise.reject(new Error('The agent-mesh bridge did not report a working directory (set AGENT_MESH_CWD).'));
    }
    const owned = Array.from(this.callers.values()).filter((entry) => entry.swarmId && this.liveRuntime(entry));
    if (owned.length >= MAX_EXTERNAL_SWARMS) {
      return Promise.reject(
        new Error(`Agent Mesh already runs ${owned.length} externally started swarms (limit ${MAX_EXTERNAL_SWARMS}); close one in the panel first.`),
      );
    }
    const brief = typeof args.brief === 'string' ? args.brief.trim() : '';
    const creating = startExternal(this.host, {
      cwd: caller.cwd,
      goal: brief || `Delegated work from ${caller.client}`,
      client: caller.client,
      permissionCeiling: ceiling,
      channel: {
        deliver: (delivery) => {
          caller.mailbox.push(delivery);
          this.notify(caller);
        },
      },
    }).then((rt) => {
      caller.swarmId = rt.id;
      caller.mailbox = [];
      return rt;
    });
    caller.creating = creating;
    return creating.finally(() => {
      caller.creating = null;
    });
  }

  private notify(caller: ExternalCaller): void {
    for (const wake of Array.from(caller.notifiers)) wake();
  }

  private callerOfSwarm(swarmId: string): ExternalCaller | undefined {
    for (const caller of this.callers.values()) if (caller.swarmId === swarmId) return caller;
    return undefined;
  }

  /** Whether anything can still produce a delivery: a running turn, a pending wake or a start. */
  private inFlight(rt: SwarmRuntime): boolean {
    if (rt.turns.size > 0) return true;
    return rt.store.listMembers().some((member) => ACTIVE_PHASES.has(rt.members.phaseOf(member.name)));
  }

  private blockedOnApproval(rt: SwarmRuntime): Array<{ member: string; title: string }> {
    const owners = new Map<string, string>();
    for (const member of rt.store.listMembers()) {
      const sessionId = rt.members.sessionOf(member.name) ?? member.sessionId;
      if (sessionId) owners.set(sessionId, member.name);
    }
    return this.host.service
      .listPendingApprovals()
      .filter((approval) => owners.has(approval.sessionId))
      .map((approval) => ({ member: owners.get(approval.sessionId) ?? '', title: approval.title }));
  }

  private roster(rt: SwarmRuntime): Array<{ name: string; adapterId: string; state: string }> {
    return rt.store
      .listMembers()
      .filter((member) => member.name !== SWARM_COORDINATOR_NAME)
      .map((member) => ({ name: member.name, adapterId: member.adapterId, state: member.state }));
  }

  private async wait(ctx: SwarmMcpMemberContext, input: SwarmMcpWaitInput): Promise<unknown> {
    const caller = this.callerOfSwarm(ctx.swarmId);
    const rt = caller ? this.liveRuntime(caller) : undefined;
    if (!caller || !rt) throw new Error('Your swarm is no longer running.');
    // swarm_wait closes the open wake="all" batch: dispatches before it share one delivery, later
    // ones start a new batch, even when this call times out with nothing delivered.
    rt.members.ensure(SWARM_COORDINATOR_NAME).endWakeRound();
    const deadline = this.now() + waitHoldMs(input);
    for (;;) {
      const blocked = this.blockedOnApproval(rt);
      if (caller.mailbox.length > 0) {
        const deliveries = caller.mailbox.splice(0);
        return {
          status: 'delivered',
          deliveries,
          roster: this.roster(rt),
          ...(blocked.length > 0 ? { blockedOnApproval: blocked } : {}),
        };
      }
      if (rt.closing || !this.host.runtimes.has(rt.id)) throw new Error('Your swarm was closed.');
      if (!this.inFlight(rt)) {
        return {
          status: 'idle',
          roster: this.roster(rt),
          boardHeadSeq: rt.store.readSwarmRecord().boardHeadSeq,
          nextStep:
            'Nothing is running or scheduled, so nothing more will arrive. Results posted without mentioning you, and host relays of workers that ended a turn without posting, are on the board: use swarm_read_board. Post or spawn to continue.',
        };
      }
      const remaining = deadline - this.now();
      if (remaining <= 0) {
        return {
          status: 'timeout',
          roster: this.roster(rt),
          ...(blocked.length > 0 ? { blockedOnApproval: blocked } : {}),
          nextStep: `Members are still working. Call swarm_wait again (max ${SWARM_WAIT_MAX_SECONDS}s per call).`,
        };
      }
      await new Promise<void>((resolve) => {
        const done = (): void => {
          clearTimeout(timer);
          caller.notifiers.delete(done);
          resolve();
        };
        const timer = setTimeout(done, Math.min(remaining, WAIT_RECHECK_MS));
        caller.notifiers.add(done);
      });
    }
  }

  /** Winds down swarms of callers that hung up (after a grace) or went quiet with nothing running. */
  private async sweep(): Promise<void> {
    const now = this.now();
    for (const caller of Array.from(this.callers.values())) {
      const rt = this.liveRuntime(caller);
      const closed = caller.closedAt !== null && now - caller.closedAt > EXTERNAL_CLOSE_GRACE_MS;
      const stale = now - caller.lastSeen > EXTERNAL_IDLE_TTL_MS && !(rt && this.inFlight(rt));
      if (!closed && !stale) continue;
      this.callers.delete(caller.id);
      if (!rt) continue;
      await this.shutdownSwarm(rt.id).catch((error: unknown) => {
        this.host.emitWarning(rt.id, `Could not close the swarm of external caller ${caller.client}: ${errorMessage(error)}`);
      });
    }
  }
}
