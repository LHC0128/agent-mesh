import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { transform } from 'esbuild';

// The package supports early Node 22 without type stripping. Projectors only import types.
const source = await readFile(new URL('../ui/src/projection/transcript.ts', import.meta.url), 'utf8');
const { code } = await transform(source, { loader: 'ts', format: 'esm' });
const { groupTranscriptItems, groupTranscriptTurns, projectPlan, summarizeTurn, toolState } =
  await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('ACP activity groups use structured kinds only, preserving the entire burst and failures', () => {
  const records = [
    { id: '1', role: 'thought', text: 'consider options' },
    { id: '2', role: 'tool', kind: 'search', text: 'search', status: 'completed' },
    { id: '3', role: 'tool', kind: 'read', text: 'one', status: 'failed' },
    { id: '4', role: 'tool', kind: 'read', text: 'two', status: 'completed' },
    { id: '5', role: 'tool', kind: 'edit', text: 'edit', status: 'error' },
    { id: '6', role: 'tool', text: 'execute script', status: 'pending' },
  ];
  const items = groupTranscriptItems([
    ...records,
    { id: '7', role: 'tool', kind: 'panel_notice', text: 'saved' },
    { id: '8', role: 'assistant', text: 'done' },
  ]);
  assert.deepEqual(items[0].groups, [{ kind: 'read', count: 2 }, { kind: 'search', count: 1 }]);
  assert.equal(items[0].remaining, 3);
  assert.deepEqual(items[0].entries, records);
  assert.equal(items[0].failed, 2);
  assert.equal(items[1].kind, 'message');
  assert.deepEqual(summarizeTurn(groupTranscriptTurns(items)[0]), { tools: 5, failed: 2, chars: 4, errored: false });
  assert.equal(toolState('pending'), 'running');
  assert.equal(toolState('unexpected'), 'unknown');
  assert.deepEqual(groupTranscriptItems([records[5]])[0].groups, []);
});

test('compact plan projection shows only the active step and keeps the original text intact', () => {
  const text = '📁'.repeat(30);
  const plan = [
    { content: 'done', status: 'completed' },
    { content: 'next' },
    { content: text, status: 'in_progress' },
  ];
  assert.deepEqual(projectPlan(plan), { done: 1, total: 3, active: `${'📁'.repeat(23)}…` });
  assert.equal(plan[2].content, text);
  assert.deepEqual(projectPlan(plan.slice(0, 2)), { done: 1, total: 2, active: '' });
});
