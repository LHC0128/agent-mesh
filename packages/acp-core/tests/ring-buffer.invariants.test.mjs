import assert from 'node:assert/strict';
import test from 'node:test';
import { RingBuffer } from '../dist/index.js';

/** Deterministic PRNG so failures are reproducible. */
function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('RingBuffer matches a reference queue for arbitrary push/clear sequences', () => {
  const rand = mulberry32(20261212);
  for (const capacity of [1, 2, 3, 7, 16, 64]) {
    const buffer = new RingBuffer(capacity);
    const reference = [];
    for (let step = 0; step < 2000; step += 1) {
      if (rand() < 0.03) {
        buffer.clear();
        reference.length = 0;
        continue;
      }
      const value = 'v' + Math.floor(rand() * 1000);
      buffer.push(value);
      reference.push(value);
      if (reference.length > capacity) reference.shift();
    }
    assert.equal(buffer.length, reference.length, 'length matches capacity model');
    assert.deepEqual(buffer.toArray(), reference, 'FIFO order and eviction are exact');
  }
});

test('RingBuffer never aliases its internal slots or loses capacity', () => {
  const buffer = new RingBuffer(3);
  for (const value of ['a', 'b', 'c', 'd']) buffer.push(value);
  const view = buffer.toArray();
  assert.deepEqual(view, ['b', 'c', 'd']);
  view[0] = 'mutated';
  assert.deepEqual(buffer.toArray(), ['b', 'c', 'd'], 'toArray returns a copy');
  for (let i = 0; i < 50; i += 1) buffer.push(i);
  assert.equal(buffer.length, 3);
  assert.deepEqual(buffer.toArray(), [47, 48, 49]);
  buffer.clear();
  assert.equal(buffer.length, 0);
  assert.deepEqual(buffer.toArray(), []);
  assert.throws(() => new RingBuffer(0), RangeError);
  assert.throws(() => new RingBuffer(1.5), RangeError);
});
