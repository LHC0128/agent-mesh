import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { SWARM_MCP_TOOLS, SwarmMcpHttpServer } from '../dist/index.js';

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

  it('refuses unknown tool names', async () => {
    const res = await callTool('tok-coord', 'swarm_kill', {});
    assert.equal(res.body.result.isError, true);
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
    assert.equal(after.body.result.tools.length, 4);
    assert.deepEqual(after.body.result.tools, before.body.result.tools);
    assert.ok(Object.isFrozen(SWARM_MCP_TOOLS), 'the tool list is a frozen constant');
    assert.ok(Object.isFrozen(SWARM_MCP_TOOLS[0].inputSchema));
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
      reply_to_seq: undefined,
    });
  });

  it('forwards optional board query fields', async () => {
    calls.length = 0;
    await callTool('tok-coord', 'swarm_read_board', { from_seq: 3, limit: 10, mentions_me: true });
    assert.deepEqual(calls[0].input, {
      from_seq: 3,
      to_seq: undefined,
      limit: 10,
      sender: undefined,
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

  it('forwards optional join_group on swarm_spawn and swarm_post', async () => {
    calls.length = 0;
    const spawned = await callTool('tok-coord', 'swarm_spawn', {
      idempotency_key: 'jg-spawn',
      name: 'w2',
      brief: 'parallel work',
      adapter_id: 'qoder',
      permission: 'workspace_full',
      join_group: 'batch-1',
    });
    assert.equal(spawned.body.result.isError, false);
    assert.equal(calls[0].tool, 'spawn');
    assert.equal(calls[0].input.join_group, 'batch-1');

    const posted = await callTool('tok-coord', 'swarm_post', {
      idempotency_key: 'jg-post',
      kind: 'directive',
      body: 'next batch',
      mentions: ['w1'],
      join_group: 'batch-2',
    });
    assert.equal(posted.body.result.isError, false);
    assert.equal(calls[1].tool, 'post');
    assert.equal(calls[1].input.join_group, 'batch-2');
  });
});
