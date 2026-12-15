import { randomBytes } from 'node:crypto';

import type { TokenRecord } from './swarm-types.js';

/**
 * Sole owner of the swarm MCP bearer tokens. A token is issued unbound (session attachment, warm
 * slot) or bound to one swarm member; a live ACP session maps to at most one token. A swarm's
 * tokens are exactly the records whose `swarmId` is that swarm, so unbinding is the only way a
 * token leaves a swarm and revoking is the only way it disappears.
 */
export class SwarmTokenRegistry {
  private readonly records = new Map<string, TokenRecord>();
  private readonly sessionTokens = new Map<string, string>();

  get size(): number {
    return this.records.size;
  }

  issue(init: Omit<TokenRecord, 'sessionId'>): string {
    const token = randomBytes(24).toString('hex');
    this.records.set(token, { ...init, sessionId: null });
    return token;
  }

  has(token: string): boolean {
    return this.records.has(token);
  }

  lookup(token: string): Readonly<TokenRecord> | undefined {
    return this.records.get(token);
  }

  revoke(token: string): void {
    this.records.delete(token);
  }

  /** Binds a registered token to a swarm member (warm-slot claim, coordinator attach). */
  bindMember(token: string, swarmId: string, memberName: string): void {
    const record = this.records.get(token);
    if (!record) throw new Error('Swarm MCP token is no longer registered.');
    record.swarmId = swarmId;
    record.memberName = memberName;
  }

  /** Detaches a token from its member; the record (and its session link) stays registered. */
  unbindMember(token: string): void {
    const record = this.records.get(token);
    if (!record) return;
    record.swarmId = null;
    record.memberName = null;
  }

  /** Unbinds the swarm's tokens whose member matches; every token of the swarm without a filter. */
  unbindSwarm(swarmId: string, matches: (memberName: string | null) => boolean = () => true): void {
    for (const [token, record] of Array.from(this.records)) {
      if (record.swarmId === swarmId && matches(record.memberName)) this.unbindMember(token);
    }
  }

  belongsTo(swarmId: string, token: string): boolean {
    return this.records.get(token)?.swarmId === swarmId;
  }

  bindSession(sessionId: string, token: string): void {
    const record = this.records.get(token);
    if (record) record.sessionId = sessionId;
    this.sessionTokens.set(sessionId, token);
  }

  unbindSession(sessionId: string): void {
    this.sessionTokens.delete(sessionId);
  }

  bySession(sessionId: string): string | undefined {
    return this.sessionTokens.get(sessionId);
  }

  /** The session's token, only while that token is still registered. */
  forSession(sessionId: string): string | undefined {
    const token = this.sessionTokens.get(sessionId);
    return token && this.records.has(token) ? token : undefined;
  }

  /** The session closed: a member-bound token is unbound, an unbound attachment token is revoked. */
  releaseSession(sessionId: string): void {
    const token = this.sessionTokens.get(sessionId);
    if (!token) return;
    this.sessionTokens.delete(sessionId);
    const record = this.records.get(token);
    if (!record) return;
    if (record.swarmId) this.unbindMember(token);
    else this.records.delete(token);
  }

  clear(): void {
    this.records.clear();
    this.sessionTokens.clear();
  }
}
