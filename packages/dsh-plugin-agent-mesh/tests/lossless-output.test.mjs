import assert from 'node:assert/strict';
import test from 'node:test';
import { toLosslessJson } from '../dist/dsh-bridge.js';

/** DSH rejects tool output whose JSON round trip is not the identity, so assert exactly that. */
function assertLossless(value, label) {
  const clean = toLosslessJson(value);
  assert.deepEqual(JSON.parse(JSON.stringify(clean)), clean, label);
}

test('toLosslessJson: an inherit-mode session view loses the undefined worktree key', () => {
  // The original agent_list failure: the view owned `worktree: undefined`.
  const view = { session: { id: 's1' }, workspaceMode: 'inherit', worktree: undefined };
  const clean = toLosslessJson(view);
  assert.equal(Object.prototype.hasOwnProperty.call(clean, 'worktree'), false);
  assertLossless(view, 'inherit view');
});

test('toLosslessJson: nested optional fields are dropped at every depth', () => {
  const value = {
    id: 's1',
    session: { id: 's1', acpSessionId: undefined, meta: { label: undefined, cwd: 'C:/x' } },
    sessions: [{ session: { id: 'a' }, worktree: undefined }],
  };
  assert.deepEqual(toLosslessJson(value), {
    id: 's1',
    session: { id: 's1', meta: { cwd: 'C:/x' } },
    sessions: [{ session: { id: 'a' } }],
  });
  assertLossless(value, 'nested view');
});

test('toLosslessJson: numbers JSON cannot encode become null, Dates become ISO strings', () => {
  const at = new Date('2026-12-13T05:00:00.000Z');
  const value = { nan: NaN, inf: Infinity, neg: -Infinity, at, none: null, zero: 0 };
  assert.deepEqual(toLosslessJson(value), {
    nan: null,
    inf: null,
    neg: null,
    at: '2026-12-13T05:00:00.000Z',
    none: null,
    zero: 0,
  });
  assertLossless(value, 'numeric');
});

test('toLosslessJson: undefined array elements become null instead of holes', () => {
  const value = [1, undefined, { a: undefined }, 3];
  assert.deepEqual(toLosslessJson(value), [1, null, {}, 3]);
  assertLossless(value, 'array');
});

test('toLosslessJson: bigint, functions and symbols cannot leak into the JSON body', () => {
  const value = { big: 10n, fn: () => 1, sym: Symbol('x'), keep: 'yes' };
  assert.deepEqual(toLosslessJson(value), { big: '10', keep: 'yes' });
  assertLossless(value, 'exotic');
});
