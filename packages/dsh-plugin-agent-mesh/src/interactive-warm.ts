import { onSettled } from '@agent-mesh/wire';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import {
  normalizeAcpCwd,
  type AcpLaunchSpec,
  type AcpPrewarmedSession,
  type AcpWarmPool,
  type ManagedAcpSession,
} from '@agent-mesh/acp-core';

import type { CapabilityRecordInput } from './capability-cache.js';
import { extractAdapterFeatures } from './session-controls.js';
import { SessionAttachments } from './session-attachments.js';
import { budgets, WarmDemand, type WarmMode } from './warm-policy.js';
import type { SessionMcpProvider } from './service-contracts.js';

/** Background interactive warm slots: warming one `inherit` session per adapter+cwd pair so the
 * user's first prompt can adopt a ready process. The service owns the pool and disposal flag;
 * this coordinator only owns slot state and the claim race. */
export interface InteractiveWarmDeps {
  enableElicitation(adapter: string): boolean;
  mode(): WarmMode;
  canPrewarm(adapter: string): boolean;
  changed(): void;
  isDisposed(): boolean;
  isAdapterEnabled(adapterId: string): boolean;
  resolveLaunchSpec(adapterId: string): AcpLaunchSpec | undefined;
  listSessions(): ManagedAcpSession[];
  warm(request: import('./service-contracts.js').MeshWarmRequest): Promise<AcpPrewarmedSession>;
  pool: Pick<AcpWarmPool, 'acquire' | 'onEvent' | 'destroy'>;
  sessionMcpProviders: ReadonlySet<SessionMcpProvider>;
  recordCapabilities(adapterId: string, caps: CapabilityRecordInput): void;
  reportCleanupFailure(scope: string, error: unknown): void;
}

interface InteractiveWarmSlot {
  adapter: string;
  retired?: boolean;
  timer?: ReturnType<typeof setTimeout>;
  expiresAt?: number;
  key: string;
  cwd: string;
  ready: Promise<AcpPrewarmedSession | null>;
  entry: AcpPrewarmedSession | null;
  attachments?: SessionAttachments;
}

export class InteractiveWarmCoordinator {
  private readonly demand = new WarmDemand();
  private readonly retiring = new Set<Promise<void>>();
  private readonly slots = new Map<string, InteractiveWarmSlot>();

  private readonly unsubscribe: () => void;

  constructor(private readonly deps: InteractiveWarmDeps) {
    this.unsubscribe = deps.pool.onEvent((event) => {
      if (event.type !== 'destroyed') return;
      const slot = this.slots.get(this.key(event.adapterId, event.cwd));
      if (slot?.entry?.entryId === event.entryId) this.discardSlot(slot);
    });
  }

  private key(adapterId: string, cwd: string): string {
    return `${adapterId}\u0000${normalizeAcpCwd(cwd)}`;
  }

  stats() {
    const mode = this.deps.mode();
    const slots = [...this.slots.values()];
    const idle = slots.flatMap(({ entry, adapter, expiresAt }) =>
      entry?.state === 'idle' && expiresAt ? [{ adapter, idleMs: Math.max(0, Date.now() - entry.warmedAt),
        retentionMs: expiresAt - entry.warmedAt }] : []);
    return { mode, limit: budgets[mode], warming: slots.filter((slot) => !slot.entry).length, idle,
      hits: this.demand.hits, misses: this.demand.misses };
  }

  private retire(slot: InteractiveWarmSlot): void {
    slot.retired = true;
    this.discardSlot(slot);
    if (slot.entry?.state !== 'idle') return;
    const cleanup = this.deps.pool.destroy(slot.entry).catch((error) =>
      this.deps.reportCleanupFailure('retire-interactive-warm', error),
    );
    this.retiring.add(cleanup);
    onSettled(cleanup, () => this.retiring.delete(cleanup));
  }

  private schedule(slot: InteractiveWarmSlot): void {
    if (this.slots.get(slot.key) !== slot || slot.entry?.state !== 'idle') return;
    clearTimeout(slot.timer);
    slot.expiresAt = slot.entry.warmedAt + this.demand.retentionMs(slot.adapter, this.deps.mode());
    const remaining = slot.expiresAt - Date.now();
    if (remaining <= 0) return this.retire(slot);
    slot.timer = setTimeout(() => {
      if (this.slots.get(slot.key) === slot) this.retire(slot);
    }, remaining);
    slot.timer.unref();
  }

  private ranked() {
    return [...this.slots.values()].sort((a, b) =>
      (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity));
  }

  /**
   * Evicts the oldest idle interactive warm slot (optionally matching `adapterId`) so explicit
   * or Swarm prewarming can reclaim pool capacity without waiting for the retention timer.
   */
  evictIdle(filter?: { adapterId?: string }): boolean {
    const victim = this.ranked().find(
      (slot) =>
        slot.entry?.state === 'idle' &&
        (filter?.adapterId === undefined || slot.adapter === filter.adapterId),
    );
    if (!victim) return false;
    this.retire(victim);
    return true;
  }

  async reconcile(): Promise<void> {
    for (const slot of [...this.slots.values()]) {
      if (!this.deps.isAdapterEnabled(slot.adapter)) this.retire(slot);
      else this.schedule(slot);
    }
    for (const slot of this.ranked()) {
      if (this.slots.size <= budgets[this.deps.mode()]) break;
      this.retire(slot);
    }
    this.deps.changed();
    await Promise.all(this.retiring);
  }

