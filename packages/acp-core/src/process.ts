import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { reportDiagnostic } from './diagnostics.js';
import { findLaunchSpecViolation } from './launch-guard.js';
import type { AcpDiagnosticListener, AcpLaunchSpec } from './types.js';

const execFileAsync = promisify(execFile);
const MAX_STDERR_BYTES = 16 * 1024;
/**
 * How long a process gets to exit on its own after stdin EOF before SIGTERM.
 * Several CLIs never exit on EOF, so a long wait here is pure latency.
 */
const EOF_GRACE_MS = 200;

/**
 * Codes that only mean "the target process or its pipe is already gone". EPERM is deliberately
 * NOT expected: it means we were denied permission, i.e. the process may still be alive.
 */
const EXPECTED_PROCESS_EXIT_CODES = new Set([
  'ESRCH',
  'EPIPE',
  'ERR_STREAM_DESTROYED',
  'ERR_STREAM_WRITE_AFTER_END',
]);

/** taskkill exits with 128 when the pid no longer exists; any other non-zero code is a failure. */
const EXPECTED_TASKKILL_EXIT_CODES = new Set([128]);

/** True when a kill/pipe failure only means the target is already gone (ESRCH / EPIPE / stream closed). */
export function isExpectedProcessExitError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && EXPECTED_PROCESS_EXIT_CODES.has(code.toUpperCase());
}

/**
 * True only for the documented taskkill "process not found" exit. `execFile` folds a non-zero
 * taskkill exit into `error.code` as a number; every other numeric code (e.g. access denied,
 * taskkill internal failure) is a real teardown failure and must be reported.
 */
export function isExpectedTaskkillExitCode(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'number' && EXPECTED_TASKKILL_EXIT_CODES.has(code);
}

/** Optional diagnostic sink for process teardown paths. */
export interface AcpProcessTeardownOptions {
  /** Receives teardown failures that are not expected process-exit states. */
  onDiagnostic?: AcpDiagnosticListener;
}

export interface AcpSpawnProcessOptions extends AcpProcessTeardownOptions {
  cwd: string;
}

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
export async function terminateProcessTree(
  pid: number | undefined,
  options: AcpProcessTeardownOptions = {},
): Promise<void> {
  if (!pid) return;
  if (process.platform === 'win32') {
    try {
      await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        timeout: 5000,
      });
      return;
    } catch (error) {
      if (!isExpectedTaskkillExitCode(error)) {
        reportDiagnostic(options.onDiagnostic, 'process.taskkill-fallback', error);
      }
      // Expected: taskkill reports the pid is already gone (128); the direct kill below is the
      // authoritative fallback. Any other failure (denied, taskkill broken) was reported above.
    }
  }
  try {
    process.kill(pid, 'SIGKILL');
  } catch (error) {
    if (!isExpectedProcessExitError(error)) {
      reportDiagnostic(options.onDiagnostic, 'process.kill-fallback', error);
    }
    // Expected: ESRCH means the target already exited. EPERM is reported (permission denied).
  }
}

