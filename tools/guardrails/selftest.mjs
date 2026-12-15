#!/usr/bin/env node
/**
 * Negative proofs: every guardrail rule must actually reject the code it claims to ban,
 * and the clean fixture must stay clean. A rule without a failing fixture is a dead rule.
 *
 * This file is deliberately part of the unified check: breaking a rule breaks the build.
 */
import assert from 'node:assert/strict';
import { RULES, applyBaseline, snippetHashFor, syntheticFile, validateBaseline } from './engine.mjs';

function ctxFor(options) {
  const opts = options || {};
  return {
    root: process.cwd(),
    packages: opts.packages || new Map(),
    srcFiles: (opts.src || []).map(function (item) {
      return syntheticFile(item.rel, item.text);
    }),
    testFiles: (opts.tests || []).map(function (item) {
      return syntheticFile(item.rel, item.text, 'test');
    }),
    ruleFiles: (opts.ruleFiles || []).map(function (item) {
      return syntheticFile(item.rel, item.text, 'doc');
    }),
    rootDocs: (opts.rootDocs || []).map(function (item) {
      return syntheticFile(item.rel, item.text, 'doc');
    }),
    uiFiles: (opts.ui || []).map(function (item) {
      return syntheticFile(item.rel, item.text, 'ui');
    }),
    uiSrcFiles: (opts.uiSrc || []).map(function (item) {
      return syntheticFile(item.rel, item.text, 'ui');
    }),
  };
}

function fakePackage(dirName, dependencies, scripts) {
  return {
    dirName,
    name: '@agent-mesh/' + dirName,
    deps: Object.keys(dependencies || {}),
    json: {
      name: '@agent-mesh/' + dirName,
      dependencies: dependencies || {},
      scripts: scripts || {},
    },
  };
}

function runRule(id, ctx) {
  const rule = RULES.find(function (item) {
    return item.id === id;
  });
  assert.ok(rule, 'rule exists: ' + id);
  return { rule, violations: rule.check(ctx) };
}

const PACKAGE = 'packages/demo/src/';
let checks = 0;
let failed = 0;
const negativeCoverage = new Set();
const cleanCoverage = new Set();

function expectViolation(id, ctx, label) {
  checks += 1;
  negativeCoverage.add(id);
  try {
    const result = runRule(id, ctx);
    assert.ok(result.violations.length > 0, label || id + ' must reject the fixture');
    for (const v of result.violations) {
      assert.ok(v.snippet && v.snippet.length > 0, id + ' violation must carry a snippet');
    }
  } catch (error) {
    failed += 1;
    console.error('FAIL [negative] ' + id + ' :: ' + (label || '') + ' :: ' + error.message);
  }
}

function expectClean(id, ctx, label) {
  checks += 1;
  cleanCoverage.add(id);
  try {
    const result = runRule(id, ctx);
    assert.equal(
      result.violations.length,
      0,
      label + ' expected clean, got: ' + JSON.stringify(result.violations.map(function (v) {
        return v.snippet;
      })),
    );
  } catch (error) {
    failed += 1;
    console.error('FAIL [clean] ' + id + ' :: ' + error.message);
  }
}

const basePackages = new Map([
  ['demo', fakePackage('demo', { '@agent-mesh/acp-core': 'workspace:*' })],
  ['adapters', fakePackage('adapters', { '@agent-mesh/acp-core': 'workspace:*' })],
  ['acp-core', fakePackage('acp-core', {})],
  ['swarm', fakePackage('swarm', {})],
]);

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

