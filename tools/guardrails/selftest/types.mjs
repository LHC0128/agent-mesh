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

// tests/no-hand-rolled-wait: copied poll loops and guessed sleeps are rejected; waitFor / tick() / fixtures pass.
const T = 'packages/demo/tests/';
expectViolation(
  'tests/no-hand-rolled-wait',
  ctxFor({ tests: [{ rel: T + 'poll.test.mjs', text:
    'async function waitFor(p) {\n  for (;;) {\n    if (await p()) return;\n    await new Promise((r) => setTimeout(r, 20));\n  }\n}\n' }] }),
  'a hand-rolled deadline+sleep loop must be rejected',
);
expectViolation(
  'tests/no-hand-rolled-wait',
  ctxFor({ tests: [{ rel: T + 'guess.test.mjs', text: "const delay = (ms) => new Promise((r) => setTimeout(r, ms));\nawait delay(1200);\n" }] }),
  'a fixed 1200ms sleep waiting for an outcome must be rejected',
);
expectClean(
  'tests/no-hand-rolled-wait',
  ctxFor({ tests: [
    { rel: T + 'ok.test.mjs', text: "import { waitFor, tick } from '../../../tools/test-support/wait.mjs';\nawait waitFor(() => true, { label: 'x' });\nawait tick();\nawait new Promise((r) => setTimeout(r, 10));\n" },
    { rel: T + 'fixtures/slow-agent.mjs', text: 'while (true) { await new Promise((r) => setTimeout(r, 5000)); }\n' },
  ] }),
  'waitFor, a single tick, a short yield and fixture agents pass',
);

// tests/own-worktree-parent: a repo directly in os.tmpdir() or a delete of the shared worktree folder is rejected.
expectViolation(
  'tests/own-worktree-parent',
  ctxFor({ tests: [{ rel: T + 'flat.test.mjs', text:
    "async function mk() {\n  const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'r-'));\n  await git(repo, ['init', '-b', 'main']);\n  return repo;\n}\n" }] }),
  'a git repo made directly in os.tmpdir() must be rejected',
);
expectViolation(
  'tests/own-worktree-parent',
  ctxFor({ tests: [{ rel: T + 'exec.test.mjs', text:
    "const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'r-')));\nexecFileSync('git', ['init'], { cwd: dir });\n" }] }),
  'execFile git init with cwd in os.tmpdir() must be rejected',
);
expectViolation(
  'tests/own-worktree-parent',
  ctxFor({ tests: [{ rel: T + 'wipe.test.mjs', text:
    "await fs.rm(path.join(path.dirname(repo), '.agent-mesh-worktrees'), { recursive: true, force: true });\n" }] }),
  'deleting the shared .agent-mesh-worktrees folder must be rejected',
);
expectClean(
  'tests/own-worktree-parent',
  ctxFor({ tests: [{ rel: T + 'nested.test.mjs', text:
    "async function mk() {\n  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'r-'));\n  const repo = path.join(root, 'repo');\n" +
    "  await git(repo, ['init', '-b', 'main']);\n  return { root, repo };\n}\n" +
    "async function other() {\n  const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'cfg-'));\n  return repo;\n}\nawait fs.rm(root, { recursive: true, force: true });\n" }] }),
  'a repo under its own root, and a tmpdir child that is never git-initialized, pass',
);

// types/no-double-cast
expectViolation(
  'types/no-double-cast',
  ctxFor({ src: [{ rel: PACKAGE + 'cast.ts', text: 'export const n = ("x" as unknown as number) + 1;\n' }] }),
  'as unknown as T must be rejected',
);
expectViolation(
  'types/no-double-cast',
  ctxFor({ uiSrc: [{ rel: 'packages/demo/ui/src/win.ts', text: 'export const l = (window as unknown as { L?: 1 }).L;\n' }] }),
  'a host-global double cast must be rejected in ui/src',
);
expectClean(
  'types/no-double-cast',
  ctxFor({ src: [{ rel: PACKAGE + 'ok-cast.ts', text: 'export const v = JSON.parse("1") as unknown;\nexport const s = (1 as number) as 1 | 2;\n' }] }),
  'a single as unknown and a non-unknown double as pass',
);

// types/exhaustive-switch (type-aware)
const union = "type Kind = 'a' | 'b' | 'c';\n";
expectViolation(
  'types/exhaustive-switch',
  ctxFor({ src: [{ rel: PACKAGE + 'sw.ts', text: union + "export function f(k: Kind): number { let n = 0; switch (k) { case 'a': n = 1; break; case 'b': n = 2; break; } return n; }\n" }] }),
  "a switch over a literal union without default that misses 'c' must be rejected",
);
expectClean(
  'types/exhaustive-switch',
  ctxFor({ src: [{ rel: PACKAGE + 'sw-ok.ts', text: union +
    "export function f(k: Kind): number { switch (k) { case 'a': return 1; case 'b': return 2; case 'c': return 3; } }\n" +
    "export function g(k: Kind): number { switch (k) { case 'a': return 1; default: throw new Error(k); } }\n" +
    "export function h(s: string): number { switch (s) { case 'x': return 1; } return 0; }\n" }] }),
  'a complete switch, one with default, and a switch over plain string pass',
);
