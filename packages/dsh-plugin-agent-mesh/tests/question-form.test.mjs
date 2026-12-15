import assert from 'node:assert/strict';
import test from 'node:test';
import { answerForm } from '../dist/question-form.js';

function form(properties, required = []) {
  return {
    sessionId: 's', mode: 'form', message: 'Which database?',
    requestedSchema: { type: 'object', properties, required },
  };
}

const ask = (request, handler, signal = new AbortController().signal) =>
  answerForm(request, handler, signal, 'Claude · s');
const choices = [{ const: 'sqlite', title: 'SQLite', description: 'Local' }, { const: 'pg', title: 'Postgres' }];
const other = { type: 'string', title: 'Other' };

test('recommended choice round trips the original wire value without ambiguous labels', async () => {
  const option = 'SQLite (Recommended)';
  const request = form({ db: { type: 'string', enum: [option, 'Postgres'] } });
  const reply = await ask(request, async () => [{ id: 'db', selected: ['SQLite'] }]);
  assert.deepEqual(reply, { action: 'accept', content: { db: option } });
  assert.deepEqual(await ask(form({ db: { type: 'string', enum: [option, 'SQLite'] } }), assert.fail), { action: 'decline' });
});

test('Claude single question displays message and source, folds custom field', async () => {
  const request = form({ question_0: { type: 'string', title: 'DB', oneOf: choices }, question_0_custom: other });
  const response = await ask(request, async (questions) => {
    assert.deepEqual(questions, [{ id: 'question_0', header: 'Claude · s · DB', question: request.message,
      options: [{ label: 'SQLite', description: 'Local' }, { label: 'Postgres' }] }]);
    return [{ id: 'question_0', selected: [], custom: 'DuckDB' }];
  });
  assert.deepEqual(response, { action: 'accept', content: { question_0_custom: 'DuckDB' } });
});

test('Claude multiple questions preserve descriptions, choices and custom multi-select', async () => {
  const request = form({
    question_0: { type: 'string', description: 'Primary?', oneOf: choices }, question_0_custom: other,
    question_1: { type: 'array', description: 'Others?', items: { anyOf: choices } }, question_1_custom: other,
  });
  const response = await ask(request, async (questions) => {
    assert.deepEqual(questions.map((q) => q.question), ['Primary?', 'Others?']);
    assert.equal(questions[1].multiSelect, true);
    return [{ id: 'question_1', selected: ['SQLite'], custom: 'DuckDB' }, { id: 'question_0', selected: ['Postgres'] }];
  });
  assert.deepEqual(response, { action: 'accept', content: { question_0: 'pg', question_1: ['sqlite'], question_1_custom: 'DuckDB' } });
});

test('Codex user notes map back using metadata rather than guessing note ids', async () => {
  const request = form({
    db: { type: 'string', title: 'DB?', description: 'Category', _meta: { codex: { isOther: true } },
      oneOf: [...choices, { const: 'None of the above' }] },
    db_note1: { type: 'string', _meta: { codex: { role: 'user_note', questionId: 'db' } } },
  }, ['db']);
  const response = await ask(request, async (questions) => {
    assert.equal(questions.length, 1);
    assert.equal(questions[0].question, 'DB?');
    return [{ id: 'db', selected: [], custom: 'DuckDB' }];
  });
  assert.deepEqual(response, { action: 'accept', content: { db: 'None of the above', db_note1: 'DuckDB' } });
});

test('MCP plain enums, text and booleans retain wire types; optional skips are omitted', async () => {
  const request = form({
    db: { type: 'string', enum: ['A', 'B'] }, features: { type: 'array', items: { type: 'string', enum: ['a', 'b'] } },
    name: { type: 'string' }, active: { type: 'boolean' }, skip: { type: 'string' },
  }, ['name', 'active']);
  const response = await ask(request, async () => [
    { id: 'db', selected: ['A'] }, { id: 'features', selected: ['b', 'a'] }, { id: 'name', selected: [], custom: 'X' },
    { id: 'active', selected: ['否'] }, { id: 'skip', selected: [] },
  ]);
  assert.deepEqual(response, { action: 'accept', content: { db: 'A', features: ['b', 'a'], name: 'X', active: false } });
});

test('no prompt for unknown modes, secret fields, ambiguous choices or unsupported schemas', async () => {
  for (const request of [
    { mode: 'url' }, form({}), form({ key: { type: 'string', _meta: { codex: { isSecret: true } } } }),
    form({ a: { type: 'integer' } }), form({ a: { type: 'string', pattern: '^a' } }),
    form({ a: { type: 'string', enum: ['x', 'x'] } }), form({ a: { type: 'array', items: {} } }),
  ]) assert.deepEqual(await ask(request, assert.fail), { action: 'decline' });
});

test('skip, missing required, unknown or repeated answers and invalid choices cannot imply consent', async () => {
  const request = form({ db: { type: 'string', enum: ['x'] }, note: { type: 'string' } }, ['db']);
  const valid = { id: 'db', selected: ['x'] };
  for (const answers of [[], [{ id: 'db', selected: [] }], [{ id: 'note', selected: [], custom: 'text' }],
    [valid, valid], [valid, { id: 'other', selected: [] }], [{ id: 'db', selected: ['y'] }],
    [{ id: 'db', selected: [], custom: 'x' }]]) {
    assert.deepEqual(await ask(request, async () => answers), { action: 'decline' });
  }
});

test('abort before or during native question cancels instead of accepting late answers', async () => {
  const controller = new AbortController();
  const request = form({ db: { type: 'string' } });
  const response = await ask(request, async (_, signal) => {
    assert.equal(signal, controller.signal);
    controller.abort();
    return [{ id: 'db', selected: [], custom: 'late' }];
  }, controller.signal);
  assert.deepEqual(response, { action: 'cancel' });
  assert.deepEqual(await ask(request, assert.fail, controller.signal), { action: 'cancel' });
});
