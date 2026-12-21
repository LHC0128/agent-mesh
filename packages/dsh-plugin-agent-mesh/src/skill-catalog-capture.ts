import path from 'node:path';
import type { ManagedAcpSession, ManagedSessionEvent } from '@agent-mesh/acp-core';
import { findAdapter } from '@agent-mesh/adapters';
import {
  readCatalogEntry,
  refreshCatalog,
  upsertCatalogSkills,
  type RefreshCatalogOptions,
  type SkillCatalogEntry,
} from '@agent-mesh/skill-sync';
import { DEFAULT_CONFIG_FILE } from './config-store.js';

/** The part of an ACP command announce the catalog persists; skill-sync derives the rest. */
interface AdvertisedSkillCommand {
  name: string;
  description: string;
  inputHint?: string;
}

interface SkillCatalogUpsertInput {
  catalogPath: string;
  adapterId: string;
  cwd: string;
  skills: AdvertisedSkillCommand[];
  evidence: 'probe' | 'session';
  onWarning: (message: string) => void;
}

export interface SkillCatalogCaptureOptions {
  /** The service's configFile; the catalog lives beside it, and `null` persists nothing. */
  configFile: string | null | undefined;
  reportCleanupFailure: (scope: string, error: unknown) => void;
}

/**
 * The skill-catalog cache sits beside the config file, like every other piece of mesh state, so
 * a service given a temp configFile never reaches the real ~/.dsh cache. skill-sync's own default
 * is the home directory, so every plugin catalog call goes through this path, never around it.
 * An in-memory config (`null`) has no catalog at all.
 */
export function resolveSkillCatalogFile(configFile: string | null | undefined): string | null {
  if (configFile === null) return null;
  return path.join(path.dirname(configFile ?? DEFAULT_CONFIG_FILE), 'skill-catalog.json');
}

/** Read-only catalog lookup for the service's configFile; an in-memory config has no entries. */
export async function readSkillCatalogEntry(
  configFile: string | null | undefined,
  adapterId: string,
  cwd: string,
  onWarning: (message: string) => void,
): Promise<SkillCatalogEntry | null> {
  const catalogPath = resolveSkillCatalogFile(configFile);
  return catalogPath ? readCatalogEntry(adapterId, cwd, { catalogPath, onWarning }) : null;
}

/** Scan + merge + write for the service's configFile; an in-memory config has nothing to refresh. */
export async function refreshSkillCatalog(
  configFile: string | null | undefined,
  adapterId: string,
  cwd: string,
  options: Omit<RefreshCatalogOptions, 'catalogPath' | 'homeDir'>,
): Promise<SkillCatalogEntry | null> {
  const catalogPath = resolveSkillCatalogFile(configFile);
  return catalogPath ? refreshCatalog(adapterId, cwd, { ...options, catalogPath }) : null;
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
  private readonly catalogPath: string | null;

  constructor(private readonly options: SkillCatalogCaptureOptions) {
    this.catalogPath = resolveSkillCatalogFile(options.configFile);
  }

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
  private queueWrite(scope: string, input: Omit<SkillCatalogUpsertInput, 'catalogPath'>): Promise<void> {
    const catalogPath = this.catalogPath;
    if (catalogPath === null) return this.writeChain;
    const run = this.writeChain.then(async () => {
      try {
        await upsertCatalogSkills({ ...input, catalogPath });
      } catch (error) {
        this.options.reportCleanupFailure(scope, error);
      }
    });
    this.writeChain = run;
    return run;
  }
}
