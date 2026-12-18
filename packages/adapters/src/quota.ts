import os from 'node:os';
import path from 'node:path';
import {
  isExpectedProcessExitError,
  spawnAcpProcess,
  type AcpDiagnosticListener,
  type AcpLaunchSpec,
} from '@agent-mesh/acp-core';
import { antigravityAdapter } from './agents/antigravity.js';
import { claudeAdapter } from './agents/claude.js';
import { qoderAdapter } from './agents/qoder.js';
import { discoverAdapter } from './discover.js';
import { createDiscoveryContext, findInPath, firstExisting } from './helpers.js';
import { fetchMinimaxQuota } from './quota-minimax.js';
import {
  createUnsupportedQuotaSnapshot,
  parseAntigravityUsageJson,
  parseClaudeAcpQuotaResult,
  parseClaudeAuthStatusJson,
  parseCodexRateLimitsResult,
  parseQoderStatusJson,
} from './quota-parsers.js';
import type {
  AdapterQuotaFetchOptions,
  AdapterQuotaSnapshot,
  AdapterQuotaSupport,
} from './quota-types.js';
import { getAdapterDefinition } from './registry.js';
import type { AdapterDiscoveryContext } from './types.js';

const DEFAULT_QUOTA_TIMEOUT_MS = 15_000;
const MAX_QUOTA_STDOUT_BYTES = 512 * 1024;

export function getAdapterQuotaSupport(adapterId: string): AdapterQuotaSupport {
  return getAdapterDefinition(adapterId)?.quotaSupport ?? 'unsupported';
}

function discoverNativeCodexCli(ctx: AdapterDiscoveryContext): string | undefined {
  const candidates =
    ctx.platform === 'win32'
      ? (() => {
          const appData = ctx.env.APPDATA ?? path.join(ctx.homeDir, 'AppData', 'Roaming');
          return [
            findInPath(['codex.exe', 'codex.cmd'], ctx.env) ?? '',
            path.join(appData, 'npm', 'codex.cmd'),
            path.join(ctx.localAppData, 'pnpm', 'codex.cmd'),
            path.join(ctx.homeDir, '.local', 'bin', 'codex.exe'),
            path.join(ctx.homeDir, '.local', 'bin', 'codex.cmd'),
            path.join(ctx.homeDir, '.cargo', 'bin', 'codex.exe'),
          ];
        })()
      : [
          findInPath(['codex'], ctx.env) ?? '',
          path.join(ctx.homeDir, '.local', 'bin', 'codex'),
          path.join(ctx.homeDir, '.cargo', 'bin', 'codex'),
          '/usr/local/bin/codex',
        ];
  return firstExisting(candidates.filter(Boolean));
}

function discoverNativeClaudeCli(ctx: AdapterDiscoveryContext): string | undefined {
  const candidates =
    ctx.platform === 'win32'
      ? (() => {
          const appData = ctx.env.APPDATA ?? path.join(ctx.homeDir, 'AppData', 'Roaming');
          return [
            findInPath(['claude.exe', 'claude.cmd'], ctx.env) ?? '',
            path.join(ctx.homeDir, '.local', 'bin', 'claude.exe'),
            path.join(ctx.homeDir, '.local', 'bin', 'claude.cmd'),
            path.join(appData, 'npm', 'claude.cmd'),
            path.join(ctx.localAppData, 'pnpm', 'claude.cmd'),
          ];
        })()
      : [
          findInPath(['claude'], ctx.env) ?? '',
          path.join(ctx.homeDir, '.local', 'bin', 'claude'),
          '/usr/local/bin/claude',
        ];
  return firstExisting(candidates.filter(Boolean));
}

export function discoverQuotaCliCommand(
  adapterId: 'antigravity' | 'codex' | 'qoder' | 'claude',
  options: {
    commandOverride?: string;
    contextOverrides?: Partial<AdapterDiscoveryContext>;
  } = {},
): string | undefined {
  const override = options.commandOverride?.trim();
  if (override) return override;
  const ctx = createDiscoveryContext(options.contextOverrides);
  switch (adapterId) {
    case 'antigravity':
      return discoverAdapter(antigravityAdapter, ctx).spec?.command;
    case 'qoder':
      return discoverAdapter(qoderAdapter, ctx).spec?.command;
    case 'codex':
      return discoverNativeCodexCli(ctx);
    case 'claude':
      return discoverNativeClaudeCli(ctx);
  }
}

