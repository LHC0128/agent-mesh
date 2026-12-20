import { hasPendingSwarmWake } from '@agent-mesh/swarm';
import { errorMessage } from '@agent-mesh/wire';

import type { MeshEvent } from './service-contracts.js';
import type { SwarmHost } from './swarm-host.js';
import type { SwarmEvent, SwarmRuntime } from './swarm-types.js';

const IDLE_MS = 30 * 60 * 1000;
/** Re-check cadence when auto-hibernation is deferred because a member still has live background child processes. */
const BG_RECHECK_MS = 60 * 1000;

function busy(rt: SwarmRuntime): boolean {
  return Boolean(rt.closing || rt.shutdownPromise || rt.turns.size || rt.members.hasPendingWork());
}

/** Runtime identity matters: an explicit resume can mount the same swarm id again. */
export class SwarmIdle {
  private readonly timers = new Map<SwarmRuntime, NodeJS.Timeout>();
  private disposed = false;

  constructor(
    private readonly host: SwarmHost,
    private readonly hibernate: (swarmId: string) => Promise<unknown>,
  ) {}

  onSwarm(event: SwarmEvent): void {
    if (event.type === 'swarm_inbox' || event.type === 'swarm_warning') return;
    const rt = this.host.runtimes.get(event.swarmId);
    if (rt) this.refresh(rt);
  }

  onMesh(event: MeshEvent): void {
    // A direct prompt to the coordinator can run outside the swarm turn scheduler.
    let id: string;
    switch (event.type) {
      case 'approval_requested': id = event.approval.sessionId; break;
      case 'approval_resolved':
      case 'session_status':
      case 'session_closed': id = event.sessionId; break;
      default: return;
    }
    for (const rt of this.host.runtimes.values()) {
      if (rt.coordinatorSessionId === id || rt.members.hasSession(id)) {
        this.refresh(rt);
      }
    }
  }

  /** Scheduler notifications are global. Never extend a different idle team's deadline. */
  reconcile(): void {
    if (this.disposed) return;
    for (const rt of this.timers.keys()) {
      if (this.host.runtimes.get(rt.id) !== rt || busy(rt)) this.cancel(rt);
    }
    for (const rt of this.host.runtimes.values()) {
      if (!this.timers.has(rt)) this.refresh(rt);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const rt of this.timers.keys()) this.cancel(rt);
  }

  private cancel(rt: SwarmRuntime): void {
    const timer = this.timers.get(rt);
    if (timer === undefined) return;
    clearTimeout(timer);
    this.timers.delete(rt);
  }

  private eligible(rt: SwarmRuntime): boolean {
    if (this.disposed || this.host.isDisposed() || busy(rt)) return false;
    if (this.host.runtimes.get(rt.id) !== rt) return false;
    if (rt.store.readSwarmRecord().status !== 'active') return false;
    const sessions = new Set(rt.members.sessions.values());
    if (rt.coordinatorSessionId) sessions.add(rt.coordinatorSessionId);
    for (const member of rt.store.listMembers()) {
      if (member.state === 'stopped' || member.state === 'killed' || member.state === 'failed') continue;
      if (member.state !== 'waiting' || hasPendingSwarmWake(member)) return false;
      if (member.sessionId) sessions.add(member.sessionId);
    }
    // Mounted but never started: it holds no process, so there is nothing to put to sleep.
    if (sessions.size === 0) return false;
    if (this.host.service.listPendingApprovals().some(a => sessions.has(a.sessionId))) return false;
    for (const id of sessions) {
      const view = this.host.service.getSession(id, { includeEvents: false });
      if (view?.phase !== 'ready') return false;
    }
    return true;
  }

  private sessionIdsOf(rt: SwarmRuntime): string[] {
    const sessions = new Set(rt.members.sessions.values());
    if (rt.coordinatorSessionId) sessions.add(rt.coordinatorSessionId);
    for (const member of rt.store.listMembers()) {
      if (member.state === 'stopped' || member.state === 'killed' || member.state === 'failed') continue;
      if (member.sessionId) sessions.add(member.sessionId);
    }
    return [...sessions];
  }

  private async hasBackgroundProcesses(rt: SwarmRuntime): Promise<boolean> {
    if (typeof this.host.service.listBackgroundProcesses !== 'function') return false;
    const ids = this.sessionIdsOf(rt);
    if (ids.length === 0) return false;
    const bySession = await this.host.service.listBackgroundProcesses(ids, { force: true });
    return ids.some((id) => (bySession[id]?.length ?? 0) > 0);
  }

  private schedule(rt: SwarmRuntime, delayMs: number): void {
    const timer = setTimeout(() => {
      if (this.timers.get(rt) !== timer) return;
      this.timers.delete(rt);
      void this.expire(rt).catch((error) =>
        this.host.emitWarning(rt.id, `Idle hibernation check failed: ${errorMessage(error)}`),
      );
    }, delayMs);
    timer.unref();
    this.timers.set(rt, timer);
  }

