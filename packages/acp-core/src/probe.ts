import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AvailableCommand } from '@agentclientprotocol/sdk';
import { AcpConnection } from './client.js';
import { reportDiagnostic } from './diagnostics.js';
import type { AcpLaunchSpec, AcpProbeOptions, AcpProbeReport } from './types.js';

function normalizeError(err: unknown): { code?: number | string; message: string } {
  if (err && typeof err === 'object') {
    const obj = err as { code?: unknown; message?: unknown; data?: unknown };
    const code =
      typeof obj.code === 'number' || typeof obj.code === 'string' ? obj.code : undefined;
    const baseMsg = typeof obj.message === 'string' ? obj.message : String(err);
    const detail =
      obj.data && typeof obj.data === 'object' && 'details' in obj.data
        ? String((obj.data as { details?: unknown }).details ?? '')
        : '';
    const message = detail && !baseMsg.includes(detail) ? `${baseMsg}: ${detail}` : baseMsg;
    return { ...(code !== undefined ? { code } : {}), message };
  }
  return { message: String(err) };
}

/**
 * Strictly read-only ACP probe: initialize -> session/new -> brief async update window
 * -> session/close -> terminate. Never calls session/prompt or session/set_config_option.
 */
export async function probeAcpAgent(
  spec: AcpLaunchSpec,
  options: AcpProbeOptions = {},
): Promise<AcpProbeReport> {
  const startedAt = Date.now();
  let ownedTempCwd: string | undefined;
  const cwd =
    options.cwd ??
    (ownedTempCwd = await fs.mkdtemp(path.join(os.tmpdir(), `agent-mesh-probe-${spec.id}-`)));

  const commandWaitMs = options.commandWaitMs ?? 600;
  const timeoutMs = options.timeoutMs ?? 25_000;

  let conn: AcpConnection | undefined;
  let availableCommands: AvailableCommand[] | undefined;

  try {
    let resolveCommands: (() => void) | undefined;
    const commandsReceived = new Promise<void>((resolve) => {
      resolveCommands = resolve;
    });

    conn = AcpConnection.connect(spec, {
      cwd,
      permissionPolicy: 'deny_all',
      requestTimeoutMs: timeoutMs,
      onDiagnostic: options.onDiagnostic,
      onSessionUpdate(notification) {
        const update = notification.update;
        if (update.sessionUpdate === 'available_commands_update') {
          availableCommands = update.availableCommands;
          resolveCommands?.();
        }
      },
    });

    const init = await conn.initialize();
    const session = await conn.newSession(cwd, []);

    if (commandWaitMs > 0 && !availableCommands) {
      await Promise.race([
        commandsReceived,
        new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, commandWaitMs);
          timer.unref();
        }),
      ]);
    }

    await conn.closeSessionBestEffort(session.sessionId);
    const stderrTail = conn.stderrTail();
    await conn.close();
    conn = undefined;

    return {
      id: spec.id,
      title: spec.title,
      tier: spec.tier,
      command: spec.command,
      args: spec.args,
      cwd,
      ok: true,
      durationMs: Date.now() - startedAt,
      protocolVersion: init.protocolVersion,
      agentInfo: init.agentInfo ?? null,
      agentCapabilities: init.agentCapabilities,
      sessionId: session.sessionId,
      modes: session.modes ?? null,
      models: session.models ?? null,
      configOptions: session.configOptions ?? null,
      ...(availableCommands ? { availableCommands } : {}),
      initMeta: (init._meta as Record<string, unknown> | null | undefined) ?? null,
      sessionMeta: session._meta ?? null,
      ...(stderrTail ? { stderrTail } : {}),
    };
  } catch (error) {
    const stderrTail = conn?.stderrTail();
    if (conn) {
      await conn.close().catch((error) => {
        // The probe already has a verdict; the close failure must not replace it.
        reportDiagnostic(options.onDiagnostic, 'probe.connection-close', error);
      });
    }
    return {
      id: spec.id,
      title: spec.title,
      tier: spec.tier,
      command: spec.command,
      args: spec.args,
      cwd,
      ok: false,
      durationMs: Date.now() - startedAt,
      ...(stderrTail ? { stderrTail } : {}),
      error: normalizeError(error),
    };
  } finally {
    if (ownedTempCwd) {
      await fs.rm(ownedTempCwd, { recursive: true, force: true }).catch((error) => {
        // The probe has already reported; a leaked temp cwd must stay observable.
        reportDiagnostic(options.onDiagnostic, 'probe.temp-cwd-cleanup', error);
      });
    }
  }
}
