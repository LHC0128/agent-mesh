/**
 * Guardrail configuration: every entry here is a deliberate, reviewable exception.
 * Rules themselves live in engine.mjs; this file must stay small and boring.
 */

/** Workspace packages and the only packages they may import (besides node builtins). */
export const PACKAGE_LAYERS = {
  wire: { internalDeps: [], role: 'leaf: type guards, error text, JSON input helpers (no deps, no Node types)' },
  'acp-core': { internalDeps: ['wire'], role: 'protocol kernel: ACP client + process tree' },
  adapters: { internalDeps: ['acp-core', 'wire'], role: 'CLI discovery + read-only probe' },
  'worktree-manager': { internalDeps: [], role: 'git worktree lifecycle' },
  swarm: { internalDeps: ['wire'], role: 'swarm state kernel + append-only board' },
  'swarm-mcp': { internalDeps: ['wire'], role: 'member-side HTTP MCP server' },
  'skill-sync': { internalDeps: ['adapters', 'wire'], role: 'native skill directory links' },
  'dsh-plugin-agent-mesh': {
    internalDeps: [
      'acp-core',
      'adapters',
      'skill-sync',
      'swarm',
      'swarm-mcp',
      'wire',
      'worktree-manager',
    ],
    role: 'DSH composition root (only package allowed to touch every layer)',
    compositionRoot: true,
  },
};

/**
 * Files allowed to import 'node:child_process'. Everything else must go through these
 * entry points; new entries require an owner-approved reason recorded here.
 */
export const CHILD_PROCESS_ALLOWLIST = {
  'packages/acp-core/src/process.ts':
    'the only place an Agent process is spawned; also owns process-tree teardown',
  'packages/worktree-manager/src/worktree.ts': 'runs local git plumbing for worktrees',
  'packages/adapters/src/profile-install.ts':
    'verifies profile dependencies with pnpm/tasklist; no Agent process is spawned',
  'packages/adapters/src/agent-install.ts':
    'one-click `npm install --global` of the npm packages an adapter definition declares, only on an explicit user click; argv is fixed (no request text), no Agent process is spawned',
  'packages/dsh-plugin-agent-mesh/src/worktree-gate.ts':
    'DEBT: host-side 0-token gate commands + git probes. Kill-tree logic must reuse acp-core/process.ts',
};

/** Files allowed to pass shell:true to spawn (they run operator-supplied verification commands). */
export const SHELL_TRUE_ALLOWLIST = {
  'packages/dsh-plugin-agent-mesh/src/worktree-gate.ts':
    'DEBT: verify commands are shell strings by product design; prefer argv arrays',
};

/** Files allowed to reference forbidden launch flags (the guard itself must name them). */
export const FORBIDDEN_FLAG_LITERAL_ALLOWLIST = {
  'packages/acp-core/src/launch-guard.ts': 'the guard that rejects these flags',
};

/** The one place allowed to map a narrow permission enum onto ACP policies. */
export const POLICY_MAPPING_ALLOWLIST = {
  'packages/dsh-plugin-agent-mesh/src/permissions.ts': 'single swarm->ACP permission mapping',
};

/** Files allowed to create symlinks/junctions (skill distribution is the only legit reason). */
export const SYMLINK_ALLOWLIST = {
  'packages/skill-sync/src/sync.ts': 'native skill directory links are this package\'s job',
};

/** Files allowed to call process.exit(); libraries must throw or return, CLIs fail explicitly. */
export const PROCESS_EXIT_ALLOWLIST = {
  'packages/skill-sync/src/cli.ts': 'CLI argument failure exits 1 before any async work',
};

/**
 * Default code-line limits (comments, blank lines and imports excluded) for files without a ratchet entry (code = package src, panel src, tools;
 * test = package tests). Larger legacy files are pinned in size-ratchet.json and may only shrink.
 */
export const FILE_SIZE_LIMITS = { code: 550, test: 700 };

/**
 * Contract types that have a summary (lite) variant, mapped to the summary an agent must use.
 * The full type implies fields the lite payload does not carry, so casting a stripped object back
 * to it compiles while every consumer reads undefined at runtime ("messages" vanished this way).
 */
export const SUMMARY_CONTRACTS = {
  SessionBindingRecord: 'SessionBindingSummary',
};


/** Root-level markdown that may exist. New root docs are rejected: instructions live in AGENTS.md. */
export const ROOT_MARKDOWN_ALLOWLIST = ['AGENTS.md', 'CLAUDE.md', 'README.md', 'ROADMAP.md'];

/** AI-facing rule text that may exist in this repo. Anything else named like a rule file fails. */
export const AI_RULE_SURFACE = {
  'AGENTS.md': 2600,
  'CLAUDE.md': 700,
  // The project verification skill is an AI-facing runtime recipe, not a second rule book; the
  // budget keeps it from growing into one. Behavior belongs in code/tests, not in this file.
  '.agents/skills/verify-agent-mesh/SKILL.md': 7000,
};

/** Root commands docs may advertise; the only supported entry point. */
export const UNIFIED_CHECK_COMMAND = 'pnpm check';

/** Prefixes where model/HTTP-supplied filesystem paths are acceptable (checked by tests, not lint). */
export const DOC_PATH_HINT = 'docs/';

/**
 * Rules that cannot be auto-fixed must state WHY banned + HOW to fix, in the same message.
 * Keep prescriptions imperative: an agent must be able to fix in one pass from the error alone.
 */

/**
 * Helpers that have exactly one home. Defining a function/const with one of these names anywhere
 * else in packages/<pkg>/src is rejected: AI copies the nearest local helper, and copies drift
 * (two `optionalString`s already disagreed on blank and wrong-typed input).
 */
export const CANONICAL_HELPERS = {
  isRecord: 'packages/wire/src/guards.ts',
  isObject: 'packages/wire/src/guards.ts',
  isPlainObject: 'packages/wire/src/guards.ts',
  trimToUndefined: 'packages/wire/src/guards.ts',
  parseJson: 'packages/wire/src/guards.ts',
  errorMessage: 'packages/wire/src/errors.ts',
  errorCode: 'packages/wire/src/errors.ts',
  describeError: 'packages/wire/src/errors.ts',
  describeFsError: 'packages/wire/src/errors.ts',
  fsErrorMessage: 'packages/wire/src/errors.ts',
  errorText: 'packages/wire/src/errors.ts',
};

/**
 * Compiler flags every package tsconfig (packages/<pkg>/tsconfig.json and packages/<pkg>/ui/tsconfig.json)
 * must resolve to, after `extends`. exactOptionalPropertyTypes is deliberately absent: here it only
 * forces `| undefined` onto pass-through options and catches no bug class the others miss.
 */
export const STRICT_COMPILER_FLAGS = {
  strict: true,
  noUncheckedIndexedAccess: true,
  noImplicitReturns: true,
  noFallthroughCasesInSwitch: true,
};

/** A fixed sleep at or above this many ms in a test body is waiting for an outcome by guessing. */
export const TEST_FIXED_SLEEP_MS = 100;