/** Quotes one argv element for a `cmd.exe /d /s /c` command line. */
export function quoteCmdArg(arg: string): string {
  if (!/[\s"&|<>^()]/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '\\"')}"`;
}

/**
 * Builds the single command-line string used with `cmd.exe /d /s /c`, which is required when
 * the target is a Windows `.cmd`/`.bat` shim (CreateProcess cannot execute batch files directly).
 * Every argument is quoted literally; callers must have rejected shell syntax beforehand.
 */
export function buildWindowsBatchCommandLine(
  command: string,
  args: readonly string[],
): string {
  // This API cannot escape quotes/percent signs/control characters for cmd.exe (cmd has no
  // reliable escaping for them), so it fails closed instead of trusting callers to have checked.
  for (const value of [command, ...args]) {
    if (/["%\u0000-\u001f\u007f]/.test(value)) {
      throw new Error(
        'Refusing to build a Windows batch command line: argument ' +
          JSON.stringify(value) +
          ' contains a quote, percent sign or control character that cmd.exe would re-parse.',
      );
    }
  }
  // cmd.exe /s strips the first and last quote of the /c payload before parsing it. Wrapping the
  // whole line keeps the per-argument quotes intact, otherwise a path with spaces is split.
  return `"${[command, ...args].map(quoteCmdArg).join(' ')}"`;
}

/**
 * Spawn an ACP server process in the real workspace `cwd` with the user's real
 * inherited environment (HOME, USERPROFILE, APPDATA, LOCALAPPDATA, auth tokens, etc.).
 */
/**
 * Set on every agent process the mesh starts. Mirrors `AGENT_MESH_MEMBER_ENV` of
 * @agent-mesh/swarm-mcp (no package dependency between the two; a plugin test pins them equal).
 */
export const AGENT_MESH_MEMBER_ENV = 'AGENT_MESH_MEMBER';

/**
 * POSIX only: appends the directory of an absolute `command` to PATH when PATH lacks it. A GUI
 * host (a macOS app) starts without the shell PATH, so an npm-installed `#!/usr/bin/env node`
 * script found in ~/.nvm/.../bin or /opt/homebrew/bin could not find the `node` installed next to
 * it. Appending never reorders the user's own PATH; Windows resolves its shims without it.
 */
export function withCommandDirOnPath(
  env: NodeJS.ProcessEnv,
  command: string,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  if (platform === 'win32' || !path.posix.isAbsolute(command)) return env;
  const dir = path.posix.dirname(command);
  const current = env.PATH ?? '';
  if (current.split(':').includes(dir)) return env;
  return { ...env, PATH: current ? `${current}:${dir}` : dir };
}

export function spawnAcpProcess(
  spec: AcpLaunchSpec,
  options: AcpSpawnProcessOptions,
): AcpChildProcess {
  const violation = findLaunchSpecViolation(spec);
  if (violation) {
    throw new Error(`Refusing to spawn '${spec.id}': ${violation}.`);
  }

  const isWindowsBatch =
    process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(spec.command.trim());

  const env: NodeJS.ProcessEnv = withCommandDirOnPath(
    {
      ...process.env,
      ...(spec.env ?? {}),
      // Marks the agent (and the MCP servers it launches) as mesh-hosted, so the user's global
      // `agent-mesh-mcp` external entry refuses to recurse back into the mesh.
      [AGENT_MESH_MEMBER_ENV]: '1',
    },
    spec.command,
  );

  const child = isWindowsBatch
    ? spawn(
        process.env.ComSpec ?? 'cmd.exe',
        ['/d', '/s', '/c', buildWindowsBatchCommandLine(spec.command, spec.args)],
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

  child.stdin.on('error', (error) => {
    // EPIPE/stream-closed means the child is already gone; anything else is a real pipe failure.
    if (!isExpectedProcessExitError(error)) {
      reportDiagnostic(options.onDiagnostic, 'process.stdin-close', error);
    }
  });

  child.stderr.on('data', (chunk: Buffer) => {
    stderrChunks.push(chunk);
    stderrBytes += chunk.length;
    while (stderrBytes > MAX_STDERR_BYTES && stderrChunks.length > 1) {
      const dropped = stderrChunks.shift();
      if (!dropped) break;
      stderrBytes -= dropped.length;
    }
    const [only] = stderrChunks;
    if (only && stderrBytes > MAX_STDERR_BYTES && stderrChunks.length === 1) {
      const kept = only.subarray(only.length - MAX_STDERR_BYTES);
      stderrChunks = [kept];
      stderrBytes = kept.length;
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
    await terminateProcessTree(child.pid, { onDiagnostic: options.onDiagnostic });
  };

  const terminate = (graceMs = 3000): Promise<void> => {
    if (terminatePromise) return terminatePromise;
    terminatePromise = (async () => {
      if (closed) return;
      try {
        if (!child.stdin.writableEnded) {
          child.stdin.end();
        }
      } catch (error) {
        if (!isExpectedProcessExitError(error)) {
          reportDiagnostic(options.onDiagnostic, 'process.stdin-close', error);
        }
        // Expected: EPIPE/ERR_STREAM_DESTROYED mean the child closed its stdin while exiting.
      }

      const waitExit = (ms: number): Promise<boolean> =>
        new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => resolve(false), ms);
          timer.unref();
          void exited.then(
            () => {
              clearTimeout(timer);
              resolve(true);
            },
            // Exit tracking failed: let the timer fire so teardown escalates instead of assuming exit.
            (error) => reportDiagnostic(options.onDiagnostic, 'process.exit-wait', error),
          );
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
        } catch (error) {
          if (!isExpectedProcessExitError(error)) {
            reportDiagnostic(options.onDiagnostic, 'process.sigterm', error);
          }
          // Expected: already exited or not signalable; the tree kill below is authoritative.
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

/** One living OS descendant process spawned beneath an ACP agent session. */
export interface AcpBackgroundProcess {
  pid: number;
  parentPid: number;
  name: string;
  commandLine: string;
  startedAt?: string;
}

const IGNORED_PROCESS_NAMES = new Set(['conhost.exe', 'openconsole.exe']);

interface RawOsProcess {
  pid: number;
  parentPid: number;
  name: string;
  commandLine: string;
  startedAt?: string;
}

async function snapshotOsProcesses(): Promise<RawOsProcess[]> {
  if (process.platform === 'win32') {
    const script =
      "$ErrorActionPreference='SilentlyContinue';" +
      "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine," +
      "@{N='CreationDate';E={if($_.CreationDate){$_.CreationDate.ToUniversalTime().ToString('o')}else{''}}} | ConvertTo-Json -Compress";
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 6000, maxBuffer: 12 * 1024 * 1024 },
    );
    const trimmed = stdout.trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed) as unknown;
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    const out: RawOsProcess[] = [];
    for (const item of rows) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const pid = Number(rec.ProcessId);
      const parentPid = Number(rec.ParentProcessId);
      if (!Number.isSafeInteger(pid) || pid <= 0 || !Number.isSafeInteger(parentPid)) continue;
      const name = typeof rec.Name === 'string' ? rec.Name : '';
      const commandLine = typeof rec.CommandLine === 'string' ? rec.CommandLine.trim() : name;
      const startedAt = typeof rec.CreationDate === 'string' && rec.CreationDate ? rec.CreationDate : undefined;
      out.push({ pid, parentPid, name, commandLine, ...(startedAt ? { startedAt } : {}) });
    }
    return out;
  }

  const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,ppid=,comm=,args='], {
    timeout: 5000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const out: RawOsProcess[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/.exec(line);
    if (!match) continue;
    const [, pidText, parentPidText, name = '', rest = ''] = match;
    const pid = Number(pidText);
    const parentPid = Number(parentPidText);
    if (!Number.isSafeInteger(pid) || pid <= 0 || !Number.isSafeInteger(parentPid)) continue;
    const commandLine = (rest || name).trim();
    out.push({ pid, parentPid, name, commandLine });
  }
  return out;
}

/**
 * Inspects living descendant processes for one or more root PIDs in a single OS snapshot.
 * Excludes the root PIDs themselves and pure Windows console hosts (conhost/OpenConsole).
 */
export async function listDescendantProcesses(
  rootPids: readonly number[],
  options: AcpProcessTeardownOptions = {},
): Promise<Map<number, AcpBackgroundProcess[]>> {
  const uniqueRoots = [...new Set(rootPids.filter((pid) => Number.isSafeInteger(pid) && pid > 0))];
  const result = new Map<number, AcpBackgroundProcess[]>();
  for (const root of uniqueRoots) result.set(root, []);
  if (uniqueRoots.length === 0) return result;

  let processes: RawOsProcess[];
  try {
    processes = await snapshotOsProcesses();
  } catch (error) {
    reportDiagnostic(options.onDiagnostic, 'process.inspect-descendants', error);
    return result;
  }

  const byPid = new Map<number, RawOsProcess>();
  const childrenByParent = new Map<number, RawOsProcess[]>();
  for (const proc of processes) {
    byPid.set(proc.pid, proc);
    const list = childrenByParent.get(proc.parentPid);
    if (list) list.push(proc);
    else childrenByParent.set(proc.parentPid, [proc]);
  }

  for (const root of uniqueRoots) {
    const rootProc = byPid.get(root);
    const rootIsCmdShim = Boolean(rootProc && /^cmd(?:\.exe)?$/i.test(rootProc.name));
    const visited = new Set<number>([root]);
    const queue = [root];
    const found: AcpBackgroundProcess[] = [];
    for (let current = queue.shift(); current !== undefined; current = queue.shift()) {
      const children = childrenByParent.get(current);
      if (!children) continue;
      for (const child of children) {
        if (visited.has(child.pid)) continue;
        visited.add(child.pid);
        queue.push(child.pid);
        if (IGNORED_PROCESS_NAMES.has(child.name.toLowerCase())) continue;
        // On Windows `.cmd` shims, `cmd.exe` spawns the ACP CLI binary itself as its direct child;
        // that process is the agent runtime, not a background task spawned by the agent.
        if (rootIsCmdShim && current === root) continue;
        found.push({
          pid: child.pid,
          parentPid: child.parentPid,
          name: child.name,
          commandLine: child.commandLine,
          ...(child.startedAt ? { startedAt: child.startedAt } : {}),
        });
      }
    }
    result.set(root, found);
  }
  return result;
}
