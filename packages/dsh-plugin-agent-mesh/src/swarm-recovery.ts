import type { Dirent } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { SwarmError, SwarmStore, type SwarmBoardMessage } from '@agent-mesh/swarm';

import type {
  RecoveredSwarmBoardOptions,
  RecoveredSwarmView,
  SwarmRuntime,
} from './swarm-types.js';

/**
 * Read-only crash forensics over `<swarmDir>/swarm_<id>.json`: projects interrupted swarms and
 * their boards without spawning ACP, creating a runtime or mutating swarm state. Cached briefly
 * because it touches disk on every panel poll.
 */

/** On-disk swarm id/file shape; also the path-traversal guard for recovered-board reads. */
const RECOVERED_SWARM_ID_RE = /^swarm_[0-9a-f]{16}$/;
const RECOVERED_SWARM_FILE_RE = /^swarm_[0-9a-f]{16}.json$/;
const MAX_RECOVERED_SWARM_FILES = 200;
const RECOVERY_SCAN_CONCURRENCY = 8;
/** Recovered-swarm scans hit disk; cache the projection briefly so UI polling stays cheap. */
const RECOVERED_SWARM_CACHE_TTL_MS = 5_000;
const RECOVERED_BOARD_MAX_LIMIT = 200;

/**
 * Gate for every recovered-swarm route: the id must be the on-disk `swarm_<16 hex>` shape, so
 * `../`, absolute paths and host-generated names can never select another file.
 */
export function assertRecoveredSwarmId(swarmId: string): string {
  if (!RECOVERED_SWARM_ID_RE.test(swarmId)) {
    throw new SwarmError(
      'INVALID_REQUEST',
      `Invalid swarm id "${swarmId}"; expected swarm_ followed by 16 lowercase hex characters.`,
    );
  }
  return swarmId;
}

export class SwarmRecoveryIndex {
  private readonly swarmDir: string;
  private readonly runtimes: ReadonlyMap<string, SwarmRuntime>;
  private readonly reportCleanupFailure: (scope: string, error: unknown) => void;
  private recoveredCache: { at: number; views: RecoveredSwarmView[] } | null = null;
  private recoveredScanPromise: Promise<RecoveredSwarmView[]> | null = null;

  constructor(options: {
    swarmDir: string;
    runtimes: ReadonlyMap<string, SwarmRuntime>;
    reportCleanupFailure: (scope: string, error: unknown) => void;
  }) {
    this.swarmDir = options.swarmDir;
    this.runtimes = options.runtimes;
    this.reportCleanupFailure = options.reportCleanupFailure;
  }

  invalidate(): void {
    this.recoveredCache = null;
    this.recoveredScanPromise = null;
  }

  /**
   * Read-only crash forensics: swarm state files in `swarmDir` that no live runtime owns and that
   * were never closed. Never spawns ACP, never creates a runtime and never mutates swarm state; a
   * state file that cannot be opened is reported as a diagnostic and skipped so one corrupt file
   * cannot take down the panel. Result is cached briefly because this touches disk.
   */
  async listRecoveredSwarms(): Promise<RecoveredSwarmView[]> {
    const cached = this.recoveredCache;
    if (cached && Date.now() - cached.at < RECOVERED_SWARM_CACHE_TTL_MS) {
      return this.visibleRecoveredSwarms(cached.views);
    }
    const inFlight = this.recoveredScanPromise;
    if (inFlight) return this.visibleRecoveredSwarms(await inFlight);
    const scan = this.scanRecoveredSwarms();
    this.recoveredScanPromise = scan;
    try {
      const views = await scan;
      if (this.recoveredScanPromise === scan) this.recoveredCache = { at: Date.now(), views };
      return this.visibleRecoveredSwarms(views);
    } finally {
      if (this.recoveredScanPromise === scan) this.recoveredScanPromise = null;
    }
  }

