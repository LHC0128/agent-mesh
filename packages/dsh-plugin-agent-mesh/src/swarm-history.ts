/**
 * Non-destructive rollover history: before an ACP session is closed, its transcript snapshot and
 * worktree commit are written to `<swarmId>.sessions/<member>-v<version>.json` under the swarm
 * state directory. The sidecar is what makes a rolled-over version readable after the managed
 * session is gone; every path derived from a user-supplied member name is confined to that dir.
 */
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import type { AcpTurnEvent } from '@agent-mesh/acp-core';
import {
  SwarmError,
  assertCommitAnchor,
  assertMemberName,
  assertSessionReason,
  type SwarmMemberRecord,
  type SwarmSessionVersion,
} from '@agent-mesh/swarm';
import { inspectRepo } from '@agent-mesh/worktree-manager';

import type { SwarmHost } from './swarm-host.js';
import type {
  SwarmMemberVersionTranscript,
  SwarmMemberVersionsView,
  SwarmRuntime,
} from './swarm-types.js';
import { errorMessage } from './swarm-util.js';

/** Durable per-version archive written right before the old ACP session is torn down. */
export interface SwarmSessionArchive {
  version: number;
  sessionId: string;
  worktreeCommit: string | null;
  reason: string | null;
  createdAt: string;
  events: AcpTurnEvent[];
}

const COMMIT_ANCHOR_RE = /^[0-9a-f]{7,64}$/;
const RENAME_TRANSIENT_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_MAX_ATTEMPTS = 6;
const TURN_EVENT_TYPES = new Set([
  'thought_delta',
  'text_delta',
  'tool_call',
  'tool_update',
  'mode_change',
  'commands_update',
  'config_update',
  'usage',
  'plan',
  'plan_cleared',
  'notice',
  'permission_requested',
  'permission_decided',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Structural guard for the ACP turn events embedded in an archive. */
function isTurnEvent(value: unknown): value is AcpTurnEvent {
  if (!isRecord(value)) return false;
  if (typeof value.type !== 'string' || !TURN_EVENT_TYPES.has(value.type)) return false;
  if (typeof value.sessionId !== 'string') return false;
  switch (value.type) {
    case 'thought_delta':
    case 'text_delta':
      return typeof value.text === 'string';
    case 'tool_call':
      return typeof value.toolCallId === 'string' && typeof value.title === 'string';
    case 'tool_update':
      return typeof value.toolCallId === 'string';
    case 'mode_change':
      return typeof value.currentModeId === 'string';
    case 'commands_update':
      return Array.isArray(value.commands);
    case 'usage':
      return typeof value.used === 'number' && typeof value.size === 'number';
    case 'plan':
      return Array.isArray(value.entries);
    case 'notice':
      return typeof value.severity === 'string' && typeof value.title === 'string';
    case 'permission_requested':
      return typeof value.toolCallId === 'string' && typeof value.title === 'string';
    case 'permission_decided':
      return typeof value.toolCallId === 'string' && typeof value.outcome === 'string';
    default:
      return true;
  }
}

function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative.length > 0 && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Windows antivirus/indexers transiently lock the target; retry the same atomic swap. */
async function renameArchiveWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 1; attempt <= RENAME_MAX_ATTEMPTS; attempt += 1) {
    try {
      await fs.rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (!code || !RENAME_TRANSIENT_CODES.has(code) || attempt === RENAME_MAX_ATTEMPTS) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 25 * attempt));
    }
  }
}

/** Resolves `<swarmId>.sessions` and refuses any state file outside the configured swarm dir. */
export function resolveSwarmHistoryDir(swarmDir: string, stateFilePath: string): string {
  const root = path.resolve(swarmDir);
  const resolvedState = path.resolve(stateFilePath);
  if (!isInside(root, resolvedState)) {
    throw new SwarmError(
      'STATE_CONFLICT',
      `Swarm state file ${resolvedState} is outside the swarm directory ${root}.`,
    );
  }
  const base = path.basename(resolvedState, path.extname(resolvedState));
  const dir = path.join(path.dirname(resolvedState), `${base}.sessions`);
  if (!isInside(root, dir)) {
    throw new SwarmError(
      'STATE_CONFLICT',
      `Session history directory ${dir} is outside the swarm directory ${root}.`,
    );
  }
  return dir;
}