// 4. silent failure hygiene
expectViolation(
  'hygiene/no-empty-catch',
  ctxFor({ src: [{ rel: PACKAGE + 'c.ts', text: 'try { run(); } catch {}\n' }] }),
);
expectViolation(
  'hygiene/no-silent-rejection',
  ctxFor({ src: [{ rel: PACKAGE + 'p.ts', text: 'p.catch(() => {});\n' }] }),
);
expectViolation(
  'hygiene/no-silent-rejection',
  ctxFor({ src: [{ rel: PACKAGE + 'p3.ts', text: "emitter.on('error', () => {});\n" }] }),
  'an empty event handler swallows failures just like an empty catch',
);
expectClean(
  'hygiene/no-silent-rejection',
  ctxFor({ src: [{ rel: PACKAGE + 'p2.ts', text: 'p.catch((error) => report(error));\n' }] }),
);
expectClean(
  'hygiene/no-silent-rejection',
  ctxFor({ src: [{ rel: PACKAGE + 'p4.ts', text: "emitter.on('error', (error) => console.warn(error));\n" }] }),
);
expectViolation(
  'hygiene/no-process-exit',
  ctxFor({ src: [{ rel: PACKAGE + 'exit.ts', text: 'process.exit(0);\n' }] }),
);
expectViolation(
  'hygiene/no-process-exit',
  ctxFor({ src: [{ rel: 'packages/demo/src/lib.ts', text: 'process.exit(1);\n' }] }),
);

// 5. API fail-closed defaults
expectViolation(
  'api/destructive-boolean-coercion',
  ctxFor({ src: [{ rel: PACKAGE + 'b.ts', text: 'const dryRun = Boolean(obj.dry_run);\n' }] }),
);
expectViolation(
  'api/permission-policy-fail-open',
  ctxFor({ src: [{ rel: PACKAGE + 'pol.ts', text: "const p = opts.permissionPolicy ?? 'auto_allow';\n" }] }),
);
expectViolation(
  'api/permission-policy-fail-open',
  ctxFor({
    src: [{ rel: PACKAGE + 'pol2.ts', text: "const p = body.permission === 'read_only' ? 'read_only' : 'auto_allow';\n" }],
  }),
);
expectClean(
  'api/permission-policy-fail-open',
  ctxFor({
    src: [{ rel: PACKAGE + 'pol3.ts', text: "const p = options.permissionPolicy ?? 'deny_all';\n" }],
  }),
);

expectViolation(
  'api/guarded-api-entry',
  ctxFor({
    src: [{ rel: PACKAGE + 'web.ts', text: "ctx.webServer.register({ kind: 'prefix', path: '/agent-mesh/api', handler: handleApi });\n" }],
  }),
  'the API prefix registered with a raw handler skips the Host/Origin/Content-Type guard',
);
expectViolation(
  'api/guarded-api-entry',
  ctxFor({
    src: [
      {
        rel: PACKAGE + 'web2.ts',
        text: "webServer.register({ kind: 'exact', path: '/agent-mesh/api/hook', handler: async (req, res) => run(req, res) });\n",
      },
    ],
  }),
  'a side-door exact route under /agent-mesh/api bypasses the single guarded entry',
);
expectViolation(
  'api/guarded-api-entry',
  ctxFor({
    src: [
      {
        rel: PACKAGE + 'web3.ts',
        text: "const API = '/agent-mesh/api';\nregister({ kind: 'prefix', path: API, handler: raw });\n",
      },
    ],
  }),
  'a const-held path must not hide the registration',
);
expectClean(
  'api/guarded-api-entry',
  ctxFor({
    src: [
      {
        rel: PACKAGE + 'web4.ts',
        text:
          "ctx.webServer.register({ kind: 'prefix', path: '/agent-mesh/api', handler: createApiHandler({ routes, trustedHosts }) });\n" +
          "ctx.webServer.register({ kind: 'exact', path: '/agent-mesh/app.js', handler: (req, res) => serve(req, res) });\n" +
          "const routes = [{ method: 'GET', path: '/agent-mesh/api/state', handler: ({ res }) => send(res) }];\n",
      },
    ],
  }),
  'the guarded entry, static assets and route-table entries',
);