  /** Copies the projection and drops swarms a live runtime took over since the scan. */
  private visibleRecoveredSwarms(views: RecoveredSwarmView[]): RecoveredSwarmView[] {
    return views
      .filter((view) => !this.runtimes.has(view.swarmId))
      .map((view) => ({ ...view }));
  }

  private async scanRecoveredSwarms(): Promise<RecoveredSwarmView[]> {
    let entries: Dirent[];
    try {
      entries = await fs.readdir(this.swarmDir, { withFileTypes: true });
    } catch (error) {
      // A missing data dir simply means no swarm ever ran here; other read failures stay visible.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      this.reportCleanupFailure('recover-swarm-scan', error);
      return [];
    }
    const candidates = entries
      .filter((entry) => entry.isFile() && RECOVERED_SWARM_FILE_RE.test(entry.name))
      .map((entry) => entry.name)
      .sort()
      .slice(0, MAX_RECOVERED_SWARM_FILES);
    const views: RecoveredSwarmView[] = [];
    const inspect = async (name: string): Promise<void> => {
      const swarmId = name.slice(0, -'.json'.length);
      if (this.runtimes.has(swarmId)) return;
      const filePath = path.join(this.swarmDir, name);
      try {
        const snapshot = await SwarmStore.inspectInterrupted({ filePath });
        if (!snapshot) return;
        if (snapshot.swarm.status === 'paused' && snapshot.swarm.attentionReason === 'hibernated') return;
        views.push({
          swarmId,
          projectId: snapshot.swarm.projectId,
          title: snapshot.swarm.title,
          goal: snapshot.swarm.goal,
          status: snapshot.swarm.status,
          displayStatus: 'interrupted',
          boardHeadSeq: snapshot.swarm.boardHeadSeq,
          memberCount: snapshot.members.length,
          createdAt: snapshot.swarm.createdAt,
          updatedAt: snapshot.swarm.updatedAt,
          filePath,
        });
      } catch (error) {
        // One corrupt/unreadable state file must not hide the other recoverable swarms.
        this.reportCleanupFailure('recover-swarm-scan', error);
      }
    };
    for (let i = 0; i < candidates.length; i += RECOVERY_SCAN_CONCURRENCY) {
      await Promise.all(candidates.slice(i, i + RECOVERY_SCAN_CONCURRENCY).map(inspect));
    }
    views.sort(
      (a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.swarmId.localeCompare(b.swarmId),
    );
    return views;
  }

  /**
   * Read-only board projection for one recovered swarm. The id must match the `swarm_<16 hex>`
   * file-name shape, so `../` or absolute paths can never select another file.
   */
  async readRecoveredBoard(
    swarmId: string,
    options: RecoveredSwarmBoardOptions = {},
  ): Promise<SwarmBoardMessage[]> {
    assertRecoveredSwarmId(swarmId);
    const query = this.recoveredBoardQuery(options);
    const live = this.runtimes.get(swarmId);
    if (live) return live.store.readBoard(query);
    try {
      const filePath = path.join(this.swarmDir, `${swarmId}.json`);
      return await SwarmStore.inspectBoard({ filePath }, query);
    } catch (error) {
      // The archive is loaded lazily. Report corruption there just like a broken state file.
      this.reportCleanupFailure('recover-swarm-board', error);
      return [];
    }
  }

  private recoveredBoardQuery(options: RecoveredSwarmBoardOptions): {
    fromSeq?: number;
    limit?: number;
  } {
    const fromSeq =
      typeof options.fromSeq === 'number' && Number.isFinite(options.fromSeq) && options.fromSeq >= 1
        ? Math.floor(options.fromSeq)
        : undefined;
    const limit =
      typeof options.limit === 'number' && Number.isFinite(options.limit) && options.limit >= 1
        ? Math.min(RECOVERED_BOARD_MAX_LIMIT, Math.floor(options.limit))
        : undefined;
    return {
      ...(fromSeq !== undefined ? { fromSeq } : {}),
      ...(limit !== undefined ? { limit } : {}),
    };
  }
}
