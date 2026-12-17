/**
 * Persistent member slots vs. single ACP session attempts: append-only `sessionHistory` and the
 * `activeVersion` pointer. The store owns the single write queue; this module owns the version
 * invariants so a rollover can append instead of overwriting the previous session id.
 */
import {
  SwarmError,
  assertCommitAnchor,
  assertSessionReason,
  type SwarmMemberRecord,
  type SwarmSessionSealInput,
  type SwarmSessionVersion,
  type SwarmSessionVersionInput,
} from './contracts.js';
import { cloneMember, cloneSessionVersion } from './store-records.js';

/** Everything the version transitions need from the store. */
export interface SwarmHistoryDeps {
  readonly membersByName: Map<string, SwarmMemberRecord>;
  now(): Date;
  markDirty(): void;
  persist(): Promise<void>;
}

/** Metadata captured for a session that is being registered for the first time. */
export interface SwarmSessionVersionSeed {
  worktreeCommit: string | null;
  reason: string | null;
  nativeSessionId?: string | null;
}

function requirePositiveVersion(version: number): number {
  if (!Number.isInteger(version) || version < 1) {
    throw new SwarmError(
      'INVALID_REQUEST',
      `Session version must be a positive integer (got ${String(version)}).`,
    );
  }
  return version;
}

function requireSessionId(sessionId: string): string {
  const trimmed = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!trimmed) {
    throw new SwarmError('INVALID_REQUEST', 'Session id must be a non-empty string.');
  }
  return trimmed;
}

/**
 * Fills in what a pre-history snapshot never carried: `activeVersion` defaults to 1 and the
 * existing single `sessionId` becomes version 1, so old state files stay readable and the
 * member gets a real history as soon as it is written back.
 */
export function normalizeMemberSessionHistory(members: SwarmMemberRecord[]): void {
  for (const member of members) {
    if (member.activeVersion === undefined) member.activeVersion = 1;
    if (member.sessionHistory === undefined) {
      member.sessionHistory = member.sessionId
        ? [
            {
              version: 1,
              sessionId: member.sessionId,
              worktreeCommit: null,
              reason: null,
              createdAt: member.createdAt,
            },
          ]
        : [];
    }
  }
}

/** Version transitions of persistent member slots. */
export class SwarmHistoryOps {
  constructor(private readonly deps: SwarmHistoryDeps) {}

  private getMember(name: string): SwarmMemberRecord {
    const member = this.deps.membersByName.get(name);
    if (!member) throw new SwarmError('NOT_FOUND', `Unknown member "${name}".`);
    return member;
  }

  private requireVersion(member: SwarmMemberRecord, version: number): SwarmSessionVersion {
    const wanted = requirePositiveVersion(version);
    const record = (member.sessionHistory ?? []).find((entry) => entry.version === wanted);
    if (!record) {
      throw new SwarmError(
        'NOT_FOUND',
        `Member "${member.name}" has no session version ${wanted}.`,
      );
    }
    return record;
  }

  private applyActiveVersion(member: SwarmMemberRecord, record: SwarmSessionVersion): void {
    member.activeVersion = record.version;
    member.sessionId = record.sessionId;
    member.updatedAt = this.deps.now().toISOString();
    this.deps.markDirty();
  }

  /** Narrow read: cloned version rows of one member, oldest first. */
  readMemberVersions(name: string): SwarmSessionVersion[] {
    return (this.getMember(name).sessionHistory ?? []).map(cloneSessionVersion);
  }

  /**
   * Registers a session row if it is missing, filling commit/reason metadata only where it is
   * still empty. Mutates in memory only; the caller owns persistence (single write queue).
   */
  ensureSessionVersion(
    name: string,
    sessionId: string,
    seed: SwarmSessionVersionSeed = { worktreeCommit: null, reason: null },
  ): SwarmSessionVersion {
    const member = this.getMember(name);
    const normalizedSessionId = requireSessionId(sessionId);
    const worktreeCommit = assertCommitAnchor(seed.worktreeCommit);
    const reason = assertSessionReason(seed.reason);
    const nativeSessionId = seed.nativeSessionId?.trim() || null;
    const history = member.sessionHistory ?? [];
    const existing = history.find((entry) => entry.sessionId === normalizedSessionId);
    if (existing) {
      let changed = false;
      if (worktreeCommit !== null && existing.worktreeCommit === null) {
        existing.worktreeCommit = worktreeCommit;
        changed = true;
      }
      if (reason !== null && existing.reason === null) {
        existing.reason = reason;
        changed = true;
      }
      if (nativeSessionId !== null && existing.nativeSessionId === undefined) {
        existing.nativeSessionId = nativeSessionId;
        changed = true;
      }
      if (changed) {
        member.updatedAt = this.deps.now().toISOString();
        this.deps.markDirty();
      }
      return existing;
    }

    const version = history.reduce((max, entry) => Math.max(max, entry.version), 0) + 1;
    const record: SwarmSessionVersion = {
      version,
      sessionId: normalizedSessionId,
      ...(nativeSessionId !== null ? { nativeSessionId } : {}),
      worktreeCommit,
      reason,
      createdAt: this.deps.now().toISOString(),
    };
    member.sessionHistory = [...history, record];
    this.applyActiveVersion(member, record);
    return record;
  }

