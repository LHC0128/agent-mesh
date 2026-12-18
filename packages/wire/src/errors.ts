/** The message of a thrown value: Error.message, else its string form. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** errno-style code (`ENOENT`, `EPERM`, ...) of a thrown value, if it carries one. */
export function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code.length > 0 ? code : undefined;
}

/** `CODE (message)` for file-system style errors, plain message otherwise. */
export function describeFsError(error: unknown): string {
  const code = errorCode(error);
  const message = errorMessage(error);
  return code ? `${code} (${message})` : message;
}
