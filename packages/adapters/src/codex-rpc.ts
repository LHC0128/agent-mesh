import { isRecord, parseJson } from '@agent-mesh/wire';

/** One reply of the Codex app-server JSON-RPC stream (stdout, one message per line). */
export interface CodexRpcResponse {
  id?: number;
  result?: unknown;
  error?: { message?: unknown };
}

/**
 * Narrows one app-server stdout line; non-objects (null, numbers, strings) are skipped, not
 * dereferenced: a line such as `null` used to throw inside the stdout data handler.
 */
export function toCodexRpcResponse(line: string): CodexRpcResponse | null {
  let data: unknown;
  try {
    data = parseJson(line);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  const response: CodexRpcResponse = {};
  if (typeof data.id === 'number') response.id = data.id;
  if ('result' in data) response.result = data.result;
  if (data.error) {
    response.error = isRecord(data.error) ? { message: data.error.message } : { message: data.error };
  }
  return response;
}
