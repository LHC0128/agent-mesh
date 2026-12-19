import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SWARM_COORDINATOR_NAME } from '@agent-mesh/swarm';
import { defaultExternalGatewayFile, type SwarmWatchReply } from '@agent-mesh/swarm-mcp';
import { errorMessage } from '@agent-mesh/wire';

import { inFlight, type ExternalSwarmDirectory } from './swarm-external-directory.js';
import type { ExternalDelivery, ExternalMailbox } from './swarm-external-mailbox.js';
import { silentMembers } from './swarm-external-silence.js';
import type { SwarmHost } from './swarm-host.js';
import type { SwarmRuntime } from './swarm-types.js';

/** Tells a background shell that an external swarm needs its coordinator, without handing out anything. */

const HOLD_MAX_SECONDS = 50;
const RECHECK_MS = 500;

/** The connection between one live external swarm and whoever coordinates it. */
export interface ExternalSeat {
  mailbox: ExternalMailbox;
  notifiers: Set<() => void>;
}

/** Resolves on the next delivery or stop, at the latest after `ms`. */
export function nextChange(seat: ExternalSeat | undefined, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      seat?.notifiers.delete(done);
      resolve();
    };
    const timer = setTimeout(done, Math.min(ms, RECHECK_MS));
    seat?.notifiers.add(done);
  });
}

/** Members of a live swarm whose tool call waits for the user. */
export function approvalsOf(host: SwarmHost, rt: SwarmRuntime): Array<{ id: string; member: string; title: string }> {
  const owners = new Map<string, string>();
  for (const member of rt.store.listMembers()) {
    const sessionId = rt.members.sessionOf(member.name) ?? member.sessionId;
    if (sessionId) owners.set(sessionId, member.name);
  }
  return host.service
    .listPendingApprovals()
    .flatMap(({ id, sessionId, title }) => {
      const member = owners.get(sessionId);
      return member === undefined ? [] : [{ id, member, title }];
    });
}

/** The bundled bridge script; forward slashes work in every shell, also inside double quotes. */
export function bridgeScript(): string | null {
  try {
    const entry = fileURLToPath(import.meta.resolve('@agent-mesh/swarm-mcp'));
    return path.join(path.dirname(entry), 'cli-mcp-bridge.js').replace(/\\/g, '/');
  } catch (error) {
    if (error instanceof Error) return null;
    throw error;
  }
}

/** The command line for a coordinator's background shell. It names the token's file at most. */
export function waitCommand(swarmId: string, discoveryFile: string | null): string | null {
  const script = bridgeScript();
  if (!script || !discoveryFile) return null;
  const standard = path.resolve(discoveryFile) === path.resolve(defaultExternalGatewayFile({}));
  return `node "${script}" wait ${swarmId} --max-seconds 3600${standard ? '' : ` --gateway-file "${discoveryFile.replace(/\\/g, '/')}"`}`;
}

function senders(deliveries: readonly ExternalDelivery[]): string {
  const names = new Set(deliveries.flatMap((delivery) => [
    ...delivery.messages.map((message) => message.sender ?? 'host'),
    ...(delivery.joinCompletions ?? []).map((completion) => completion.memberName),
    ...(delivery.memberStarts ?? []).map((start) => start.member),
  ]));
  return Array.from(names).join(', ') || 'the swarm';
}

/** What uncollected deliveries mean for the coordinator; null when there are none. */
function classify(swarmId: string, deliveries: readonly ExternalDelivery[]): Pick<SwarmWatchReply, 'state' | 'line'> | null {
  if (deliveries.length === 0) return null;
  const urgent = deliveries.flatMap((delivery) => delivery.messages)
    .filter((message) => message.kind === 'question' || message.kind === 'blocker');
  if (urgent.length > 0) {
    return { state: 'question', line: `${swarmId}: ${urgent[0]?.kind} from ${urgent[0]?.sender ?? 'host'}. Read it with swarm_wait.` };
  }
  const failed = deliveries.flatMap((delivery) => [
    ...delivery.messages.filter((message) => message.outcome === 'failed').map((message) => message.sender ?? 'host'),
    ...(delivery.joinCompletions ?? []).filter((completion) => completion.outcome === 'failed').map((completion) => completion.memberName),
  ]);
  return failed.length > 0
    ? { state: 'failed', line: `${swarmId}: ${Array.from(new Set(failed)).join(', ')} could not finish the task. Read why with swarm_wait.` }
    : { state: 'result', line: `${swarmId}: new from ${senders(deliveries)}. Collect it with swarm_wait.` };
}

