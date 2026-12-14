import type { AgentMeshSettings } from './config-store.js';

export type WarmMode = AgentMeshSettings['interactiveWarmMode'];

export const budgets = { economy: 0, balanced: 2, responsive: 4 };

/** Short, process-local demand history. Hints from the UI are not evidence of use. */
export class WarmDemand {
  private readonly uses: string[] = [];
  private readonly durations = new Map<string, number>();
  hits = 0;
  misses = 0;

  observe(adapter: string, durationMs: number): void {
    const previous = this.durations.get(adapter) ?? durationMs;
    this.durations.delete(adapter);
    this.durations.set(adapter, (previous + durationMs) / 2);
    if (this.durations.size > 64) {
      const oldest = this.durations.keys().next();
      if (!oldest.done) this.durations.delete(oldest.value);
    }
  }

  request(adapter: string): void {
    this.uses.push(adapter);
    if (this.uses.length > 16) this.uses.shift();
  }

  retentionMs(adapter: string, mode: WarmMode): number {
    if (mode === 'economy') return 0;
    const base = mode === 'responsive' ? 90_000 : 45_000;
    const uses = this.uses.filter((id) => id === adapter).length;
    const cost = Math.min(60_000, (this.durations.get(adapter) ?? 0) * 10);
    return Math.min(180_000, Math.round(base + uses * 15_000 + cost));
  }
}
