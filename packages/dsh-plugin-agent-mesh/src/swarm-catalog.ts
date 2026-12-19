import * as fs from 'node:fs/promises';
import path from 'node:path';
import { SwarmError, SwarmStore, type SwarmRecord } from '@agent-mesh/swarm';
import { assertRecoveredSwarmId } from './swarm-recovery.js';

type DisplayStatus = 'closed' | 'sleeping' | 'interrupted';

export interface SwarmCatalogItem {
  swarmId: string;
  projectId: string;
  conversationId?: string;
  title: string | null;
  goal: string | null;
  memberCount: number;
  boardHeadSeq: number;
  updatedAt: string;
  createdAt: string;
  displayStatus: DisplayStatus;
  /** `external` for a swarm an MCP client (Claude Code, Codex...) coordinates; its model is the client name. */
  coordinatorAdapterId: string | null;
  coordinatorModel: string | null;
}

const SCAN_CONCURRENCY = 8;
const STATE_FILE = /^swarm_[0-9a-f]{16}\.json$/;

/** Same directory = same key; nested or sibling directories are different projects. */
export function normalizeProjectKey(value: string): string {
  const normalized = path.normalize(value.trim()).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function missing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

function displayStatus(
  id: string,
  row: Pick<SwarmRecord, 'id' | 'projectId' | 'createdAt' | 'title' | 'goal' | 'status' | 'attentionReason'>,
): DisplayStatus {
  if (
    row.id !== id || typeof row.projectId !== 'string' || typeof row.createdAt !== 'string' ||
    (row.title !== null && typeof row.title !== 'string') ||
    (row.goal !== null && typeof row.goal !== 'string')
  ) {
    throw new SwarmError('INVALID_REQUEST', `Invalid swarm history metadata for ${id}.`);
  }
  if (row.status === 'closed') return 'closed';
  return row.status === 'paused' && row.attentionReason === 'hibernated' ? 'sleeping' : 'interrupted';
}

/** Do not follow a symlink (or open a non-regular file) selected by a history URL. */
async function requireFile(filePath: string, optional = false): Promise<void> {
  try {
    if (!(await fs.lstat(filePath)).isFile()) {
      throw new SwarmError('INVALID_REQUEST', 'Invalid swarm history file.');
    }
  } catch (error) {
    if (!optional || !missing(error)) throw error;
  }
}

/** First list builds a summary-only projection. No startup scan, polling, or writes to history. */
export class SwarmCatalog {
  private readonly rows = new Map<string, SwarmCatalogItem>();
  private readonly dirty = new Set<string>();
  private indexed = false;
  private pending: Promise<void> | null = null;

  constructor(
    private readonly swarmDir: string,
    private readonly isLive: (id: string) => boolean,
    private readonly report: (error: unknown) => void,
  ) {}

  invalidate(id: string): void {
    assertRecoveredSwarmId(id);
    if (this.indexed || this.pending) this.dirty.add(id);
  }

  async list(options: { projectId?: string; conversationId?: string; offset?: number; limit?: number; q?: string } = {}) {
    const { projectId, conversationId, offset = 0, limit = 50 } = options;
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1) {
      throw new SwarmError('INVALID_REQUEST', 'Invalid swarm history page.');
    }
    const q = options.q?.trim().toLowerCase() ?? '';
    const projectKey = projectId ? normalizeProjectKey(projectId) : '';
    const convKey = conversationId?.trim() ?? '';
    // Callers share an in-flight scan. A close or resume during I/O queues only that id again.
    while (!this.indexed || this.pending || this.dirty.size) {
      this.pending ??= this.refresh().finally(() => { this.pending = null; });
      await this.pending;
    }
    const matches = Array.from(this.rows.values()).filter((row) => {
      if (this.isLive(row.swarmId)) return false;
      if (projectKey && normalizeProjectKey(row.projectId) !== projectKey) return false;
      if (convKey && row.conversationId !== convKey) return false;
      return !q || [row.title, row.goal, row.swarmId].some((text) => text?.toLowerCase().includes(q));
    });
    matches.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.swarmId.localeCompare(b.swarmId));
    const items = matches.slice(offset, offset + Math.min(limit, 200)).map((item) => ({ ...item }));
    return { items, total: matches.length };
  }

  private async refresh(): Promise<void> {
    const ids = Array.from(this.dirty);
    this.dirty.clear();
    const initial = !this.indexed;
    if (initial) {
      try {
        const entries = await fs.readdir(this.swarmDir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isFile() && STATE_FILE.test(entry.name)) ids.push(entry.name.slice(0, -5));
        }
      } catch (error) {
        if (!missing(error)) {
          this.report(error);
          throw error;
        }
      }
    }
    for (let i = 0; i < ids.length; i += SCAN_CONCURRENCY) {
      await Promise.all(ids.slice(i, i + SCAN_CONCURRENCY).map((id) => this.index(id, initial)));
    }
    this.indexed = true;
  }

  private async index(id: string, initial: boolean): Promise<void> {
    this.rows.delete(id);
    if (this.isLive(id)) return;
    const filePath = path.join(this.swarmDir, `${id}.json`);
    try {
      if (!initial) await requireFile(filePath);
      const row = await SwarmStore.inspectSummary({ filePath });
      const { projectId, conversationId, title, goal, memberCount, boardHeadSeq, updatedAt, createdAt } = row;
      this.rows.set(id, {
        swarmId: id, projectId,
        ...(conversationId ? { conversationId } : {}),
        title, goal, memberCount, boardHeadSeq, updatedAt, createdAt,
        coordinatorAdapterId: row.coordinatorAdapterId,
        coordinatorModel: row.coordinatorModel,
        displayStatus: displayStatus(id, row),
      });
    } catch (error) {
      if (!missing(error)) this.report(error);
    }
  }

  async detail(id: string, options: { beforeSeq?: number; limit?: number } = {}) {
    assertRecoveredSwarmId(id);
    const { beforeSeq, limit = 50 } = options;
    if (!Number.isSafeInteger(limit) || limit < 1 ||
        (beforeSeq !== undefined && (!Number.isSafeInteger(beforeSeq) || beforeSeq < 1))) {
      throw new SwarmError('INVALID_REQUEST', 'Invalid swarm board page.');
    }
    this.requireInactive(id);
    const filePath = path.join(this.swarmDir, `${id}.json`);
    try {
      await requireFile(filePath);
      await Promise.all([
        requireFile(`${filePath}.board.jsonl`, true),
        requireFile(`${filePath}.board.archive.jsonl`, true),
      ]);
      const { snapshot, messages, hasMore, warnings } = await SwarmStore.inspectHistory({ filePath }, options);
      this.requireInactive(id);
      for (const warning of warnings) this.report(new Error(warning));
      return { snapshot, messages, hasMore, displayStatus: displayStatus(id, snapshot.swarm) };
    } catch (error) {
      if (missing(error)) throw new SwarmError('NOT_FOUND', `Unknown swarm history: ${id}.`);
      throw error;
    }
  }

  private requireInactive(id: string): void {
    if (this.isLive(id)) {
      throw new SwarmError('STATE_CONFLICT', `Swarm ${id} is already running.`);
    }
  }
}
