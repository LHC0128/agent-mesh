/** Rule proofs: docs-tests-deadcode. */
import { ctxFor, fakePackage, PACKAGE, expectViolation, expectClean } from './harness.mjs';

// 6. docs surface + byte budget
const agentsTooBig = 'x'.repeat(9000);
expectViolation(
  'docs/ai-rule-surface',
  ctxFor({
    ruleFiles: [
      { rel: 'AGENTS.md', text: agentsTooBig },
      { rel: 'CLAUDE.md', text: 'see AGENTS.md (pnpm check)' },
    ],
  }),
);
expectViolation(
  'docs/ai-rule-surface',
  ctxFor({
    ruleFiles: [
      { rel: 'AGENTS.md', text: 'pnpm check' },
      { rel: 'CLAUDE.md', text: 'see AGENTS.md' },
      { rel: 'nested/.cursorrules', text: 'do arbitrary things' },
    ],
  }),
);
expectViolation(
  'docs/ai-rule-surface',
  ctxFor({
    ruleFiles: [
      { rel: 'AGENTS.md', text: 'pnpm check' },
      { rel: 'CLAUDE.md', text: 'see AGENTS.md' },
    ],
    rootDocs: [{ rel: 'agent.md', text: '# duplicate instructions' }],
  }),
  'new root-level instruction documents must be rejected',
);
expectClean(
  'docs/ai-rule-surface',
  ctxFor({
    ruleFiles: [
      { rel: 'AGENTS.md', text: 'pnpm check' },
      { rel: 'CLAUDE.md', text: 'see AGENTS.md' },
      { rel: '.agents/skills/verify-agent-mesh/SKILL.md', text: 'verification recipe' },
    ],
    rootDocs: [
      { rel: 'AGENTS.md', text: 'pnpm check' },
      { rel: 'CLAUDE.md', text: 'see AGENTS.md' },
      { rel: 'README.md', text: 'human docs' },
      { rel: 'ROADMAP.md', text: 'human docs' },
    ],
  }),
);

// 7. test freshness + dead code
expectViolation(
  'tests/pretest-build',
  ctxFor({
    packages: new Map([
      ['demo', fakePackage('demo', {}, { test: 'node --test tests/*.test.mjs' })],
    ]),
    tests: [{ rel: 'packages/demo/tests/a.test.mjs', text: "import { x } from '../dist/index.js';\n" }],
  }),
);
expectClean(
  'tests/pretest-build',
  ctxFor({
    packages: new Map([
      ['demo', fakePackage('demo', {}, { test: 'node --test tests/*.test.mjs', pretest: 'pnpm run build' })],
    ]),
    tests: [{ rel: 'packages/demo/tests/a.test.mjs', text: "import { x } from '../dist/index.js';\n" }],
  }),
);
expectViolation(
  'deadcode/orphan-module',
  ctxFor({
    packages: new Map([['demo', fakePackage('demo', {})]]),
    src: [
      { rel: PACKAGE + 'index.ts', text: "export * from './used.js';\n" },
      { rel: PACKAGE + 'used.ts', text: 'export const used = 1;\n' },
      { rel: PACKAGE + 'nobody-imports-me.ts', text: 'export const dead = 1;\n' },
    ],
  }),
);
expectClean(
  'deadcode/orphan-module',
  ctxFor({
    packages: new Map([['demo', fakePackage('demo', {})]]),
    src: [
      { rel: PACKAGE + 'index.ts', text: "export * from './only.js';\n" },
      { rel: PACKAGE + 'only.ts', text: 'export const only = 1;\n' },
    ],
  }),
);
