import { isRecord, parseJson } from '@agent-mesh/wire';

/** One JSON-RPC 2.0 message as the swarm MCP transports see it (request, notification or reply). */
export interface JsonRpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: unknown;
}

/** Narrows untrusted input to a JSON-RPC message; anything that is not an object is rejected. */
export function toJsonRpcMessage(value: unknown): JsonRpcMessage | null {
  if (!isRecord(value)) return null;
  const { id, method, params } = value;
  if (id !== undefined && id !== null && typeof id !== 'string' && typeof id !== 'number') return null;
  if (method !== undefined && typeof method !== 'string') return null;
  if (params !== undefined && !isRecord(params)) return null;
  return value as JsonRpcMessage;
}

/**
 * Parses an HTTP body into JSON-RPC messages (single or batch). Invalid JSON and anything that is
 * not a message (null, strings, arrays of non-objects) are reported, never dereferenced.
 */
export function parseJsonRpcBody(raw: string): { ok: true; messages: JsonRpcMessage[] } | { ok: false; error: string } {
  let data: unknown;
  try {
    data = parseJson(raw);
  } catch {
    return { ok: false, error: 'invalid json' };
  }
  const items = Array.isArray(data) ? data : [data];
  const messages: JsonRpcMessage[] = [];
  for (const item of items) {
    const message = toJsonRpcMessage(item);
    if (!message) return { ok: false, error: 'invalid json-rpc message' };
    messages.push(message);
  }
  return { ok: true, messages };
}
