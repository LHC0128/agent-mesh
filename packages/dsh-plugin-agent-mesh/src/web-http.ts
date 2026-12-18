/**
 * HTTP plumbing shared by the panel's route modules: the typed error every route throws, JSON and
 * static responses, body parsing and the field validators that keep destructive flags uncoerced.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AcpPermissionPolicy, AcpPromptContent } from '@agent-mesh/acp-core';
import { isAcpPermissionPolicy } from './permissions.js';
import { normalizePromptContent, type AgentMeshService } from './service.js';
import type { SwarmSlotPreference } from './swarm-service.js';
import { errorMessage } from '@agent-mesh/wire';

/** Hard cap on a JSON body; larger requests are rejected before they are buffered. */
const MAX_BODY_BYTES = 16 * 1024 * 1024;

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  const buf = Buffer.from(JSON.stringify(body), 'utf8');
  res.writeHead(status, {
    ...headers,
    'content-type': 'application/json; charset=utf-8',
    'content-length': buf.byteLength,
    'cache-control': 'no-store',
  });
  res.end(buf);
}

export function sendStatic(
  req: IncomingMessage,
  res: ServerResponse,
  contentType: string,
  body: Buffer,
  etag: string,
): void {
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { etag, 'cache-control': 'no-cache' });
    res.end();
    return;
  }
  res.writeHead(200, {
    'content-type': contentType,
    'content-length': body.byteLength,
    etag,
    'cache-control': 'no-cache',
  });
  res.end(body);
}

export function extractHostName(rawHost: string | string[] | undefined): string {
  const value = Array.isArray(rawHost) ? rawHost[0] ?? '' : rawHost ?? '';
  const trimmed = value.trim().toLowerCase();
  if (trimmed.startsWith('[')) {
    const end = trimmed.indexOf(']');
    if (end > 0) return trimmed.slice(1, end);
  }
  return trimmed.replace(/:\d+$/, '');
}

export async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new HttpError(413, 'Request body too large.');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'Request body must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

export function requiredString(obj: Record<string, unknown>, key: string): string {
  const val = obj[key];
  if (typeof val !== 'string' || !val.trim()) {
    throw new HttpError(400, `Missing required string field '${key}'.`);
  }
  return val;
}

export function optionalString(obj: Record<string, unknown>, key: string): string | undefined {
  const val = obj[key];
  return typeof val === 'string' && val.trim() ? val : undefined;
}

/** A configured positive integer is validated, never coerced: present-but-invalid is a 400. */
export function optionalPositiveInt(
  obj: Record<string, unknown>,
  key: string,
): number | undefined {
  const val = obj[key];
  if (val === undefined) return undefined;
  if (typeof val !== 'number' || !Number.isSafeInteger(val) || val < 1) {
    throw new HttpError(400, `Field '${key}' must be a positive integer.`);
  }
  return val;
}

/**
 * Destructive flags are never coerced: Boolean("false") is true, which would turn a
 * safety check into a real merge/force-delete. Missing values use the safe default.
 */
export function optionalBoolean(obj: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const val = obj[key];
  if (val === undefined) return fallback;
  if (typeof val !== 'boolean') {
    throw new HttpError(400, `Field '${key}' must be a boolean.`);
  }
  return val;
}

/** Drops non-strings; an all-empty list falls back to undefined so callers keep their default. */
export function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()));
  return out.length > 0 ? out : undefined;
}

/**
 * verifyCommands are executed by the host gate, so empty/shell-looking entries must reach the
 * validator instead of being silently dropped here; it fails closed with a 400.
 */
export function verifyCommandList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === 'string');
}
export function parseSwarmSlots(value: unknown): SwarmSlotPreference[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: SwarmSlotPreference[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const adapterId = optionalString(rec, 'adapterId');
    if (!adapterId) continue;
    const permission =
      rec.permission === 'read_only' || rec.permission === 'workspace_full'
        ? rec.permission
        : undefined;
    const workspaceMode =
      rec.workspaceMode === 'inherit' || rec.workspaceMode === 'worktree'
        ? rec.workspaceMode
        : undefined;
    out.push({
      adapterId,
      ...(optionalString(rec, 'name') ? { name: optionalString(rec, 'name') } : {}),
      ...(optionalString(rec, 'model') ? { model: optionalString(rec, 'model') } : {}),
      ...(optionalString(rec, 'reasoningEffort')
        ? { reasoningEffort: optionalString(rec, 'reasoningEffort') }
        : {}),
      ...(permission ? { permission } : {}),
      ...(workspaceMode ? { workspaceMode } : {}),
    });
  }
  return out.length > 0 ? out : undefined;
}

export function permissionPolicyFrom(service: AgentMeshService, value: unknown): AcpPermissionPolicy {
  if (value === undefined) return service.getSettings().defaultPermissionPolicy;
  if (!isAcpPermissionPolicy(value)) {
    throw new HttpError(
      400,
      "Field 'permissionPolicy' must be one of 'ask_user', 'auto_allow', 'read_only', 'deny_all'.",
    );
  }
  return value;
}

export function parsePromptContent(body: Record<string, unknown>): AcpPromptContent[] {
  try {
    return normalizePromptContent(body.content);
  } catch (error) {
    throw new HttpError(400, errorMessage(error));
  }
}

export function readPromptText(body: Record<string, unknown>, content: AcpPromptContent[]): string {
  const prompt = typeof body.prompt === 'string' ? body.prompt : '';
  if (!prompt.trim() && content.length === 0) {
    throw new HttpError(400, "Missing required string field 'prompt'.");
  }
  return prompt;
}
