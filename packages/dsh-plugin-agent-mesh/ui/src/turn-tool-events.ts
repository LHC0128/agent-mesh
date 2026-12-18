/**
 * Pure reducer for ACP tool and permission turn events (`tool_call`, `tool_update`,
 * `permission_requested`, `permission_decided`) shared across chat timelines, live
 * swarm feeds, and archived history replays.
 */
import type { AmChatMessage } from './ui-composer-types.js';
import type { AmTurnEvent } from './ui-models.js';
import { templateFor, tr } from './i18n/index.js';

const SYNTHETIC_PERMISSION_PREFIX = 'perm:';
const TERMINAL_TOOL_STATUSES: ReadonlySet<string> = new Set(['completed', 'failed', 'error']);

export type PermissionOutcomeKind = 'allowed' | 'rejected' | 'cancelled' | 'error';

export interface ApplyToolTurnEventOptions {
  createId: () => string;
  appendMissingUpdate?: boolean;
  maxItems?: number;
}

const PENDING_PREFIX_KEY = 'chat.permissionPendingPrefix';

/** Prefix written in front of a tool title while it waits for approval (current language). */
function permissionPendingPrefix(): string {
  return tr(PENDING_PREFIX_KEY);
}

/** The pending prefix the row carries in any shipped language (a switch must not strand a row). */
function pendingPrefixOf(text: string): string | null {
  for (const lang of ['zh', 'en'] as const) {
    const prefix = templateFor(lang, PENDING_PREFIX_KEY);
    if (prefix && text.startsWith(prefix)) return prefix;
  }
  return null;
}

/** Removes the transient "waiting for approval" prefix once a tool call leaves the pending-approval state. */
export function stripPermissionPrefix(text: string): string {
  const prefix = pendingPrefixOf(text);
  return prefix ? text.slice(prefix.length) : text;
}

/** Classifies an ACP `permission_decided` outcome token into one of four display states. */
export function classifyPermissionOutcome(outcome: string): PermissionOutcomeKind {
  const raw = String(outcome || '').trim().toLowerCase();
  if (raw === 'error') return 'error';
  if (!raw || raw === 'cancelled' || raw === 'canceled' || raw === 'abort' || raw === 'aborted') {
    return 'cancelled';
  }
  if (/(^|[_-])(reject|deny|denied|refuse|disallow|forbid|block)/.test(raw)) {
    return 'rejected';
  }
  return 'allowed';
}

function findLastToolIndex(list: readonly AmChatMessage[], toolCallId?: string): number {
  if (!toolCallId) return -1;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const row = list[i];
    if (row?.role === 'tool' && row.toolCallId === toolCallId) return i;
  }
  return -1;
}

function findLastPendingPermissionIndex(list: readonly AmChatMessage[]): number {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const row = list[i];
    if (row?.role === 'tool' && row.status === 'pending' && pendingPrefixOf(row.text) !== null) {
      return i;
    }
  }
  return -1;
}

function isSyntheticPermissionId(toolCallId?: string): boolean {
  return Boolean(toolCallId && toolCallId.startsWith(SYNTHETIC_PERMISSION_PREFIX));
}

function isEvictableLowLevelMessage(row: {
  role: string;
  toolCallId?: string;
  kind?: string;
}): boolean {
  if (row.role === 'thought') return true;
  if (row.role === 'tool') return Boolean(row.toolCallId) || row.kind !== 'swarm_receipt';
  return false;
}

/**
 * Caps a transcript at `maxItems` while protecting earlier `user`, `assistant`, and `error`
 * turns: the oldest low-level `thought`/`tool` records are dropped first, and only if the
 * remaining messages still exceed `maxItems` are the oldest turns trimmed.
 */
export function trimTranscriptMessages<
  T extends { role: string; toolCallId?: string; kind?: string },
>(messages: readonly T[], maxItems: number): T[] {
  if (maxItems <= 0) return [];
  if (messages.length <= maxItems) return messages as T[];
  let excess = messages.length - maxItems;
  const kept: T[] = [];
  for (const item of messages) {
    if (excess > 0 && isEvictableLowLevelMessage(item)) {
      excess -= 1;
      continue;
    }
    kept.push(item);
  }
  return kept.length > maxItems ? kept.slice(kept.length - maxItems) : kept;
}

function appendRow(
  list: readonly AmChatMessage[],
  row: AmChatMessage,
  maxItems?: number,
): AmChatMessage[] {
  const next = [...list, row];
  return maxItems ? trimTranscriptMessages(next, maxItems) : next;
}

/**
 * Applies a single tool/permission turn event to an existing message list, returning a new
 * array when the list changed or `null` when the event is a no-op / unhandled type.
 */
