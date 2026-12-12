import type { AcpDiagnosticEvent, AcpDiagnosticListener } from './types.js';

/**
 * Reports a best-effort failure to the configured diagnostic sink.
 *
 * The sink is the last observability boundary: a throwing sink must not abort the protocol
 * or lifecycle path, and re-reporting through the same channel would recurse. A sink failure
 * therefore goes to stderr instead of back through reportDiagnostic.
 */
export function reportDiagnostic(
  sink: AcpDiagnosticListener | undefined,
  scope: string,
  error: unknown,
): void {
  if (!sink) return;
  const event: AcpDiagnosticEvent = { scope, error, timestamp: new Date().toISOString() };
  try {
    sink(event);
  } catch (sinkError) {
    console.warn(`[acp-core] onDiagnostic listener threw for scope '${scope}'`, sinkError);
  }
}
