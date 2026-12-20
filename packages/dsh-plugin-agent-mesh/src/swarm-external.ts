import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { SWARM_COORDINATOR_NAME, SwarmError } from '@agent-mesh/swarm';
import {
  EXTERNAL_CALLER_CLOSED_METHOD,
  EXTERNAL_STATUS_TOOL,
  EXTERNAL_SWARM_MCP_TOOLS,
  EXTERNAL_WATCH_METHOD,
  RESUME_TOOL,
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
import { processAlive } from './owner-lock.js';
import type { SwarmCatalog } from './swarm-catalog.js';
import { EXTERNAL_IDLE_TTL_MS, ExternalSwarmDirectory, inFlight } from './swarm-external-directory.js';
import { ExternalMailbox, type ExternalOwner } from './swarm-external-mailbox.js';
import { attachExternalCoordinator, interruptedMembers } from './swarm-external-resume.js';
import {
  approvalsOf,
  nextChange,
  parseWatchInput,
  waitCommand,
  watchSwarm,
  type ExternalSeat,
} from './swarm-external-watch.js';
import { silenceView, silentMembers } from './swarm-external-silence.js';
import { startExternal } from './swarm-lifecycle.js';
import type { SwarmMcpGatewayRoute, SwarmMcpJsonRpcMessage } from './swarm-mcp-gateway.js';
import type { SwarmRuntime } from './swarm-types.js';
import { isExternalSwarm } from './swarm-util.js';
import { adapterInDetail, adapterTable, externalSwarmStatus } from './swarm-external-status.js';
import { errorMessage, isRecord, onSettled } from '@agent-mesh/wire';

/** Identity the stdio bridge sends with the external token (decoded header values). */
export interface ExternalCallerMeta {
  callerId?: string;
  cwd?: string;
  client?: string;
  pid?: string;
}

/** Concurrent swarms owned by external callers; a runaway or recursive caller hits this first. */
export const MAX_EXTERNAL_SWARMS = 4;
/** Names the one setting that lets an external CLI start writing workers, in both panel languages. */
const CEILING_HINT =
  'The user\'s Agent Mesh settings allow external callers only read_only workers. For a worker that edits files or runs commands, ' +
  'ask the user to open the Agent Mesh settings, section "外部调用 / External callers" (in DSH under the tab "主机 / Host"), and set ' +
  '"外部 CLI 的最高权限 / Highest permission for external CLIs" to "可写工作区 / Writable workspace"; then spawn again. ' +
  'Do not change it yourself.';
/** A hung-up caller keeps its swarm awake this long (clients reconnect after a compaction). */
export const EXTERNAL_CLOSE_GRACE_MS = 2 * 60_000;
const SWEEP_INTERVAL_MS = 60_000;

interface ExternalCaller {
  id: string;
  cwd: string;
  client: string;
  pid: number | null;
  /** The swarm it coordinates; kept while that swarm sleeps, so its next call wakes it again. */
  swarmId: string | null;
  /** Whether swarms left by this same client before a host restart were looked up already. */
  recalled: boolean;
  creating: Promise<SwarmRuntime> | null;
  lastSeen: number;
  closedAt: number | null;
}

export interface ExternalCallerHubOptions {
  host: SwarmHost;
  backend: SwarmMcpBackend;
  ceiling: () => ExternalCallerCeiling;
  catalog: SwarmCatalog;
  /** Mounts a sleeping or interrupted swarm without starting an agent. */
  mount: (swarmId: string) => Promise<unknown>;
  hibernate: (swarmId: string) => Promise<unknown>;
  now: () => number;
}

function toolText(id: SwarmMcpJsonRpcMessage['id'], value: unknown, isError = false): Record<string, unknown> {
  return {
    jsonrpc: '2.0',
    id,
    result: {
      content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
      isError,
    },
  };
}

/**
 * Serves CLIs outside the mesh that reach the gateway through the `agent-mesh-mcp` stdio bridge.
 * One bridge process = one caller = at most one live swarm, in which the caller is the depth-0
 * coordinator: created by its first `swarm_spawn`, or an earlier one taken up with `swarm_resume`.
 * Wakes of that coordinator land in the swarm's mailbox and are collected with `swarm_wait`. A
 * swarm whose coordinator left or went quiet finishes its running work and then sleeps; only the
 * panel closes one for good.
 */
export class ExternalCallerHub {
  private readonly host: SwarmHost;
  private readonly backend: SwarmMcpBackend;
  private readonly ceiling: () => ExternalCallerCeiling;
  private readonly directory: ExternalSwarmDirectory;
  private readonly mount: (swarmId: string) => Promise<unknown>;
  private readonly hibernate: (swarmId: string) => Promise<unknown>;
  private readonly now: () => number;
  private readonly callers = new Map<string, ExternalCaller>();
  private readonly seats = new WeakMap<SwarmRuntime, ExternalSeat>();
  /** Reattaches run one at a time, so two clients can never take the same swarm. */
  private reattaching: Promise<void> = Promise.resolve();
  private readonly token = randomBytes(24).toString('hex');
  private discoveryFile: string | null = null;
  private published: { gatewayBaseUrl: string; discoveryFile: string } | null = null;
  private sweepTimer: NodeJS.Timeout | null = null;

  constructor(options: ExternalCallerHubOptions) {
    this.host = options.host;
    this.backend = options.backend;
    this.ceiling = options.ceiling;
    this.directory = new ExternalSwarmDirectory({
      host: options.host,
      catalog: options.catalog,
      ceiling: options.ceiling,
      now: options.now,
      ownerOf: (rt) => this.ownerOf(rt),
      presence: (callerId) => this.callers.get(callerId),
    });
    this.mount = options.mount;
    this.hibernate = options.hibernate;
    this.now = options.now;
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
    for (const rt of this.host.runtimes.values()) {
      this.notify(rt);
      // Records when the coordinator was last seen, for the host that takes over.
      await this.seats.get(rt)?.mailbox.save();
    }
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
      dispatch: (message, hungUp) => this.dispatch(callerId, meta, message, hungUp),
      notify: (message) => {
        if (message.method !== EXTERNAL_CALLER_CLOSED_METHOD) return;
        const caller = this.callers.get(callerId);
        if (!caller) return;
        caller.closedAt = this.now();
        const rt = this.ownedRuntime(caller);
        const mailbox = rt && this.seats.get(rt)?.mailbox;
        mailbox?.markLeft(new Date(caller.closedAt).toISOString()).catch((error: unknown) =>
          this.host.service.reportCleanupFailure('record-external-disconnect', error));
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
        pid: meta.pid && /^\d{1,10}$/.test(meta.pid) ? Number(meta.pid) : null,
        swarmId: null,
        recalled: false,
        creating: null,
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
    hungUp: () => boolean,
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
      case EXTERNAL_WATCH_METHOD: {
        // Not a caller: a background shell must neither own a swarm nor confirm a delivery.
        const options = { host: this.host, directory: this.directory, seatOf: (rt: SwarmRuntime) => this.seats.get(rt), now: this.now };
        try {
          return { jsonrpc: '2.0', id, result: await watchSwarm(options, parseWatchInput(message.params), hungUp) };
        } catch (error) {
          return { jsonrpc: '2.0', id, error: { code: -32602, message: errorMessage(error) } };
        }
      }
      case 'tools/call':
        break;
      default:
        return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${message.method ?? '(none)'}` } };
    }
    const caller = this.caller(callerId, meta);
    const name = typeof message.params?.name === 'string' ? message.params.name : '';
    const args: unknown = message.params?.arguments ?? {};
    try {
      if (name === RESUME_TOOL.name) {
        const { swarm_id: swarmId } = validateToolArgs(RESUME_TOOL, args);
        return toolText(id, await this.resume(caller, String(swarmId)));
      }
      let rt: SwarmRuntime | undefined;
      let reattachError: string | undefined;
      try {
        rt = await this.runtimeOf(caller);
      } catch (error) {
        if (name !== EXTERNAL_STATUS_TOOL.name) throw error;
        reattachError = errorMessage(error);
      }
      // The caller came back, so it received everything the previous answer carried.
      if (rt) await this.seats.get(rt)?.mailbox.confirm(new Date(this.now()).toISOString());
      if (name === EXTERNAL_STATUS_TOOL.name) {
        const { adapter_id: adapterId } = validateToolArgs(EXTERNAL_STATUS_TOOL, args);
        if (typeof adapterId === 'string') {
          return toolText(id, adapterInDetail(this.host, adapterId, rt?.store.readSwarmRecord().allowedAdapters));
        }
        return toolText(id, rt
          ? externalSwarmStatus(this.host, rt)
          : { ...(reattachError ? { reattachError } : {}), ...await this.preflightStatus(caller) });
      }
      if (name === 'swarm_spawn') {
        const writes = isRecord(args) && args.permission === 'workspace_full';
        if (rt && writes && await this.outgrown(caller, rt)) rt = undefined;
        if (!rt) {
          // Reject bad arguments before the first spawn creates a live swarm as a side effect.
          const spawnTool = EXTERNAL_SWARM_MCP_TOOLS.find((tool) => tool.name === name);
          if (!spawnTool) throw new Error('swarm_spawn is not served to external callers.');
          const valid = validateToolArgs(spawnTool, args);
          if (writes && this.ceiling() === 'read_only') throw new Error(CEILING_HINT);
          rt = await this.ensureSwarm(caller, valid);
        }
      }
      if (!rt) {
        throw new Error('You have no Agent Mesh swarm yet: call swarm_spawn to start a sub-agent, or swarm_resume to continue an earlier swarm (swarm_status lists them).');
      }
      const backend = { ...this.backend, wait: (ctx: SwarmMcpMemberContext, input: SwarmMcpWaitInput) => this.wait(ctx, input, hungUp) };
      const result = await callSwarmTool(backend, this.contextOf(rt), name, args);
      if ((name === 'swarm_spawn' || name === 'swarm_post') && isRecord(result) && inFlight(rt)) {
        return toolText(id, { ...result, ...this.waitCommandOf(rt) });
      }
      return toolText(id, result);
    } catch (error) {
      return toolText(id, errorMessage(error), true);
    }
  }

  /**
   * A swarm keeps the permission ceiling it was created with. Puts a read-only one to sleep once the
   * user has allowed writing workers, so the spawn that needs one starts a new swarm instead.
   */
  private async outgrown(caller: ExternalCaller, rt: SwarmRuntime): Promise<boolean> {
    if (rt.store.readSwarmRecord().permissionCeiling !== 'read_only') return false;
    if (this.ceiling() !== 'workspace_full') throw new Error(CEILING_HINT);
    if (inFlight(rt) || this.seats.get(rt)?.mailbox.size) {
      throw new SwarmError('STATE_CONFLICT', `The user now allows workspace_full, but your swarm ${rt.id} was started read_only and still has work to collect. Collect it with swarm_wait, then spawn again: that starts a new swarm.`);
    }
    await this.hibernate(rt.id);
    caller.swarmId = null;
    return true;
  }

  private contextOf(rt: SwarmRuntime): SwarmMcpMemberContext {
    return { swarmId: rt.id, memberName: SWARM_COORDINATOR_NAME, role: 'coordinator', depth: 0, host: 'external' };
  }

  private waitCommandOf(rt: SwarmRuntime): { waitCommand?: string } {
    const command = waitCommand(rt.id, this.discoveryFile);
    return command ? { waitCommand: command } : {};
  }

  private ownerOf(rt: SwarmRuntime): ExternalOwner | null {
    return this.seats.get(rt)?.mailbox.owner ?? null;
  }

  /** The caller's runtime while it is awake and still the caller's. */
  private ownedRuntime(caller: ExternalCaller): SwarmRuntime | undefined {
    const rt = caller.swarmId ? this.host.runtimes.get(caller.swarmId) : undefined;
    return rt && !rt.closing && this.ownerOf(rt)?.callerId === caller.id ? rt : undefined;
  }

  /**
   * The caller's swarm, awake again if it went to sleep while the caller was quiet or the host
   * restarted. Throws once, with the reason, when it cannot have it back; after that the caller
   * starts from nothing.
   */
  private async runtimeOf(caller: ExternalCaller): Promise<SwarmRuntime | undefined> {
    const owned = this.ownedRuntime(caller);
    if (owned) return owned;
    if (!caller.swarmId && !caller.recalled) {
      caller.recalled = true;
      caller.swarmId = await this.directory.previousSwarmOf(caller);
    }
    const swarmId = caller.swarmId;
    if (!swarmId) return undefined;
    try {
      if (await this.directory.isClosed(swarmId)) {
        caller.swarmId = null;
        return undefined;
      }
      return await this.reattach(caller, swarmId);
    } catch (error) {
      caller.swarmId = null;
      throw new Error(`Your swarm ${swarmId} could not be reattached: ${errorMessage(error)} Call swarm_status to see what you can do next.`);
    }
  }

  private reattach(caller: ExternalCaller, swarmId: string): Promise<SwarmRuntime> {
    const run = this.reattaching.then(() => this.takeSeat(caller, swarmId));
    this.reattaching = new Promise<void>((resolve) => onSettled(run, resolve));
    return run;
  }

  private async takeSeat(caller: ExternalCaller, swarmId: string): Promise<SwarmRuntime> {
    await this.directory.assertReattachable(caller, swarmId);
    if (!this.host.runtimes.has(swarmId)) {
      this.assertCapacity();
      await this.mount(swarmId);
    }
    const rt = this.host.runtimes.get(swarmId);
    if (!rt || rt.closing) throw new SwarmError('STATE_CONFLICT', `Swarm ${swarmId} is closing; retry in a moment.`);
    await this.seat(rt, caller);
    return rt;
  }

  /** Makes the caller the coordinator of a live swarm; whatever is uncollected becomes its own. */
  private async seat(rt: SwarmRuntime, caller: ExternalCaller): Promise<void> {
    const owner: ExternalOwner = {
      callerId: caller.id,
      client: caller.client,
      pid: caller.pid,
      seenAt: new Date(this.now()).toISOString(),
    };
    caller.swarmId = rt.id;
    const known = this.seats.get(rt);
    if (known) {
      await known.mailbox.setOwner(owner);
      return;
    }
    const mailbox = await ExternalMailbox.open(rt.filePath, (message) => this.host.emitWarning(rt.id, message));
    await mailbox.setOwner(owner);
    this.seats.set(rt, { mailbox, notifiers: new Set() });
    await attachExternalCoordinator(this.host, rt, mailbox, {
      deliver: async (delivery) => {
        await mailbox.add(delivery);
        this.notify(rt);
      },
    });
  }

  private async resume(caller: ExternalCaller, swarmId: string): Promise<unknown> {
    const current = this.ownedRuntime(caller);
    if (current && current.id !== swarmId) {
      await this.directory.assertReattachable(caller, swarmId);
      if (inFlight(current)) {
        throw new SwarmError('STATE_CONFLICT', `Your current swarm ${current.id} still has running work. Collect it with swarm_wait before you switch to ${swarmId}.`);
      }
      await this.hibernate(current.id);
    }
    const rt = await this.reattach(caller, swarmId);
    const { title, boardHeadSeq, status, attentionReason } = rt.store.readSwarmRecord();
    const interrupted = interruptedMembers(rt);
    return {
      swarmId: rt.id,
      title,
      ...(status === 'active' ? {} : { status, attentionReason }),
      members: rt.store.listMembers()
        .filter((member) => member.role === 'worker')
        .map((member) => ({
          name: member.name,
          adapterId: member.adapterId,
          state: member.state,
          ...(member.lastSummary ? { lastSummary: member.lastSummary } : {}),
        })),
      ...(interrupted.length > 0 ? { interrupted } : {}),
      uncollected: this.seats.get(rt)?.mailbox.size ?? 0,
      boardHeadSeq,
      nextStep: 'Send the next task with swarm_post mentions=[name]; its result says whether that member kept its conversation.' +
        (interrupted.length > 0 ? ' Members under "interrupted" did not finish their last task: post to them to continue it.' : ''),
    };
  }

  private async preflightStatus(caller: ExternalCaller): Promise<Record<string, unknown>> {
    const resumable = await this.directory.list(caller);
    return {
      swarm: null,
      cwd: caller.cwd || null,
      permissionCeiling: this.ceiling(),
      maxActiveWorkers: this.host.service.getSettings().maxActiveWorkers,
      ...(resumable.length > 0 ? { resumable } : {}),
      ...adapterTable(this.host),
      ...(this.ceiling() === 'read_only' ? { permissionNote: CEILING_HINT } : {}),
      nextStep:
        (resumable.length > 0 ? 'To continue earlier work, call swarm_resume with a swarmId from resumable. Otherwise call ' : 'Call ') +
        'swarm_spawn with one of these adapter ids and a brief; it creates your swarm in cwd. ' +
        'Omit model and reasoning_effort for the defaults, or look their values up with swarm_status adapter_id.',
    };
  }

  private ensureSwarm(caller: ExternalCaller, args: Record<string, unknown>): Promise<SwarmRuntime> {
    if (caller.creating) return caller.creating;
    const ceiling = this.ceiling();
    if (ceiling === 'off') return Promise.reject(new Error('External callers are disabled in Agent Mesh settings.'));
    if (!caller.cwd) {
      return Promise.reject(new Error('The agent-mesh bridge did not report a working directory (set AGENT_MESH_CWD).'));
    }
    try {
      this.assertCapacity();
    } catch (error) {
      return Promise.reject(error);
    }
    const brief = typeof args.brief === 'string' ? args.brief.trim() : '';
    const creating = startExternal(this.host, {
      cwd: caller.cwd,
      firstBrief: brief,
      client: caller.client,
      permissionCeiling: ceiling,
    }).then(async (rt) => {
      await this.seat(rt, caller);
      return rt;
    });
    caller.creating = creating;
    return creating.finally(() => {
      caller.creating = null;
    });
  }

  private assertCapacity(): void {
    const awake = Array.from(this.host.runtimes.values()).filter((rt) => isExternalSwarm(rt)).length;
    if (awake >= MAX_EXTERNAL_SWARMS) {
      throw new SwarmError('STATE_CONFLICT', `Agent Mesh already runs ${awake} externally started swarms (limit ${MAX_EXTERNAL_SWARMS}); wait for one to finish or close one in the panel first.`);
    }
  }

  private notify(rt: SwarmRuntime): void {
    for (const wake of Array.from(this.seats.get(rt)?.notifiers ?? [])) wake();
  }

  private blockedOnApproval(rt: SwarmRuntime): Array<{ member: string; title: string }> {
    return approvalsOf(this.host, rt).map(({ member, title }) => ({ member, title }));
  }

  private roster(rt: SwarmRuntime): Array<{ name: string; adapterId: string; state: string }> {
    return rt.store
      .listMembers()
      .filter((member) => member.name !== SWARM_COORDINATOR_NAME)
      .map((member) => ({ name: member.name, adapterId: member.adapterId, state: member.state }));
  }

  private async wait(ctx: SwarmMcpMemberContext, input: SwarmMcpWaitInput, hungUp: () => boolean): Promise<unknown> {
    const rt = this.host.runtimes.get(ctx.swarmId);
    const seat = rt ? this.seats.get(rt) : undefined;
    if (!rt || !seat) throw new Error('Your swarm is no longer running.');
    // swarm_wait closes the open wake="all" batch: dispatches before it share one delivery, later
    // ones start a new batch, even when this call times out with nothing delivered.
    rt.members.ensure(SWARM_COORDINATOR_NAME).endWakeRound();
    const deadline = this.now() + waitHoldMs(input);
    for (;;) {
      const blocked = this.blockedOnApproval(rt);
      // Never hand anything to a request whose client is gone: it would count as received.
      if (hungUp()) throw new Error('The client dropped this swarm_wait.');
      if (seat.mailbox.size > 0) {
        const deliveries = seat.mailbox.take();
        return {
          status: 'delivered',
          deliveries,
          roster: this.roster(rt),
          ...(blocked.length > 0 ? { blockedOnApproval: blocked } : {}),
        };
      }
      if (rt.closing || !this.host.runtimes.has(rt.id)) throw new Error('Your swarm stopped (closed in the panel, or the host is shutting down). Call swarm_status.');
      if (!inFlight(rt)) {
        const interrupted = interruptedMembers(rt);
        return {
          status: 'idle',
          roster: this.roster(rt),
          ...(interrupted.length > 0 ? { interrupted } : {}),
          boardHeadSeq: rt.store.readSwarmRecord().boardHeadSeq,
          nextStep:
            'Nothing is running or scheduled, so nothing more will arrive. Post or spawn to continue; swarm_read_board shows what was said before.',
        };
      }
      const remaining = deadline - this.now();
      if (remaining <= 0) {
        return {
          status: 'timeout',
          roster: this.roster(rt),
          ...silenceView(silentMembers(this.host, rt, new Set(blocked.map(({ member }) => member)), this.now())),
          ...(blocked.length > 0 ? { blockedOnApproval: blocked } : {}),
          ...this.waitCommandOf(rt),
          nextStep: 'Members are still working. Run waitCommand in a background shell and collect once it exits; without a shell, call swarm_wait again later.',
        };
      }
      await nextChange(seat, remaining);
    }
  }

  /**
   * Puts swarms to sleep whose coordinator left (after a grace) or went quiet. Running work, also
   * a worker waiting for an approval, always finishes first. Runs on a timer.
   */
  async sweep(): Promise<void> {
    const now = this.now();
    for (const caller of Array.from(this.callers.values())) {
      // A killed client sends no close notice; its process id tells.
      if (caller.closedAt === null && caller.pid !== null && !processAlive(caller.pid)) caller.closedAt = now;
      const gone = caller.closedAt !== null && now - caller.closedAt > EXTERNAL_CLOSE_GRACE_MS;
      const rt = this.ownedRuntime(caller);
      if (!rt) {
        if (gone) this.callers.delete(caller.id);
        continue;
      }
      const lastActivity = Math.max(caller.lastSeen, Date.parse(rt.store.readSwarmRecord().updatedAt));
      if (inFlight(rt) || !(gone || now - lastActivity > EXTERNAL_IDLE_TTL_MS)) continue;
      await this.hibernate(rt.id).catch((error: unknown) => {
        this.host.emitWarning(rt.id, `Could not put the swarm of external caller ${caller.client} to sleep: ${errorMessage(error)}`);
      });
    }
  }
}
