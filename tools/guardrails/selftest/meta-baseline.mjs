/** Rule proofs: meta-baseline. */
import assert from 'node:assert/strict';
import { RULES, snippetHashFor, validateBaseline } from '../engine.mjs';
import { state, ctxFor, PACKAGE, expectViolation, expectClean } from './harness.mjs';

// 8. prescription completeness: every rule must carry why + fix text
state.checks += 1;
try {
  const ids = new Set();
  for (const rule of RULES) {
    assert.ok(rule.id && !ids.has(rule.id), 'rule id must be present and unique: ' + rule.id);
    ids.add(rule.id);
    assert.ok(rule.why && rule.why.length > 20, rule.id + ' must explain WHY it is banned');
    assert.ok(rule.fix && rule.fix.length > 20, rule.id + ' must state HOW to fix it');
  }
} catch (error) {
  state.failed += 1;
  console.error('FAIL [prescriptions] ' + error.message);
}

// 8b. baseline harness: missing reasons and a grown debt ceiling must be rejected
state.checks += 1;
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
  state.failed += 1;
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
