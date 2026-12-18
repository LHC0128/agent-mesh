import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { transform } from 'esbuild';

// The live activity tab re-reads a member's append-only turn journal after every turn. The helper
// that stitches the new tail onto what is loaded must neither repeat nor drop a turn.
const source = await readFile(new URL('../ui/src/projection/journal.ts', import.meta.url), 'utf8');
const { code } = await transform(source, { loader: 'ts', format: 'esm' });
const { mergeJournalTail } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

const item = (n, role = 'assistant') => ({ role, text: `t${n}`, timestamp: `2026-12-18T00:00:${String(n).padStart(2, '0')}.000Z` });

test('a re-read tail is appended after the overlap with what is already loaded', () => {
  const loaded = [item(1), item(2, 'tool'), item(3)];
  const tail = [item(2, 'tool'), item(3), item(4), item(5, 'tool')];
  const merged = mergeJournalTail(loaded, tail);
  assert.equal(merged.contiguous, true);
  assert.deepEqual(merged.items.map((entry) => entry.text), ['t1', 't2', 't3', 't4', 't5']);
});

test('an unchanged tail adds nothing and keeps older loaded pages', () => {
  const loaded = [item(1), item(2), item(3)];
  const merged = mergeJournalTail(loaded, [item(2), item(3)]);
  assert.equal(merged.contiguous, true);
  assert.equal(merged.items.length, 3);
});

test('a tail with no overlap (more than a page written meanwhile) starts the loaded range over', () => {
  const merged = mergeJournalTail([item(1), item(2)], [item(7), item(8)]);
  assert.equal(merged.contiguous, false);
  assert.deepEqual(merged.items.map((entry) => entry.text), ['t7', 't8']);
});

test('equal text at a different time is a different record', () => {
  const loaded = [item(1, 'tool')];
  const later = { ...item(1, 'tool'), timestamp: '2026-12-18T00:01:00.000Z' };
  assert.equal(mergeJournalTail(loaded, [later]).contiguous, false);
});
