/**
 * the single request path plus session command, diff and merge helpers.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmDict, AmHttpOptions, AmSettingsPayload } from './ui-types.js';
import type { AmConfigUpdateResponse, AmMergeResult, AmPermissionResolution, AmSessionDiff, AmSkillSyncOptions, AmSkillSyncResult } from './ui-models.js';
import type { AmForkResponse, AmRewindResponse, AmSessionCommandResponse, AmSteerResponse } from './ui-composer-types.js';
import type { AcpPermissionPolicy, HandoffBundle, HandoffMessage } from './contracts.js';
import { tr } from './i18n/index.js';
import { isCleanMergeResult } from './swarm-safety.js';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The single request path: JSON in, JSON out, failures thrown. */
export async function apiJson<T = unknown>(url: string, options: AmHttpOptions = {}): Promise<T> {
  const { timeoutMs, headers, signal, ...rest } = options;
  let effectiveSignal = signal;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;
  let onOuterAbort: (() => void) | null = null;
  if (typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0) {
    const controller = new AbortController();
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    if (signal) {
      if (signal.aborted) {
        controller.abort(signal.reason);
      } else {
        onOuterAbort = () => controller.abort(signal.reason);
        signal.addEventListener('abort', onOuterAbort, { once: true });
      }
    }
    effectiveSignal = controller.signal;
  }
  try {
    const res = await fetch(url, {
      ...rest,
      ...(effectiveSignal ? { signal: effectiveSignal } : {}),
      headers: {
        'content-type': 'application/json',
        ...(headers || {}),
      },
    });
    if (res.type === 'opaqueredirect') throw new ApiError(302, 'Redirect');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ApiError(res.status, data.error || `HTTP ${res.status}`);
    }
    return data;
  } catch (error) {
    if (timedOut) {
      throw new ApiError(408, 'HTTP 408');
    }
    throw error;
  } finally {
    if (timer !== null) clearTimeout(timer);
    if (signal && onOuterAbort) signal.removeEventListener('abort', onOuterAbort);
  }
}


/** Read per call so the hint text follows the current language. */
function serverErrorHints(): Array<[RegExp, string]> {
  return [
    [/failed to fetch|networkerror|load failed/i, tr('common.errUnreachable')],
    [/missing required/i, tr('common.errMissingRequired')],
    [/not found/i, tr('common.errNotFound')],
    [/unknown agent mesh endpoint/i, tr('common.errUnknownEndpoint')],
    [/request body must be/i, tr('common.errBadRequestBody')],
    [/too large/i, tr('common.errTooLarge')],
    [/untrusted host/i, tr('common.errUntrustedHost')],
  ];
}


/** Server messages name protocol fields, so the UI only ever shows plain language. */
export function describeError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const http = /^HTTP (\d+)$/.exec(raw);
  if (http) return tr('common.failedWithHttp', { fallback, status: http[1] });
  for (const [pattern, text] of serverErrorHints()) {
    if (pattern.test(raw)) return tr('common.failedWithHint', { fallback, text });
  }
  console.warn('[agent-mesh] request failed:', raw);
  return fallback;
}


export const sessionUrl = (sessionId: string, suffix: string) =>
  `/agent-mesh/api/sessions/${encodeURIComponent(sessionId)}${suffix}`;


export async function loadSessionDiff(sessionId: string): Promise<string> {
  const data = await apiJson<AmSessionDiff>(sessionUrl(sessionId, '/diff'));
  return `branch: ${data.branch || '(detached)'}\n${data.diffText || tr('common.noCodeChanges')}`;
}


export async function mergeSession(
  sessionId: string,
  options: { dryRun?: boolean; strategy?: string; commitMessage?: string } = {},
): Promise<AmMergeResult> {
  const { strategy = 'merge', commitMessage } = options;
  const dryRun = options.dryRun !== false;
  return apiJson(sessionUrl(sessionId, '/merge'), {
    method: 'POST',
    body: JSON.stringify({
      strategy,
      dryRun,
      ...(commitMessage ? { commitMessage } : {}),
    }),
  });
}


export async function closeAcpSession(
  sessionId: string,
  options: { worktree?: boolean } = {},
): Promise<unknown> {
  const removeWorktree = Boolean(options.worktree);
  return apiJson(sessionUrl(sessionId, '/close'), {
    method: 'POST',
    body: JSON.stringify({ removeWorktree, deleteBranch: removeWorktree, force: true }),
  });
}


export function describeMerge(result: AmMergeResult | null | undefined, dryRun: boolean): string {
  if (result && isCleanMergeResult(result, dryRun)) {
    if (dryRun) return tr('common.mergePreflightOk');
    const branch = result.targetBranch || tr('common.mergeTargetBranchFallback');
    return tr('common.mergedInto', { branch });
  }
  const count = (result?.conflictedFiles || []).length;
  const head = dryRun ? tr('common.mergePreflightFailed') : tr('common.mergeFailed');
  const text = count ? tr('common.mergeConflicts', { head, count }) : head;
  const reason = result?.message;
  return reason ? tr('common.textWithReason', { text, reason }) : text;
}


export async function cancelSession(sessionId: string): Promise<unknown> {
  return apiJson(sessionUrl(sessionId, '/cancel'), {
    method: 'POST',
    body: JSON.stringify({}),
  });
}


/**
 * Stops the `/ask` request registered under `requestKey`. This is the only handle a turn has
 * before its ACP session id is known, so the stop button needs it for a conversation's first turn.
 */
