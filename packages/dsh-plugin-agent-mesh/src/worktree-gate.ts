import { execFile, spawn } from 'node:child_process';
import * as fsSync from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { buildWindowsBatchCommandLine, terminateProcessTree } from '@agent-mesh/acp-core';
import type { SwarmPostKind } from '@agent-mesh/swarm';
import { errorMessage } from '@agent-mesh/wire';

const execFileAsync = promisify(execFile);

/** Only there to end a hung command: a real project's full check can take several minutes. */
export const DEFAULT_GATE_TIMEOUT_MS = 600_000;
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
  /** Set when the command list itself was rejected (shell syntax, empty command, bad quotes). */
  error?: string;
  diffStat: string;
  changedFiles: string[];
}

export interface RunWorktreeGateOptions {
  cwd: string;
  commands: readonly string[];
  timeoutMs?: number;
  maxOutputTailBytes?: number;
}

/**
 * Shell metacharacters that would be interpreted if a command ever ran through a shell.
 * % and ^ are included because Windows batch shims (`.cmd`/`.bat`) are ultimately executed by
 * cmd.exe, which would expand environment variables and escape sequences in the command line.
 */
const SHELL_METACHARS = new Set(['|', '&', ';', '<', '>', '$', '`', '(', ')', '{', '}', '%', '^']);
const SHELL_SYNTAX_HINT =
  '把命令拆成 commands 数组的多条，不要用 shell 语法（| & ; < > $ ` ( ) { } % ^、管道、重定向、命令替换）。';

/** How one already-validated argv should be executed without a shell. */
export interface VerifySpawnPlan {
  command: string;
  args: string[];
  windowsVerbatimArguments?: boolean;
}

function isBatchShim(file: string): boolean {
  return /\.(?:cmd|bat)$/i.test(file);
}