  prewarm(
    adapterId: string,
    cwd: string,
  ): { status: 'ready' | 'warming' | 'live' | 'skipped' } {
    if (this.deps.isDisposed()) return { status: 'skipped' };
    if (!this.deps.isAdapterEnabled(adapterId)) return { status: 'skipped' };
    const spec = this.deps.resolveLaunchSpec(adapterId);
    if (!spec) return { status: 'skipped' };
    const trimmedCwd = (cwd ?? '').trim();
    if (!trimmedCwd) return { status: 'skipped' };

    const resolvedCwd = path.resolve(trimmedCwd);
    const key = this.key(adapterId, resolvedCwd);

    const hasIdleLive = this.deps
      .listSessions()
      .some(
        (sess) =>
          sess.adapterId === adapterId &&
          sess.status === 'idle' &&
          normalizeAcpCwd(sess.cwd) === normalizeAcpCwd(resolvedCwd),
      );
    if (hasIdleLive) return { status: 'live' };

    const existing = this.slots.get(key);
    if (existing) {
      if (existing.entry && !existing.entry.dead && existing.entry.state === 'idle') {
        return { status: 'ready' };
      }
      if (!existing.entry) {
        return { status: 'warming' };
      }
      this.discardSlot(existing);
    }

    const mode = this.deps.mode();
    if (!budgets[mode] || !this.deps.canPrewarm(adapterId)) return { status: 'skipped' };
    if (this.slots.size >= budgets[mode]) {
      const victim = this.ranked()[0];
      if (victim?.entry?.state !== 'idle' || !victim.expiresAt ||
          victim.expiresAt > Date.now() + this.demand.retentionMs(adapterId, mode)) {
        return { status: 'skipped' };
      }
      this.retire(victim);
    }
    const slot: InteractiveWarmSlot = {
      adapter: adapterId,
      key,
      cwd: resolvedCwd,
      ready: Promise.resolve(null),
      entry: null,
    };

    slot.ready = (async (): Promise<AcpPrewarmedSession | null> => {
      try {
        const stat = await fs.stat(resolvedCwd).catch((error) => {
          this.deps.reportCleanupFailure('interactive-warm-cwd-probe', error);
          return null;
        });
        if (!stat?.isDirectory() || this.deps.isDisposed() || slot.retired) {
          this.discardSlot(slot);
          return null;
        }
        slot.attachments = await SessionAttachments.prepare(
          this.deps.sessionMcpProviders, adapterId, resolvedCwd, this.deps.reportCleanupFailure,
        );
        if (this.deps.isDisposed() || slot.retired || !this.deps.canPrewarm(adapterId)) {
          this.discardSlot(slot);
          return null;
        }
        const entry = await this.deps.warm({
          adapterId, cwd: resolvedCwd, mcpServers: slot.attachments.servers,
        });
        if (entry.state !== 'idle' || this.deps.isDisposed()) {
          this.discardSlot(slot);
          return null;
        }
        slot.entry = entry;
        if (slot.retired) {
          this.retire(slot);
          return null;
        }
        this.demand.observe(adapterId, entry.warmDurationMs);
        this.schedule(slot);
        this.deps.changed();
        this.deps.recordCapabilities(adapterId, {
          modes: entry.session.modes,
          models: entry.session.models,
          configOptions: entry.session.configOptions,
          features: extractAdapterFeatures(
            (entry.initialize._meta as Record<string, unknown> | null | undefined) ?? null,
            entry.initialize.agentCapabilities,
          ),
        });
        return entry;
      } catch (error) {
        if (!this.deps.isDisposed()) this.deps.reportCleanupFailure('interactive-warm', error);
        this.retire(slot);
        return null;
      }
    })();

    this.slots.set(key, slot);
    this.deps.changed();
    return { status: 'warming' };
  }

  private discardSlot(slot: InteractiveWarmSlot): void {
    clearTimeout(slot.timer);
    if (this.slots.get(slot.key) === slot) {
      this.slots.delete(slot.key);
      this.deps.changed();
    }
    slot.attachments?.discard();
  }

  async claim(adapterId: string, cwd: string): Promise<{
    entry: AcpPrewarmedSession;
    attachments: SessionAttachments;
  } | null> {
    const key = this.key(adapterId, cwd);
    const slot = this.slots.get(key);
    this.demand.request(adapterId);
    if (!slot) {
      this.demand.misses++;
      this.deps.changed();
      return null;
    }
    // Remove synchronously: only this caller can claim or release the pending resources.
    clearTimeout(slot.timer);
    this.slots.delete(key);
    this.deps.changed();
    const warmed = await slot.ready;
    let acquired: AcpPrewarmedSession | undefined;
    try {
      if (!warmed || !slot.attachments) return null;
      if (warmed.dead || warmed.state !== 'idle' || this.deps.isDisposed()) return null;
      const spec = this.deps.resolveLaunchSpec(adapterId);
      if (!spec) return null;
      acquired = this.deps.pool.acquire(
        { spec, cwd: slot.cwd, mcpServers: slot.attachments.servers,
          enableElicitation: this.deps.enableElicitation(adapterId) }, warmed.entryId,
      );
      return acquired ? { entry: acquired, attachments: slot.attachments } : null;
    } finally {
      if (acquired) this.demand.hits++;
      else this.demand.misses++;
      this.deps.changed();
      if (!acquired) {
        slot.attachments?.discard();
        if (warmed?.state === 'idle') {
          await this.deps.pool.destroy(warmed).catch((error) =>
            this.deps.reportCleanupFailure('discard-interactive-warm', error),
          );
        }
      }
    }
  }

  async disposeAll(): Promise<void> {
    this.unsubscribe();
    for (const slot of Array.from(this.slots.values())) {
      this.discardSlot(slot);
    }
    this.slots.clear();
    await Promise.all(this.retiring);
  }
}
