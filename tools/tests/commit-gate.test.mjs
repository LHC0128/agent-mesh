/**
 * 提交门禁：fix 必须留下回归守卫（测试或护栏规则）；债务棘轮只降不升。
 * 这两条看的是「这次改动」而不是文件现状，所以不在 guardrails 扫描里，而在 commit-msg 钩子与 CI 区间检查里。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkChange } from '../guardrails/commit-gate.mjs';

const BASELINE = 'tools/guardrails/baseline.json';
const SIZE = 'tools/guardrails/size-ratchet.json';
const baseline = (entries, occurrences) => JSON.stringify({ version: 1, entries: [], budget: { entries, occurrences } });
const sizes = (files) => JSON.stringify({ version: 1, files });
const unchanged = { [BASELINE]: baseline(0, 0), [SIZE]: sizes({ 'a.ts': 900 }) };

function rules(change) {
  return checkChange(Object.assign({ before: unchanged, after: unchanged }, change)).map((p) => p.rule);
}

test('a fix that changes only implementation files is rejected (it can recur in the next PR)', () => {
  assert.deepEqual(rules({ message: 'fix(swarm): treat blank model as unspecified', files: ['packages/swarm/src/a.ts'] }), [
    'commit/fix-needs-regression-guard',
  ]);
  // c856c0d in this repo: a fix that only touched the generated bundle.
  assert.deepEqual(rules({ message: 'fix(plugin): guard JSON model ids', files: ['packages/dsh-plugin-agent-mesh/ui/client.js'] }), [
    'commit/fix-needs-regression-guard',
  ]);
});

test('a fix that brings a test or a guardrail rule passes; other commit types are not gated', () => {
  assert.deepEqual(rules({ message: 'fix: x', files: ['packages/swarm/src/a.ts', 'packages/swarm/tests/a.test.mjs'] }), []);
  assert.deepEqual(rules({ message: 'fix(ui)!: x', files: ['tools/guardrails/rules/hygiene.mjs'] }), []);
  assert.deepEqual(rules({ message: 'fix: x', files: ['tools/tests/dsh-host.test.mjs'] }), []);
  assert.deepEqual(rules({ message: 'feat: x', files: ['packages/swarm/src/a.ts'] }), []);
  assert.deepEqual(rules({ message: 'refactor: prefix fix', files: ['packages/swarm/src/a.ts'] }), []);
});

test('raising the baseline budget or a size ceiling is rejected without a maintainer trailer', () => {
  const grownBudget = { [BASELINE]: baseline(1, 3), [SIZE]: unchanged[SIZE] };
  assert.deepEqual(rules({ message: 'chore: x', files: [BASELINE], after: grownBudget }), [
    'commit/ratchet-only-down',
    'commit/ratchet-only-down',
  ]);
  const raised = { [BASELINE]: unchanged[BASELINE], [SIZE]: sizes({ 'a.ts': 901 }) };
  assert.deepEqual(rules({ message: 'chore: x', files: [SIZE], after: raised }), ['commit/ratchet-only-down']);
  const added = { [BASELINE]: unchanged[BASELINE], [SIZE]: sizes({ 'a.ts': 900, 'b.ts': 700 }) };
  assert.deepEqual(rules({ message: 'chore: x', files: [SIZE], after: added }), ['commit/ratchet-only-down']);
  const broken = { [BASELINE]: '{', [SIZE]: unchanged[SIZE] };
  assert.deepEqual(rules({ message: 'chore: x', files: [BASELINE], after: broken }), ['commit/ratchet-only-down']);
});

test('lowering ceilings passes, and a maintainer trailer allows a deliberate raise', () => {
  const lowered = { [BASELINE]: unchanged[BASELINE], [SIZE]: sizes({}) };
  assert.deepEqual(rules({ message: 'refactor: split a.ts', files: [SIZE], after: lowered }), []);
  const raised = { [BASELINE]: unchanged[BASELINE], [SIZE]: sizes({ 'a.ts': 950 }) };
  assert.deepEqual(rules({ message: 'chore: x\n\nDebt-Approved-By: a-maintainer', files: [SIZE], after: raised }), []);
});

test('a repository without the ratchet files yet is not blocked', () => {
  assert.deepEqual(rules({ message: 'chore: x', files: [], before: {}, after: unchanged }), []);
});
