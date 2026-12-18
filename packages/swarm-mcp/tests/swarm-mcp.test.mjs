import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import {
  EXTERNAL_TOOL_DESCRIPTIONS,
  SWARM_MCP_TOOLS,
  SWARM_WAKE_DEFAULT_RULE,
  SwarmMcpHttpServer,
  callSwarmTool,
  defaultSwarmWake,
  parseJsonRpcBody,
  toJsonRpcMessage,
} from '../dist/index.js';

const manifestVersion = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version;

const members = new Map([
  ['tok-coord', { swarmId: 's1', memberName: 'coordinator', role: 'coordinator', depth: 0 }],
  ['tok-worker', { swarmId: 's1', memberName: 'w1', role: 'worker', depth: 1 }],
  ['tok-helper', { swarmId: 's1', memberName: 'h1', role: 'worker', depth: 2 }],
]);

const calls = [];

const backend = {
  resolve(token) {
    return members.get(token) ?? null;
  },
  async status(ctx) {
    calls.push({ tool: 'status', ctx });
    return { swarmId: ctx.swarmId, budget: { remaining: 12 } };
  },
  async updateGoal(ctx, input) {
    calls.push({ tool: 'updateGoal', ctx, input });
    return { revision: input.expectedRevision + 1 };
  },
  async post(ctx, input) {
    calls.push({ tool: 'post', ctx, input });
    if (input.body === 'boom') throw new Error('board exploded');
    return { seq: 7, plannedWakes: [{ memberName: 'w1' }] };
  },
  async readBoard(ctx, input) {
    calls.push({ tool: 'read', ctx, input });
    return [{ seq: 1, body: 'hello' }];
  },
  async spawn(ctx, input) {
    calls.push({ tool: 'spawn', ctx, input });
    return { name: input.name, depth: ctx.depth + 1 };
  },
  async retire(ctx, input) {
    calls.push({ tool: 'retire', ctx, input });
    return { retired: [input.name] };
  },
  async restart(ctx, input) {
    calls.push({ tool: 'restart', ctx, input });
    return { name: input.name, state: 'waiting' };
  },
};

let server;
let base;

before(async () => {
  server = new SwarmMcpHttpServer({ backend });
  base = await server.listen();
});

after(async () => {
  await server.close();
});

async function rpc(token, body) {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

function callTool(token, name, args = {}) {
  return rpc(token, {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: args },
  });
}