export function sessionArchivePath(options: {
  swarmDir: string;
  stateFilePath: string;
  memberName: string;
  version: number;
}): string {
  // The member name reaches the state file from HTTP/MCP input; re-assert the documented shape
  // before it becomes a file name, and require an integer version (no `../` can survive either).
  assertMemberName(options.memberName);
  if (!Number.isSafeInteger(options.version) || options.version < 1) {
    throw new SwarmError(
      'INVALID_REQUEST',
      `Session version must be a positive integer (got ${String(options.version)}).`,
    );
  }
  const dir = resolveSwarmHistoryDir(options.swarmDir, options.stateFilePath);
  const filePath = path.join(dir, `${options.memberName}-v${options.version}.json`);
  if (!isInside(dir, filePath)) {
    throw new SwarmError('STATE_CONFLICT', `Session archive path escapes ${dir}.`);
  }
  return filePath;
}

function corruptArchive(filePath: string, detail: string): SwarmError {
  return new SwarmError(
    'STATE_CONFLICT',
    `Corrupt session archive ${filePath}: ${detail}.`,
  );
}

function parseArchive(value: unknown, filePath: string): SwarmSessionArchive {
  if (!isRecord(value)) throw corruptArchive(filePath, 'root must be a JSON object');
  if (typeof value.version !== 'number' || !Number.isInteger(value.version) || value.version < 1) {
    throw corruptArchive(filePath, 'version must be a positive integer');
  }
  if (typeof value.sessionId !== 'string' || value.sessionId.length === 0) {
    throw corruptArchive(filePath, 'sessionId must be a non-empty string');
  }
  if (
    value.worktreeCommit !== null &&
    (typeof value.worktreeCommit !== 'string' || !COMMIT_ANCHOR_RE.test(value.worktreeCommit))
  ) {
    throw corruptArchive(filePath, 'worktreeCommit must be null or lower-case hex');
  }
  if (value.reason !== null && typeof value.reason !== 'string') {
    throw corruptArchive(filePath, 'reason must be null or a string');
  }
  if (typeof value.createdAt !== 'string' || Number.isNaN(Date.parse(value.createdAt))) {
    throw corruptArchive(filePath, 'createdAt must be an ISO-8601 string');
  }
  if (!Array.isArray(value.events)) throw corruptArchive(filePath, 'events must be an array');
  const events: AcpTurnEvent[] = value.events.map((event) => {
    if (!isTurnEvent(event)) throw corruptArchive(filePath, 'events contains an unknown turn event');
    return event;
  });
  return {
    version: value.version,
    sessionId: value.sessionId,
    worktreeCommit: value.worktreeCommit,
    reason: value.reason,
    createdAt: value.createdAt,
    events,
  };
}

