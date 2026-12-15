import { CreateElicitationRequest, type CreateElicitationResponse } from '@agentclientprotocol/sdk';
import { reportDiagnostic } from './diagnostics.js';
import type { AcpDiagnosticListener, AcpElicitationHandler } from './types.js';

/** One connection can host multiple sessions; an answer belongs only to the active prompt. */
export class TurnElicitations {
  private readonly turns = new Map<string, { controller: AbortController; handler?: AcpElicitationHandler }>();

  constructor(private readonly diagnostic?: AcpDiagnosticListener) {}

  begin(sessionId: string, handler?: AcpElicitationHandler): () => void {
    if (this.turns.has(sessionId)) throw new Error(`Concurrent prompts for ACP session ${sessionId}`);
    const controller = new AbortController();
    this.turns.set(sessionId, { controller, handler });
    return () => {
      this.turns.delete(sessionId);
      controller.abort();
    };
  }

  cancel(sessionId: string): void {
    this.turns.get(sessionId)?.controller.abort();
  }

  close(): void {
    for (const { controller } of this.turns.values()) controller.abort();
  }

  async request(params: CreateElicitationRequest): Promise<CreateElicitationResponse> {
    if (!CreateElicitationRequest.isForm(params) || !('sessionId' in params) || 'requestId' in params) {
      return { action: 'cancel' };
    }
    const turn = this.turns.get(params.sessionId);
    if (!turn?.handler || turn.controller.signal.aborted) return { action: 'cancel' };
    const { signal } = turn.controller;
    // Even a non-cooperative host handler must not keep the peer waiting after cancellation.
    let onAbort: (() => void) | undefined;
    const cancelled = new Promise<CreateElicitationResponse>((resolve) => {
      onAbort = () => resolve({ action: 'cancel' });
      signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      const result = await Promise.race([cancelled, turn.handler(params, signal)]);
      return signal.aborted ? { action: 'cancel' } : result;
    } catch (error) {
      if (!signal.aborted) reportDiagnostic(this.diagnostic, 'connection.elicitation', error);
      return { action: 'cancel' };
    } finally {
      if (onAbort) signal.removeEventListener('abort', onAbort);
    }
  }
}
