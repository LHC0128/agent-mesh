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

rl.on('line', async (line) => {
  if (!line.trim()) return;
  const req = JSON.parse(line);
  const { id, method, params } = req;
  if (id === undefined) return;

  try {
    if (method === 'initialize') {
      sendResult(id, {
        protocolVersion: 1,
        agentInfo: { name: 'fake-worktree-worker', version: '0.1.0' },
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
