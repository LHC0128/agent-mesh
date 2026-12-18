import test from 'node:test';
import assert from 'node:assert/strict';
import { describeFsError, errorCode, errorMessage, isRecord, parseJson, trimToUndefined } from '../dist/index.js';

test('isRecord accepts plain objects only', () => {
  assert.equal(isRecord({}), true);
  assert.equal(isRecord(Object.create(null)), true);
  for (const value of [null, undefined, [], 'x', 1, true]) assert.equal(isRecord(value), false);
});

test('trimToUndefined treats blank as unspecified so ?? reaches the default', () => {
  assert.equal(trimToUndefined('  gpt  '), 'gpt');
  for (const value of ['', '   ', '\n\t', null, undefined]) assert.equal(trimToUndefined(value), undefined);
  assert.equal(trimToUndefined('   ') ?? 'default', 'default');
});

test('error helpers keep the message and the errno code', () => {
  const enoent = Object.assign(new Error('no such file'), { code: 'ENOENT' });
  assert.equal(errorMessage(enoent), 'no such file');
  assert.equal(errorMessage('plain'), 'plain');
  assert.equal(errorMessage(undefined), 'undefined');
  assert.equal(errorCode(enoent), 'ENOENT');
  assert.equal(errorCode(new Error('x')), undefined);
  assert.equal(errorCode({ code: 7 }), undefined);
  assert.equal(describeFsError(enoent), 'ENOENT (no such file)');
  assert.equal(describeFsError(new Error('x')), 'x');
});

test('parseJson returns unknown data and still throws on invalid JSON', () => {
  assert.deepEqual(parseJson('{"a":1}'), { a: 1 });
  assert.throws(() => parseJson('{'), SyntaxError);
});

test('schemaErrors enforces the JSON Schema subset tool schemas use', async () => {
  const { schemaErrors } = await import('../dist/index.js');
  const schema = {
    type: 'object',
    properties: {
      name: { type: 'string', pattern: '\\S', maxLength: 5 },
      count: { type: 'integer', minimum: 1, maximum: 3 },
      mode: { type: 'string', enum: ['a', 'b'] },
      tags: { type: 'array', items: { type: 'string' }, maxItems: 2 },
      focus: { type: ['string', 'null'] },
    },
    required: ['name'],
    additionalProperties: false,
  };
  assert.deepEqual(schemaErrors(schema, { name: 'ok', count: 2, mode: 'a', tags: ['x'], focus: null }), []);
  const errors = schemaErrors(schema, { name: '  ', count: 1.5, mode: 'c', tags: ['x', 1, 'y'], extra: 1 });
  for (const expected of [/name must match/, /count must be integer/, /mode must be one of/, /tags must have at most 2/, /tags\[1\] must be string/, /extra is not an accepted field \(accepted: name, count, mode, tags, focus\)/]) {
    assert.ok(errors.some((e) => expected.test(e)), expected + ' in ' + JSON.stringify(errors));
  }
  assert.match(schemaErrors(schema, {}).join(), /name is required/);
  assert.match(schemaErrors(schema, { name: 'x', count: Infinity }).join(), /finite|integer/);
});

test('prototype keys are never mistaken for declared fields', async () => {
  const { schemaErrors } = await import('../dist/index.js');
  const schema = { type: 'object', properties: { a: { type: 'string' } }, additionalProperties: false };
  for (const key of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
    const value = JSON.parse(`{"${key}": "x"}`);
    assert.match(schemaErrors(schema, value).join(), new RegExp(key + ' is not an accepted field'), key);
  }
});

test('null is fail-closed unless the schema allows it or the caller opts in to nullAsOmitted', async () => {
  const { schemaErrors, dropNullOptionals } = await import('../dist/index.js');
  const schema = { type: 'object', properties: { goal: { type: 'string' }, focus: { type: ['string', 'null'] }, id: { type: 'string' } }, required: ['id'] };
  assert.match(schemaErrors(schema, { id: 'x', goal: null }).join(), /goal must be string \(got null\)/);
  assert.deepEqual(schemaErrors(schema, { id: 'x', focus: null }), []);
  assert.deepEqual(schemaErrors(schema, { id: 'x', goal: null }, 'args', { nullAsOmitted: true }), []);
  assert.match(schemaErrors(schema, { id: null }, 'args', { nullAsOmitted: true }).join(), /id must be string/);
  assert.deepEqual(dropNullOptionals(schema, { id: 'x', goal: null, focus: null }), { id: 'x', focus: null });
});

test('onSettled runs on both outcomes and leaves no unhandled rejection behind', async () => {
  const { onSettled } = await import('../dist/index.js');
  const unhandled = [];
  const listener = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', listener);
  try {
    const calls = [];
    const failing = Promise.reject(new Error('boom'));
    onSettled(failing, () => calls.push('rejected'));
    onSettled(Promise.resolve(1), () => calls.push('resolved'));
    await failing.catch(() => undefined);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls.sort(), ['rejected', 'resolved']);
    assert.deepEqual(unhandled, [], 'unlike void p.finally(cb), no derived promise re-rejects');
  } finally {
    process.off('unhandledRejection', listener);
  }
});