interface CliRunResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  spawnError?: string;
}

async function runReadOnlyCli(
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
    proc.child.once('error', (error) => {
      spawnError = error instanceof Error ? error.message : String(error);
      resolve({ exitCode: null });
    });
    void proc.exited.then(({ code }) => {
      resolve({ exitCode: code });
    });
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

interface CodexRpcResponse {
  id?: number;
  result?: unknown;
  error?: { message?: unknown };
}

async function runCodexAppServerReadOnly(
  command: string,
  options: {
    cwd: string;
    timeoutMs: number;
    onDiagnostic?: AcpDiagnosticListener;
  },
): Promise<{
  accountResult?: unknown;
  rateLimitsResult?: unknown;
  error?: string;
  timedOut?: boolean;
}> {
  const proc = spawnAcpProcess(
    {
      id: 'codex-quota',
      title: 'Codex App Server (read-only quota)',
      tier: 'official-acp-adapter',
      command,
      args: ['app-server', '--stdio'],
    },
    { cwd: options.cwd, onDiagnostic: options.onDiagnostic },
  );

  let buf = '';
  let stage = 0;
  let settled = false;
  let accountResponse: CodexRpcResponse | undefined;
  let rateLimitsResponse: CodexRpcResponse | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const sendLine = (payload: Record<string, unknown>): void => {
    if (!proc.child.stdin.writableEnded) {
      proc.child.stdin.write(`${JSON.stringify(payload)}\n`);
    }
  };

  try {
    return await new Promise((resolve) => {
      const finish = (value: {
        accountResult?: unknown;
        rateLimitsResult?: unknown;
        error?: string;
        timedOut?: boolean;
      }): void => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(value);
      };

      timer = setTimeout(() => {
        finish({ error: 'Codex 额度查询超时。', timedOut: true });
      }, options.timeoutMs);
      timer.unref();

      proc.child.once('error', (error) => {
        finish({ error: error instanceof Error ? error.message : String(error) });
      });

      void proc.exited.then(({ code }) => {
        if (settled) return;
        const stderr = proc.stderrTail();
        finish({
          error: stderr || `codex app-server 提前退出（退出码 ${code ?? 'null'}）。`,
        });
      });

      proc.child.stdout.on('data', (chunk: Buffer) => {
        if (settled) return;
        buf += chunk.toString('utf8');
        if (buf.length > MAX_QUOTA_STDOUT_BYTES) {
          finish({ error: 'Codex app-server 输出超过长度限制。' });
          return;
        }
        let idx: number;
        while ((idx = buf.indexOf('\n')) !== -1) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line) continue;
          let msg: CodexRpcResponse;
          try {
            msg = JSON.parse(line) as CodexRpcResponse;
          } catch {
            continue;
          }
          if (msg.id === 1 && stage === 0) {
            if (msg.error) {
              finish({
                error:
                  typeof msg.error.message === 'string'
                    ? msg.error.message
                    : 'codex app-server initialize 失败。',
              });
              return;
            }
            stage = 1;
            sendLine({ jsonrpc: '2.0', method: 'initialized', params: {} });
            sendLine({
              jsonrpc: '2.0',
              id: 2,
              method: 'account/read',
              params: { refreshToken: false },
            });
            sendLine({
              jsonrpc: '2.0',
              id: 3,
              method: 'account/rateLimits/read',
              params: {},
            });
          } else if (msg.id === 2) {
            accountResponse = msg;
          } else if (msg.id === 3) {
            rateLimitsResponse = msg;
          }

          if (accountResponse && rateLimitsResponse) {
            if (rateLimitsResponse.error && !rateLimitsResponse.result) {
              const errMsg =
                typeof rateLimitsResponse.error.message === 'string'
                  ? rateLimitsResponse.error.message
                  : 'account/rateLimits/read 失败。';
              if (accountResponse.result !== undefined && /auth|login|sign\s*in/i.test(errMsg)) {
                finish({
                  accountResult: accountResponse.result,
                  rateLimitsResult: undefined,
                });
                return;
              }
              finish({ error: errMsg });
              return;
            }
            finish({
              accountResult: accountResponse.result,
              rateLimitsResult: rateLimitsResponse.result,
            });
            return;
          }
        }
      });

      try {
        sendLine({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { clientInfo: { name: 'agent-mesh', version: '0.1.0' } },
        });
      } catch (error) {
        finish({ error: error instanceof Error ? error.message : String(error) });
      }
    });
  } finally {
    if (timer) clearTimeout(timer);
    await proc.terminate(1500);
  }
}

