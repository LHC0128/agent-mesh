/** Rule proofs: boundary-process-redline. */
import { ctxFor, PACKAGE, basePackages, expectViolation, expectClean } from './harness.mjs';

// 1. boundary: deep import, undeclared dependency, relative escape, declared clean import
expectViolation(
  'boundary/package-imports',
  ctxFor({
    packages: basePackages,
    src: [{ rel: PACKAGE + 'deep.ts', text: "import type { X } from '@agent-mesh/acp-core/dist/types.js';\n" }],
  }),
);
expectViolation(
  'boundary/package-imports',
  ctxFor({
    packages: basePackages,
    src: [{ rel: PACKAGE + 'undeclared.ts', text: "import '@agent-mesh/swarm';\n" }],
  }),
);
expectViolation(
  'boundary/package-imports',
  ctxFor({
    packages: basePackages,
    src: [{ rel: PACKAGE + 'escape.ts', text: "import '../../../other/src/x.js';\n" }],
  }),
);
expectClean(
  'boundary/package-imports',
  ctxFor({
    packages: basePackages,
    src: [
      {
        rel: 'packages/adapters/src/ok.ts',
        text: "import type { X } from '@agent-mesh/acp-core';\nimport './local.js';\n",
      },
      { rel: 'packages/adapters/src/local.ts', text: 'export const x = 1;\n' },
    ],
  }),
);

// 2. child process / shell / kill tree
expectViolation(
  'process/child-process-confinement',
  ctxFor({ src: [{ rel: PACKAGE + 'spawn.ts', text: "import { spawn } from 'node:child_process';\n" }] }),
);
expectClean(
  'process/child-process-confinement',
  ctxFor({ src: [{ rel: 'packages/acp-core/src/process.ts', text: "import { spawn } from 'node:child_process';\n" }] }),
);
expectViolation(
  'process/no-shell-true',
  ctxFor({ src: [{ rel: PACKAGE + 'sh.ts', text: 'spawn(cmd, { shell: true });\n' }] }),
);
expectViolation(
  'process/single-kill-tree',
  ctxFor({ src: [{ rel: PACKAGE + 'kill.ts', text: "execFile('taskkill', ['/PID', '1']);\n" }] }),
);
expectClean(
  'process/single-kill-tree',
  ctxFor({ src: [{ rel: 'packages/acp-core/src/process.ts', text: "execFile('taskkill', ['/PID', '1']);\n" }] }),
);

// 3. architecture red lines
expectViolation(
  'redline/forbidden-launch-literals',
  ctxFor({ src: [{ rel: PACKAGE + 'args.ts', text: "const args = ['--strict-mcp-config'];\n" }] }),
);
expectClean(
  'redline/forbidden-launch-literals',
  ctxFor({
    src: [{ rel: 'packages/acp-core/src/launch-guard.ts', text: "const banned = ['--strict-mcp-config'];\n" }],
  }),
);
expectViolation(
  'redline/env-identity-override',
  ctxFor({ src: [{ rel: PACKAGE + 'env.ts', text: "const env = { HOME: '/tmp/fake' };\n" }] }),
);
expectViolation(
  'redline/skill-link-confinement',
  ctxFor({ src: [{ rel: PACKAGE + 'link.ts', text: 'await fs.symlink(source, target, "dir");\n' }] }),
);
