import assert from 'node:assert/strict';
import http from 'node:http';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import {
  EXTERNAL_CALLER_CLOSED_METHOD,
  EXTERNAL_SWARM_MCP_TOOLS,
  SWARM_MCP_TOOLS,
  callSwarmTool,
  parseExternalGatewayDiscovery,
  runStdioBridge,
  toolsForMember,
  waitHoldMs,
} from '../dist/index.js';

const coordinator = { swarmId: 's1', memberName: 'coordinator', role: 'coordinator', depth: 0 };

test('external coordinators get swarm_wait and never-woken wording; ACP members do not', () => {
  const external = toolsForMember({ ...coordinator, host: 'external' }).map((tool) => tool.name);
  assert.ok(external.includes('swarm_wait'));
  assert.ok(external.includes('swarm_spawn'));
  assert.ok(!toolsForMember(coordinator).some((tool) => tool.name === 'swarm_wait'));
  assert.ok(!SWARM_MCP_TOOLS.some((tool) => tool.name === 'swarm_wait'));
  for (const tool of EXTERNAL_SWARM_MCP_TOOLS) {
    assert.doesNotMatch(tool.description, /end your turn/i, `${tool.name} tells an external caller to end its turn`);
  }
  assert.deepEqual(toolsForMember({ ...coordinator, depth: 1, role: 'worker', host: 'external' }), []);
});

test('the tool definitions an external client pays for in every session stay small', () => {
  const size = JSON.stringify(EXTERNAL_SWARM_MCP_TOOLS).length;
  assert.ok(size <= 6_600, `${size} characters (8108 before swarm_resume existed)`);
  // What the mesh's own members see is not shortened along with it.
  assert.match(SWARM_MCP_TOOLS.find((tool) => tool.name === 'swarm_spawn').description, /End your turn after dispatching/);
});

test('only workers of an external coordinator are offered a report field', () => {
  const postOf = (ctx) => toolsForMember(ctx).find((tool) => tool.name === 'swarm_post').inputSchema.properties;
  const worker = { ...coordinator, memberName: 'w1', role: 'worker', depth: 1 };
  assert.ok(postOf({ ...worker, reports: true }).report);
  assert.equal(postOf(worker).report, undefined);
  assert.equal(postOf(coordinator).report, undefined);
});

test('swarm_wait is clamped and only served by hosts that implement it', async () => {
  assert.equal(waitHoldMs({}), 45_000);
  assert.equal(waitHoldMs({ timeout_seconds: 600 }), 50_000);
  assert.equal(waitHoldMs({ timeout_seconds: 0 }), 1_000);
  const ctx = { ...coordinator, host: 'external' };
  await assert.rejects(callSwarmTool({}, ctx, 'swarm_wait', {}), /does not serve swarm_wait/);
  await assert.rejects(
    callSwarmTool({ wait: async () => 'x' }, ctx, 'swarm_wait', { timeout: 3 }),
    /timeout is not an accepted field \(accepted: timeout_seconds\)/,
  );
  // The advertised 1..50 integer is enforced, not silently clamped (it used to turn 999 into 50, 1.5 into 1.5s).
  for (const timeout_seconds of [0, 51, 999, 1.5, '3']) {
    await assert.rejects(callSwarmTool({ wait: async () => 'x' }, ctx, 'swarm_wait', { timeout_seconds }), /timeout_seconds/);
  }
  assert.deepEqual(await callSwarmTool({ wait: async (_c, input) => input }, ctx, 'swarm_wait', { timeout_seconds: null }), {});
  assert.equal(await callSwarmTool({ wait: async (_c, input) => input }, ctx, 'swarm_wait', { timeout_seconds: 3 }).then((v) => v.timeout_seconds), 3);
});

test('discovery records must point at a loopback MCP endpoint', () => {
  const ok = { version: 1, url: 'http://127.0.0.1:4242/mcp', token: 'x'.repeat(48), pid: 1, writtenAt: 'now' };
  assert.equal(parseExternalGatewayDiscovery(JSON.stringify(ok)).url, ok.url);
  assert.throws(() => parseExternalGatewayDiscovery(JSON.stringify({ ...ok, url: 'http://evil.example/mcp' })), /loopback/);
  assert.throws(() => parseExternalGatewayDiscovery(JSON.stringify({ ...ok, version: 2 })), /Unsupported/);
});