function unavailableSnapshot(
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

interface ClaudeAcpQuotaRpcResult {
  authResult?: unknown;
  quotaResult?: unknown;
  unsupportedQuota?: boolean;
  error?: string;
  timedOut?: boolean;
}

function isClaudeAuthUnauthenticated(authResult: unknown): boolean {
  if (typeof authResult !== 'object' || authResult === null || Array.isArray(authResult)) {
    return false;
  }
  const state = (authResult as Record<string, unknown>).state;
  return (
    typeof state === 'string' &&
    /^(unauthenticated|logged_out|needs_login)$/i.test(state.trim())
  );
}

async function runClaudeAcpQuotaReadOnly(
  command: string,
  options: {
    cwd: string;
    timeoutMs: number;
    onDiagnostic?: AcpDiagnosticListener;
  },
): Promise<ClaudeAcpQuotaRpcResult> {
  const proc = spawnAcpProcess(
    {
      id: 'claude-quota-acp',
      title: 'Claude Code ACP (read-only quota)',
      tier: 'official-acp-adapter',
      command,
      args: [],
    },
    { cwd: options.cwd, onDiagnostic: options.onDiagnostic },
  );

  let buf = '';
  let stage = 0;
  let settled = false;
  let authResult: unknown;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const sendLine = (payload: Record<string, unknown>): void => {
    if (!proc.child.stdin.writableEnded) {
      proc.child.stdin.write(`${JSON.stringify(payload)}\n`);
    }
  };

  try {
    return await new Promise<ClaudeAcpQuotaRpcResult>((resolve) => {
      const finish = (value: ClaudeAcpQuotaRpcResult): void => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(value);
      };

      timer = setTimeout(() => {
        finish({ error: 'Claude Code 额度查询超时。', timedOut: true });
      }, options.timeoutMs);
      timer.unref();

      proc.child.once('error', (error) => {
        finish({ error: error instanceof Error ? error.message : String(error) });
      });

      void proc.exited.then(({ code }) => {
        if (settled) return;
        const stderr = proc.stderrTail();
        finish({
          error: stderr || `claude-agent-acp 提前退出（退出码 ${code ?? 'null'}）。`,
        });
      });

      proc.child.stdout.on('data', (chunk: Buffer) => {
        if (settled) return;
        buf += chunk.toString('utf8');
        if (buf.length > MAX_QUOTA_STDOUT_BYTES) {
          finish({ error: 'claude-agent-acp 输出超过长度限制。' });
          return;
        }
        let idx: number;
        while ((idx = buf.indexOf('\n')) !== -1) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line) continue;
          let msg: CodexRpcResponse;
          try {
            msg = JSON.parse(line) as CodexRpcResponse;
          } catch {
            continue;
          }

          if (msg.id === 1 && stage === 0) {
            if (msg.error) {
              finish({
                error:
                  typeof msg.error.message === 'string'
                    ? msg.error.message
                    : 'claude-agent-acp initialize 失败。',
              });
              return;
            }
            const initRes =
              typeof msg.result === 'object' && msg.result !== null
                ? (msg.result as Record<string, unknown>)
                : undefined;
            const caps =
              initRes && typeof initRes.agentCapabilities === 'object' && initRes.agentCapabilities !== null
                ? (initRes.agentCapabilities as Record<string, unknown>)
                : undefined;
            if (!caps || caps.quota === undefined || caps.quota === null) {
              finish({ unsupportedQuota: true });
              return;
            }
            stage = 1;
            sendLine({ jsonrpc: '2.0', id: 2, method: 'auth/status', params: {} });
          } else if (msg.id === 2 && stage === 1) {
            if (!msg.error) {
              authResult = msg.result;
              if (isClaudeAuthUnauthenticated(authResult)) {
                finish({ authResult });
                return;
              }
            }
            stage = 2;
            sendLine({
              jsonrpc: '2.0',
              id: 3,
              method: 'session/new',
              params: { cwd: options.cwd, mcpServers: [] },
            });
          } else if (msg.id === 3 && stage === 2) {
            if (msg.error) {
              finish({
                error:
                  typeof msg.error.message === 'string'
                    ? msg.error.message
                    : 'claude-agent-acp session/new 失败。',
              });
              return;
            }
            stage = 3;
            sendLine({ jsonrpc: '2.0', id: 4, method: 'quota/status', params: {} });
          } else if (msg.id === 4 && stage === 3) {
            if (msg.error && !msg.result) {
              finish({
                error:
                  typeof msg.error.message === 'string'
                    ? msg.error.message
                    : 'claude-agent-acp quota/status 失败。',
              });
              return;
            }
            finish({ authResult, quotaResult: msg.result });
            return;
          }
        }
      });

      try {
        sendLine({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: 1,
            clientCapabilities: {},
            clientInfo: { name: 'agent-mesh', version: '0.1.0' },
          },
        });
      } catch (error) {
        finish({ error: error instanceof Error ? error.message : String(error) });
      }
    });
  } finally {
    if (timer) clearTimeout(timer);
    await proc.terminate(1500);
  }
}

