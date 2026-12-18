/**
 * Codex app-server 的 stdout 每行一条 JSON-RPC：非对象行（null、数字、字符串）必须被跳过，
 * 不能在 data 回调里对它取 .id —— 那会抛 TypeError 并带崩宿主进程。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { toCodexRpcResponse } from '../dist/codex-rpc.js';

test('non-object and invalid lines are skipped instead of dereferenced', () => {
  for (const line of ['null', '42', '"x"', '[]', '{', 'true']) assert.equal(toCodexRpcResponse(line), null, line);
});

test('replies keep id, result and the error message; a non-object error still counts as an error', () => {
  assert.deepEqual(toCodexRpcResponse('{"id":1,"result":{"a":1}}'), { id: 1, result: { a: 1 } });
  assert.deepEqual(toCodexRpcResponse('{"id":2,"error":{"message":"denied","code":-1}}'), { id: 2, error: { message: 'denied' } });
  assert.deepEqual(toCodexRpcResponse('{"id":3,"error":"boom"}'), { id: 3, error: { message: 'boom' } });
  assert.deepEqual(toCodexRpcResponse('{"id":"x","error":null}'), {});
});