/** Drives the bridge over in-memory stdio; returns a send/receive pair and the finished promise. */
function startBridge(options) {
  const input = new PassThrough();
  const output = new PassThrough();
  const lines = [];
  const waiters = [];
  let buffer = '';
  output.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let index;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const message = JSON.parse(buffer.slice(0, index));
      buffer = buffer.slice(index + 1);
      lines.push(message);
      for (const waiter of waiters.splice(0)) waiter();
    }
  });
  const done = runStdioBridge({ input, output, ...options });
  return {
    done,
    send(message) {
      input.write(`${JSON.stringify(message)}\n`);
    },
    async reply(id) {
      for (;;) {
        const found = lines.find((line) => line.id === id);
        if (found) return found;
        await new Promise((resolve) => waiters.push(resolve));
      }
    },
    close() {
      input.end();
    },
  };
}

test('the bridge answers the handshake locally, so tools are listed even with no host running', async () => {
  const bridge = startBridge({
    env: { AGENT_MESH_GATEWAY_FILE: 'Z:/missing/external-gateway.json' },
    readFile: async () => {
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    },
  });
  bridge.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', clientInfo: { name: 'claude-code' } } });
  const init = await bridge.reply(1);
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal(init.result.serverInfo.name, 'agent-mesh');
  bridge.send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const list = await bridge.reply(2);
  assert.ok(list.result.tools.some((tool) => tool.name === 'swarm_wait'));
  bridge.send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'swarm_status', arguments: {} } });
  const call = await bridge.reply(3);
  assert.equal(call.result.isError, true);
  assert.match(call.result.content[0].text, /not running/);
  bridge.close();
  await bridge.done;
});

test('a mesh-hosted agent sees no tools through the external entry', async () => {
  const bridge = startBridge({ env: { AGENT_MESH_MEMBER: '1' }, readFile: async () => assert.fail('must not read discovery') });
  bridge.send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.deepEqual((await bridge.reply(1)).result.tools, []);
  bridge.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'swarm_status', arguments: {} } });
  assert.equal((await bridge.reply(2)).result.isError, true);
  bridge.close();
  await bridge.done;
});

test('tool calls are forwarded with the external token, caller identity and encoded cwd', async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      const body = JSON.parse(raw);
      seen.push({ headers: req.headers, body });
      if (body.id === undefined) {
        res.writeHead(202).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'ok' }], isError: false } }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const token = 't'.repeat(48);
  const discovery = JSON.stringify({ version: 1, url: `http://127.0.0.1:${port}/mcp`, token, pid: 1, writtenAt: 'now' });
  try {
    const bridge = startBridge({
      env: { AGENT_MESH_CWD: 'D:\\Code\\Agent 互联' },
      readFile: async () => discovery,
    });
    bridge.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'codex' } } });
    await bridge.reply(1);
    bridge.send({ jsonrpc: '2.0', id: 'call-1', method: 'tools/call', params: { name: 'swarm_status', arguments: {} } });
    const reply = await bridge.reply('call-1');
    assert.equal(reply.result.content[0].text, 'ok');
    bridge.close();
    await bridge.done;

    const call = seen.find((entry) => entry.body.method === 'tools/call');
    assert.equal(call.headers.authorization, `Bearer ${token}`);
    assert.equal(decodeURIComponent(call.headers['x-agent-mesh-cwd']), 'D:\\Code\\Agent 互联');
    assert.equal(call.headers['x-agent-mesh-client'], 'codex');
    assert.match(call.headers['x-agent-mesh-caller'], /^[0-9a-f-]{36}$/);
    const closed = seen.find((entry) => entry.body.method === EXTERNAL_CALLER_CLOSED_METHOD);
    assert.ok(closed, 'the bridge announces that its client hung up');
    assert.equal(closed.headers['x-agent-mesh-caller'], call.headers['x-agent-mesh-caller']);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