// 5b. clean counterparts for every remaining rule (a rule that fires on safe code is a false positive)
expectClean(
  'process/no-shell-true',
  ctxFor({ src: [{ rel: PACKAGE + 'sh2.ts', text: 'spawn(cmd, { shell: false });\n' }] }),
);
expectClean(
  'redline/env-identity-override',
  ctxFor({ src: [{ rel: PACKAGE + 'env2.ts', text: "const env = { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' };\n" }] }),
);
expectClean(
  'redline/skill-link-confinement',
  ctxFor({ src: [{ rel: PACKAGE + 'link2.ts', text: 'await fs.unlink(target);\n' }] }),
);
expectClean(
  'hygiene/no-empty-catch',
  ctxFor({ src: [{ rel: PACKAGE + 'c2.ts', text: 'try { run(); } catch (error) { console.warn(error); }\n' }] }),
);
expectClean(
  'api/destructive-boolean-coercion',
  ctxFor({ src: [{ rel: PACKAGE + 'b2.ts', text: "const dryRun = optBool(obj, 'dry_run', true);\n" }] }),
);
expectClean(
  'hygiene/no-process-exit',
  ctxFor({ src: [{ rel: PACKAGE + 'exit2.ts', text: 'process.exitCode = 0;\n' }] }),
);

// 5b2. ui: any / ts-ignore are rejected, narrowed types pass
expectViolation(
  'ui/no-any-escape-hatch',
  ctxFor({ ui: [{ rel: 'packages/demo/ui/client.ts', text: 'const x: any = 1;\n' }] }),
);
expectViolation(
  'ui/no-any-escape-hatch',
  ctxFor({ ui: [{ rel: 'packages/demo/ui/client.ts', text: '// @ts-ignore\nconst x = 1;\n' }] }),
);
expectClean(
  'ui/no-any-escape-hatch',
  ctxFor({
    ui: [{ rel: 'packages/demo/ui/client.ts', text: 'const x: unknown = 1;\nconst y: string = String(x);\n' }],
  }),
);

// 5b2b. ui host slot display: DSH inline styles defeat un-!important display rules
expectViolation(
  'ui/host-slot-display-important',
  ctxFor({
    uiSrc: [
      {
        rel: 'packages/demo/ui/src/theme.ts',
        text: 'const CSS = `[data-conversation-content]:has(.am-mesh:not(.am-mesh-blank)) [data-slot="conversation.session"]{display:none}`;\n',
      },
    ],
  }),
  'real past bug: display:none without !important on conversation.session is overridden by DSH inline display:contents',
);
expectViolation(
  'ui/host-slot-display-important',
  ctxFor({
    uiSrc: [
      {
        rel: 'packages/demo/ui/src/theme.ts',
        text: 'const CSS = `[data-conversation-content]:has(.am-mesh-blank) [data-chain-overlay-fallback="conversation.composer"]{display:contents}`;\n',
      },
    ],
  }),
  'chain overlay fallback also carries inline display and requires !important',
);
expectClean(
  'ui/host-slot-display-important',
  ctxFor({
    uiSrc: [
      {
        rel: 'packages/demo/ui/src/theme.ts',
        text:
          'const CSS = `\n' +
          '/* [data-slot="conversation.session"]{display:none} */\n' +
          '[data-conversation-content]:has(.am-mesh:not(.am-mesh-blank)) [data-slot="conversation.session"]{display:none !important}\n' +
          '[data-conversation-content]:has(.am-mesh-blank) [data-chain-overlay-fallback="conversation.composer"]{display:contents !important}\n' +
          '[data-slot="conversation.session"] > .child{display:none}\n' +
          '.am-box:has([data-slot="x"]){display:none}\n' +
          '`;\n',
      },
    ],
  }),
  '!important host slot rules, child selectors, :has() references, and comments must pass',
);

