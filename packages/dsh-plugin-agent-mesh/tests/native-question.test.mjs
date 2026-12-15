import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeQuestionHandler } from '../dist/native-question.js';

const agent = { id: 'live-session' };
const choice = { id: 'db', question: 'Database?', options: [{ label: 'SQLite' }, { label: 'MySQL' }] };
const signal = new AbortController().signal;

function handler(ask, owner = signal) {
  return createNativeQuestionHandler({ get(key) {
    assert.equal(key, 'userQuestions');
    return { ask };
  } }, { agent, signal: owner });
}

test('native questions require a live owner and an available Host service', () => {
  assert.equal(createNativeQuestionHandler({ get: assert.fail }, { signal }), undefined);
  assert.equal(createNativeQuestionHandler({}, { agent, signal }), undefined);
  assert.equal(createNativeQuestionHandler({ get: () => ({}) }, { agent, signal }), undefined);
});

test('blocking ask keeps the owner identity, removes intents and matches labels, custom and skip by ID', async () => {
  const questions = [
    { ...choice, multiSelect: true, header: 'Claude', detail: 'More than one allowed' },
    { id: 'name', question: 'Name?' },
    { id: 'extra', question: 'Notes?' },
  ];
  const answers = [
    { id: 'db', selected: ['MySQL', 'SQLite'], custom: 'Postgres' },
    { id: 'name', selected: [], custom: 'Example' },
    { id: 'extra', selected: [] },
  ];
  const ask = handler(async request => {
    assert.equal(request.agent, agent);
    assert.equal('wait' in request, false);
    assert.deepEqual(request.questions, questions);
    return { answers: [...answers].reverse() };
  });
  const input = questions.map(q => ({ ...q, intent: { kind: 'approval' } }));
  assert.deepEqual(await ask(input, signal), answers);
});

test('native questions reject malformed, cross-question and ambiguous replies', async () => {
  const skip = { id: 'db', selected: [] };
  for (const answers of [
    [], [skip, skip], [null], [{ id: 'other', selected: [] }],
    [{ id: 'db', selected: ['0'] }], [{ id: 'db', selected: ['MySQL', 'SQLite'] }],
    [{ id: 'db', selected: ['SQLite'], custom: 'Other' }],
  ]) {
    await assert.rejects(handler(async () => ({ answers }))([choice], signal), /DSH userQuestions/);
  }
  await assert.rejects(handler(assert.fail)([choice, choice], signal), /distinct IDs/);
});

test('cancellation from either end invalidates late replies; delegated callers are never retried unscoped', async () => {
  for (const abortOwner of [true, false]) {
    const owner = new AbortController();
    const request = new AbortController();
    const ask = handler(async ({ signal: combined }) => {
      (abortOwner ? owner : request).abort();
      assert.equal(combined.aborted, true);
      return { answers: [{ id: 'db', selected: ['SQLite'] }] };
    }, owner.signal);
    await assert.rejects(ask([choice], request.signal), { name: 'AbortError' });
    await assert.rejects(handler(assert.fail, owner.signal)([choice], request.signal), { name: 'AbortError' });
  }
  const error = Object.assign(new Error('Not a root'), { code: 'DELEGATED_CALLER' });
  let attempts = 0;
  const ask = handler(async () => { attempts++; throw error; });
  await assert.rejects(ask([choice], signal), { code: 'DELEGATED_CALLER' });
  assert.equal(attempts, 1);
});
