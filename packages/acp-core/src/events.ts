import type { AvailableCommand, SessionNotification } from '@agentclientprotocol/sdk';

export type AcpTurnEvent =
  | { type: 'thought_delta'; sessionId: string; text: string }
  | { type: 'text_delta'; sessionId: string; text: string }
  | {
      type: 'tool_call';
      sessionId: string;
      toolCallId: string;
      title: string;
      kind?: string;
      status?: string;
    }
  | {
      type: 'tool_update';
      sessionId: string;
      toolCallId: string;
      title?: string;
      status?: string;
    }
  | { type: 'mode_change'; sessionId: string; currentModeId: string }
  | { type: 'commands_update'; sessionId: string; commands: AvailableCommand[] }
  | {
      type: 'permission_requested';
      sessionId: string;
      toolCallId: string;
      title: string;
      kind?: string;
    }
  | { type: 'permission_decided'; sessionId: string; toolCallId: string; outcome: string };

/**
 * Normalizes an incoming ACP `session/update` notification into a simplified `AcpTurnEvent`.
 * Returns `undefined` for notification kinds not represented in `AcpTurnEvent`.
 */
export function normalizeSessionUpdate(notification: SessionNotification): AcpTurnEvent | undefined {
  const { sessionId, update } = notification;
  switch (update.sessionUpdate) {
    case 'agent_thought_chunk':
      return update.content.type === 'text'
        ? { type: 'thought_delta', sessionId, text: update.content.text }
        : undefined;
    case 'agent_message_chunk':
      return update.content.type === 'text'
        ? { type: 'text_delta', sessionId, text: update.content.text }
        : undefined;
    case 'tool_call':
      return {
        type: 'tool_call',
        sessionId,
        toolCallId: update.toolCallId,
        title: update.title,
        ...(update.kind != null ? { kind: update.kind } : {}),
        ...(update.status != null ? { status: update.status } : {}),
      };
    case 'tool_call_update':
      return {
        type: 'tool_update',
        sessionId,
        toolCallId: update.toolCallId,
        ...(update.title != null ? { title: update.title } : {}),
        ...(update.status != null ? { status: update.status } : {}),
      };
    case 'current_mode_update':
      return {
        type: 'mode_change',
        sessionId,
        currentModeId: update.currentModeId,
      };
    case 'available_commands_update':
      return {
        type: 'commands_update',
        sessionId,
        commands: update.availableCommands,
      };
    default:
      return undefined;
  }
}
