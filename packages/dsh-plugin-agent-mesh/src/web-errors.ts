/**
 * Error -> HTTP response mapping for every `/agent-mesh/api` route. The status comes from the
 * error's type: HttpError carries its own, the domain errors of mesh-errors.ts map one-to-one and
 * a SwarmError maps by its code. Message text decides only in the labelled legacy fallback below.
 */
import { SwarmError, type SwarmErrorCode } from '@agent-mesh/swarm';
import { ConflictError, NotFoundError, ValidationError } from './mesh-errors.js';
import { HttpError } from './web-http.js';
import { errorMessage } from '@agent-mesh/wire';

const SWARM_CODE_STATUS: Record<SwarmErrorCode, number> = {
  INVALID_REQUEST: 400,
  SCOPE_DENIED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  DEPTH_LIMIT: 409,
  STATE_CONFLICT: 409,
  BUDGET_EXHAUSTED: 409,
};

/**
 * LEGACY FALLBACK: untyped errors whose status is still inferred from the message. It exists only
 * for throw sites in `@agent-mesh/acp-core`, which cannot depend on this package (`Managed ACP
 * session not found`, `... does not support ...`, `Managed ACP session is busy`). Do not add patterns: throw
 * ValidationError / NotFoundError / ConflictError (mesh-errors.ts) or a coded SwarmError instead.
 */
const LEGACY_MESSAGE_STATUS: ReadonlyArray<readonly [RegExp, number]> = [
  [/not found/i, 404],
  [/does not support|is busy/i, 409],
];

export interface ApiErrorResponse {
  status: number;
  body: { error: string; code?: string };
  /** True when no type said what went wrong: the panel logs these, typed errors are expected. */
  untyped: boolean;
}

export function apiErrorResponse(error: unknown): ApiErrorResponse {
  const message = errorMessage(error);
  if (error instanceof HttpError) {
    return { status: error.status, body: { error: message }, untyped: false };
  }
  if (error instanceof SwarmError) {
    return {
      status: SWARM_CODE_STATUS[error.code] ?? 409,
      body: { error: message, code: error.code },
      untyped: false,
    };
  }
  if (error instanceof ValidationError) return { status: 400, body: { error: message }, untyped: false };
  if (error instanceof NotFoundError) return { status: 404, body: { error: message }, untyped: false };
  if (error instanceof ConflictError) return { status: 409, body: { error: message }, untyped: false };
  const legacy = LEGACY_MESSAGE_STATUS.find(([pattern]) => pattern.test(message));
  return { status: legacy ? legacy[1] : 500, body: { error: message }, untyped: true };
}
