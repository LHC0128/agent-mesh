import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {
  buildWindowsBatchCommandLine,
  terminateProcessTree,
  withCommandDirOnPath,
} from '@agent-mesh/acp-core';
import { errorMessage } from '@agent-mesh/wire';
import { executableCandidates } from './bin-dirs.js';
import { createDiscoveryContext, firstExisting } from './helpers.js';
import { getAdapterDefinition } from './registry.js';
import type { AdapterDiscoveryContext } from './types.js';

/**
 * One-click install of an agent whose official route is a global npm package. Runs only on an
 * explicit user action, only `npm install --global` of the package names the adapter definition
 * declares (nothing from the request reaches the command line), and never starts the agent.
 */

/** Plain registry names only: no version ranges, tags, URLs, paths or flags can ride along. */
const NPM_PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const MAX_OUTPUT_CHARS = 16 * 1024;
/** Native agents download platform binaries in postinstall; slow mirrors need minutes. */
export const AGENT_INSTALL_TIMEOUT_MS = 10 * 60_000;

export type AgentInstallErrorCode = 'UNKNOWN_ADAPTER' | 'NO_ONE_CLICK_INSTALL' | 'NPM_NOT_FOUND';

export class AgentInstallError extends Error {
  constructor(
    readonly code: AgentInstallErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AgentInstallError';
  }
}

export interface AgentInstallPlan {
  adapterId: string;
  packages: string[];
  /** Absolute path of the npm executable that runs. */
  npm: string;
  args: string[];
  /** The command as a user would type it, for the confirmation dialog and the log. */
  display: string;
}

export interface AgentInstallResult {
  ok: boolean;
  exitCode: number | null;
  timedOut: boolean;
  /** Last 16 KiB of npm's combined stdout/stderr. */
  output: string;
  durationMs: number;
}

/** npm on PATH or in a global bin dir, else the copy shipped next to the Node runtime hosting us. */
export function findNpm(ctx: AdapterDiscoveryContext = createDiscoveryContext()): string | undefined {
  const nodeDir = ctx.hostExecPath ? path.dirname(ctx.hostExecPath) : undefined;
  const shipped = nodeDir ? [path.join(nodeDir, ctx.platform === 'win32' ? 'npm.cmd' : 'npm')] : [];
  return firstExisting([...executableCandidates(['npm'], ctx), ...shipped]);
}

export function planAgentInstall(
  adapterId: string,
  ctx: AdapterDiscoveryContext = createDiscoveryContext(),
): AgentInstallPlan {
  const definition = getAdapterDefinition(adapterId);
  if (!definition) {
    throw new AgentInstallError('UNKNOWN_ADAPTER', `Unknown adapter '${adapterId}'.`);
  }
  const packages = [...(definition.install?.npmPackages ?? [])];
  if (packages.length === 0) {
    throw new AgentInstallError(
      'NO_ONE_CLICK_INSTALL',
      `'${adapterId}' is not distributed as an npm package; run its official install command in a terminal.`,
    );
  }
  const invalid = packages.find((name) => !NPM_PACKAGE_NAME.test(name));
  if (invalid !== undefined) {
    throw new AgentInstallError('NO_ONE_CLICK_INSTALL', `Refusing to install '${invalid}': not a plain npm package name.`);
  }
  const npm = findNpm(ctx);
  if (!npm) {
    throw new AgentInstallError(
      'NPM_NOT_FOUND',
      'npm was not found on PATH or next to Node.js. Install Node.js (it ships npm), or run the install command in a terminal.',
    );
  }
  const args = npmGlobalInstallArgs(packages);
  return { adapterId, packages, npm, args, display: `npm ${args.join(' ')}` };
}

/** The one argv every one-click install uses; also what the confirmation shows. */
export function npmGlobalInstallArgs(packages: readonly string[]): string[] {
  return ['install', '--global', '--no-fund', '--no-audit', ...packages];
}

export function runAgentInstall(
  plan: AgentInstallPlan,
  options: { timeoutMs?: number; onOutput?: (text: string) => void } = {},
): Promise<AgentInstallResult> {
  const startedAt = Date.now();
  let output = '';
  const append = (text: string): void => {
    output = (output + text).slice(-MAX_OUTPUT_CHARS);
    options.onOutput?.(text);
  };
  // The home directory, not a project: a project .npmrc must not redirect a global install.
  const cwd = os.homedir();
  const env = withCommandDirOnPath({ ...process.env }, plan.npm);
  const finish = (exitCode: number | null, timedOut: boolean): AgentInstallResult => ({
    ok: exitCode === 0 && !timedOut,
    exitCode,
    timedOut,
    output,
    durationMs: Date.now() - startedAt,
  });

  let child;
  try {
    child =
      process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(plan.npm)
        ? spawn(
            process.env.ComSpec ?? 'cmd.exe',
            ['/d', '/s', '/c', buildWindowsBatchCommandLine(plan.npm, plan.args)],
            { cwd, env, shell: false, windowsVerbatimArguments: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
          )
        : spawn(plan.npm, plan.args, { cwd, env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    append(`Could not start npm: ${errorMessage(error)}\n`);
    return Promise.resolve(finish(null, false));
  }
  const started = child;
  started.stdout.on('data', (chunk: Buffer) => append(chunk.toString('utf8')));
  started.stderr.on('data', (chunk: Buffer) => append(chunk.toString('utf8')));

  return new Promise<AgentInstallResult>((resolve) => {
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      append(`\nTimed out after ${Math.round((options.timeoutMs ?? AGENT_INSTALL_TIMEOUT_MS) / 1000)}s; stopping npm.\n`);
      terminateProcessTree(started.pid).catch((error: unknown) => {
        append(`Could not stop npm: ${errorMessage(error)}\n`);
      });
    }, options.timeoutMs ?? AGENT_INSTALL_TIMEOUT_MS);
    started.once('error', (error) => {
      clearTimeout(timer);
      append(`npm failed to start: ${error.message}\n`);
      resolve(finish(null, timedOut));
    });
    started.once('close', (code) => {
      clearTimeout(timer);
      resolve(finish(code, timedOut));
    });
  });
}
