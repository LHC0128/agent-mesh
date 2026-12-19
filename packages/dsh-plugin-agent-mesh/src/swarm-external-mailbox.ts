import * as fs from 'node:fs/promises';
import { writeFileAtomically } from '@agent-mesh/swarm';
import { errorCode, errorMessage, isRecord, parseJson } from '@agent-mesh/wire';

/** What happened to a member's own conversation when an external post had to start it again. */
export interface ExternalMemberStart {
  member: string;
  /** `restored`: same conversation. `new`: empty context. `unavailable`: it did not start. */
  context: 'restored' | 'new' | 'unavailable' | 'starting';
  detail?: string;
}

/**
 * What an external coordinator receives for one coordinator wake: the board delta the kernel
 * handed to that turn, without the ACP prompt framing (protocol, charter) that only
 * makes sense for a mesh-hosted agent.
 */
export interface ExternalDelivery {
  fromSeq: number;
  toSeq: number;
  messages: ExternalMessage[];
  joinCompletions?: Array<{ memberName: string; outcome: string; detail: string | null }>;
  folded?: { count: number; seqRange: [number, number] | null };
  memberStarts?: ExternalMemberStart[];
  deliveredAt: string;
  /** Handed out before without a confirmation: the coordinator may know these sequences already. */
  maybeSeen?: true;
}

export interface ExternalMessage {
  seq: number;
  sender: string | null;
  kind: string;
  priority: string;
  mentions: string[];
  replyToSeq: number | null;
  /** The worker's own verdict on its task, when it stated one. */
  outcome?: 'succeeded' | 'failed';
  body: string;
}

/** The external CLI process that coordinates (or last coordinated) a swarm. */
export interface ExternalOwner {
  callerId: string;
  client: string;
  /** Process id of its bridge; null for a bridge that does not report one. */
  pid: number | null;
  seenAt: string;
  /** Set by its close notice until it calls again. */
  leftAt?: string;
}

interface Sidecar {
  owner: ExternalOwner | null;
  deliveries: ExternalDelivery[];
}

const SIDECAR_VERSION = 1;

/** Sidecar of `swarm_<id>.json`; its name never matches the state-file scans. */
function sidecarPath(stateFilePath: string): string {
  return stateFilePath.replace(/\.json$/, '.external.json');
}

function isDelivery(value: unknown): value is ExternalDelivery {
  return isRecord(value) && typeof value.fromSeq === 'number' && typeof value.toSeq === 'number' &&
    Array.isArray(value.messages);
}

function isOwner(value: unknown): value is ExternalOwner {
  return isRecord(value) && typeof value.callerId === 'string' && typeof value.client === 'string' &&
    (value.pid === null || typeof value.pid === 'number') && typeof value.seenAt === 'string';
}

/** A swarm without a sidecar (or created before sidecars existed) has no owner and nothing pending. */
export async function readExternalSidecar(stateFilePath: string): Promise<Sidecar> {
  const filePath = sidecarPath(stateFilePath);
  let raw: string;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return { owner: null, deliveries: [] };
    throw error;
  }
  const saved = parseJson(raw);
  if (!isRecord(saved) || saved.version !== SIDECAR_VERSION || !Array.isArray(saved.deliveries) ||
      !saved.deliveries.every(isDelivery) || !(saved.owner === null || isOwner(saved.owner))) {
    throw new Error(`Unknown format in ${filePath}`);
  }
  return { owner: saved.owner, deliveries: saved.deliveries };
}

/**
 * Deliveries the external coordinator has not confirmed yet, kept beside the swarm state file so a
 * disconnect, a hibernation or a host restart cannot lose them. `take` hands them out; only the
 * next call of the same caller confirms them, so a lost answer is delivered again, never dropped.
 */
export class ExternalMailbox {
  private handedOut: ExternalDelivery[] = [];
  private writes: Promise<void> = Promise.resolve();

  private constructor(
    private readonly filePath: string,
    private current: Sidecar,
    private readonly report: (message: string) => void,
  ) {}

  static async open(stateFilePath: string, report: (message: string) => void): Promise<ExternalMailbox> {
    let saved: Sidecar = { owner: null, deliveries: [] };
    try {
      saved = await readExternalSidecar(stateFilePath);
    } catch (error) {
      // The board still holds every message: an unreadable sidecar must not block the swarm.
      report(`Uncollected external deliveries are unreadable, read the board instead: ${errorMessage(error)}`);
    }
    for (const delivery of saved.deliveries) delivery.maybeSeen = true;
    return new ExternalMailbox(sidecarPath(stateFilePath), saved, report);
  }

  get owner(): ExternalOwner | null {
    return this.current.owner;
  }

  get size(): number {
    return this.current.deliveries.length;
  }

  /** Pending deliveries this owner was not handed yet. */
  get unseen(): ExternalDelivery[] {
    return this.current.deliveries.filter((delivery) => !this.handedOut.includes(delivery));
  }

  /** Highest board sequence a pending delivery already covers. */
  get coveredSeq(): number {
    return this.current.deliveries.reduce((max, delivery) => Math.max(max, delivery.toSeq), 0);
  }

  /** A new owner starts with everything unconfirmed, including what the previous one was handed. */
  setOwner(owner: ExternalOwner): Promise<void> {
    if (this.current.owner?.callerId !== owner.callerId) {
      for (const delivery of this.handedOut) delivery.maybeSeen = true;
      this.handedOut = [];
    }
    this.current.owner = owner;
    return this.save();
  }

  /** Resolves once the delivery is on disk; a failed write keeps it in memory and is reported. */
  add(delivery: ExternalDelivery): Promise<void> {
    this.current.deliveries.push(delivery);
    return this.save();
  }

  /** Everything pending. It stays pending until `confirm`. */
  take(): ExternalDelivery[] {
    this.handedOut = [...this.current.deliveries];
    return this.handedOut;
  }

  /** The owner called again, so it received what the last `take` handed out. */
  confirm(seenAt: string): Promise<void> {
    if (this.current.owner) {
      this.current.owner.seenAt = seenAt;
      delete this.current.owner.leftAt;
    }
    if (this.handedOut.length === 0) return Promise.resolve();
    const seen = new Set(this.handedOut);
    this.handedOut = [];
    this.current.deliveries = this.current.deliveries.filter((delivery) => !seen.has(delivery));
    return this.save();
  }

  markLeft(leftAt: string): Promise<void> {
    if (this.current.owner) this.current.owner.leftAt = leftAt;
    return this.save();
  }

  save(): Promise<void> {
    this.writes = this.writes.then(async () => {
      try {
        await writeFileAtomically(this.filePath, JSON.stringify({ version: SIDECAR_VERSION, ...this.current }));
      } catch (error) {
        this.report(`Could not save uncollected deliveries to ${this.filePath}: ${errorMessage(error)}`);
      }
    });
    return this.writes;
  }
}