export interface WatchInput {
  swarmId: string;
  holdMs: number;
  ignore: ReadonlySet<string>;
}

export function parseWatchInput(params: Record<string, unknown> | undefined): WatchInput {
  const { swarm_id: swarmId, hold_seconds: hold, ignore: ignored } = params ?? {};
  if (typeof swarmId !== 'string' || typeof hold !== 'number' || !Number.isFinite(hold) || !Array.isArray(ignored)) {
    throw new Error('swarm_id, hold_seconds and ignore are required.');
  }
  return {
    swarmId,
    holdMs: Math.min(HOLD_MAX_SECONDS, Math.max(0, hold)) * 1000,
    ignore: new Set(ignored.map(String)),
  };
}

/** Long poll of one swarm. Consumes no delivery and counts as no activity of the coordinator. */
export async function watchSwarm(
  options: {
    host: SwarmHost;
    directory: ExternalSwarmDirectory;
    seatOf: (rt: SwarmRuntime) => ExternalSeat | undefined;
    now: () => number;
  },
  input: WatchInput,
  hungUp: () => boolean,
): Promise<SwarmWatchReply> {
  const { swarmId } = input;
  const deadline = options.now() + input.holdMs;
  for (;;) {
    const rt = options.host.runtimes.get(swarmId);
    if (!rt || rt.closing) {
      try {
        const { status, deliveries } = await options.directory.atRest(swarmId);
        const waiting = status === 'closed' ? null : classify(swarmId, deliveries);
        return { attention: [], ...(waiting ?? {
          state: 'stopped',
          line: status === 'closed'
            ? `${swarmId} was closed in the Agent Mesh panel.`
            : `${swarmId} is asleep (idle, or the host restarted): nothing is running. Any swarm tool call wakes it again.`,
        }) };
      } catch (error) {
        return { state: 'unknown', line: errorMessage(error), attention: [] };
      }
    }
    const seat = options.seatOf(rt);
    const approvals = approvalsOf(options.host, rt);
    const fresh = approvals.find(({ id }) => !input.ignore.has(id));
    const silent = silentMembers(options.host, rt, new Set(approvals.map(({ member }) => member)), options.now());
    const attention = [...approvals, ...silent].map(({ id }) => id);
    const pending = classify(swarmId, seat ? seat.mailbox.unseen : (await options.directory.atRest(swarmId)).deliveries);
    if (pending?.state === 'question') return { ...pending, attention };
    if (fresh) {
      return {
        state: 'approval',
        line: `${swarmId}: ${fresh.member} waits for the user to approve "${fresh.title.replace(/\s+/g, ' ').slice(0, 120)}" in the Agent Mesh panel. Tell the user, then run this command again with --seen.`,
        attention,
      };
    }
    if (pending) return { ...pending, attention };
    const quiet = silent.find(({ id }) => !input.ignore.has(id));
    if (quiet) {
      const tool = quiet.runningTool ? ` while "${quiet.runningTool}" is still running` : '';
      return {
        state: 'silent',
        line: `${swarmId}: ${quiet.member} sent nothing for ${quiet.silentMinutes} minutes${tool}. If a long command explains it, run this command again with --seen; if it hangs, swarm_retire and swarm_restart it.`,
        attention,
      };
    }
    const roster = rt.store.listMembers().filter(({ name }) => name !== SWARM_COORDINATOR_NAME)
      .map(({ name, state }) => `${name} ${rt.members.phaseOf(name) === 'starting' ? 'starting' : state === 'waiting' ? 'idle' : state}`).join(', ');
    if (!inFlight(rt)) return { state: 'finished', line: `${swarmId}: nothing is running and nothing is uncollected (${roster}).`, attention };
    const remaining = deadline - options.now();
    if (remaining <= 0 || hungUp()) return { state: 'working', line: `${swarmId}: still working (${roster}).`, attention };
    await nextChange(seat, remaining);
  }
}
