import type { ManagedAcpSession, ManagedSessionEvent } from '@agent-mesh/acp-core';
import { findAdapter } from '@agent-mesh/adapters';
import { upsertCatalogSkills } from '@agent-mesh/skill-sync';

/** The part of an ACP command announce the catalog persists; skill-sync derives the rest. */
interface AdvertisedSkillCommand {
  name: string;
  description: string;
  inputHint?: string;
}

interface SkillCatalogUpsertInput {
  adapterId: string;
  cwd: string;
  skills: AdvertisedSkillCommand[];
  evidence: 'probe' | 'session';
  onWarning: (message: string) => void;
}

export interface SkillCatalogCaptureOptions {
  reportCleanupFailure: (scope: string, error: unknown) => void;
}

/** Keeps the announced name byte-for-byte; normalizeSkillName only affects displayName. */
function toAdvertisedSkillCommands(
  commands: ReadonlyArray<{ name: string; description: string; input?: { hint?: string } | null }>,
): AdvertisedSkillCommand[] {
  return commands.map((command) => {
    const inputHint = command.input?.hint?.trim();
    return {
      name: command.name,
      description: command.description,
      ...(inputHint ? { inputHint } : {}),
    };
  });
}

/**
 * Captures the skill commands ACP agents announce into the shared catalog cache.
 *
 * The cache is one JSON file, so every upsert is serialized; a failed write is reported and
 * never blocks the orchestration path that produced it. Session captures are keyed by the
 * announcing session's cwd, because that session is gone by the time the cache is read back.
 */
export class SkillCatalogCapture {
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly options: SkillCatalogCaptureOptions) {}

  /**
   * Adapter-declared announce capability. Only a measured `false` hides slash commands; an
   * absent declaration stays true so an unprobed adapter never hides skills it does have.
   */
  advertises(adapterId: string): boolean {
    return findAdapter(adapterId)?.advertisesSkillCommands !== false;
  }

  /**
   * Persists the commands a live session announced. A session that already vanished is
   * reported instead of silently dropping the announce.
   */
  captureEvent(
    event: ManagedSessionEvent,
    lookupSession: (sessionId: string) => ManagedAcpSession | undefined,
  ): void {
    if (event.type !== 'turn_event' || event.event.type !== 'commands_update') return;
    const session = lookupSession(event.sessionId);
    if (!session) {
      this.options.reportCleanupFailure(
        'skill-catalog.session-capture',
        'Managed session ' + event.sessionId + ' vanished before its announced commands could be cached.',
      );
      return;
    }
    this.captureSession(session);
  }

  /**
   * Persists the announce stored on a session snapshot. A frame that lands while `spawn()` is
   * still building the entry is applied without a live turn event, so the snapshot must be
   * read as well as the event stream, or those announces would be lost.
   */
  captureSession(session: ManagedAcpSession): void {
    const skills = toAdvertisedSkillCommands(session.availableCommands ?? []);
    // An empty frame proves nothing about earlier announces; keep the last known skills.
    if (skills.length === 0) return;
    void this.queueWrite('skill-catalog.session-capture', {
      adapterId: session.adapterId,
      cwd: session.cwd,
      skills,
      evidence: 'session',
      onWarning: (message) => this.options.reportCleanupFailure('skill-catalog.cache', message),
    }).catch((error) => this.options.reportCleanupFailure('skill-catalog.session-capture', error));
  }

  /**
   * Persists a probe report's announced commands. Awaiting the write lets the probe path return
   * with the cache already updated; a failure is reported and never replaces the probe report.
   */
  async captureProbe(
    adapterId: string,
    cwd: string,
    commands: ReadonlyArray<{ name: string; description: string; input?: { hint?: string } | null }>,
  ): Promise<void> {
    await this.queueWrite('skill-catalog.probe-capture', {
      adapterId,
      cwd,
      skills: toAdvertisedSkillCommands(commands),
      evidence: 'probe',
      onWarning: (message) => this.options.reportCleanupFailure('skill-catalog.cache', message),
    });
  }

  /** Waits for writes queued so far; the chain never rejects. */
  async dispose(): Promise<void> {
    await this.writeChain;
  }

  /**
   * Appends one catalog upsert to the serialized chain. The returned promise resolves after
   * this write settles and never rejects: the failure is reported, the caller keeps going.
   */
  private queueWrite(scope: string, input: SkillCatalogUpsertInput): Promise<void> {
    const run = this.writeChain.then(async () => {
      try {
        await upsertCatalogSkills(input);
      } catch (error) {
        this.options.reportCleanupFailure(scope, error);
      }
    });
    this.writeChain = run;
    return run;
  }
}