/**
 * Queries one adapter's subscription quota strictly via read-only CLI/ACP/API mechanisms.
 * Never triggers model inference and never persists credentials or PII.
 */
export async function fetchAdapterQuota(
  adapterId: string,
  options: AdapterQuotaFetchOptions = {},
): Promise<AdapterQuotaSnapshot> {
  const startedAt = Date.now();
  const fetchedAt = new Date().toISOString();
  const cwd = options.cwd?.trim() || os.tmpdir();
  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_QUOTA_TIMEOUT_MS;

  if (adapterId === 'minimax') {
    const ctx = createDiscoveryContext(options.contextOverrides);
    return fetchMinimaxQuota({
      homeDir: ctx.homeDir,
      timeoutMs,
      cachedPlan: options.cachedPlan,
      fetchedAt,
      startedAt,
      fetchImpl: options.fetchImpl,
    });
  }
  if (adapterId === 'dsh') {
    return createUnsupportedQuotaSnapshot(
      'dsh',
      'DeepSeek Harness 宿主暂未暴露公开的订阅额度查询接口。',
      fetchedAt,
    );
  }

  if (
    adapterId !== 'antigravity' &&
    adapterId !== 'codex' &&
    adapterId !== 'qoder' &&
    adapterId !== 'claude'
  ) {
    return createUnsupportedQuotaSnapshot(
      adapterId,
      '该智能体暂未接入官方只读订阅额度查询。',
      fetchedAt,
    );
  }

  const support = getAdapterQuotaSupport(adapterId);

  if (adapterId === 'claude') {
    const ctx = createDiscoveryContext(options.contextOverrides);
    const acpCommand =
      options.commandOverride?.trim() || discoverAdapter(claudeAdapter, ctx).spec?.command;
    if (acpCommand) {
      const acpRes = await runClaudeAcpQuotaReadOnly(acpCommand, {
        cwd,
        timeoutMs,
        onDiagnostic: options.onDiagnostic,
      });
      const durationMs = Date.now() - startedAt;
      if (!acpRes.unsupportedQuota) {
        if (acpRes.error) {
          return {
            adapterId,
            support,
            status: 'error',
            ...(options.cachedPlan ? { plan: options.cachedPlan } : {}),
            source: 'claude-agent-acp quota/status',
            note: acpRes.error,
            groups: [],
            fetchedAt,
            durationMs,
          };
        }
        return parseClaudeAcpQuotaResult(acpRes.authResult, acpRes.quotaResult, {
          plan: options.cachedPlan,
          fetchedAt,
          durationMs,
        });
      }
    }

    // Fallback for older claude-agent-acp builds without `quota/status`: native `claude auth status --json`.
    const nativeClaude = discoverNativeClaudeCli(ctx);
    if (!nativeClaude) {
      return unavailableSnapshot(
        adapterId,
        support,
        '未在本机找到 claude-agent-acp 或 Claude Code CLI 可执行文件。',
        fetchedAt,
      );
    }
    const res = await runReadOnlyCli(
      {
        id: 'claude-quota',
        title: 'Claude Code (auth status)',
        tier: 'official-acp-adapter',
        command: nativeClaude,
        args: ['auth', 'status', '--json'],
      },
      { cwd, timeoutMs, onDiagnostic: options.onDiagnostic },
    );
    const durationMs = Date.now() - startedAt;
    if (res.timedOut || res.spawnError) {
      return {
        adapterId,
        support,
        status: 'error',
        source: 'claude auth status --json',
        note: res.timedOut ? 'claude auth status 查询超时。' : res.spawnError,
        groups: [],
        fetchedAt,
        durationMs,
      };
    }
    return parseClaudeAuthStatusJson(res.stdout, {
      fetchedAt,
      durationMs,
      stderr: res.stderr,
    });
  }

  const command = discoverQuotaCliCommand(adapterId, {
    commandOverride: options.commandOverride,
    contextOverrides: options.contextOverrides,
  });

  if (!command) {
    return unavailableSnapshot(
      adapterId,
      support,
      '未在本机找到对应的官方 CLI 可执行文件。',
      fetchedAt,
    );
  }

  if (adapterId === 'antigravity') {
    const res = await runReadOnlyCli(
      {
        id: 'antigravity-quota',
        title: 'Antigravity CLI (usage)',
        tier: 'native-acp',
        command,
        args: ['usage', '--json'],
        env: { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
      },
      { cwd, timeoutMs, onDiagnostic: options.onDiagnostic },
    );
    const durationMs = Date.now() - startedAt;
    if (res.timedOut || res.spawnError) {
      return {
        adapterId,
        support,
        status: 'error',
        ...(options.cachedPlan ? { plan: options.cachedPlan } : {}),
        source: 'agy usage --json',
        note: res.timedOut ? 'agy usage 查询超时。' : res.spawnError,
        groups: [],
        fetchedAt,
        durationMs,
      };
    }
    return parseAntigravityUsageJson(res.stdout, {
      plan: options.cachedPlan,
      fetchedAt,
      durationMs,
      stderr: res.stderr,
      exitCode: res.exitCode,
    });
  }

  if (adapterId === 'codex') {
    const res = await runCodexAppServerReadOnly(command, {
      cwd,
      timeoutMs,
      onDiagnostic: options.onDiagnostic,
    });
    const durationMs = Date.now() - startedAt;
    if (res.error) {
      return {
        adapterId,
        support,
        status: 'error',
        source: 'codex app-server',
        note: res.error,
        groups: [],
        fetchedAt,
        durationMs,
      };
    }
    return parseCodexRateLimitsResult(res.accountResult, res.rateLimitsResult, {
      fetchedAt,
      durationMs,
    });
  }

  const res = await runReadOnlyCli(
    {
      id: 'qoder-quota',
      title: 'Qoder CLI (status)',
      tier: 'native-acp',
      command,
      args: ['status', '-o', 'json'],
    },
    { cwd, timeoutMs, onDiagnostic: options.onDiagnostic },
  );
  const durationMs = Date.now() - startedAt;
  if (res.timedOut || res.spawnError) {
    return {
      adapterId,
      support,
      status: 'error',
      source: 'qoderclicn status -o json',
      note: res.timedOut ? 'qoderclicn status 查询超时。' : res.spawnError,
      groups: [],
      fetchedAt,
      durationMs,
    };
  }
  return parseQoderStatusJson(res.stdout, {
    fetchedAt,
    durationMs,
    stderr: res.stderr,
  });
}
