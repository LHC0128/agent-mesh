import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { createInterface } from 'node:readline';
import { describe, it } from 'node:test';
import { createCollabMcpServerEntry, resolveCollabMcpCliPath } from '../dist/index.js';

class StdioMcpClient {
  constructor(entry) {
    this.child = spawn(entry.command, entry.args, {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.nextId = 1;
    this.pending = new Map();
    this.stderr = '';

    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk) => {
      this.stderr += chunk;
    });

    this.rl = createInterface({
      input: this.child.stdout,
      crlfDelay: Infinity,
    });

    this.rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) {
        return;
      }
      const msg = JSON.parse(trimmed);
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(`RPC error ${msg.error.code}: ${msg.error.message}`));
        } else {
          resolve(msg.result);
        }
      }
    });

    this.exitPromise = new Promise((resolve, reject) => {
      this.child.once('error', reject);
      this.child.once('exit', (code, signal) => {
        for (const { reject: rej } of this.pending.values()) {
          rej(new Error(`Process exited unexpectedly (code=${code}, signal=${signal}): ${this.stderr}`));
        }
        this.pending.clear();
        resolve({ code, signal });
      });
    });
  }

  request(method, params = {}) {
    const id = this.nextId++;
    const payload = { jsonrpc: '2.0', id, method, params };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.child.stdin.write(`${JSON.stringify(payload)}\n`);
    });
  }

  notify(method, params = {}) {
    const payload = { jsonrpc: '2.0', method, params };
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  async callTool(name, args = {}) {
    const result = await this.request('tools/call', { name, arguments: args });
    assert.equal(result.isError, undefined, `Tool ${name} returned error: ${JSON.stringify(result)}`);
    assert.ok(Array.isArray(result.content) && result.content.length > 0);
    return JSON.parse(result.content[0].text);
  }

  async closeAndWait() {
    this.child.stdin.end();
    const exit = await this.exitPromise;
    this.rl.close();
    return exit;
  }
}

