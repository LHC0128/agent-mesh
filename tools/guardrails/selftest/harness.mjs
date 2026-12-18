/** Self-test harness: fixture contexts and the two proof kinds every rule needs. */
import assert from 'node:assert/strict';
import { RULES, syntheticFile } from '../engine.mjs';


export function ctxFor(options) {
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
    tsconfigs: opts.tsconfigs || [],
  };
}

export function fakePackage(dirName, dependencies, scripts) {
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

export function runRule(id, ctx) {
  const rule = RULES.find(function (item) {
    return item.id === id;
  });
  assert.ok(rule, 'rule exists: ' + id);
  return { rule, violations: rule.check(ctx) };
}

export const PACKAGE = 'packages/demo/src/';
export const state = { checks: 0, failed: 0 };
export const negativeCoverage = new Set();
export const cleanCoverage = new Set();

export function expectViolation(id, ctx, label) {
  state.checks += 1;
  negativeCoverage.add(id);
  try {
    const result = runRule(id, ctx);
    assert.ok(result.violations.length > 0, label || id + ' must reject the fixture');
    for (const v of result.violations) {
      assert.ok(v.snippet && v.snippet.length > 0, id + ' violation must carry a snippet');
    }
  } catch (error) {
    state.failed += 1;
    console.error('FAIL [negative] ' + id + ' :: ' + (label || '') + ' :: ' + error.message);
  }
}

export function expectClean(id, ctx, label) {
  state.checks += 1;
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
    state.failed += 1;
    console.error('FAIL [clean] ' + id + ' :: ' + error.message);
  }
}

export const basePackages = new Map([
  ['demo', fakePackage('demo', { '@agent-mesh/acp-core': 'workspace:*' })],
  ['adapters', fakePackage('adapters', { '@agent-mesh/acp-core': 'workspace:*' })],
  ['acp-core', fakePackage('acp-core', {})],
  ['swarm', fakePackage('swarm', {})],
]);
