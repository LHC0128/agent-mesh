import type { AcpStartupStage } from '@agent-mesh/acp-core';

export type StartupPriority = 'interactive' | 'swarm' | 'warm';

export interface StartupLimits {
  maxConcurrent?: number;
  maxPerAdapter?: number;
}

type Stage = 'queued' | 'starting' | AcpStartupStage;
type Launch<T> = (mark: (stage: AcpStartupStage) => void) => Promise<T>;
type Outcome = 'succeeded' | 'failed' | 'cancelled';

interface Trace {
  id: number;
  adapter: string;
  priority: StartupPriority;
  swarmId?: string;
  memberName?: string;
  stage: Stage;
  stageMs: Partial<Record<Stage, number>>;
  elapsedMs: number;
}

class StartupTrace {
  private readonly since = performance.now();
  private changed = this.since;
  private stage: Stage = 'queued';
  private readonly times: Trace['stageMs'] = {};

  constructor(private readonly identity: Omit<Trace, 'stage' | 'stageMs' | 'elapsedMs'>) {}

  mark = (stage: Stage): void => {
    const now = performance.now();
    this.times[this.stage] = Math.round(now - this.changed);
    this.changed = now;
    this.stage = stage;
  };

  snapshot(): Trace {
    const now = performance.now();
    return { ...this.identity, stage: this.stage, elapsedMs: Math.round(now - this.since),
      stageMs: { ...this.times, [this.stage]: Math.round(now - this.changed) } };
  }
}

interface Ticket {
  trace: StartupTrace;
  adapter: string;
  priority: StartupPriority;
  start(): void;
  reject(error: Error): void;
}

const rank = { interactive: 0, swarm: 1, warm: 2 };

function limit(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error('Startup concurrency must be a positive integer.');
  }
  return value;
}

/** One budget per mesh, held only during native startup. Never wait on a warm claim
 * with a permit held: the warm itself may still be queued for that same permit. */
export class StartupScheduler {
  private readonly maxConcurrent: number;
  private readonly maxPerAdapter: number;
  private readonly queue: Ticket[] = [];
  private readonly running = new Map<string, number>();
  private readonly active = new Set<StartupTrace>();
  private readonly recent: Array<Trace & { outcome: Outcome }> = [];
  private sequence = 0;
  private disposed = false;

  private scheduled = false;

  constructor(limits: StartupLimits = {}, private readonly onChange?: () => void) {
    this.maxConcurrent = limit(limits.maxConcurrent ?? 4);
    this.maxPerAdapter = limit(limits.maxPerAdapter ?? 3);
  }

  // Publish only settled state: a release can immediately admit several queued tickets.
  changed(): void {
    if (!this.onChange || this.scheduled || this.disposed) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      if (!this.disposed) this.onChange?.();
    });
  }

  /** Speculative UI hints may use spare capacity only, never the last foreground permit. */
  canPrewarm(adapter: string): boolean {
    return !this.disposed && !this.queue.length &&
      this.active.size < Math.max(1, this.maxConcurrent - 1) &&
      (this.running.get(adapter) ?? 0) < Math.max(1, this.maxPerAdapter - 1);
  }

  stats() {
    const queued = { interactive: 0, swarm: 0, warm: 0 };
    for (const ticket of this.queue) queued[ticket.priority]++;
    return {
      active: this.active.size, queued, maxConcurrent: this.maxConcurrent, maxPerAdapter: this.maxPerAdapter,
      running: Array.from(this.active, (trace) => trace.snapshot()),
      waiting: this.queue.slice(0, 50).map(({ adapter, trace }) => ({
        ...trace.snapshot(),
        blockedBy: (this.running.get(adapter) ?? 0) >= this.maxPerAdapter ? 'adapter_limit' : 'global_limit',
      })),
      omitted: Math.max(0, this.queue.length - 50),
      recent: this.recent.map((item) => ({ ...item, stageMs: { ...item.stageMs } })),
    };
  }

  private record(trace: StartupTrace, outcome: Outcome): void {
    this.recent.unshift({ ...trace.snapshot(), outcome });
    if (this.recent.length > 12) this.recent.pop();
    this.changed();
  }

  run<T>(adapter: string, priority: StartupPriority, launch: Launch<T>, signal?: AbortSignal,
    metadata?: Record<string, unknown>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (this.disposed) throw new Error('Startup scheduler disposed.');
      signal?.throwIfAborted();
      const trace = new StartupTrace({
        id: ++this.sequence, adapter, priority,
        ...(typeof metadata?.swarmId === 'string' ? { swarmId: metadata.swarmId } : {}),
        ...(typeof metadata?.memberName === 'string' ? { memberName: metadata.memberName } : {}),
      });
      const abort = () => {
        const index = this.queue.indexOf(ticket);
        if (index < 0) return;
        this.queue.splice(index, 1);
        this.record(trace, 'cancelled');
        reject(signal?.reason);
      };
      const detach = () => signal?.removeEventListener('abort', abort);
      const ticket: Ticket = {
        adapter, priority, trace,
        reject: (error) => { detach(); this.record(trace, 'cancelled'); reject(error); },
        start: () => {
          detach();
          trace.mark('starting');
          this.active.add(trace);
          this.running.set(adapter, (this.running.get(adapter) ?? 0) + 1);
          void this.execute(ticket, launch, signal).then(resolve, reject);
        },
      };
      signal?.addEventListener('abort', abort, { once: true });
      this.queue.push(ticket);
      this.changed();
      this.pump();
    });
  }

  private async execute<T>({ adapter, trace }: Ticket, launch: Launch<T>, signal?: AbortSignal): Promise<T> {
    try {
      const result = await launch((stage) => {
        trace.mark(stage);
        this.changed();
      });
      this.record(trace, 'succeeded');
      return result;
    } catch (error) {
      this.record(trace, signal?.aborted ? 'cancelled' : 'failed');
      throw error;
    } finally {
      this.active.delete(trace);
      const remaining = (this.running.get(adapter) ?? 1) - 1;
      if (remaining) this.running.set(adapter, remaining);
      else this.running.delete(adapter);
      this.pump();
    }
  }

  private pump(): void {
    while (this.active.size < this.maxConcurrent) {
      // FIFO within each class; skip saturated adapters rather than blocking other CLIs.
      let next: Ticket | undefined;
      for (const ticket of this.queue) {
        if ((this.running.get(ticket.adapter) ?? 0) >= this.maxPerAdapter) continue;
        if (!next || rank[ticket.priority] < rank[next.priority]) next = ticket;
      }
      if (!next) return;
      this.queue.splice(this.queue.indexOf(next), 1);
      next.start();
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const ticket of this.queue.splice(0)) {
      ticket.reject(new Error('Startup scheduler disposed.'));
    }
  }
}
