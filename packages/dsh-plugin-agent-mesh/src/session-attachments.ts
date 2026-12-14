import type { AcpPermissionPolicy, McpServer } from '@agent-mesh/acp-core';
import type { SessionMcpAttachment, SessionMcpProvider } from './service-contracts.js';

/** Owns pending provider resources until they are bound to a managed session or discarded. */
export class SessionAttachments {
  private readonly pending: SessionMcpAttachment[] = [];

  private constructor(
    readonly servers: McpServer[],
    private readonly report: (scope: string, error: unknown) => void,
  ) {}

  static async prepare(
    providers: ReadonlySet<SessionMcpProvider>,
    adapterId: string,
    cwd: string,
    report: (scope: string, error: unknown) => void,
    existing: readonly McpServer[] = [],
    permissionPolicy?: AcpPermissionPolicy,
  ): Promise<SessionAttachments> {
    const batch = new SessionAttachments([...existing], report);
    try {
      for (const provider of providers) {
        const attachment = await provider.createAttachment({ adapterId, cwd, existing: batch.servers, permissionPolicy });
        if (!attachment) continue;
        if (!attachment.entries.length) {
          batch.release(attachment);
          continue;
        }
        batch.pending.push(attachment);
        batch.servers.push(...attachment.entries);
      }
      return batch;
    } catch (error) {
      batch.discard();
      throw error;
    }
  }

  bind(sessionId: string): void {
    for (const attachment of this.pending.splice(0)) {
      try {
        attachment.bind(sessionId);
      } catch (error) {
        // A single lost attachment must not invalidate the rest of the session.
        this.report('bind-session-mcp-attachment', error);
        this.release(attachment);
      }
    }
  }

  discard(): void {
    for (const attachment of this.pending.splice(0)) this.release(attachment);
  }

  private release(attachment: SessionMcpAttachment): void {
    try {
      attachment.discard();
    } catch (error) {
      this.report('discard-mcp-attachment', error);
    }
  }
}