// 5b2c. ui copy: user-facing CJK literals must live in the zh/en dictionaries
expectViolation(
  'ui/no-cjk-literal',
  ctxFor({ uiSrc: [{ rel: 'packages/demo/ui/src/components/panel.ts', text: "export const label = h('span', null, '发送');\n" }] }),
  'a hard-coded Chinese string literal must be rejected',
);
expectViolation(
  'ui/no-cjk-literal',
  ctxFor({
    uiSrc: [{ rel: 'packages/demo/ui/src/components/panel.ts', text: 'export const title = (n: number) => `共 ${n} 个成员`;\n' }],
  }),
  'a Chinese half-sentence inside a template literal must be rejected',
);
expectViolation(
  'ui/no-cjk-literal',
  ctxFor({ uiSrc: [{ rel: 'packages/demo/ui/src/i18n/index.ts', text: "export const fallback = '新建会话';\n" }] }),
  'only the zh/en dictionary directories are exempt, not the whole i18n folder',
);
expectClean(
  'ui/no-cjk-literal',
  ctxFor({
    uiSrc: [
      {
        rel: 'packages/demo/ui/src/components/panel.ts',
        text:
          '// 注释里的中文不是界面文案\n' +
          "/** 文档注释同理 */\nexport const label = tr('common.send');\n" +
          "export const weekly = /周|weekly/i;\nexport const glyph = '＋';\n",
      },
      { rel: 'packages/demo/ui/src/i18n/zh/common.ts', text: "export const common = { send: '发送' } as const;\n" },
    ],
  }),
  'comments, regex literals, fullwidth symbols and the zh dictionary must pass',
);

// 5b3. ui modules: a module over the ceiling must be rejected, a normal module must pass
expectViolation(
  'structure/max-ui-module-lines',
  ctxFor({ uiSrc: [{ rel: 'packages/demo/ui/src/giant.ts', text: 'export const x = 1;\n'.repeat(1600) }] }),
  'a UI module above the line ceiling must be rejected',
);
expectClean(
  'structure/max-ui-module-lines',
  ctxFor({ uiSrc: [{ rel: 'packages/demo/ui/src/small.ts', text: 'export const x = 1;\n'.repeat(80) }] }),
);

// 5c. structure: a file over the ceiling must be rejected, a normal file must pass
expectViolation(
  'structure/max-file-lines',
  ctxFor({
    src: [{ rel: PACKAGE + 'giant.ts', text: 'export const x = 1;\n'.repeat(1400) }],
  }),
  'a source file above the line ceiling must be rejected',
);
expectClean(
  'structure/max-file-lines',
  ctxFor({ src: [{ rel: PACKAGE + 'normal.ts', text: 'export const x = 1;\n'.repeat(50) }] }),
);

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

// 8. prescription completeness: every rule must carry why + fix text
checks += 1;
try {
  const ids = new Set();
  for (const rule of RULES) {
    assert.ok(rule.id && !ids.has(rule.id), 'rule id must be present and unique: ' + rule.id);
    ids.add(rule.id);
    assert.ok(rule.why && rule.why.length > 20, rule.id + ' must explain WHY it is banned');
    assert.ok(rule.fix && rule.fix.length > 20, rule.id + ' must state HOW to fix it');
  }
} catch (error) {
  failed += 1;
  console.error('FAIL [prescriptions] ' + error.message);
}

// 8b. baseline harness: missing reasons and a grown debt ceiling must be rejected
checks += 1;
try {
  const hash = snippetHashFor('packages/demo/src/a.ts', 'hygiene/no-empty-catch', 'catch {}');
  const entry = {
    rule: 'hygiene/no-empty-catch',
    file: 'packages/demo/src/a.ts',
    snippetHash: hash,
    count: 1,
    reason: '',
  };
  const noReason = validateBaseline({ version: 1, entries: [entry], budget: { entries: 1, occurrences: 1 } });
  assert.ok(noReason.some((issue) => /reason/i.test(issue.detail)), 'entry without a reason must be rejected');

  const overBudget = validateBaseline({
    version: 1,
    entries: [Object.assign({}, entry, { reason: 'legacy observer teardown' })],
    budget: { entries: 0, occurrences: 0 },
  });
  assert.ok(overBudget.some((issue) => /budget/i.test(issue.detail)), 'debt above the ceiling must be rejected');

  const valid = validateBaseline({
    version: 1,
    entries: [Object.assign({}, entry, { reason: 'legacy observer teardown' })],
    budget: { entries: 1, occurrences: 1 },
  });
  assert.deepEqual(valid, [], 'a well-formed baseline passes');
} catch (error) {
  failed += 1;
  console.error('FAIL [baseline harness] ' + error.message);
}