describe('collab-mcp stdio server', () => {
  it('connects two real CLI processes (qoder & antigravity) on a shared board and exits cleanly on EOF', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-collab-mcp-'));
    const boardFile = path.join(tempDir, 'nested', 'board.json');

    const qoderEntry = createCollabMcpServerEntry({
      boardFile,
      agentName: 'qoder',
    });
    const antigravityEntry = createCollabMcpServerEntry({
      boardFile,
      agentName: 'antigravity',
    });

    assert.equal(qoderEntry.name, 'agent-mesh-collab');
    assert.equal(qoderEntry.command, process.execPath);
    assert.equal(qoderEntry.args[0], resolveCollabMcpCliPath());
    assert.deepEqual(qoderEntry.env, []);

    const qoder = new StdioMcpClient(qoderEntry);
    const antigravity = new StdioMcpClient(antigravityEntry);

    try {
      // 1. Initialize & ping both MCP servers
      const [qInit, aInit] = await Promise.all([
        qoder.request('initialize', {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'test-qoder', version: '1.0.0' },
        }),
        antigravity.request('initialize', {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'test-antigravity', version: '1.0.0' },
        }),
      ]);

      assert.equal(qInit.protocolVersion, '2025-03-26');
      assert.equal(qInit.serverInfo.name, 'agent-mesh-collab');
      assert.ok(qInit.capabilities.tools);
      assert.equal(aInit.protocolVersion, '2025-03-26');

      qoder.notify('notifications/initialized');
      antigravity.notify('notifications/initialized');

      assert.deepEqual(await qoder.request('ping'), {});
      assert.deepEqual(await antigravity.request('ping'), {});

      // 2. Verify tools/list exposes STRICTLY ONLY the 5 collab tools
      const qToolsRes = await qoder.request('tools/list');
      const aToolsRes = await antigravity.request('tools/list');
      const expectedTools = [
        'board_post',
        'board_read',
        'handoff_write',
        'handoff_read',
        'task_status_update',
      ];
      assert.deepEqual(
        qToolsRes.tools.map((t) => t.name),
        expectedTools,
      );
      assert.deepEqual(
        aToolsRes.tools.map((t) => t.name),
        expectedTools,
      );

      // 3. qoder posts a message, writes a handoff, and updates task status
      const postRes = await qoder.callTool('board_post', {
        to: 'antigravity',
        kind: 'review',
        body: 'Implemented API schema, ready for review.',
      });
      assert.equal(postRes.message.from, 'qoder');
      assert.equal(postRes.message.to, 'antigravity');
      assert.equal(postRes.message.kind, 'review');

      const handoffRes = await qoder.callTool('handoff_write', {
        key: 'api-contract',
        title: 'Collab MCP Contract',
        content: '5 collab-only tools exposed over stdio JSON-RPC.',
      });
      assert.equal(handoffRes.handoff.author, 'qoder');
      assert.equal(handoffRes.handoff.key, 'api-contract');

      const taskRes = await qoder.callTool('task_status_update', {
        task_id: 'task-collab-mcp',
        status: 'review',
        summary: 'Waiting for antigravity verification.',
      });
      assert.equal(taskRes.task.owner, 'qoder');
      assert.equal(taskRes.task.status, 'review');

      // 4. antigravity reads board + handoff and sees all updates from qoder
      const boardRead = await antigravity.callTool('board_read', {});
      assert.equal(boardRead.messages.length, 1);
      assert.equal(boardRead.messages[0].id, postRes.message.id);
      assert.equal(boardRead.messages[0].from, 'qoder');
      assert.equal(boardRead.messages[0].body, 'Implemented API schema, ready for review.');
      assert.equal(boardRead.tasks['task-collab-mcp'].status, 'review');
      assert.equal(boardRead.tasks['task-collab-mcp'].owner, 'qoder');

      const singleHandoff = await antigravity.callTool('handoff_read', { key: 'api-contract' });
      assert.equal(singleHandoff.found, true);
      assert.equal(singleHandoff.handoff.title, 'Collab MCP Contract');
      assert.equal(singleHandoff.handoff.author, 'qoder');

      const allHandoffs = await antigravity.callTool('handoff_read', {});
      assert.ok(allHandoffs.handoffs['api-contract']);

      // 5. Verify since_id incremental reading + concurrent cross-process writes
      const concurrentPosts = await Promise.all([
        qoder.callTool('board_post', { kind: 'update', body: 'qoder concurrent 1' }),
        antigravity.callTool('board_post', { kind: 'update', body: 'antigravity concurrent 1' }),
        qoder.callTool('board_post', { kind: 'done', body: 'qoder concurrent 2' }),
        antigravity.callTool('board_post', { kind: 'done', body: 'antigravity concurrent 2' }),
      ]);
      assert.equal(concurrentPosts.length, 4);

      const incremental = await antigravity.callTool('board_read', {
        since_id: postRes.message.id,
      });
      assert.equal(incremental.messages.length, 4);
      const bodies = new Set(incremental.messages.map((m) => m.body));
      assert.deepEqual(
        bodies,
        new Set([
          'qoder concurrent 1',
          'antigravity concurrent 1',
          'qoder concurrent 2',
          'antigravity concurrent 2',
        ]),
      );

      // 6. Both processes exit 0 cleanly on stdin EOF
      const [qExit, aExit] = await Promise.all([qoder.closeAndWait(), antigravity.closeAndWait()]);
      assert.deepEqual(qExit, { code: 0, signal: null });
      assert.deepEqual(aExit, { code: 0, signal: null });
      assert.equal(qoder.stderr, '');
      assert.equal(antigravity.stderr, '');
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it('keeps 2N board posts from two real CLI processes and leaves no lock residue', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-collab-race-'));
    const boardFile = path.join(tempDir, 'board.json');
    const postsPerProcess = 20;

    const clients = [
      {
        agent: 'qoder',
        client: new StdioMcpClient(createCollabMcpServerEntry({ boardFile, agentName: 'qoder' })),
      },
      {
        agent: 'antigravity',
        client: new StdioMcpClient(createCollabMcpServerEntry({ boardFile, agentName: 'antigravity' })),
      },
    ];

    try {
      await Promise.all(
        clients.map(({ client }) =>
          client.request('initialize', {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'test-collab-race', version: '1.0.0' },
          }),
        ),
      );
      for (const { client } of clients) {
        client.notify('notifications/initialized');
      }

      const requests = [];
      for (const { agent, client } of clients) {
        for (let index = 0; index < postsPerProcess; index += 1) {
          requests.push(client.callTool('board_post', { kind: 'update', body: `${agent} post ${index}` }));
        }
      }
      const results = await Promise.all(requests);
      assert.equal(new Set(results.map((result) => result.message.id)).size, 2 * postsPerProcess);

      const board = JSON.parse(await fs.readFile(boardFile, 'utf8'));
      assert.equal(board.messages.length, 2 * postsPerProcess, 'every concurrent post must survive');
      assert.equal(
        new Set(board.messages.map((message) => message.body)).size,
        2 * postsPerProcess,
        'no post may be lost or duplicated',
      );
      assert.deepEqual(await fs.readdir(tempDir), ['board.json'], 'no .lock or temp file may remain');

      const exits = await Promise.all(clients.map(({ client }) => client.closeAndWait()));
      assert.deepEqual(exits, [
        { code: 0, signal: null },
        { code: 0, signal: null },
      ]);
      for (const { client } of clients) {
        assert.equal(client.stderr, '');
      }
    } finally {
      for (const { client } of clients) {
        client.child.kill();
      }
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });
});
