#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

import { DEFAULT_CONFIG_FILE } from './config-store.js';
import { RemoteMesh, readHostEndpoint } from './mesh-client.js';
import { startMeshHost } from './mesh-host.js';
import { OwnerLockHeldError, ownerLockPath, processAlive } from './owner-lock.js';

const USAGE = 'Usage: agent-mesh-host [start|stop|status|open] [--config <file>] [--port <n>] [--log <file>]';
/** Exit codes the launchers rely on. */
const EXIT = { ok: 0, notRunning: 1, badArgs: 2, ownedElsewhere: 3, stopFailed: 4 } as const;
const STOP_WAIT_MS = 30_000;
/** Fixed so the panel can be bookmarked; a taken port falls back to a free one. */
const DEFAULT_HOST_PORT = 47920;

interface CliArgs {
  command: 'start' | 'stop' | 'status' | 'open';
  configFile?: string;
  port?: number;
  logFile?: string;
}

function parseArgs(argv: string[]): CliArgs | string {
  const out: CliArgs = { command: 'start' };
  let rest = argv;
  if (rest[0] === 'start' || rest[0] === 'stop' || rest[0] === 'status' || rest[0] === 'open') {
    out.command = rest[0];
    rest = rest.slice(1);
  }
  for (let i = 0; i < rest.length; i += 1) {
    const flag = rest[i];
    const value = rest[i + 1];
    if (flag === '--config' && value) {
      out.configFile = value;
    } else if (flag === '--log' && value) {
      out.logFile = value;
    } else if (flag === '--port' && value && /^\d+$/.test(value) && Number(value) <= 65535) {
      out.port = Number(value);
    } else {
      return `Unknown or incomplete argument "${flag}". ${USAGE}`;
    }
    i += 1;
  }
  return out;
}

/** Console output, or a log file when the host runs without a console (hidden launcher). */
function openOutput(logFile: string | undefined): { out: (text: string) => void; err: (text: string) => void } {
  if (!logFile) {
    return { out: (text) => process.stdout.write(text), err: (text) => process.stderr.write(text) };
  }
  fs.mkdirSync(path.dirname(path.resolve(logFile)), { recursive: true });
  const fd = fs.openSync(logFile, 'w', 0o600);
  const write = (text: string): void => {
    fs.writeSync(fd, text);
  };
  return { out: write, err: write };
}

function lockFileOf(args: CliArgs): string {
  return ownerLockPath(path.resolve(args.configFile ?? DEFAULT_CONFIG_FILE)) as string;
}

function status(args: CliArgs, io: ReturnType<typeof openOutput>): number {
  try {
    const endpoint = readHostEndpoint(lockFileOf(args));
    io.out(`Agent Mesh host is running (pid ${endpoint.pid})\n  panel: ${endpoint.apiUrl}/agent-mesh/\n`);
    return EXIT.ok;
  } catch (error) {
    io.out(`${error instanceof Error ? error.message : String(error)}\n`);
    return EXIT.notRunning;
  }
}

/** Prints the running host's panel login link (opening it signs this browser in). */
function printLoginLink(args: CliArgs, io: ReturnType<typeof openOutput>): number {
  try {
    const endpoint = readHostEndpoint(lockFileOf(args));
    io.out(`${endpoint.apiUrl}/agent-mesh/login?token=${endpoint.apiToken}\n`);
    return EXIT.ok;
  } catch (error) {
    io.out(`${error instanceof Error ? error.message : String(error)}\n`);
    return EXIT.notRunning;
  }
}

/** Asks the running host to stop over its RPC entry and waits until its process is gone. */
async function stop(args: CliArgs, io: ReturnType<typeof openOutput>): Promise<number> {
  const lockFile = lockFileOf(args);
  let endpoint;
  try {
    endpoint = readHostEndpoint(lockFile);
  } catch (error) {
    io.out(`${error instanceof Error ? error.message : String(error)}\n`);
    return EXIT.notRunning;
  }
  const remote = new RemoteMesh(lockFile, (message, error) => io.err(`[warn] ${message} ${String(error ?? '')}\n`));
  try {
    await remote.call('host.shutdown', []);
  } catch (error) {
    io.out(`Could not ask the host (pid ${endpoint.pid}) to stop: ${error instanceof Error ? error.message : String(error)}\n`);
    return EXIT.stopFailed;
  }
  const deadline = Date.now() + STOP_WAIT_MS;
  while (processAlive(endpoint.pid)) {
    if (Date.now() > deadline) {
      io.out(`The host (pid ${endpoint.pid}) is still running ${STOP_WAIT_MS / 1000}s after the stop request.\n`);
      return EXIT.stopFailed;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  io.out(`Agent Mesh host stopped (pid ${endpoint.pid}).\n`);
  return EXIT.ok;
}

/**
 * `agent-mesh-host`: runs Agent Mesh as its own process (panel + external-caller gateway), so
 * external CLIs no longer need DSH running. `stop` and `status` act on the running host.
 */
async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (typeof args === 'string') {
    process.stderr.write(`${args}\n`);
    process.exitCode = EXIT.badArgs;
    return;
  }
  if (args.command !== 'start' && args.logFile) {
    process.stderr.write(`--log applies to start only. ${USAGE}\n`);
    process.exitCode = EXIT.badArgs;
    return;
  }
  const io = openOutput(args.logFile);
  if (args.command === 'status') {
    process.exitCode = status(args, io);
    return;
  }
  if (args.command === 'open') {
    process.exitCode = printLoginLink(args, io);
    return;
  }
  if (args.command === 'stop') {
    process.exitCode = await stop(args, io);
    return;
  }
  const log = (level: 'info' | 'warn' | 'error', ...parts: unknown[]): void => {
    const text = parts.map((part) => (part instanceof Error ? part.stack ?? part.message : String(part))).join(' ');
    io.err(`[${level}] ${text}\n`);
  };
  let stopping = false;
  let shutdown: (reason: string) => void = () => undefined;
  let host;
  try {
    host = await startMeshHost({
      configFile: args.configFile,
      port: args.port ?? DEFAULT_HOST_PORT,
      portFallback: args.port === undefined,
      logFile: args.logFile,
      log,
      onShutdownRequest: () => shutdown('stop request'),
    });
  } catch (error) {
    if (error instanceof OwnerLockHeldError) {
      io.err(`${error.message}\n`);
      process.exitCode = EXIT.ownedElsewhere;
      return;
    }
    throw error;
  }
  const running = host;
  shutdown = (reason: string): void => {
    if (stopping) return;
    stopping = true;
    io.out(`Stopping Agent Mesh host (${reason})...\n`);
    running.stop().then(
      () => {
        io.out('Agent Mesh host stopped.\n');
        process.exitCode = EXIT.ok;
      },
      (error: unknown) => {
        log('error', 'shutdown failed:', error);
        process.exitCode = 1;
      },
    );
  };
  io.out(
    [
      `Agent Mesh host ready (pid ${process.pid})`,
      `  panel login:    ${running.loginUrl}`,
      `  panel:          ${running.panelUrl}`,
      `  external entry: ${running.externalEntry ?? '(disabled: externalCallerCeiling is off)'}`,
      `  owner lock:     ${running.lockFile}`,
      'Press Ctrl+C (or run `agent-mesh-host stop`) to stop.',
      '',
    ].join('\n'),
  );
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const) process.once(signal, () => shutdown(signal));
}

main().catch((error: unknown) => {
  process.stderr.write(`agent-mesh-host failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exitCode = 1;
});