  /**
   * Rebinds the sealed active version to a new Mesh session that reattached the same agent-side
   * session, so the version number, its history and its journal continue instead of a new row.
   * Mutates in memory only; the caller persists through `setMemberSession`.
   */
  continueActiveVersion(name: string, sessionId: string): SwarmSessionVersion {
    const member = this.getMember(name);
    const next = requireSessionId(sessionId);
    if (member.sessionId) {
      throw new SwarmError('STATE_CONFLICT', `Member "${name}" is still bound to session ${member.sessionId}.`);
    }
    const record = this.requireVersion(member, member.activeVersion ?? 1);
    if ((member.sessionHistory ?? []).some((entry) => entry !== record && entry.sessionId === next)) {
      throw new SwarmError('STATE_CONFLICT', `Session ${next} already belongs to another version of "${name}".`);
    }
    record.sessionId = next;
    this.applyActiveVersion(member, record);
    return record;
  }

  /**
   * Appends a version (or enriches the row of an already registered session) and, when
   * `activate` is set, points the member's top-level `sessionId` at it. Never reorders history.
   */
  async appendSessionVersion(
    name: string,
    input: SwarmSessionVersionInput,
  ): Promise<SwarmSessionVersion> {
    const member = this.getMember(name);
    const record = this.ensureSessionVersion(name, input.sessionId, {
      worktreeCommit: input.worktreeCommit ?? null,
      reason: input.reason ?? null,
      nativeSessionId: input.nativeSessionId ?? null,
    });
    if (input.activate) this.applyActiveVersion(member, record);
    await this.deps.persist();
    return cloneSessionVersion(record);
  }

  /**
   * Bookkeeping pointer for flows that already own the live ACP switch (rollover/restore).
   * It never opens, reopens or validates ACP sessions: a stale session id would surface as a
   * session lookup failure, not as an implicit restart.
   */
  async setActiveVersion(name: string, version: number): Promise<SwarmMemberRecord> {
    const member = this.getMember(name);
    const record = this.requireVersion(member, version);
    this.applyActiveVersion(member, record);
    await this.deps.persist();
    return cloneMember(member);
  }

  /**
   * Seals the attempt the host can no longer reach (crash cold resume): the current session id
   * becomes/updates its `sessionHistory` row with the seal commit and reason, `activeVersion`
   * keeps pointing at that row and the top-level `sessionId` is cleared. Nothing is spawned or
   * closed here; a member without a session is a no-op so a repeated cold resume stays idempotent.
   */
  async archiveActiveSession(
    name: string,
    input: SwarmSessionSealInput = {},
  ): Promise<SwarmSessionVersion | null> {
    const member = this.getMember(name);
    const sessionId = member.sessionId;
    if (!sessionId) return null;
    const worktreeCommit = assertCommitAnchor(input.worktreeCommit);
    const reason = assertSessionReason(input.reason);
    const history = member.sessionHistory ?? [];
    const existing = history.find((entry) => entry.sessionId === sessionId);
    let record: SwarmSessionVersion;
    if (existing) {
      existing.worktreeCommit = worktreeCommit ?? existing.worktreeCommit;
      existing.reason = reason ?? existing.reason;
      record = existing;
    } else {
      const version = history.reduce((max, entry) => Math.max(max, entry.version), 0) + 1;
      record = {
        version,
        sessionId,
        worktreeCommit,
        reason,
        createdAt: this.deps.now().toISOString(),
      };
      member.sessionHistory = [...history, record];
    }
    // The sealed attempt is still the most recent one the slot owns, so the pointer stays on it
    // while the slot itself has no live session until the operator starts a new attempt.
    member.activeVersion = record.version;
    member.sessionId = null;
    // Turns belong to the attempt that just ended; a fresh session starts its own count.
    member.sessionTurnCount = 0;
    member.updatedAt = this.deps.now().toISOString();
    this.deps.markDirty();
    await this.deps.persist();
    return cloneSessionVersion(record);
  }
}
