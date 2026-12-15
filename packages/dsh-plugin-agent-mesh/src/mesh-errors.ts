/**
 * Domain errors that say what went wrong by their type, so the HTTP layer maps them to a status
 * without reading the message (web-errors.ts). Messages stay exactly as they were: the panel shows
 * them, and `name` is left at the inherited 'Error' so `String(error)` output does not change.
 */

/** The caller sent something malformed or out of range (HTTP 400). */
export class ValidationError extends Error {}

/** A named session, adapter or other resource does not exist (HTTP 404). */
export class NotFoundError extends Error {}

/** The request is well formed but clashes with the current state: busy, disabled, unsupported (HTTP 409). */
export class ConflictError extends Error {}
