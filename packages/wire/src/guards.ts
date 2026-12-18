/** A plain JSON-style object (not null, not an array). Narrow `unknown` input with this, never `as`. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Maps a caller-supplied string to "not specified" when it is missing or only whitespace, and
 * trims it otherwise, so `??` fallbacks reach the configured default instead of stopping at ''.
 */
export function trimToUndefined(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** Reads a JSON text as `unknown`: narrow it with isRecord / the field readers, never `as T`. */
export function parseJson(text: string): unknown {
  return JSON.parse(text) as unknown;
}
