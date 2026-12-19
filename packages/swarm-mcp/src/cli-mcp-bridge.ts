#!/usr/bin/env node
import { runStdioBridge } from './stdio-bridge.js';
import { WATCH_EXIT_USAGE, WATCH_USAGE, runWatchCommand } from './watch-command.js';

/**
 * `agent-mesh-mcp`: the stdio MCP server an external CLI (Claude Code, Codex, Antigravity…)
 * registers to delegate work to Agent Mesh. It forwards to the running dsh web host.
 * `agent-mesh-mcp wait <swarm_id>` is the background-shell companion of `swarm_wait`.
 */
async function main(): Promise<number> {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'wait') {
    return runWatchCommand({ args, print: (line) => process.stdout.write(`${line}\n`) });
  }
  if (command !== undefined) {
    process.stderr.write(`Unknown command "${command}".\n${WATCH_USAGE}\n`);
    return WATCH_EXIT_USAGE;
  }
  await runStdioBridge({
    input: process.stdin,
    output: process.stdout,
    log: (message) => process.stderr.write(`${message}\n`),
  });
  return 0;
}

main().then(
  (exitCode) => {
    process.exitCode = exitCode;
  },
  (error: unknown) => {
    process.stderr.write(`agent-mesh bridge failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exitCode = 1;
  },
);
