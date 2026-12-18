#!/usr/bin/env node
/**
 * Negative proofs: every guardrail rule must actually reject the code it claims to ban,
 * and the clean fixture must stay clean. A rule without a failing fixture is a dead rule.
 *
 * This file is deliberately part of the unified check: breaking a rule breaks the build.
 */
import assert from 'node:assert/strict';
import { RULES, applyBaseline, snippetHashFor } from './engine.mjs';
import { state, negativeCoverage, cleanCoverage } from './selftest/harness.mjs';
import './selftest/boundary-process-redline.mjs';
import './selftest/hygiene-api.mjs';
import './selftest/clean-ui.mjs';
import './selftest/structure.mjs';
import './selftest/dup-json.mjs';
import './selftest/types.mjs';
import './selftest/docs-tests-deadcode.mjs';
import './selftest/meta-baseline.mjs';

// 8c. every rule must be proven twice: it rejects its negative fixture AND passes safe code
state.checks += 1;
try {
  for (const rule of RULES) {
    assert.ok(negativeCoverage.has(rule.id), rule.id + ' has no negative proof');
    assert.ok(cleanCoverage.has(rule.id), rule.id + ' has no clean-code proof (false-positive risk)');
  }
} catch (error) {
  state.failed += 1;
  console.error('FAIL [coverage] ' + error.message);
}

// 9. ratchet semantics: exact suppression, new violations surface, paid debt goes stale
state.checks += 1;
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
  state.failed += 1;
  console.error('FAIL [ratchet] ' + error.message);
}

if (state.failed > 0) {
  console.error('[guardrails-selftest] FAILED ' + state.failed + '/' + state.checks + ' negative proofs');
  process.exitCode = 1;
} else {
  console.log(
    '[guardrails-selftest] OK ' +
      state.checks +
      ' proofs (' +
      RULES.length +
      ' rules; every rule proven both ways: rejects its negative fixture, accepts the clean fixture)',
  );
}