/** Resolves a bare command name against PATH/PATHEXT so batch shims can be detected up front. */
function resolveCommandOnPath(name: string): string | null {
  const extensions = (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  const hasExtension = /\.[^\\/]+$/.test(name);
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue;
    if (hasExtension) {
      const candidate = path.join(dir, name);
      if (fsSync.existsSync(candidate)) return candidate;
      continue;
    }
    for (const extension of extensions) {
      const candidate = path.join(dir, name + extension.toLowerCase());
      if (fsSync.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

/**
 * Turns an argv into a spawn plan that never invokes a shell for the command itself.
 *
 * Windows cannot execute a `.cmd`/`.bat` shim through CreateProcess, so a batch target is run as
 * `cmd.exe /d /s /c "<quoted command line>"`. That is safe here because parseVerifyCommand has
 * already rejected every unquoted shell metacharacter and every argument is quoted literally.
 * Executables (`.exe` or no extension) keep the plain shell:false path.
 */
export function resolveVerifySpawnPlan(
  argv: readonly string[],
  cwd: string = process.cwd(),
): VerifySpawnPlan {
  const command = argv[0] ?? '';
  const rest = [...argv.slice(1)];
  if (process.platform !== 'win32') return { command, args: rest };

  const looksLikePath =
    command.includes('\\') || command.includes('/') || /\.(?:cmd|bat)$/i.test(command);
  const candidate = looksLikePath
    ? path.isAbsolute(command)
      ? command
      : path.resolve(cwd, command)
    : null;
  const resolved = candidate ? (fsSync.existsSync(candidate) ? candidate : null) : resolveCommandOnPath(command);
  if (resolved && isBatchShim(resolved)) {
    return {
      command: process.env.ComSpec ?? 'cmd.exe',
      args: ['/d', '/s', '/c', buildWindowsBatchCommandLine(resolved, rest)],
      windowsVerbatimArguments: true,
    };
  }
  return { command, args: rest };
}

/** A verify command that cannot be executed as a plain argv array; always fail closed. */
export class VerifyCommandError extends Error {
  readonly command: string;

  constructor(command: string, reason: string) {
    super(reason);
    this.name = 'VerifyCommandError';
    this.command = command;
  }
}

function unparsableVerifyCommand(command: unknown, reason: string): VerifyCommandError {
  return new VerifyCommandError(typeof command === 'string' ? command : String(command), reason);
}

/**
 * Splits one verify command into argv without ever invoking a shell.
 *
 * Supported syntax: whitespace separation, single quotes (literal), double quotes (literal except
 * \" and \\), and backslash escapes outside quotes. Any unquoted shell metacharacter is
 * rejected instead of being silently passed to an executable or shell.
 */
export function parseVerifyCommand(command: string): string[] {
  if (typeof command !== 'string') {
    throw unparsableVerifyCommand(command, `verify command 必须是字符串。${SHELL_SYNTAX_HINT}`);
  }
  const source = command.trim();
  if (!source) {
    throw unparsableVerifyCommand(command, `verify command 不能是空命令。${SHELL_SYNTAX_HINT}`);
  }

  const argv: string[] = [];
  let token = '';
  let tokenStarted = false;
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < source.length; i += 1) {
    const char = source.charAt(i);
    if (quote === "'") {
      if (char === "'") quote = null;
      else token += char;
      continue;
    }
    if (quote === '"') {
      if (char === '"') {
        quote = null;
      } else if (char === '\\' && i + 1 < source.length) {
        const next = source.charAt(i + 1);
        if (next === '"' || next === '\\') {
          token += next;
          i += 1;
        } else {
          // Windows paths use single backslashes; only quotes/backslashes are special.
          token += char;
        }
      } else {
        token += char;
      }
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      tokenStarted = true;
      continue;
    }
    if (char === '\\') {
      if (i + 1 < source.length) {
        token += source.charAt(i + 1);
        i += 1;
      } else {
        token += char;
      }
      tokenStarted = true;
      continue;
    }
    if (/\s/.test(char)) {
      if (tokenStarted) {
        argv.push(token);
        token = '';
        tokenStarted = false;
      }
      continue;
    }
    if (SHELL_METACHARS.has(char)) {
      throw unparsableVerifyCommand(
        command,
        `verify command 含未加引号的 shell 元字符 '${char}'，拒绝执行。${SHELL_SYNTAX_HINT}`,
      );
    }
    token += char;
    tokenStarted = true;
  }

  if (quote !== null) {
    throw unparsableVerifyCommand(
      command,
      `verify command 的引号不配对（缺少 ${quote === '"' ? '双引号' : '单引号'}）。${SHELL_SYNTAX_HINT}`,
    );
  }
  if (tokenStarted) argv.push(token);
  // A literal double quote would let cmd.exe (used only for .cmd/.bat shims) re-parse the
  // command line and escape its quoting; % is expanded by cmd even inside quotes, and CR/LF or
  // other control characters would be treated as command separators. All are rejected so the
  // batch wrapper can never be turned back into a shell.
  for (const value of argv) {
    if (/[\u0000-\u001f\u007f]/.test(value)) {
      throw unparsableVerifyCommand(
        command,
        `verify command 的参数不能包含换行/控制字符（Windows cmd 会把它当作命令分隔）。${SHELL_SYNTAX_HINT}`,
      );
    }
    if (value.includes('"')) {
      throw unparsableVerifyCommand(
        command,
        `verify command 的参数不能包含字面双引号（Windows cmd 会重新解析它，可能造成命令注入）。${SHELL_SYNTAX_HINT}`,
      );
    }
    if (value.includes('%')) {
      throw unparsableVerifyCommand(
        command,
        `verify command 的参数不能包含 '%'（Windows 批处理会展开环境变量）。${SHELL_SYNTAX_HINT}`,
      );
    }
  }
  if (argv.length === 0) {
    throw unparsableVerifyCommand(command, `verify command 不能是空命令。${SHELL_SYNTAX_HINT}`);
  }
  const [executable = ''] = argv;
  if (!executable.trim()) {
    throw unparsableVerifyCommand(
      command,
      `verify command 的可执行文件不能为空。${SHELL_SYNTAX_HINT}`,
    );
  }
  return argv;
}

/**
 * Validates every verify command before any of them runs, so one shell-syntax entry fails the
 * whole gate closed instead of executing the earlier commands. Throws `VerifyCommandError`.
 */
export function assertVerifyCommandsRunnable(commands?: readonly string[]): string[] {
  if (commands === undefined) return [];
  if (!Array.isArray(commands)) {
    throw unparsableVerifyCommand(commands, `verifyCommands 必须是字符串数组。${SHELL_SYNTAX_HINT}`);
  }
  const runnable: string[] = [];
  for (const raw of commands) {
    parseVerifyCommand(raw);
    runnable.push(raw.trim());
  }
  return runnable;
}

function truncateTailUtf8(buf: Buffer, maxBytes: number): string {
  if (buf.byteLength <= maxBytes) return buf.toString('utf8');
  let start = buf.byteLength - maxBytes;
  // Advance past UTF-8 continuation bytes (10xxxxxx) so we never emit a broken code point.
  while (start < buf.byteLength && ((buf[start] ?? 0) & 0xc0) === 0x80) {
    start += 1;
  }
  return buf.subarray(start).toString('utf8');
}

/** Git helper shared by the gate probes; returns null instead of throwing when git is unavailable. */
export async function gitOutput(cwd: string, args: string[]): Promise<string | null> {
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
}

/** Runs one host command without a shell; `signal` ends its process tree early. */
export async function runGateCommand(
  command: string,
  argv: readonly string[],
  cwd: string,
  timeoutMs: number,
  maxOutputTailBytes: number,
  signal?: AbortSignal,
): Promise<WorktreeGateCommandResult> {
  const startedAt = Date.now();
  return new Promise<WorktreeGateCommandResult>((resolve) => {
    // shell:false + explicit argv: nothing in the command string can become shell syntax.
    // Batch shims (pnpm.cmd / npm.cmd) need the cmd.exe wrapper, planned without a shell.
    const plan = resolveVerifySpawnPlan(argv, cwd);
    const child = spawn(plan.command, plan.args, {
      cwd,
      shell: false,
      windowsHide: true,
      ...(plan.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const capBytes = Math.max(256, maxOutputTailBytes);

    const pushChunk = (chunk: Buffer) => {
      chunks.push(chunk);
      totalBytes += chunk.length;
      while (totalBytes > capBytes && chunks.length > 1) {
        const dropped = chunks.shift();
        if (dropped === undefined) break;
        totalBytes -= dropped.length;
      }
      const only = chunks[0];
      if (totalBytes > capBytes && chunks.length === 1 && only !== undefined) {
        const tail = only.subarray(only.length - capBytes);
        chunks[0] = tail;
        totalBytes = tail.length;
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
      signal?.removeEventListener('abort', stop);
      const outputTail = truncateTailUtf8(Buffer.concat(chunks), capBytes).trim();
      resolve({
        command,
        exitCode,
        timedOut,
        durationMs: Math.max(0, Date.now() - startedAt),
        outputTail,
      });
    };

    const stop = (): void => {
      void terminateProcessTree(child.pid, {
        onDiagnostic: (event) => {
          console.warn('[agent-mesh] verify command tree kill failed', event.scope, event.error);
        },
      }).catch((error) => {
        console.warn('[agent-mesh] verify command tree kill failed', errorMessage(error));
      }).finally(() => {
        // Give the close event a moment to fire naturally, otherwise settle explicitly.
        const fallback = setTimeout(() => finish(null), 1000);
        fallback.unref();
      });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, Math.max(100, timeoutMs));
    timer.unref();
    signal?.addEventListener('abort', stop, { once: true });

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
  const [statusOut, headDiffStat] = await Promise.all([
    gitOutput(cwd, ['-c', 'core.quotePath=false', 'status', '--porcelain']),
    gitOutput(cwd, ['diff', '--stat', 'HEAD']),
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
    diffStat = (await gitOutput(cwd, ['diff', '--stat']))?.trim() ?? '';
  }
  if (diffStat.length > MAX_DIFF_STAT_CHARS) {
    diffStat = `${diffStat.slice(0, MAX_DIFF_STAT_CHARS)}\n...(truncated)`;
  }

  return { diffStat, changedFiles };
}

/**
 * True when the worktree still holds work that has not reached the target branch: uncommitted
 * files, or commits after `baseRef` (the commit the worktree was created from). Used to decide
 * whether a passed gate may show its green Diff & Merge shortcut; a clean worktree with no commits
 * after the base has nothing left to merge, so the shortcut would be a dead end.
 */
export async function hasUnmergedChanges(
  cwd: string,
  baseRef: string | null | undefined,
): Promise<boolean> {
  const status = await gitOutput(cwd, ['-c', 'core.quotePath=false', 'status', '--porcelain']);
  if (status === null) return false;
  if (status.trim().length > 0) return true;
  const base = (baseRef ?? '').trim();
  if (!base) return false;
  const count = await gitOutput(cwd, ['rev-list', '--count', `${base}..HEAD`]);
  const commits = Number((count ?? '').trim() || '0');
  return Number.isFinite(commits) && commits > 0;
}

/**
 * Lightweight snapshot of tracked/untracked worktree state (including HEAD SHA) used to detect
 * whether a worker turn actually modified repository state.
 */
export async function getWorktreeStatusFingerprint(cwd: string): Promise<string | null> {
  // `status --porcelain=v2 --branch` emits `# branch.oid <sha>` + tracked/untracked state in one git spawn.
  const [statusV2, diffStat] = await Promise.all([
    gitOutput(cwd, ['-c', 'core.quotePath=false', 'status', '--porcelain=v2', '--branch']),
    gitOutput(cwd, ['diff', '--numstat']),
  ]);
  if (statusV2 === null) return null;
  return `${statusV2}\n---\n${diffStat ?? ''}`;
}

/**
 * Rejects a submission whose `artifact_ref` is not the revision under review. A hash must name a
 * commit in `cwd`. When the gate is on, the ref must also be HEAD with no uncommitted edits:
 * the gate runs on the worktree, so anything else would attach evidence to code nobody submitted.
 */
export async function assertSubmittedRevision(cwd: string, ref: string, gated: boolean): Promise<void> {
  if (!gated && !/^[0-9a-f]{7,40}$/i.test(ref)) return;
  const head = (await gitOutput(cwd, ['rev-parse', '--verify', 'HEAD']))?.trim();
  if (!head && !gated) return;
  const commit = (await gitOutput(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]))?.trim();
  if (!commit) {
    throw new Error(`artifact_ref "${ref}" is not a commit in ${cwd}. Commit your work and submit that commit hash.`);
  }
  if (!gated) return;
  if (commit !== head) {
    throw new Error(`artifact_ref "${ref}" is not the HEAD of your worktree (${head}). Submit HEAD, which is what the host verifies.`);
  }
  const dirty = await gitOutput(cwd, ['status', '--porcelain', '--untracked-files=no']);
  if (dirty === null || dirty.trim()) {
    throw new Error('Your worktree has uncommitted changes to tracked files. Commit or revert them, then submit the new HEAD.');
  }
}

/**
 * Runs deterministic host-side verification commands inside a worker's worktree (0 LLM tokens).
 * Stops on the first failing command and attaches compact git diff statistics.
 */
export async function runWorktreeGate(
  options: RunWorktreeGateOptions,
): Promise<WorktreeGateReport> {
  const startedAt = Date.now();
  const timeoutMs = options.timeoutMs ?? DEFAULT_GATE_TIMEOUT_MS;
  const maxOutputTailBytes = options.maxOutputTailBytes ?? DEFAULT_GATE_MAX_OUTPUT_TAIL_BYTES;
  const rawCommands = Array.isArray(options.commands) ? options.commands : [];

  // Fail closed before spawning anything: one shell-syntax/empty command rejects the whole list
  // so earlier commands cannot partially run against a command list that was never executable.
  let commands: string[];
  try {
    commands = assertVerifyCommandsRunnable(rawCommands);
  } catch (error) {
    const rejected = error instanceof VerifyCommandError ? error.command : String(rawCommands[0] ?? '');
    return {
      passed: false,
      cwd: options.cwd,
      durationMs: Math.max(0, Date.now() - startedAt),
      commands: [],
      failedCommand: rejected,
      error: errorMessage(error),
      diffStat: '',
      changedFiles: [],
    };
  }

  const results: WorktreeGateCommandResult[] = [];
  let failedCommand: string | null = null;

  for (const command of commands) {
    const result = await runGateCommand(
      command,
      parseVerifyCommand(command),
      options.cwd,
      timeoutMs,
      maxOutputTailBytes,
    );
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
  if (report.error) {
    lines.push(report.error);
  }
  if (failed?.outputTail) {
    lines.push('Output tail:');
    lines.push(failed.outputTail);
  }
  lines.push('Fix the failure in your worktree and re-submit.');
  return lines.join('\n');
}