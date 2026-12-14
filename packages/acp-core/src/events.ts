import type {
  AvailableCommand,
  PlanEntry,
  SessionNotification,
  ToolCallContent,
} from '@agentclientprotocol/sdk';
import type { AcpCursorCapabilities } from './types.js';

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
      content?: ToolCallContent[];
    }
  | {
      type: 'tool_update';
      sessionId: string;
      toolCallId: string;
      title?: string;
      status?: string;
      content?: ToolCallContent[];
    }
  | { type: 'mode_change'; sessionId: string; currentModeId: string }
  | { type: 'commands_update'; sessionId: string; commands: AvailableCommand[] }
  | { type: 'config_update'; sessionId: string }
  | {
      type: 'usage';
      sessionId: string;
      used: number;
      size: number;
      cost?: { amount: number; currency: string } | null;
    }
  | { type: 'plan'; sessionId: string; entries: PlanEntry[] }
  | { type: 'plan_cleared'; sessionId: string }
  | {
      type: 'notice';
      sessionId: string;
      severity: string;
      title: string;
      description?: string;
    }
  | {
      type: 'permission_requested';
      sessionId: string;
      toolCallId: string;
      title: string;
      kind?: string;
    }
  | {
      type: 'cursor_update';
      sessionId: string;
      cursorId: string;
      capabilities?: AcpCursorCapabilities;
      anchor?: unknown;
    }
  | { type: 'permission_decided'; sessionId: string; toolCallId: string; outcome: string };

interface RawCursorUpdate {
  sessionUpdate: 'cursor_update';
  cursorId?: unknown;
  capabilities?: unknown;
  anchor?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asCursorCapabilities(value: unknown): AcpCursorCapabilities | undefined {
  if (!isRecord(value)) return undefined;
  return value as AcpCursorCapabilities;
}

function normalizeCursorUpdate(
  sessionId: string,
  update: unknown,
): AcpTurnEvent | undefined {
  if (!isRecord(update) || update.sessionUpdate !== 'cursor_update') return undefined;
  const raw = update as unknown as RawCursorUpdate;
  if (typeof raw.cursorId !== 'string' || !raw.cursorId) return undefined;
  const capabilities = asCursorCapabilities(raw.capabilities);
  return {
    type: 'cursor_update',
    sessionId,
    cursorId: raw.cursorId,
    ...(capabilities ? { capabilities } : {}),
    ...(raw.anchor !== undefined ? { anchor: raw.anchor } : {}),
  };
}

/**
 * Normalizes an incoming ACP `session/update` notification into a simplified `AcpTurnEvent`.
 * Returns `undefined` for notification kinds not represented in `AcpTurnEvent`.
 */
export function normalizeSessionUpdate(notification: SessionNotification): AcpTurnEvent | undefined {
  const { sessionId, update } = notification;
  const cursorEvent = normalizeCursorUpdate(sessionId, update);
  if (cursorEvent) return cursorEvent;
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
        ...(update.content?.length ? { content: update.content } : {}),
      };
    case 'tool_call_update':
      return {
        type: 'tool_update',
        sessionId,
        toolCallId: update.toolCallId,
        ...(update.title != null ? { title: update.title } : {}),
        ...(update.status != null ? { status: update.status } : {}),
        ...(update.content?.length ? { content: update.content } : {}),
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
    case 'config_option_update':
      return { type: 'config_update', sessionId };
    case 'usage_update':
      return {
        type: 'usage',
        sessionId,
        used: update.used,
        size: update.size,
        cost: update.cost ?? null,
      };
    case 'plan':
      return { type: 'plan', sessionId, entries: update.entries };
    case 'plan_update':
      return update.plan.type === 'items'
        ? { type: 'plan', sessionId, entries: update.plan.entries }
        : undefined;
    case 'plan_removed':
      return { type: 'plan_cleared', sessionId };
    case 'notice':
      return {
        type: 'notice',
        sessionId,
        severity: update.severity,
        title: update.title,
        ...(update.description ? { description: update.description } : {}),
      };
    default:
      return undefined;
  }
}
