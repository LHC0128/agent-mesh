import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { promisify } from 'node:util';
import { findLaunchSpecViolation } from './launch-guard.js';
import type { AcpLaunchSpec } from './types.js';

const execFileAsync = promisify(execFile);
const MAX_STDERR_BYTES = 16 * 1024;
/**
 * How long a process gets to exit on its own after stdin EOF before SIGTERM.
 * Several CLIs never exit on EOF, so a long wait here is pure latency.
 */
const EOF_GRACE_MS = 200;

export interface AcpChildProcess {
  readonly child: ChildProcessWithoutNullStreams;
  readonly pid: number | undefined;
  readonly exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  stderrTail(): string;
  terminate(graceMs?: number): Promise<void>;
}

/**
 * Kills a process together with all of its descendants.
 *
 * On Windows a normal kill only signals the parent, so `taskkill /T` is the only
 * reliable teardown. It costs ~380-450ms on this machine, but orphaning an agent
 * process tree is worse than the latency.
 */
export async function terminateProcessTree(pid: number | undefined): Promise<void> {
  if (!pid) return;
  if (process.platform === 'win32') {
    try {
      await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        timeout: 5000,
      });
      return;
    } catch {
      // Fallback to direct kill if taskkill fails (e.g., process already exited).
    }
  }
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // Already exited.
  }
}

function quoteCmdArg(arg: string): string {
  if (!/[\s"&|<>^()]/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '\\"')}"`;
}

/**
 * Spawn an ACP server process in the real workspace `cwd` with the user's real
 * inherited environment (HOME, USERPROFILE, APPDATA, LOCALAPPDATA, auth tokens, etc.).
 */
export function spawnAcpProcess(spec: AcpLaunchSpec, options: { cwd: string }): AcpChildProcess {
  const violation = findLaunchSpecViolation(spec);
  if (violation) {
    throw new Error(`Refusing to spawn '${spec.id}': ${violation}.`);
  }

  const isWindowsBatch =
    process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(spec.command.trim());

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...(spec.env ?? {}),
  };

  const child = isWindowsBatch
    ? spawn(
        process.env.ComSpec ?? 'cmd.exe',
        ['/d', '/s', '/c', [quoteCmdArg(spec.command), ...spec.args.map(quoteCmdArg)].join(' ')],
        {
          cwd: options.cwd,
          env,
          shell: false,
          windowsVerbatimArguments: true,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        },
      )
    : spawn(spec.command, spec.args, {
        cwd: options.cwd,
        env,
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

  let stderrChunks: Buffer[] = [];
  let stderrBytes = 0;
  let closed = false;
  let terminatePromise: Promise<void> | undefined;

  child.stdin.on('error', () => {
    // Ignore EPIPE when child exits while closing stdin.
  });

  child.stderr.on('data', (chunk: Buffer) => {
    stderrChunks.push(chunk);
    stderrBytes += chunk.length;
    while (stderrBytes > MAX_STDERR_BYTES && stderrChunks.length > 1) {
      const dropped = stderrChunks.shift()!;
      stderrBytes -= dropped.length;
    }
    if (stderrBytes > MAX_STDERR_BYTES && stderrChunks.length === 1) {
      const only = stderrChunks[0]!;
      stderrChunks = [only.subarray(only.length - MAX_STDERR_BYTES)];
      stderrBytes = stderrChunks[0]!.length;
    }
  });

  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.once('close', (code, signal) => {
      closed = true;
      resolve({ code, signal });
    });
  });

  const stderrTail = () => Buffer.concat(stderrChunks).toString('utf8').trim();

  const killTree = async () => {
    if (closed || !child.pid) return;
    await terminateProcessTree(child.pid);
  };

  const terminate = (graceMs = 3000): Promise<void> => {
    if (terminatePromise) return terminatePromise;
    terminatePromise = (async () => {
      if (closed) return;
      try {
        if (!child.stdin.writableEnded) {
          child.stdin.end();
        }
      } catch {
        // Ignore stdin close error.
      }

      const waitExit = (ms: number): Promise<boolean> =>
        new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => resolve(false), ms);
          timer.unref();
          void exited.then(() => {
            clearTimeout(timer);
            resolve(true);
          });
        });

      if (await waitExit(Math.min(graceMs, EOF_GRACE_MS))) return;

      if (process.platform === 'win32') {
        // Windows has no signal delivery: child.kill('SIGTERM') is a hard kill of the
        // parent alone and would orphan its descendants. taskkill /T takes the tree.
        await killTree();
        await waitExit(2000);
        return;
      }

      if (!closed && child.pid) {
        try {
          child.kill('SIGTERM');
        } catch {
          // Ignore if already dead.
        }
      }

      if (await waitExit(Math.max(500, graceMs - EOF_GRACE_MS))) return;

      await killTree();
      await waitExit(2000);
    })();
    return terminatePromise;
  };

  return {
    child,
    pid: child.pid,
    exited,
    stderrTail,
    terminate,
  };
}
