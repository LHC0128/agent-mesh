import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// Load just the type-only module, without a DSH runtime or a Node 22 minor-version dependency.
const source = readFileSync(new URL('../ui/src/swarm-safety.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { isCleanMergeResult, canMergePreview, postRecipients } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64')
);

test('a positive merge preview is distinct from an executed merge; reject malformed envelopes', () => {
  const clean = { ok: true, dryRun: true, merged: false, conflictedFiles: [] };
  assert.equal(isCleanMergeResult(clean, true), true);
  assert.equal(isCleanMergeResult(clean, false), false);
  assert.equal(isCleanMergeResult({ ok: true, merged: true }, false), true);
  for (const patch of [{ ok: 'false' }, { dryRun: 1 }, { merged: true }, { conflictedFiles: ['a'] },
    { conflictedFiles: undefined }, { conflicts: ['a'] }, { conflicts: 'unknown' }]) {
    assert.equal(isCleanMergeResult({ ...clean, ...patch }, true), false);
  }
});

test('a checked worktree may only be merged from its current idle member, outside replay', () => {
  const member = { name: 'worker', state: 'waiting', sessionId: 'one' };
  const preview = { member: 'worker', sessionId: 'one', precheckOk: true };
  const detail = { members: [member] };
  assert.equal(canMergePreview(detail, preview, null), true);
  assert.equal(canMergePreview(detail, preview, 0), false);
  assert.equal(canMergePreview(detail, { ...preview, sessionId: 'old' }, null), false);
  assert.equal(canMergePreview({ ...detail, worktreeHealth: { worker: { state: 'missing' } } }, preview, null), false);
  for (const state of ['queued', 'working', 'killed', 'proposed', 'unknown']) {
    assert.equal(canMergePreview({ members: [{ ...member, state }] }, preview, null), false);
  }
});

test('direct handoff targets override quoted mentions; board retains explicit mention routing', () => {
  assert.deepEqual(postRecipients('dev', ['all'], 'coordinator'), ['dev']);
  assert.deepEqual(postRecipients(undefined, ['review', 'design'], 'coordinator'), ['review', 'design']);
  assert.deepEqual(postRecipients(undefined, [], 'dev'), ['dev']);
});
