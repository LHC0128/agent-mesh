import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type { SwarmPostKind } from '@agent-mesh/swarm';

const execFileAsync = promisify(execFile);

export const DEFAULT_GATE_TIMEOUT_MS = 120_000;
export const DEFAULT_GATE_MAX_OUTPUT_TAIL_BYTES = 4096;
const MAX_DIFF_STAT_CHARS = 1500;
const MAX_CHANGED_FILES = 50;

export interface WorktreeGateCommandResult {
  command: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  outputTail: string;
}

export interface WorktreeGateReport {
  passed: boolean;
  cwd: string;
  durationMs: number;
  commands: WorktreeGateCommandResult[];
  failedCommand: string | null;
  diffStat: string;
  changedFiles: string[];
}

export interface RunWorktreeGateOptions {
  cwd: string;
  commands: readonly string[];
  timeoutMs?: number;
  maxOutputTailBytes?: number;
}

export function normalizeVerifyCommands(commands?: readonly string[]): string[] {
  if (!Array.isArray(commands)) return [];
  const normalized: string[] = [];
  for (const raw of commands) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (trimmed) normalized.push(trimmed);
  }
  return normalized;
}

function truncateTailUtf8(buf: Buffer, maxBytes: number): string {
  if (buf.byteLength <= maxBytes) return buf.toString('utf8');
  let start = buf.byteLength - maxBytes;
  // Advance past UTF-8 continuation bytes (10xxxxxx) so we never emit a broken code point.
  while (start < buf.byteLength && (buf[start] & 0xc0) === 0x80) {
    start += 1;
  }
  return buf.subarray(start).toString('utf8');
}

async function killProcessTree(pid: number | undefined, killFallback: () => void): Promise<void> {
  if (!pid) return;
  if (process.platform === 'win32') {
    try {
      await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        timeout: 5000,
      });
      return;
    } catch {
      // Process may already have exited; fall through to direct kill.
    }
  }
  try {
    killFallback();
  } catch {
    // Already exited.
  }
}

