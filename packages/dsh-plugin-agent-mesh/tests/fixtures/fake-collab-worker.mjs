import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
const sessions = new Map();
let seq = 0;

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function sendResult(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

async function callStdioMcp(serverSpec, calls) {
  return new Promise((resolve, reject) => {
    const child = spawn(serverSpec.command, serverSpec.args ?? [], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const outRl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    const pending = new Map();
    let rpcId = 1;

    const rpc = (method, params) =>
      new Promise((res, rej) => {
        const id = rpcId++;
        pending.set(id, { res, rej });
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });

    outRl.on('line', (line) => {
      if (!line.trim()) return;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });

    child.once('error', reject);

    (async () => {
      try {
        await rpc('initialize', {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'fake-acp-worker', version: '0.1.0' },
        });
        child.stdin.write(
          JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }) +
            '\n',
        );
        const results = [];
        for (const call of calls) {
          results.push(await rpc('tools/call', call));
        }
        child.stdin.end();
        outRl.close();
        await new Promise((r) => child.once('close', r));
        resolve(results);
      } catch (err) {
        child.kill();
        reject(err);
      }
    })();
  });
}

rl.on('line', async (line) => {
  if (!line.trim()) return;
  const req = JSON.parse(line);
  const { id, method, params } = req;
  if (id === undefined) return;

  try {
    if (method === 'initialize') {
      sendResult(id, {
        protocolVersion: 1,
        agentInfo: { name: 'fake-collab-worker', version: '0.1.0' },
        agentCapabilities: {
          loadSession: false,
          sessionCapabilities: { close: {} },
          promptCapabilities: { image: false, embeddedContext: false },
        },
      });
      return;
    }

    if (method === 'session/new') {
      const sessionId = `worker-sess-${++seq}`;
      sessions.set(sessionId, {
        cwd: params.cwd,
        mcpServers: Array.isArray(params.mcpServers) ? params.mcpServers : [],
      });
      sendResult(id, {
        sessionId,
        modes: {
          currentModeId: 'default',
          availableModes: [
            { id: 'default', name: 'Default' },
            { id: 'plan', name: 'Plan' },
          ],
        },
      });
      return;
    }

    if (method === 'session/prompt') {
      const sess = sessions.get(params.sessionId);
      if (!sess) {
        sendError(id, -32002, 'Session not found');
        return;
      }
      const promptText = (params.prompt ?? [])
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('\n');

      const writeMatch = promptText.match(/WRITE_FILE:([^:\s]+)=([^\s]+)/);
      if (writeMatch) {
        const [, filename, content] = writeMatch;
        await fs.writeFile(path.join(sess.cwd, filename), content + '\n', 'utf8');
      }

      const collabServer = sess.mcpServers.find((s) => s.name === 'agent-mesh-collab');
      if (collabServer && promptText.includes('POST_HANDOFF:')) {
        const key = promptText.match(/POST_HANDOFF:([^\s]+)/)?.[1] ?? 'api-contract';
        await callStdioMcp(collabServer, [
          {
            name: 'handoff_write',
            arguments: { key, title: 'Contract Ready', content: `Written from ${sess.cwd}` },
          },
          {
            name: 'board_post',
            arguments: { kind: 'done', body: `Completed work in ${path.basename(sess.cwd)}` },
          },
        ]);
      } else if (collabServer && promptText.includes('READ_BOARD')) {
        const [boardRes] = await callStdioMcp(collabServer, [
          { name: 'board_read', arguments: {} },
        ]);
        const text = boardRes?.content?.[0]?.text ?? '';
        send({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: 'agent_message_chunk',
              content: { type: 'text', text: `board:${text}` },
            },
          },
        });
      }

      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: params.sessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: `done:${path.basename(sess.cwd)}:${promptText}` },
          },
        },
      });
      sendResult(id, { stopReason: 'end_turn' });
      return;
    }

    if (method === 'session/close') {
      sessions.delete(params?.sessionId);
      sendResult(id, {});
      return;
    }

    sendError(id, -32601, `Method not found: ${method}`);
  } catch (error) {
    sendError(id, -32000, error instanceof Error ? error.message : String(error));
  }
});
