import {
  isExpectedProcessExitError,
  spawnAcpProcess,
  type AcpDiagnosticListener,
  type AcpLaunchSpec,
} from '@agent-mesh/acp-core';
import { errorMessage } from '@agent-mesh/wire';
import type { AdapterQuotaSnapshot, AdapterQuotaSupport } from './quota-types.js';

/** Shared read-only CLI runner for quota fetchers; never writes stdin beyond closing it. */
export const MAX_QUOTA_STDOUT_BYTES = 512 * 1024;

export interface CliRunResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  spawnError?: string;
}

export async function runReadOnlyCli(
  spec: AcpLaunchSpec,
  options: {
    cwd: string;
    timeoutMs: number;
    onDiagnostic?: AcpDiagnosticListener;
  },
): Promise<CliRunResult> {
  const proc = spawnAcpProcess(spec, {
    cwd: options.cwd,
    onDiagnostic: options.onDiagnostic,
  });

  const chunks: Buffer[] = [];
  let stdoutBytes = 0;
  let timedOut = false;
  let spawnError: string | undefined;

  const outcomePromise = new Promise<{ exitCode: number | null }>((resolve) => {
    const failed = (error: unknown): void => {
      spawnError = errorMessage(error);
      resolve({ exitCode: null });
    };
    proc.child.once('error', failed);
    void proc.exited.then(({ code }) => resolve({ exitCode: code }), failed);
  });

  proc.child.stdout.on('data', (chunk: Buffer) => {
    if (stdoutBytes >= MAX_QUOTA_STDOUT_BYTES) return;
    const remaining = MAX_QUOTA_STDOUT_BYTES - stdoutBytes;
    const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
    chunks.push(slice);
    stdoutBytes += slice.length;
  });

  try {
    if (!proc.child.stdin.writableEnded) {
      proc.child.stdin.end();
    }
  } catch (error) {
    if (!isExpectedProcessExitError(error)) {
      options.onDiagnostic?.({
        scope: 'quota.stdin-close',
        error,
        timestamp: new Date().toISOString(),
      });
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      resolve('timeout');
    }, options.timeoutMs);
    timer.unref();
  });

  try {
    const raced = await Promise.race([outcomePromise, timeoutPromise]);
    if (raced === 'timeout') {
      await proc.terminate(1500);
      return {
        stdout: Buffer.concat(chunks).toString('utf8'),
        stderr: proc.stderrTail(),
        exitCode: null,
        timedOut: true,
      };
    }
    return {
      stdout: Buffer.concat(chunks).toString('utf8'),
      stderr: proc.stderrTail(),
      exitCode: raced.exitCode,
      timedOut,
      ...(spawnError ? { spawnError } : {}),
    };
  } finally {
    if (timer) clearTimeout(timer);
    await proc.terminate(1500);
  }
}

export function unavailableSnapshot(
  adapterId: string,
  support: AdapterQuotaSupport,
  note: string,
  fetchedAt: string,
): AdapterQuotaSnapshot {
  return {
    adapterId,
    support,
    status: 'unavailable',
    note,
    groups: [],
    fetchedAt,
  };
}