async function runGateCommand(
  command: string,
  cwd: string,
  timeoutMs: number,
  maxOutputTailBytes: number,
): Promise<WorktreeGateCommandResult> {
  const startedAt = Date.now();
  return new Promise<WorktreeGateCommandResult>((resolve) => {
    const child = spawn(command, {
      cwd,
      shell: true,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const capBytes = Math.max(256, maxOutputTailBytes);

    const pushChunk = (chunk: Buffer) => {
      chunks.push(chunk);
      totalBytes += chunk.length;
      while (totalBytes > capBytes && chunks.length > 1) {
        const dropped = chunks.shift()!;
        totalBytes -= dropped.length;
      }
      if (totalBytes > capBytes && chunks.length === 1) {
        const only = chunks[0]!;
        chunks[0] = only.subarray(only.length - capBytes);
        totalBytes = chunks[0].length;
      }
    };

    child.stdout?.on('data', pushChunk);
    child.stderr?.on('data', pushChunk);

    let timedOut = false;
    let settled = false;
    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const outputTail = truncateTailUtf8(Buffer.concat(chunks), capBytes).trim();
      resolve({
        command,
        exitCode,
        timedOut,
        durationMs: Math.max(0, Date.now() - startedAt),
        outputTail,
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      void killProcessTree(child.pid, () => child.kill('SIGKILL')).finally(() => {
        // Give the close event a moment to fire naturally, otherwise settle explicitly.
        const fallback = setTimeout(() => finish(null), 1000);
        fallback.unref();
      });
    }, Math.max(100, timeoutMs));
    timer.unref();

    child.once('error', (error) => {
      pushChunk(Buffer.from(`\n${error.message}`, 'utf8'));
      finish(1);
    });
    child.once('close', (code) => {
      finish(typeof code === 'number' ? code : null);
    });
  });
}

export async function collectWorktreeDiffSummary(
  cwd: string,
): Promise<{ diffStat: string; changedFiles: string[] }> {
  const execGit = async (args: string[]): Promise<string | null> => {
    try {
      const { stdout } = await execFileAsync('git', args, {
        cwd,
        windowsHide: true,
        encoding: 'utf8',
        maxBuffer: 2 * 1024 * 1024,
        timeout: 15_000,
      });
      return stdout;
    } catch {
      return null;
    }
  };

  const [statusOut, headDiffStat] = await Promise.all([
    execGit(['-c', 'core.quotePath=false', 'status', '--porcelain']),
    execGit(['diff', '--stat', 'HEAD']),
  ]);
  const changedFiles: string[] = [];
  if (statusOut) {
    for (const line of statusOut.split(/\r?\n/)) {
      const trimmed = line.replace(/\r$/, '');
      if (trimmed.length < 4) continue;
      const filePart = trimmed.slice(3).trim();
      if (filePart) changedFiles.push(filePart);
      if (changedFiles.length >= MAX_CHANGED_FILES) break;
    }
  }

  let diffStat = headDiffStat?.trim() ?? '';
  if (!diffStat) {
    diffStat = (await execGit(['diff', '--stat']))?.trim() ?? '';
  }
  if (diffStat.length > MAX_DIFF_STAT_CHARS) {
    diffStat = `${diffStat.slice(0, MAX_DIFF_STAT_CHARS)}\n...(truncated)`;
  }

  return { diffStat, changedFiles };
}

/**
 * Lightweight snapshot of tracked/untracked worktree state (including HEAD SHA) used to detect
 * whether a worker turn actually modified repository state.
 */
export async function getWorktreeStatusFingerprint(cwd: string): Promise<string | null> {
  const execGit = async (args: string[]): Promise<string | null> => {
    try {
      const { stdout } = await execFileAsync('git', args, {
        cwd,
        windowsHide: true,
        encoding: 'utf8',
        maxBuffer: 2 * 1024 * 1024,
        timeout: 10_000,
      });
      return stdout;
    } catch {
      return null;
    }
  };
  // `status --porcelain=v2 --branch` emits `# branch.oid <sha>` + tracked/untracked state in one git spawn.
  const [statusV2, diffStat] = await Promise.all([
    execGit(['-c', 'core.quotePath=false', 'status', '--porcelain=v2', '--branch']),
    execGit(['diff', '--numstat']),
  ]);
  if (statusV2 === null) return null;
  return `${statusV2}\n---\n${diffStat ?? ''}`;
}

/**
 * Runs deterministic host-side verification commands inside a worker's worktree (0 LLM tokens).
 * Stops on the first failing command and attaches compact git diff statistics.
 */
export async function runWorktreeGate(
  options: RunWorktreeGateOptions,
): Promise<WorktreeGateReport> {
  const commands = normalizeVerifyCommands(options.commands);
  const timeoutMs = options.timeoutMs ?? DEFAULT_GATE_TIMEOUT_MS;
  const maxOutputTailBytes = options.maxOutputTailBytes ?? DEFAULT_GATE_MAX_OUTPUT_TAIL_BYTES;
  const startedAt = Date.now();
  const results: WorktreeGateCommandResult[] = [];
  let failedCommand: string | null = null;

  for (const command of commands) {
    const result = await runGateCommand(command, options.cwd, timeoutMs, maxOutputTailBytes);
    results.push(result);
    if (result.timedOut || result.exitCode !== 0) {
      failedCommand = command;
      break;
    }
  }

  const { diffStat, changedFiles } = await collectWorktreeDiffSummary(options.cwd);
  return {
    passed: failedCommand === null,
    cwd: options.cwd,
    durationMs: Math.max(0, Date.now() - startedAt),
    commands: results,
    failedCommand,
    diffStat,
    changedFiles,
  };
}

export function formatGateEvidenceBlock(report: WorktreeGateReport): string {
  const lines: string[] = [
    `<host_gate_evidence status="${report.passed ? 'passed' : 'failed'}" duration_ms="${report.durationMs}">`,
  ];
  for (const cmd of report.commands) {
    const status = cmd.timedOut ? 'TIMEOUT' : `exit=${cmd.exitCode ?? 'null'}`;
    lines.push(`- [${status}, ${cmd.durationMs}ms] ${cmd.command}`);
  }
  if (report.diffStat) {
    lines.push('diff_stat:');
    lines.push(report.diffStat);
  } else if (report.changedFiles.length > 0) {
    lines.push(`changed_files: ${report.changedFiles.join(', ')}`);
  } else {
    lines.push('changed_files: (clean)');
  }
  lines.push('</host_gate_evidence>');
  return lines.join('\n');
}

export function formatGateFailureBlocker(
  report: WorktreeGateReport,
  attemptedKind: SwarmPostKind,
  originalSeq: number,
): string {
  const failed = report.commands[report.commands.length - 1];
  const reason = failed
    ? failed.timedOut
      ? `timed out after ${failed.durationMs}ms`
      : `exited with code ${failed.exitCode ?? 'null'}`
    : 'failed';
  const lines: string[] = [
    `Host 0-token verification gate blocked ${attemptedKind} (#${originalSeq}); downstream mentions were suppressed.`,
    `Failed command: ${report.failedCommand ?? '(unknown)'} (${reason})`,
  ];
  if (failed?.outputTail) {
    lines.push('Output tail:');
    lines.push(failed.outputTail);
  }
  lines.push('Fix the failure in your worktree and re-submit.');
  return lines.join('\n');
}