describe('swarm mcp transport', () => {
  it('rejects requests without a known bearer token', async () => {
    const missing = await rpc(null, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    assert.equal(missing.status, 401);
    const unknown = await rpc('nope', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    assert.equal(unknown.status, 401);
  });

  it('answers initialize and echoes the requested protocol version', async () => {
    const res = await rpc('tok-coord', {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.result.protocolVersion, '2025-06-18');
    assert.equal(res.body.result.serverInfo.name, 'agent-mesh-swarm');
    assert.equal(res.body.result.serverInfo.version, manifestVersion);
  });

  it('accepts notifications without a response body', async () => {
    const res = await rpc('tok-coord', { jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal(res.status, 202);
    assert.equal(res.body, null);
  });

  it('returns a JSON-RPC error for unknown methods', async () => {
    const res = await rpc('tok-coord', { jsonrpc: '2.0', id: 9, method: 'server/discover' });
    assert.equal(res.body.error.code, -32601);
  });
});

describe('swarm mcp tool exposure', () => {
  it('hides swarm_spawn from depth-2 members', async () => {
    const worker = await rpc('tok-worker', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    assert.deepEqual(
      worker.body.result.tools.map((t) => t.name),
      ['swarm_status', 'swarm_post', 'swarm_read_board', 'swarm_spawn'],
    );

    const helper = await rpc('tok-helper', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    assert.deepEqual(
      helper.body.result.tools.map((t) => t.name),
      ['swarm_status', 'swarm_post', 'swarm_read_board'],
    );
  });

  it('refuses a hidden tool at call time as well', async () => {
    const res = await callTool('tok-helper', 'swarm_spawn', {
      idempotency_key: 'k',
      name: 'x',
      brief: 'b',
      adapter_id: 'qoder',
      permission: 'read_only',
    });
    assert.equal(res.body.result.isError, true);
    assert.match(res.body.result.content[0].text, /not available/);
    assert.equal(calls.filter((c) => c.tool === 'spawn').length, 0);
  });

  it('exposes retire and restart only to the depth-0 coordinator', async () => {
    const coord = await rpc('tok-coord', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    assert.deepEqual(
      coord.body.result.tools.map((t) => t.name),
      ['swarm_status', 'swarm_post', 'swarm_read_board', 'swarm_spawn', 'swarm_update_goal', 'swarm_retire', 'swarm_restart'],
    );
    calls.length = 0;
    for (const token of ['tok-worker', 'tok-helper']) {
      for (const toolName of ['swarm_retire', 'swarm_restart']) {
        const res = await callTool(token, toolName, { name: 'w1' });
        assert.equal(res.body.result.isError, true, `${token} ${toolName}`);
        assert.match(res.body.result.content[0].text, /not available/);
        await assert.rejects(
          callSwarmTool(backend, members.get(token), toolName, { name: 'w1' }),
          /not available/,
        );
      }
    }
    const disguised = await callTool('tok-helper', 'swarm_retire', { name: 'w1', role: 'coordinator', depth: 0 });
    assert.equal(disguised.body.result.isError, true);
    assert.equal(calls.length, 0);
  });

  it('validates retire/restart targets strictly and forwards the trimmed name', async () => {
    calls.length = 0;
    const invalid = [
      {}, [], 'w1', { name: '' }, { name: '  ' }, { name: 7 }, { name: null },
      { name: 'w1', extra: true }, { name: 'w1', force: true }, { name: 'w1', role: 'coordinator' },
    ];
    for (const toolName of ['swarm_retire', 'swarm_restart']) {
      for (const args of invalid) {
        const res = await callTool('tok-coord', toolName, args);
        assert.equal(res.body.result.isError, true, `${toolName} ${JSON.stringify(args)}`);
      }
      await assert.rejects(
        callSwarmTool(backend, members.get('tok-coord'), toolName, { name: 'w1', swarmId: 's2' }),
        /swarmId is not an accepted field/,
      );
    }
    assert.equal(calls.length, 0, 'rejected calls must never reach the backend');
    const retired = await callTool('tok-coord', 'swarm_retire', { name: ' w1 ' });
    assert.equal(retired.body.result.isError, false, retired.body.result.content[0].text);
    const restarted = await callTool('tok-coord', 'swarm_restart', { name: 'w1' });
    assert.equal(restarted.body.result.isError, false, restarted.body.result.content[0].text);
    assert.deepEqual(
      calls.map((call) => [call.tool, call.input]),
      [['retire', { name: 'w1' }], ['restart', { name: 'w1' }]],
    );
    assert.deepEqual(JSON.parse(retired.body.result.content[0].text), { retired: ['w1'] });
    assert.deepEqual(JSON.parse(restarted.body.result.content[0].text), { name: 'w1', state: 'waiting' });
  });

  it('refuses unknown tool names', async () => {
    const res = await callTool('tok-coord', 'swarm_kill', {});
    assert.equal(res.body.result.isError, true);
  });

  it('exposes wake on spawn/post with each/all and no legacy join_group field', async () => {
    const res = await rpc('tok-coord', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    for (const name of ['swarm_spawn', 'swarm_post']) {
      const tool = res.body.result.tools.find((entry) => entry.name === name);
      assert.deepEqual(tool.inputSchema.properties.wake.enum, ['each', 'all']);
      assert.equal('join_group' in tool.inputSchema.properties, false, `${name} must not advertise join_group`);
      assert.doesNotMatch(tool.description, /join_group|Fork-Join/);
    }
  });

  it('keeps the tool list constant while the board grows', async () => {
    const before = await rpc('tok-coord', { jsonrpc: '2.0', id: 1, method: 'tools/list' });

    for (let index = 0; index < 40; index += 1) {
      await callTool('tok-coord', 'swarm_post', {
        idempotency_key: `grow-${index}`,
        kind: 'status_update',
        body: `post ${index}`,
      });
    }

    const after = await rpc('tok-coord', { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    assert.equal(after.body.result.tools.length, 7);
    assert.deepEqual(after.body.result.tools, before.body.result.tools);
    assert.ok(Object.isFrozen(SWARM_MCP_TOOLS), 'the tool list is a frozen constant');
    assert.ok(Object.isFrozen(SWARM_MCP_TOOLS[0].inputSchema));
  });
});

describe('swarm_update_goal', () => {
  const name = 'swarm_update_goal';
  const coordinator = members.get('tok-coord');

  it('advertises the coordinator schema without operator-only inputs', async () => {
    const res = await rpc('tok-coord', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const schema = res.body.result.tools.find((tool) => tool.name === name).inputSchema;
    assert.deepEqual(schema.required, ['expectedRevision']);
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(Object.keys(schema.properties), ['expectedRevision', 'goal', 'focus', 'result', 'reason']);
  });

  it('refuses workers over HTTP and in shared dispatch, regardless of claimed identity', async () => {
    calls.length = 0;
    const update = { expectedRevision: 0, focus: 'verify' };
    for (const token of ['tok-worker', 'tok-helper']) {
      const res = await callTool(token, name, { ...update, ...coordinator });
      assert.equal(res.body.result.isError, true);
      assert.match(res.body.result.content[0].text, /not available/);
      await assert.rejects(callSwarmTool(backend, members.get(token), name, update), /not available/);
    }
    for (const ctx of [{ ...coordinator, depth: 1 }, { ...coordinator, role: 'worker' }]) {
      await assert.rejects(callSwarmTool(backend, ctx, name, update), /not available/);
    }
    assert.equal(calls.length, 0);
  });

  it('forwards only supplied fields, preserving null clears and revision zero', async () => {
    calls.length = 0;
    const edits = [
      { expectedRevision: 0, goal: 'a'.repeat(300), reason: 'b'.repeat(300) },
      { expectedRevision: 1, focus: 'c'.repeat(160) },
      { expectedRevision: 2, focus: null, result: 'd'.repeat(500) },
      { expectedRevision: 3, result: null },
    ];
    for (const input of edits) {
      const res = await callTool('tok-coord', name, input);
      assert.equal(res.body.result.isError, false);
      assert.deepEqual(JSON.parse(res.body.result.content[0].text), { revision: input.expectedRevision + 1 });
    }
    assert.deepEqual(calls, edits.map((input) => ({ tool: 'updateGoal', ctx: coordinator, input })));
  });

  it('rejects invalid or privileged input before invoking the backend', async () => {
    calls.length = 0;
    const base = { expectedRevision: 0, focus: 'verify' };
    const invalid = [
      null, [], 'text', { focus: null }, { expectedRevision: 0 }, { expectedRevision: 0, reason: 'alone' },
      ...[-1, 1.5, Number.MAX_SAFE_INTEGER + 1, '0', true, null].map((expectedRevision) => ({ ...base, expectedRevision })),
      ...['actor', 'role', 'memberName', 'swarmId', 'updatedBy', 'unknown', '__proto__', 'constructor'].map(
        (key) => ({ ...base, [key]: 'user' }),
      ),
      { ...base, locked: false }, { ...base, restoreRevision: 0 },
      { ...base, goal: 'missing reason' }, { ...base, goal: null, reason: 'change' },
      { ...base, goal: 'new', reason: '  ' }, { ...base, goal: ' ', reason: 'change' },
      { ...base, goal: 'a'.repeat(301), reason: 'change' }, { ...base, reason: 'b'.repeat(301) },
      { ...base, focus: 'c'.repeat(161) }, { ...base, result: 'd'.repeat(501) },
      { ...base, focus: false }, { ...base, result: {} }, { ...base, reason: null },
    ];
    for (const input of invalid) {
      const res = await callTool('tok-coord', name, input);
      assert.equal(res.body.result.isError, true, JSON.stringify(input));
    }
    await assert.rejects(callSwarmTool(backend, coordinator, name, { ...base, result: undefined }), /result/);
    assert.equal(calls.length, 0);
  });
});

describe('swarm mcp tool calls', () => {
  it('passes the caller identity and arguments to the backend', async () => {
    calls.length = 0;
    const res = await callTool('tok-worker', 'swarm_post', {
      idempotency_key: 'k1',
      kind: 'result',
      body: 'done',
      mentions: ['coordinator'],
      priority: 'urgent',
    });
    assert.equal(res.body.result.isError, false);
    assert.deepEqual(JSON.parse(res.body.result.content[0].text), {
      seq: 7,
      plannedWakes: [{ memberName: 'w1' }],
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].ctx.memberName, 'w1');
    assert.equal(calls[0].ctx.swarmId, 's1');
    assert.deepEqual(calls[0].input, {
      idempotency_key: 'k1',
      kind: 'result',
      body: 'done',
      mentions: ['coordinator'],
      priority: 'urgent',
    });
  });

  it('forwards optional board query fields', async () => {
    calls.length = 0;
    await callTool('tok-coord', 'swarm_read_board', { from_seq: 3, limit: 10, mentions_me: true });
    assert.deepEqual(calls[0].input, {
      from_seq: 3,
      limit: 10,
      mentions_me: true,
    });
  });

  it('reports missing required arguments as tool errors', async () => {
    const res = await callTool('tok-coord', 'swarm_post', { kind: 'result', body: 'x' });
    assert.equal(res.body.result.isError, true);
    assert.match(res.body.result.content[0].text, /idempotency_key/);
  });

  it('surfaces backend failures as tool errors instead of protocol errors', async () => {
    const res = await callTool('tok-coord', 'swarm_post', {
      idempotency_key: 'k2',
      kind: 'blocker',
      body: 'boom',
    });
    assert.equal(res.body.result.isError, true);
    assert.match(res.body.result.content[0].text, /board exploded/);
  });

  it('states the one runtime wake default in every tool that takes wake', () => {
    assert.equal(defaultSwarmWake({ op: 'spawn' }), 'all');
    assert.equal(defaultSwarmWake({ op: 'spawn', standby: true }), 'each');
    assert.equal(defaultSwarmWake({ op: 'post' }), 'each');
    for (const tool of SWARM_MCP_TOOLS.filter((entry) => entry.inputSchema.properties?.wake)) {
      assert.ok(tool.inputSchema.properties.wake.description.includes(SWARM_WAKE_DEFAULT_RULE), tool.name);
    }
    const docs = [
      ...SWARM_MCP_TOOLS.map((tool) => tool.description),
      ...Object.values(EXTERNAL_TOOL_DESCRIPTIONS),
    ].join('\n');
    assert.doesNotMatch(docs, /wake defaults to "each"/);
    assert.match(EXTERNAL_TOOL_DESCRIPTIONS.swarm_post, /wake="each" \(default\)/);
    assert.match(EXTERNAL_TOOL_DESCRIPTIONS.swarm_spawn, /batch into one delivery by default/);
  });

  it('forwards optional wake on swarm_spawn and swarm_post, keeping each implicit by default', async () => {
    calls.length = 0;
    const spawned = await callTool('tok-coord', 'swarm_spawn', {
      idempotency_key: 'wake-spawn',
      name: 'w2',
      brief: 'parallel work',
      adapter_id: 'qoder',
      permission: 'workspace_full',
      wake: 'all',
    });
    assert.equal(spawned.body.result.isError, false);
    assert.equal(calls[0].tool, 'spawn');
    assert.equal(calls[0].input.wake, 'all');

    const posted = await callTool('tok-coord', 'swarm_post', {
      idempotency_key: 'wake-post',
      kind: 'directive',
      body: 'next batch',
      mentions: ['w1'],
      wake: 'each',
    });
    assert.equal(posted.body.result.isError, false);
    assert.equal(calls[1].tool, 'post');
    assert.equal(calls[1].input.wake, 'each');

    const implicit = await callTool('tok-coord', 'swarm_post', {
      idempotency_key: 'wake-default',
      kind: 'status_update',
      body: 'no wake field',
    });
    assert.equal(implicit.body.result.isError, false);
    assert.equal('wake' in calls[2].input, false, 'omitted wake stays the default each without extra payload');
  });

  it('rejects invalid wake values and the removed join_group field instead of downgrading silently', async () => {
    calls.length = 0;
    const invalidWake = await callTool('tok-coord', 'swarm_spawn', {
      idempotency_key: 'bad-wake',
      name: 'w3',
      brief: 'work',
      adapter_id: 'qoder',
      permission: 'workspace_full',
      wake: 'batch',
    });
    assert.equal(invalidWake.body.result.isError, true);
    assert.match(invalidWake.body.result.content[0].text, /wake must be one of "each", "all"/);

    for (const [name, args] of [
      ['swarm_spawn', {
        idempotency_key: 'legacy-spawn',
        name: 'w4',
        brief: 'work',
        adapter_id: 'qoder',
        permission: 'workspace_full',
        join_group: 'batch-1',
      }],
      ['swarm_post', {
        idempotency_key: 'legacy-post',
        kind: 'directive',
        body: 'next',
        mentions: ['w1'],
        join_group: 'batch-1',
      }],
    ]) {
      const legacy = await callTool('tok-coord', name, args);
      assert.equal(legacy.body.result.isError, true, name);
      assert.match(legacy.body.result.content[0].text, /join_group.*wake/);
    }
    assert.equal(calls.length, 0, 'rejected calls must never reach the backend');
  });
});

describe('json-rpc body narrowing', () => {
  it('answers 400 to bodies that are not JSON-RPC objects instead of dereferencing them', async () => {
    // `[null]` used to reach `message.method` on null inside the request handler.
    for (const body of [null, 42, 'x', [null], [1, { jsonrpc: '2.0' }], { id: {} }, { method: 7 }, { params: [] }]) {
      const res = await rpc('tok-coord', body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.match(res.body.error, /json-rpc/);
    }
  });

  it('parses single and batch messages and reports invalid JSON', () => {
    assert.deepEqual(parseJsonRpcBody('{"jsonrpc":"2.0","id":1,"method":"ping"}'), {
      ok: true,
      messages: [{ jsonrpc: '2.0', id: 1, method: 'ping' }],
    });
    const batch = parseJsonRpcBody('[{"id":"a","method":"x"},{"method":"note"}]');
    assert.equal(batch.ok, true);
    assert.equal(batch.messages.length, 2);
    assert.deepEqual(parseJsonRpcBody('{'), { ok: false, error: 'invalid json' });
    assert.equal(toJsonRpcMessage(null), null);
    assert.equal(toJsonRpcMessage({ id: 1, method: 'x', params: { a: 1 } }).method, 'x');
  });
});

describe('advertised schema is the enforced contract (every tool, every transport)', () => {
  const coordinator = members.get('tok-coord');

  it('every tool rejects a field its schema does not declare, before the backend runs', async () => {
    calls.length = 0;
    for (const tool of SWARM_MCP_TOOLS) {
      await assert.rejects(
        callSwarmTool(backend, coordinator, tool.name, { __not_in_schema: 1 }),
        /__not_in_schema is not an accepted field/,
        tool.name,
      );
    }
    assert.equal(calls.length, 0);
  });

  it('integers, ranges, booleans and blank strings follow the schema instead of failing open', async () => {
    calls.length = 0;
    const post = { idempotency_key: 'k', kind: 'result', body: 'done' };
    const bad = [
      ['swarm_post', { ...post, reply_to_seq: 1.5 }, /reply_to_seq must be integer/],
      ['swarm_post', { ...post, reply_to_seq: -7 }, /reply_to_seq must be >= 1/],
      ['swarm_post', { ...post, body: '   ' }, /body must match/],
      ['swarm_post', { ...post, mentions: ['  '] }, /mentions\[0\] must match/],
      ['swarm_read_board', { mentions_me: 'false' }, /mentions_me must be boolean/],
      ['swarm_read_board', { mentions_me: 1 }, /mentions_me must be boolean/],
      ['swarm_read_board', { limit: 0 }, /limit must be >= 1/],
      ['swarm_read_board', { limit: 500 }, /limit must be <= 200/],
      ['swarm_read_board', { from_seq: 2.5 }, /from_seq must be integer/],
      ['swarm_read_board', { sender: '' }, /sender must match/],
    ];
    for (const [name, args, message] of bad) {
      await assert.rejects(callSwarmTool(backend, coordinator, name, args), message, name + ' ' + JSON.stringify(args));
    }
    assert.equal(calls.length, 0, 'rejected calls must never reach the backend');
  });

  it('an optional field sent as null counts as omitted', async () => {
    calls.length = 0;
    await callSwarmTool(backend, coordinator, 'swarm_read_board', { limit: null, sender: null, mentions_me: null });
    assert.deepEqual(calls[0].input, {});
  });
});
