#!/usr/bin/env node
import { runStdioBridge } from './stdio-bridge.js';

/**
 * `agent-mesh-mcp`: the stdio MCP server an external CLI (Claude Code, Codex, Antigravity…)
 * registers to delegate work to Agent Mesh. It forwards to the running dsh web host.
 */
runStdioBridge({
  input: process.stdin,
  output: process.stdout,
  log: (message) => process.stderr.write(`${message}\n`),
}).then(
  () => {
    process.exitCode = 0;
  },
  (error: unknown) => {
    process.stderr.write(`agent-mesh bridge failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exitCode = 1;
  },
);