export function applyToolTurnEvent(
  list: readonly AmChatMessage[],
  event: AmTurnEvent,
  options: ApplyToolTurnEventOptions,
): AmChatMessage[] | null {
  if (event.type === 'tool_call') {
    const idx = findLastToolIndex(list, event.toolCallId);
    const prev = list[idx];
    if (prev !== undefined) {
      const nextStatus = event.status ?? prev.status;
      const keepPendingPrefix =
        prev.status === 'pending' &&
        pendingPrefixOf(prev.text) !== null &&
        (!nextStatus || nextStatus === 'pending');
      const rawTitle = event.title || stripPermissionPrefix(prev.text) || event.kind || tr('chat.toolCall');
      const nextText = keepPendingPrefix ? `${permissionPendingPrefix()}${rawTitle}` : rawTitle;
      const next = [...list];
      next[idx] = {
        ...prev,
        text: nextText,
        ...(nextStatus ? { status: nextStatus } : {}),
        ...(event.kind || prev.kind ? { kind: event.kind || prev.kind } : {}),
        ...(event.content ? { content: event.content } : {}),
      };
      return next;
    }
    const id = options.createId();
    return appendRow(
      list,
      {
        id,
        role: 'tool',
        text: event.title || event.kind || tr('chat.toolCall'),
        toolCallId: event.toolCallId || `tool:${id}`,
        ...(event.status ? { status: event.status } : {}),
        ...(event.kind ? { kind: event.kind } : {}),
        ...(event.content ? { content: event.content } : {}),
      },
      options.maxItems,
    );
  }

  if (event.type === 'tool_update') {
    const idx = findLastToolIndex(list, event.toolCallId);
    const prev = list[idx];
    if (prev !== undefined) {
      const nextStatus = event.status ?? prev.status;
      const nextText = event.title
        ? event.title
        : nextStatus && nextStatus !== 'pending'
          ? stripPermissionPrefix(prev.text)
          : prev.text;
      const next = [...list];
      next[idx] = {
        ...prev,
        text: nextText,
        ...(event.status ? { status: event.status } : {}),
        ...(event.content ? { content: event.content } : {}),
      };
      return next;
    }
    if (!options.appendMissingUpdate) return null;
    const id = options.createId();
    return appendRow(
      list,
      {
        id,
        role: 'tool',
        text: event.title || event.toolCallId || tr('chat.toolCall'),
        toolCallId: event.toolCallId || `tool:${id}`,
        ...(event.status ? { status: event.status } : {}),
        ...(event.content ? { content: event.content } : {}),
      },
      options.maxItems,
    );
  }

  if (event.type === 'permission_requested') {
    const idx = findLastToolIndex(list, event.toolCallId);
    const prev = list[idx];
    if (prev !== undefined) {
      const prevBase = stripPermissionPrefix(prev.text);
      const baseTitle =
        prevBase && prevBase !== tr('chat.toolCall')
          ? prevBase
          : event.title || prevBase || event.kind || tr('chat.toolCall');
      const nextKind = prev.kind || event.kind;
      const next = [...list];
      next[idx] = {
        ...prev,
        text: `${permissionPendingPrefix()}${baseTitle}`,
        status: 'pending',
        ...(nextKind ? { kind: nextKind } : {}),
      };
      return next;
    }
    const id = options.createId();
    const toolCallId = event.toolCallId || `${SYNTHETIC_PERMISSION_PREFIX}${id}`;
    const baseTitle = event.title || event.kind || tr('chat.toolCall');
    return appendRow(
      list,
      {
        id,
        role: 'tool',
        toolCallId,
        text: `${permissionPendingPrefix()}${baseTitle}`,
        status: 'pending',
        kind: event.kind || 'permission',
      },
      options.maxItems,
    );
  }

  if (event.type === 'permission_decided') {
    let idx = findLastToolIndex(list, event.toolCallId);
    if (idx < 0 && !event.toolCallId) {
      idx = findLastPendingPermissionIndex(list);
    }
    const prev = list[idx];
    if (prev === undefined) return null;
    const baseTitle = stripPermissionPrefix(prev.text) || tr('chat.toolCall');
    const decision = classifyPermissionOutcome(event.outcome);
    const next = [...list];
    if (decision === 'allowed') {
      const nextStatus =
        prev.status && TERMINAL_TOOL_STATUSES.has(prev.status)
          ? prev.status
          : isSyntheticPermissionId(prev.toolCallId)
            ? 'completed'
            : 'in_progress';
      next[idx] = { ...prev, text: baseTitle, status: nextStatus };
      return next;
    }
    const prefix =
      decision === 'rejected'
        ? tr('chat.permissionRejectedPrefix')
        : decision === 'cancelled'
          ? tr('chat.permissionCancelledPrefix')
          : tr('chat.permissionErrorPrefix');
    next[idx] = { ...prev, text: `${prefix}${baseTitle}`, status: 'failed' };
    return next;
  }

  return null;
}