  private refresh(rt: SwarmRuntime): void {
    this.cancel(rt);
    try {
      if (!this.eligible(rt)) return;
      this.schedule(rt, IDLE_MS);
    } catch (error) {
      this.host.service.reportCleanupFailure(`swarm-idle-check:${rt.id}`, error);
    }
  }

  private async expire(rt: SwarmRuntime): Promise<void> {
    try {
      if (!this.eligible(rt)) return;
      // Never auto-hibernate while the coordinator or any worker still owns a live background
      // child process (e.g. pytest / dev server / build watcher launched in the background).
      if (typeof this.host.service.listBackgroundProcesses === 'function') {
        if (await this.hasBackgroundProcesses(rt)) {
          if (!this.disposed && !this.timers.has(rt) && this.eligible(rt)) {
            this.schedule(rt, BG_RECHECK_MS);
          }
          return;
        }
        // Re-check synchronously after the async OS scan before handing off to hibernate.
        if (!this.eligible(rt)) return;
      }
      await this.hibernate(rt.id);
    } catch (error) {
      this.host.service.reportCleanupFailure(`swarm-idle-hibernate:${rt.id}`, error);
    }
  }
}

interface IdleWaiter {
  promise: Promise<void>;
  cancel: () => void;
}

/** What waiting for one member needs from the host: cancelling its turn and reporting failures. */
export interface MemberIdleHooks {
  cancel(sessionId: string): Promise<void>;
  reportCleanupFailure(scope: string, error: unknown): void;
  notifyIdleChanged(): void;
}

/**
 * Event-driven waits on swarm settlement. Every scheduler change calls `notify()`, which wakes all
 * waiters so they re-check; a waiter registers before it checks, so no change can be missed.
 */
export class SwarmIdleWaiters {
  private readonly waiters = new Set<() => void>();

  constructor(private readonly runtimes: ReadonlyMap<string, SwarmRuntime>) {}

  notify(): void {
    for (const notify of [...this.waiters]) notify();
  }

  /**
   * Waits until no turn is running and no wake timer is pending. Resolves as soon as the swarm
   * settles, and throws instead of silently giving up on a timeout.
   */
  async untilSettled(swarmId: string | undefined, timeoutMs: number): Promise<void> {
    const deadline = timeoutMs > 0 ? Date.now() + timeoutMs : null;
    for (;;) {
      const waiter = this.create(deadline, timeoutMs);
      if (this.isSettled(swarmId)) {
        waiter.cancel();
        return;
      }
      await waiter.promise;
    }
  }

  /** Drops the member's pending wake, cancels its running turn and waits for that turn to settle. */
  async untilMemberIdle(rt: SwarmRuntime, memberName: string, hooks: MemberIdleHooks): Promise<void> {
    const member = rt.members.peek(memberName);
    if (!member) return;
    if (member.disarm()) hooks.notifyIdleChanged();
    if (!member.inTurn) return;
    const activeSessionId = rt.members.sessionOf(memberName);
    if (activeSessionId) {
      await hooks
        .cancel(activeSessionId)
        .catch((error) => hooks.reportCleanupFailure('cancel-member-turn', error));
    }
    while (member.inTurn) {
      const waiter = this.create(Date.now() + 15_000, 15_000);
      if (!member.inTurn) {
        waiter.cancel();
        break;
      }
      await waiter.promise;
    }
  }

  private isSettled(swarmId?: string): boolean {
    const runtimes = swarmId
      ? [this.runtimes.get(swarmId)].filter((rt): rt is SwarmRuntime => Boolean(rt))
      : Array.from(this.runtimes.values());
    return runtimes.every(
      (rt) => rt.turns.size === 0 && !rt.members.anyDelivering() && rt.members.count('working', 'draining', 'scheduled', 'starting') === 0,
    );
  }

  private create(deadline: number | null, timeoutMs: number): IdleWaiter {
    let finish: (action: 'resolve' | 'reject') => void = () => {};
    const promise = new Promise<void>((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const notify = (): void => finish('resolve');
      finish = (action) => {
        this.waiters.delete(notify);
        if (timer) clearTimeout(timer);
        if (action === 'resolve') {
          resolve();
          return;
        }
        reject(
          new Error(
            `Swarm did not settle within ${timeoutMs}ms: a turn is still running or a wake is still pending.`,
          ),
        );
      };
      if (deadline !== null) {
        timer = setTimeout(() => finish('reject'), Math.max(0, deadline - Date.now()));
        timer.unref();
      }
      this.waiters.add(notify);
    });
    return { promise, cancel: () => finish('resolve') };
  }
}
