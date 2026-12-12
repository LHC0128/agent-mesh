import * as fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AcpLaunchSpec,
  AcpPrewarmedSession,
  ManagedAcpSession,
  McpServer,
} from '@agent-mesh/acp-core';

import type { CapabilityRecordInput } from './capability-cache.js';
import type {
  MeshWarmRequest,
  SessionMcpAttachment,
  SessionMcpProvider,
} from './service-contracts.js';

/** Background interactive warm slots: warming one `inherit` session per adapter+cwd pair so the
 * user's first prompt can adopt a ready process. The service owns the pool and disposal flag;
 * this coordinator only owns slot state and the claim race. */
export interface InteractiveWarmDeps {
  isDisposed(): boolean;
  isAdapterEnabled(adapterId: string): boolean;
  resolveLaunchSpec(adapterId: string): AcpLaunchSpec | undefined;
  listSessions(): ManagedAcpSession[];
  warm(spec: AcpLaunchSpec, cwd: string, mcpServers: McpServer[]): Promise<AcpPrewarmedSession>;
  acquire(request: MeshWarmRequest): AcpPrewarmedSession | undefined;
  sessionMcpProviders: ReadonlySet<SessionMcpProvider>;
  recordCapabilities(adapterId: string, caps: CapabilityRecordInput): void;
  reportCleanupFailure(scope: string, error: unknown): void;
}

interface InteractiveWarmSlot {
  key: string;
  adapterId: string;
  cwd: string;
  ready: Promise<AcpPrewarmedSession | null>;
  entry: AcpPrewarmedSession | null;
  attachments: SessionMcpAttachment[];
  mcpServers: McpServer[];
  claimed: boolean;
}

function normCwdKey(cwd: string): string {
  const resolved = path.resolve(cwd);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function discardSessionAttachments(
  attachments: SessionMcpAttachment[],
  reportCleanupFailure: (scope: string, error: unknown) => void,
): void {
  for (const att of attachments) {
    try {
      att.discard();
    } catch (error) {
      reportCleanupFailure('discard-mcp-attachment', error);
    }
  }
}

export class InteractiveWarmCoordinator {
  private readonly slots = new Map<string, InteractiveWarmSlot>();

  constructor(private readonly deps: InteractiveWarmDeps) {}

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
    const key = `${adapterId}\u0000${normCwdKey(resolvedCwd)}`;

    const hasIdleLive = this.deps
      .listSessions()
      .some(
        (sess) =>
          sess.adapterId === adapterId &&
          sess.status === 'idle' &&
          normCwdKey(sess.cwd) === normCwdKey(resolvedCwd),
      );
    if (hasIdleLive) return { status: 'live' };

    const existing = this.slots.get(key);
    if (existing && !existing.claimed) {
      if (existing.entry && !existing.entry.dead && existing.entry.state === 'idle') {
        return { status: 'ready' };
      }
      if (!existing.entry) {
        return { status: 'warming' };
      }
      this.discardSlot(existing);
    }

    const slot: InteractiveWarmSlot = {
      key,
      adapterId,
      cwd: resolvedCwd,
      ready: Promise.resolve(null),
      entry: null,
      attachments: [],
      mcpServers: [],
      claimed: false,
    };

    slot.ready = (async (): Promise<AcpPrewarmedSession | null> => {
      try {
        const stat = await fs.stat(resolvedCwd).catch((error) => {
          this.deps.reportCleanupFailure('interactive-warm-cwd-probe', error);
          return null;
        });
        if (!stat?.isDirectory() || this.deps.isDisposed()) {
          this.discardSlot(slot);
          return null;
        }
        const mcpServers: McpServer[] = [];
        const attachments: SessionMcpAttachment[] = [];
        for (const provider of this.deps.sessionMcpProviders) {
          const attachment = await provider.createAttachment({
            adapterId,
            cwd: resolvedCwd,
            existing: mcpServers,
          });
          if (!attachment || attachment.entries.length === 0) continue;
          attachments.push(attachment);
          mcpServers.push(...attachment.entries);
        }
        if (this.deps.isDisposed()) {
          discardSessionAttachments(attachments, this.deps.reportCleanupFailure);
          this.discardSlot(slot);
          return null;
        }
        slot.attachments = attachments;
        slot.mcpServers = mcpServers;

        const entry = await this.deps.warm(spec, resolvedCwd, mcpServers);
        slot.entry = entry;
        this.deps.recordCapabilities(adapterId, {
          modes: entry.session.modes,
          models: entry.session.models,
          configOptions: entry.session.configOptions,
        });
        return entry;
      } catch {
        this.discardSlot(slot);
        return null;
      }
    })();

    this.slots.set(key, slot);
    return { status: 'warming' };
  }

  private discardSlot(slot: InteractiveWarmSlot): void {
    if (this.slots.get(slot.key) === slot) {
      this.slots.delete(slot.key);
    }
    if (slot.claimed) return;
    discardSessionAttachments(slot.attachments.splice(0), this.deps.reportCleanupFailure);
  }

  async claim(
    adapterId: string,
    cwd: string,
  ): Promise<{
    entry: AcpPrewarmedSession;
    attachments: SessionMcpAttachment[];
    mcpServers: McpServer[];
  } | null> {
    const key = `${adapterId}\u0000${normCwdKey(cwd)}`;
    const slot = this.slots.get(key);
    if (!slot || slot.claimed) return null;
    slot.claimed = true;
    this.slots.delete(key);

    const warmed = await slot.ready;
    if (!warmed || warmed.dead || warmed.state !== 'idle' || this.deps.isDisposed()) {
      discardSessionAttachments(slot.attachments.splice(0), this.deps.reportCleanupFailure);
      return null;
    }

    const acquired = this.deps.acquire({
      adapterId,
      cwd: slot.cwd,
      mcpServers: slot.mcpServers,
    });
    if (!acquired) {
      discardSessionAttachments(slot.attachments.splice(0), this.deps.reportCleanupFailure);
      return null;
    }

    return {
      entry: acquired,
      attachments: slot.attachments,
      mcpServers: slot.mcpServers,
    };
  }

  disposeAll(): void {
    for (const slot of Array.from(this.slots.values())) {
      this.discardSlot(slot);
    }
    this.slots.clear();
  }
}