export async function cancelAsk(requestKey: string): Promise<{ cancelled?: boolean }> {
  return apiJson<{ cancelled?: boolean }>('/agent-mesh/api/ask/cancel', {
    method: 'POST',
    body: JSON.stringify({ requestKey }),
  });
}


export async function steerSession(
  sessionId: string,
  payload: { prompt: string; content?: unknown[]; idleBehavior?: 'promptRequired' },
): Promise<AmSteerResponse> {
  return apiJson<AmSteerResponse>(sessionUrl(sessionId, '/steer'), {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}


export async function rewindSession(
  sessionId: string,
  cursorId: string,
): Promise<AmRewindResponse> {
  return apiJson<AmRewindResponse>(sessionUrl(sessionId, '/rewind'), {
    method: 'POST',
    body: JSON.stringify({ cursorId }),
  });
}


export async function forkSession(
  sessionId: string,
  options: { cursorId?: string } = {},
): Promise<AmForkResponse> {
  return apiJson<AmForkResponse>(sessionUrl(sessionId, '/fork'), {
    method: 'POST',
    body: JSON.stringify(options),
  });
}


export async function setSessionModel(
  sessionId: string,
  modelId: string,
): Promise<AmSessionCommandResponse> {
  return apiJson<AmSessionCommandResponse>(sessionUrl(sessionId, '/model'), {
    method: 'POST',
    body: JSON.stringify({ modelId }),
  });
}


export async function setSessionMode(
  sessionId: string,
  modeId: string,
): Promise<AmSessionCommandResponse> {
  return apiJson<AmSessionCommandResponse>(sessionUrl(sessionId, '/mode'), {
    method: 'POST',
    body: JSON.stringify({ modeId }),
  });
}


export async function setSessionConfigOption(
  sessionId: string,
  configId: string,
  value: unknown,
): Promise<AmSessionCommandResponse> {
  return apiJson<AmSessionCommandResponse>(sessionUrl(sessionId, '/config-option'), {
    method: 'POST',
    body: JSON.stringify({ configId, value }),
  });
}


export async function setSessionPermissionPolicy(
  sessionId: string,
  permissionPolicy: AcpPermissionPolicy,
): Promise<AmSessionCommandResponse> {
  return apiJson<AmSessionCommandResponse>(sessionUrl(sessionId, '/permission-policy'), {
    method: 'POST',
    body: JSON.stringify({ permissionPolicy }),
  });
}


const deciding = new Set<string>();

export async function decideApproval(
  approvalId: string,
  payload: AmPermissionResolution | AmDict,
): Promise<unknown> {
  if (deciding.has(approvalId)) throw new ApiError(409, tr('chat.submitApproval'));
  deciding.add(approvalId);
  try {
    return await apiJson(`/agent-mesh/api/approvals/${encodeURIComponent(approvalId)}`, {
      method: 'POST', body: JSON.stringify(payload),
    });
  } finally {
    deciding.delete(approvalId);
  }
}


export async function saveSettings(settings: AmSettingsPayload): Promise<AmConfigUpdateResponse> {
  return apiJson('/agent-mesh/api/config', {
    method: 'POST',
    body: JSON.stringify(settings),
  });
}


export async function runSkillSync(options: AmSkillSyncOptions): Promise<AmSkillSyncResult> {
  return apiJson('/agent-mesh/api/skills/sync', {
    method: 'POST',
    body: JSON.stringify(options),
  });
}


export async function deleteBinding(dshSessionId: string): Promise<unknown> {
  return apiJson(`/agent-mesh/api/bindings/${encodeURIComponent(dshSessionId)}`, {
    method: 'DELETE',
  });
}


export interface AmHandoffRequest {
  sourceSessionId: string;
  sourceAdapterId?: string;
  sourceTitle?: string;
  cwd?: string;
  workspaceMode?: 'inherit' | 'worktree';
}


export async function prepareHandoff(input: AmHandoffRequest): Promise<HandoffBundle | null> {
  return (await requestHandoff(input)).handoff;
}


/** Same zero-inference handoff, plus the source turns for display after an in-place switch. */
export async function requestHandoff(
  input: AmHandoffRequest & { includeTranscript?: boolean; stageNative?: boolean; nativeSummary?: string },
): Promise<{ handoff: HandoffBundle | null; transcript: HandoffMessage[]; staged: boolean }> {
  const data = await apiJson<{ handoff?: HandoffBundle | null; transcript?: HandoffMessage[]; staged?: boolean }>(
    '/agent-mesh/api/handoff',
    { method: 'POST', body: JSON.stringify(input) },
  );
  return {
    handoff: data.handoff ?? null,
    transcript: Array.isArray(data.transcript) ? data.transcript : [],
    staged: data.staged === true,
  };
}

/** The handoff the server still holds for a native DSH session, or null once a turn took it. */
export async function fetchNativeHandoff(dshSessionId: string): Promise<HandoffBundle | null> {
  const data = await apiJson<{ handoff?: HandoffBundle | null }>(
    `/agent-mesh/api/handoff/native?dshSessionId=${encodeURIComponent(dshSessionId)}`,
  );
  return data.handoff ?? null;
}

export async function cancelNativeHandoff(dshSessionId: string): Promise<void> {
  await apiJson('/agent-mesh/api/handoff/native/cancel', { method: 'POST', body: JSON.stringify({ dshSessionId }) });
}