/** Reads one archive; null means "this version was never archived", not a corrupt file. */
export async function readSessionArchive(options: {
  swarmDir: string;
  stateFilePath: string;
  memberName: string;
  version: number;
}): Promise<SwarmSessionArchive | null> {
  const filePath = sessionArchivePath(options);
  let raw: string;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new SwarmError(
      'STATE_CONFLICT',
      `Cannot read session archive ${filePath}: ${errorMessage(error)}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw corruptArchive(filePath, 'not valid JSON');
  }
  return parseArchive(parsed, filePath);
}

/** Never persist auth headers, known credential shapes or the 24-byte Swarm bearer token. */
export function cleanHistoryText(text: string): string {
  return text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gi, '[redacted]')
    .replace(/(?:authorization|cookie)\s*[:=]\s*[^\r\n]+/gi, '[redacted]')
    .replace(/\b(?:bearer|basic)\s+[^\s,;]+/gi, '[redacted]')
    .replace(/(?:api[-_ ]?key|token|password|passwd|secret|密钥|密码)["']?\s*[:=：]\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;&]+)/gi, '[redacted]')
    .replace(/\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-)[\w-]{6,}|[0-9a-f]{48,}|eyJ[\w-]+\.[\w-]+\.[\w-]+/gi, '[redacted]');
}

const kinds = new Set(['read', 'edit', 'delete', 'move', 'search', 'execute', 'fetch', 'switch_mode', 'other']);
const statuses = new Set(['pending', 'in_progress', 'completed', 'failed']);

export function toolSummary(kind?: string, status?: string): string {
  return `${kind && kinds.has(kind) ? kind : 'tool'} · ${status && statuses.has(status) ? status : 'unknown'}`;
}

/** Old ACP titles can include entire commands. Only keep allowlisted fields, also on rollover. */
export function publicArchiveEvents(events: AcpTurnEvent[], sessionId: string): AcpTurnEvent[] {
  const visible: AcpTurnEvent[] = [];
  const tools = new Map<string, Extract<AcpTurnEvent, { type: 'tool_call' }>>();
  let text = '';
  const flush = () => {
    if (text) visible.push({ type: 'text_delta', sessionId, text: cleanHistoryText(text) });
    text = '';
  };
  for (const event of events) {
    if (event.type === 'text_delta') text += event.text;
    if (event.type !== 'tool_call' && event.type !== 'tool_update') continue;
    flush();
    const previous = tools.get(event.toolCallId);
    const kind = event.type === 'tool_call' && event.kind && kinds.has(event.kind) ? event.kind : previous?.kind;
    const status = event.status && statuses.has(event.status) ? event.status : previous?.status;
    const title = toolSummary(kind, status);
    if (previous) {
      Object.assign(previous, { title, kind, status });
    } else {
      const tool = { type: 'tool_call' as const, sessionId, toolCallId: `tool-${tools.size}`, title, kind, status };
      visible.push(tool);
      tools.set(event.toolCallId, tool);
    }
  }
  flush();
  return visible;
}

/** Atomic sidecar write: temp file + rename, so a crash leaves the previous archive intact. */
export async function writeSessionArchive(options: {
  swarmDir: string;
  stateFilePath: string;
  memberName: string;
  record: SwarmSessionVersion;
  events: AcpTurnEvent[];
}): Promise<void> {
  const filePath = sessionArchivePath({
    swarmDir: options.swarmDir,
    stateFilePath: options.stateFilePath,
    memberName: options.memberName,
    version: options.record.version,
  });
  const archive: SwarmSessionArchive = {
    version: options.record.version,
    sessionId: options.record.sessionId,
    worktreeCommit: assertCommitAnchor(options.record.worktreeCommit),
    reason: assertSessionReason(options.record.reason ? cleanHistoryText(options.record.reason) : null),
    createdAt: options.record.createdAt,
    events: publicArchiveEvents(options.events, options.record.sessionId),
  };
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
  await fs.writeFile(tempPath, JSON.stringify(archive), { encoding: 'utf8', mode: 0o600 });
  try {
    await renameArchiveWithRetry(tempPath, filePath);
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch((cleanupError: unknown) => {
      console.warn(
        `[agent-mesh/swarm] failed to remove temporary session archive ${tempPath}: ${errorMessage(cleanupError)}`,
      );
    });
    throw error;
  }
}

/**
 * Captures the worktree HEAD as the commit anchor of a session attempt. A missing/deleted
 * worktree or a non-repository path degrades to null with a visible warning; rollover still
 * keeps the transcript, which is the part that cannot be reconstructed later.
 */
export async function captureWorktreeCommit(
  host: SwarmHost,
  rt: SwarmRuntime,
  member: SwarmMemberRecord,
  worktreePath: string | null,
): Promise<string | null> {
  if (!worktreePath) return null;
  try {
    const inspection = await inspectRepo(worktreePath);
    return inspection.headCommit ? assertCommitAnchor(inspection.headCommit) : null;
  } catch (error) {
    host.emitWarning(
      rt.id,
      `Failed to capture the worktree commit for "${member.name}" at ${worktreePath}: ${errorMessage(error)}`,
    );
    return null;
  }
}

export function buildMemberVersionsView(
  rt: SwarmRuntime,
  member: SwarmMemberRecord,
): SwarmMemberVersionsView {
  return {
    swarmId: rt.id,
    memberName: member.name,
    activeVersion: member.activeVersion ?? 1,
    currentSessionId: member.sessionId,
    versions: rt.store.readMemberVersions(member.name),
  };
}

/**
 * Read-only transcript of one version: the durable archive first, then a still-queryable live or
 * archived ACP session. Null means neither exists (structured 404 at the HTTP layer).
 */
export async function readMemberVersionTranscript(
  host: SwarmHost,
  rt: SwarmRuntime,
  member: SwarmMemberRecord,
  version: number,
): Promise<SwarmMemberVersionTranscript | null> {
  const versions = rt.store.readMemberVersions(member.name);
  const meta = versions.find((entry) => entry.version === version);
  if (!meta) {
    throw new SwarmError(
      'NOT_FOUND',
      `Member "${member.name}" has no session version ${String(version)}.`,
    );
  }
  const activeVersion = member.activeVersion ?? 1;
  const archived = await readSessionArchive({
    swarmDir: host.swarmDir,
    stateFilePath: rt.filePath,
    memberName: member.name,
    version,
  });
  if (archived) {
    return {
      ...archived,
      swarmId: rt.id,
      memberName: member.name,
      activeVersion,
      active: version === activeVersion,
      source: 'archive',
    };
  }
  const view = host.service.getSession(meta.sessionId);
  if (!view) return null;
  return {
    ...meta,
    swarmId: rt.id,
    memberName: member.name,
    activeVersion,
    active: version === activeVersion,
    source: 'live',
    events: view.session.recentEvents,
  };
}
