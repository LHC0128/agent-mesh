// A fake ACP agent whose process tree outlives terminate(). The agent ignores stdin EOF and SIGTERM,
// and on session/new it starts a process in its cwd that does not descend from it any more (its
// launcher exits at once), so taskkill /T cannot find it. That process stays LINGER_MS after the
// agent is gone and writes its pid to PID_FILE: what a real CLI leaves when taskkill misses part of
// its tree under load. On Windows a running process holds its cwd, so the worktree cannot be removed.
//
// Usage: node fake-late-exit-agent.mjs <PID_FILE> <LINGER_MS>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const [role, ...rest] = process.argv.slice(2);

function detached(args) {
  spawn(process.execPath, [self, ...args], { cwd: process.cwd(), detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

if (role === 'launcher') {
  detached(['holder', ...rest]);
} else if (role === 'holder') {
  const [agentPid, pidFile, lingerMs] = rest;
  fs.writeFileSync(pidFile, String(process.pid));
  const poll = setInterval(() => {
    try {
      process.kill(Number(agentPid), 0);
    } catch {
      // The agent is gone: let go of the directory only LINGER_MS later.
      clearInterval(poll);
      setTimeout(() => {}, Number(lingerMs));
    }
  }, 50);
} else {
  const [pidFile, lingerMs] = [role, ...rest];
  process.on('SIGTERM', () => {});
  setInterval(() => {}, 1000);
  const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    const { id, method } = JSON.parse(line);
    if (id === undefined) return;
    if (method === 'initialize') {
      send({ jsonrpc: '2.0', id, result: { protocolVersion: 1, agentInfo: { name: 'fake-late-exit', version: '0.1.0' }, agentCapabilities: { loadSession: false } } });
    } else if (method === 'session/new') {
      detached(['launcher', String(process.pid), pidFile, lingerMs]);
      send({ jsonrpc: '2.0', id, result: { sessionId: 'late-sess-1' } });
    } else {
      send({ jsonrpc: '2.0', id, result: {} });
    }
  });
}