// 8b2. lossy contract casts: the historical `rest as SessionBindingRecord` must be rejected
expectViolation(
  'contracts/no-lossy-cast',
  ctxFor({
    src: [
      {
        rel: PACKAGE + 'bindings.ts',
        text:
          'export function summaries(records: Record<string, SessionBindingRecord>) {\n' +
          '  const out: Record<string, SessionBindingRecord> = {};\n' +
          '  for (const [id, record] of Object.entries(records)) {\n' +
          '    const { messages, ...rest } = record;\n' +
          '    out[id] = rest as SessionBindingRecord;\n' +
          '  }\n' +
          '  return out;\n' +
          '}\n',
      },
    ],
  }),
  'a stripped binding cast back to the full record type',
);
expectClean(
  'contracts/no-lossy-cast',
  ctxFor({
    src: [
      {
        rel: PACKAGE + 'bindings.ts',
        text:
          'export function summary(record: SessionBindingRecord): SessionBindingSummary {\n' +
          '  const { messages, ...rest } = record;\n' +
          '  return rest;\n' +
          '}\n',
      },
      {
        rel: PACKAGE + 'parsed.ts',
        text:
          'export const parsed = JSON.parse("{}") as unknown as { ok: boolean };\n' +
          'export const text = String(1) as "1";\n',
      },
    ],
  }),
  'the summary type and non-contract casts stay allowed',
);

// 8c. every rule must be proven twice: it rejects its negative fixture AND passes safe code
checks += 1;
try {
  for (const rule of RULES) {
    assert.ok(negativeCoverage.has(rule.id), rule.id + ' has no negative proof');
    assert.ok(cleanCoverage.has(rule.id), rule.id + ' has no clean-code proof (false-positive risk)');
  }
} catch (error) {
  failed += 1;
  console.error('FAIL [coverage] ' + error.message);
}

// 9. ratchet semantics: exact suppression, new violations surface, paid debt goes stale
checks += 1;
try {
  const violation = {
    rule: 'hygiene/no-empty-catch',
    file: 'packages/demo/src/a.ts',
    line: 3,
    snippet: 'catch {}',
  };
  const hash = snippetHashFor(violation.file, violation.rule, violation.snippet);
  const entry = {
    rule: violation.rule,
    file: violation.file,
    snippetHash: hash,
    count: 1,
    reason: 'legacy',
  };
  const suppressed = applyBaseline([violation], { entries: [entry] });
  assert.equal(suppressed.fresh.length, 0, 'baseline must suppress the recorded debt');
  assert.equal(suppressed.stale.length, 0, 'matching baseline must not be stale');

  const extra = applyBaseline([violation, Object.assign({}, violation, { line: 9, snippet: 'catch { }' })], {
    entries: [entry],
  });
  assert.equal(extra.fresh.length, 1, 'a second occurrence must NOT be silently accepted');

  const paid = applyBaseline([], { entries: [entry] });
  assert.equal(paid.stale.length, 1, 'baseline entry with no remaining violation must be stale');

  const grown = applyBaseline([violation, Object.assign({}, violation, { line: 12 })], {
    entries: [Object.assign({}, entry, { count: 2 })],
  });
  assert.equal(grown.fresh.length, 0, 'count must allow exactly the recorded number');

  const shrunk = applyBaseline([violation], { entries: [Object.assign({}, entry, { count: 2 })] });
  assert.equal(shrunk.stale.length, 1, 'baseline count above the real debt must be stale');
} catch (error) {
  failed += 1;
  console.error('FAIL [ratchet] ' + error.message);
}

if (failed > 0) {
  console.error('[guardrails-selftest] FAILED ' + failed + '/' + checks + ' negative proofs');
  process.exitCode = 1;
} else {
  console.log(
    '[guardrails-selftest] OK ' +
      checks +
      ' proofs (' +
      RULES.length +
      ' rules; every rule proven both ways: rejects its negative fixture, accepts the clean fixture)',
  );
}
