/** Rule proofs: structure. */
import { ctxFor, PACKAGE, expectViolation, expectClean } from './harness.mjs';

// 5b3. size ratchet: new files obey the default limit, pinned files may only shrink, gains get locked
expectViolation(
  'structure/file-size-ratchet',
  ctxFor({ uiSrc: [{ rel: 'packages/demo/ui/src/giant.ts', text: 'export const x = 1;\n'.repeat(700) }] }),
  'a new UI module above the default limit must be rejected',
);
expectViolation(
  'structure/file-size-ratchet',
  ctxFor({ src: [{ rel: PACKAGE + 'giant.ts', text: 'export const x = 1;\n'.repeat(700) }] }),
  'a new source file above the default limit must be rejected',
);
expectViolation(
  'structure/file-size-ratchet',
  ctxFor({ tests: [{ rel: 'packages/demo/tests/huge.test.mjs', text: 'x;\n'.repeat(900) }] }),
  'a new test file above the test limit must be rejected',
);
expectViolation(
  'structure/file-size-ratchet',
  Object.assign(ctxFor({ src: [{ rel: PACKAGE + 'legacy.ts', text: 'export const x = 1;\n'.repeat(901) }] }), {
    sizeRatchet: { [PACKAGE + 'legacy.ts']: 900 },
  }),
  'a pinned legacy file that grows by one line must be rejected',
);
expectViolation(
  'structure/file-size-ratchet',
  Object.assign(ctxFor({ src: [{ rel: PACKAGE + 'legacy.ts', text: 'export const x = 1;\n'.repeat(850) }] }), {
    sizeRatchet: { [PACKAGE + 'legacy.ts']: 900 },
  }),
  'a pinned file that shrank must force --tighten so the gain is locked in',
);
expectViolation(
  'structure/file-size-ratchet',
  Object.assign(ctxFor({}), { sizeRatchet: { [PACKAGE + 'gone.ts']: 900 } }),
  'a ratchet entry for a deleted file is stale',
);
expectClean(
  'structure/file-size-ratchet',
  Object.assign(
    ctxFor({
      src: [
        { rel: PACKAGE + 'normal.ts', text: 'export const x = 1;\n'.repeat(50) },
        { rel: PACKAGE + 'legacy.ts', text: 'export const x = 1;\n'.repeat(900) },
      ],
      tests: [{ rel: 'packages/demo/tests/a.test.mjs', text: 'x;\n'.repeat(690) }],
    }),
    { sizeRatchet: { [PACKAGE + 'legacy.ts']: 900 } },
  ),
  'files within limits and pinned files at their recorded size pass',
);

// The code-line metric must not count documentation: comments, JSDoc and blank lines are free,
// so making a file pass by deleting docs never works.
{
  const { lineCount } = await import('../rules/structure.mjs');
  const bare = 'export interface R {\n  x: number;\n}\n';
  const documented = '/** Doc.\n * More. */\nexport interface R {\n  /** Field doc. */\n  x: number; // trailing\n\n  // line\n}\n';
  if (lineCount(bare, 'a.ts') !== 3 || lineCount(documented, 'b.ts') !== 3) {
    throw new Error('[guardrails-selftest] lineCount counts documentation: ' + lineCount(bare, 'a.ts') + ' vs ' + lineCount(documented, 'b.ts'));
  }
}
