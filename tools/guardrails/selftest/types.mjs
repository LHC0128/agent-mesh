/** Rule proofs: types/strict-compiler-flags and types/no-non-null-assertion. */
import { PACKAGE, ctxFor, expectClean, expectViolation } from './harness.mjs';

const strict = { strict: true, noUncheckedIndexedAccess: true, noImplicitReturns: true, noFallthroughCasesInSwitch: true };

expectViolation(
  'types/strict-compiler-flags',
  ctxFor({ tsconfigs: [{ rel: 'packages/demo/tsconfig.json', options: { ...strict, noUncheckedIndexedAccess: false } }] }),
  'a package that turns a strict flag back off must be rejected',
);
expectViolation(
  'types/strict-compiler-flags',
  ctxFor({ tsconfigs: [{ rel: 'packages/demo/ui/tsconfig.json', options: { strict: true } }] }),
  'a tsconfig that does not extend the base and omits the flags must be rejected',
);
expectClean(
  'types/strict-compiler-flags',
  ctxFor({ tsconfigs: [{ rel: 'packages/demo/tsconfig.json', options: { ...strict, declaration: true } }] }),
  'a tsconfig resolving to every strict flag passes',
);

expectViolation(
  'types/no-non-null-assertion',
  ctxFor({ src: [{ rel: PACKAGE + 'bang.ts', text: 'export const first = (xs: string[]) => xs[0]!.trim();\n' }] }),
  'arr[i]! must be rejected in src',
);
expectViolation(
  'types/no-non-null-assertion',
  ctxFor({ uiSrc: [{ rel: 'packages/demo/ui/src/dom.ts', text: "export const el = document.querySelector('#x')!;\n" }] }),
  'a DOM lookup forced with ! must be rejected in ui/src',
);
expectClean(
  'types/no-non-null-assertion',
  ctxFor({
    src: [{ rel: PACKAGE + 'ok.ts', text: "export const first = (xs: string[]) => (xs[0] ?? '').trim();\nexport const ne = (a: number, b: number) => a !== b;\n" }],
  }),
  'a guarded index read and the != operator pass',
);

// hygiene/no-floating-promise (type-aware): Node side rejects void and .finally-only; UI accepts void.
const asyncDecl = 'async function work(): Promise<number> { return 1; }\n';
expectViolation(
  'hygiene/no-floating-promise',
  ctxFor({ src: [{ rel: PACKAGE + 'float.ts', text: asyncDecl + 'export function go(): void { work(); }\n' }] }),
  'a bare un-awaited promise must be rejected',
);
expectViolation(
  'hygiene/no-floating-promise',
  ctxFor({ src: [{ rel: PACKAGE + 'voided.ts', text: asyncDecl + 'export function go(): void { void work().finally(() => undefined); }\n' }] }),
  'void p.finally() in Node code must be rejected: the derived promise re-rejects unobserved',
);
expectViolation(
  'hygiene/no-floating-promise',
  ctxFor({ uiSrc: [{ rel: 'packages/demo/ui/src/float.ts', text: asyncDecl + 'export function go(): void { work(); }\n' }] }),
  'a bare floating promise must be rejected in ui/src too',
);
expectClean(
  'hygiene/no-floating-promise',
  ctxFor({
    src: [{
      rel: PACKAGE + 'handled.ts',
      text: asyncDecl +
        'const log = (e: unknown): void => console.warn(e);\n' +
        'export async function go(): Promise<number> {\n' +
        '  await work();\n  void work().catch(log);\n  work().then(() => 1, log);\n  work().catch(log).finally(() => undefined);\n' +
        '  [1].map((n) => n + 1);\n  return work();\n}\n',
    }],
    uiSrc: [{ rel: 'packages/demo/ui/src/fire.ts', text: asyncDecl + 'export function go(): void { void work(); }\n' }],
  }),
  'await / return / .catch / .then(ok, err) / handled-then-finally pass, and void is accepted in ui/src',
);
