import { randomUUID } from 'node:crypto';
import type {
  AcpPermissionDecisionHandler,
  PermissionOption,
  RequestPermissionRequest,
  RequestPermissionResponse,
} from '@agent-mesh/acp-core';

/** Approval-queue primitives: the public view handed to UI/SSE, the resolution shape, and the
 * `ask_user` permission handler factory. The pending map itself stays owned by the service so
 * disposal and policy changes can resolve it synchronously. */

export interface PendingPermissionView {
  id: string;
  sessionId: string;
  adapterId: string;
  title: string;
  kind?: string;
  toolCall: RequestPermissionRequest['toolCall'];
  options: PermissionOption[];
  createdAt: string;
}

export type PermissionResolution =
  | { outcome: 'selected'; optionId: string }
  | { outcome: 'cancelled' };

export interface PendingApprovalRecord {
  view: PendingPermissionView;
  resolve: (response: RequestPermissionResponse) => void;
}

/** Maps a caller/UI resolution to the ACP `session/request_permission` response shape. */
export function toPermissionResponse(resolution: PermissionResolution): RequestPermissionResponse {
  return resolution.outcome === 'selected'
    ? { outcome: { outcome: 'selected', optionId: resolution.optionId } }
    : { outcome: { outcome: 'cancelled' } };
}

export interface AskUserHandlerDeps {
  isDisposed(): boolean;
  getSessionId(): string | undefined;
  earlyApprovals?: PendingPermissionView[];
  pendingApprovals: Map<string, PendingApprovalRecord>;
  emitApprovalRequested(approval: PendingPermissionView, timestamp: string): void;
}

export function createAskUserHandler(
  adapterId: string,
  deps: AskUserHandlerDeps,
): AcpPermissionDecisionHandler {
  return (request) => {
    if (deps.isDisposed()) {
      return Promise.resolve({ outcome: { outcome: 'cancelled' } });
    }
    const approvalId = randomUUID();
    const now = new Date().toISOString();
    const sessionId = deps.getSessionId();
    const view: PendingPermissionView = {
      id: approvalId,
      sessionId: sessionId ?? 'pending',
      adapterId,
      title: request.toolCall?.title ?? 'Permission Request',
      ...(request.toolCall?.kind ? { kind: request.toolCall.kind } : {}),
      toolCall: request.toolCall,
      options: [...(request.options ?? [])],
      createdAt: now,
    };
    if (!sessionId && deps.earlyApprovals) {
      deps.earlyApprovals.push(view);
    }
    return new Promise<RequestPermissionResponse>((resolve) => {
      deps.pendingApprovals.set(approvalId, { view, resolve });
      deps.emitApprovalRequested({ ...view, options: [...view.options] }, now);
    });
  };
}
