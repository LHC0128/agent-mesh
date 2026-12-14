import assert from 'node:assert/strict';
import test from 'node:test';
import { SwarmMetrics, reviewStats } from '../dist/swarm-metrics.js';

test('stage timing counts first signal, combines parallel tools and closes interrupted spans', async () => {
  let tick = 20;
  const metrics = new SwarmMetrics(() => tick);
  const m = { name: 'b', role: 'worker' };
  metrics.recordStartup(m, 15);
  const empty = { messages: [], foldedCount: 0 };
  await metrics.measure(m, empty, 10, async observe => {
    observe({ type: 'usage' });
    observe({ type: 'text_delta', text: '' });
    tick = 23; observe({ type: 'thought_delta', text: 'private' });
    tick = 25; observe({ type: 'tool_call', toolCallId: 'one' });
    tick = 28; observe({ type: 'tool_call', toolCallId: 'two' });
    tick = 30; observe({ type: 'tool_update', toolCallId: 'one', status: 'completed' });
    tick = 35; observe({ type: 'tool_update', toolCallId: 'two', status: 'failed' });
    tick = 37; observe({ type: 'tool_call', toolCallId: 'left' });
    tick = 40; return { stopReason: 'cancelled' };
  }, () => false, 12);
  await metrics.measure(m, empty, 10, async () => ({ stopReason: 'end_turn' }), () => false);
  const { totals, members } = metrics.snapshot();
  for (const row of [totals, members[0]]) {
    assert.deepEqual([row.startups, row.startupMs, row.dispatches, row.dispatchMs], [1,15,1,8]);
    assert.deepEqual([row.firstEvents, row.firstEventMs, row.toolTurns, row.toolBusyMs, row.sendMs], [1,3,1,13,20]);
    assert.doesNotMatch(JSON.stringify(row), /private|left/);
  }
});

test('send metrics separate actual attempts, interruptions, invalid or missing usage, and parallel members', async () => {
  const metrics = new SwarmMetrics();
  const member = { name: 'coordinator', role: 'coordinator' };
  const empty = { messages: [], foldedCount: 1, foldedBodyChars: 45 };
  const gate = Promise.withResolvers();
  const pending = metrics.measure(member, empty, 120, () => gate.promise, () => false);
  assert.equal(metrics.snapshot().totals.inFlight, 1);
  assert.equal(metrics.snapshot().totals.reportedUsage, null);
  const worker = { name: 'b', role: 'worker' };
  const send = (response) => metrics.measure(worker, { ...empty, messages: [{ body: 'hidden' }] }, 32,
    async () => response, () => false);
  await send({ stopReason: 'end_turn', usage: { inputTokens: 20, outputTokens: 8, totalTokens: 28 } });
  await send({ stopReason: 'end_turn', usage: { inputTokens: -1, outputTokens: 3, totalTokens: 2 } });
  for (const cancelled of [true, false]) {
    const err = new Error('original error');
    await assert.rejects(metrics.measure(worker, empty, 20, async () => { throw err; }, () => cancelled), err);
  }
  gate.resolve({ stopReason: 'cancelled' });
  await pending;
  const { totals, members } = metrics.snapshot();
  assert.equal(totals.attempts, 5);
  assert.equal(totals.completed, 2);
  assert.equal(totals.cancelled, 2);
  assert.equal(totals.failed, 1);
  assert.equal(totals.inFlight, 0);
  assert.equal(totals.usageTurns, 1);
  assert.deepEqual(totals.reportedUsage, { inputTokens: 20, outputTokens: 8, totalTokens: 28 });
  assert.equal(totals.emptyDeltas, 3);
  assert.equal(totals.bodyChars, 12);
  assert.equal(totals.peakPromptChars, 120);
  assert.equal(totals.foldedBodyChars, 225);
  assert.equal(members[0].attempts, 1);
  assert.equal(members[0].reportedUsage, null);
  assert.doesNotMatch(JSON.stringify(metrics.snapshot()), /hidden|original error/);
  totals.reportedUsage.totalTokens = 100;
  assert.equal(metrics.snapshot().totals.reportedUsage.totalTokens, 28);
});

test('a returned turn can contain failed tools and zero placeholder usage without implying free inference', async () => {
  const metrics = new SwarmMetrics();
  const member = { name: 'coordinator', role: 'coordinator' };
  const measure = (usage, toolCalls) => metrics.measure(member, { messages: [], foldedCount: 0 }, 4420,
    async () => ({ stopReason: 'end_turn', text: 'non-empty', usage, toolCalls }), () => false);
  await measure({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }, [
    { status: 'failed' }, { status: 'completed' }, { status: 'failed' },
  ]);
  const { totals, members } = metrics.snapshot();
  for (const row of [totals, members[0]]) {
    assert.equal(row.completed, 1);
    assert.equal(row.failed, 0);
    assert.equal(row.failedToolCalls, 2);
    assert.equal(row.usageTurns, 0);
    assert.equal(row.zeroUsageTurns, 1);
    assert.equal(row.reportedUsage, null);
  }
  const valid = { inputTokens: 15, outputTokens: 0, totalTokens: 15 };
  await measure(valid, []);
  assert.equal(metrics.snapshot().totals.usageTurns, 1);
  assert.deepEqual(metrics.snapshot().totals.reportedUsage, valid);
});

test('review summaries cross page boundaries without counting rejected attempts or ordinary results', () => {
  const posts = Array.from({ length: 206 }, (_, index) => ({
    seq: index + 1, kind: 'result', createdAt: new Date(index * 100).toISOString(),
  }));
  posts[0].review = { taskSeq: 1, action: 'assign' };
  posts[1].reviewUndelivered = true;
  posts[2].review = { taskSeq: 3, action: 'assign' };
  posts[199].review = { taskSeq: 1, action: 'submit' };
  posts[201].review = { taskSeq: 1, action: 'pass' };
  const store = {
    readBoardStats: () => ({ headSeq: 206 }),
    readBoard: ({ fromSeq, limit }) => posts.filter((m) => m.seq >= fromSeq).slice(0, limit),
  };
  assert.deepEqual(reviewStats(store), {
    headSeq: 206, completeHistory: true, assigned: 2, submitted: 1, returned: 0, undelivered: 1,
    passed: 1, firstPass: 1, passedAfterRework: 0, pending: 1, meanAssignmentToPassMs: 20100,
  });
  posts.shift();
  assert.equal(reviewStats(store).completeHistory, false);
  assert.equal(reviewStats(store).meanAssignmentToPassMs, null);
});
