/** Rule proofs: dup/canonical-helper and boundary/no-json-parse-cast. */
import { PACKAGE, ctxFor, expectClean, expectViolation } from './harness.mjs';

// dup/canonical-helper: local copies of owned helpers and the inline errorMessage pattern are rejected
expectViolation(
  'dup/canonical-helper',
  ctxFor({
    src: [
      {
        rel: PACKAGE + 'copy.ts',
        text:
          'function isRecord(value: unknown): value is Record<string, unknown> {\n' +
          "  return typeof value === 'object' && value !== null && !Array.isArray(value);\n" +
          '}\n',
      },
    ],
  }),
  'the 8x copied isRecord must be rejected outside @agent-mesh/wire',
);
expectViolation(
  'dup/canonical-helper',
  ctxFor({ src: [{ rel: PACKAGE + 'arrow.ts', text: 'const errorMessage = (e: unknown) => String(e);\n' }] }),
  'an arrow-function copy under an owned name must be rejected',
);
expectViolation(
  'dup/canonical-helper',
  ctxFor({ src: [{ rel: PACKAGE + 'inline.ts', text: 'export const m = (err: unknown) => err instanceof Error ? err.message : String(err);\n' }] }),
  'the inline errorMessage pattern must be rejected',
);
expectClean(
  'dup/canonical-helper',
  ctxFor({
    src: [
      {
        rel: 'packages/wire/src/guards.ts',
        text: 'export function isRecord(value: unknown): value is Record<string, unknown> {\n  return true;\n}\n',
      },
      {
        rel: PACKAGE + 'use.ts',
        text:
          "import { errorMessage } from '@agent-mesh/wire';\n" +
          'export function describeAcpError(e: unknown): string { return errorMessage(e); }\n' +
          "export const other = (e: unknown) => e instanceof Error ? e.message : 'unknown';\n",
      },
    ],
  }),
  'the owner file, imports, distinctly named helpers and other fallbacks stay allowed',
);

// boundary/no-json-parse-cast: external JSON must be read as unknown and narrowed
expectViolation(
  'boundary/no-json-parse-cast',
  ctxFor({ src: [{ rel: PACKAGE + 'rpc.ts', text: 'export const m = JSON.parse(line) as { id?: number };\n' }] }),
  'the quota.ts `JSON.parse(line) as CodexRpcResponse` shape must be rejected',
);
expectViolation(
  'boundary/no-json-parse-cast',
  ctxFor({ uiSrc: [{ rel: 'packages/demo/ui/src/sse.ts', text: 'export const ev = (JSON.parse(data) as Ev).type;\n' }] }),
  'panel code is covered too, including parenthesized casts',
);
expectClean(
  'boundary/no-json-parse-cast',
  ctxFor({
    src: [{ rel: PACKAGE + 'ok.ts', text: 'export const a = JSON.parse(text) as unknown;\nexport const b: unknown = JSON.parse(text);\n' }],
    uiSrc: [{ rel: 'packages/demo/ui/src/ok.ts', text: 'export const c = JSON.parse(data) as unknown;\n' }],
  }),
  'reading JSON as unknown stays allowed',
);
