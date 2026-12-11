import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AcpPermissionPolicy } from '@agent-mesh/acp-core';

export interface AdapterOverrideConfig {
  enabled?: boolean;
  command?: string;
}

export interface AgentMeshSettings {
  defaultPermissionPolicy: AcpPermissionPolicy;
  defaultWorkspaceMode: 'worktree' | 'inherit';
  defaultCwd: string;
  defaultEnableCollabBoard: boolean;
  adapters: Record<string, AdapterOverrideConfig>;
}

export const DEFAULT_CONFIG_FILE = path.join(os.homedir(), '.dsh', 'agent-mesh', 'config.json');

export function createDefaultSettings(): AgentMeshSettings {
  return {
    defaultPermissionPolicy: 'ask_user',
    defaultWorkspaceMode: 'worktree',
    defaultCwd: '',
    defaultEnableCollabBoard: false,
    adapters: {},
  };
}

function isValidPolicy(value: unknown): value is AcpPermissionPolicy {
  return (
    value === 'auto_allow' ||
    value === 'read_only' ||
    value === 'deny_all' ||
    value === 'ask_user'
  );
}

export function normalizeSettings(
  raw: unknown,
  fallback: AgentMeshSettings = createDefaultSettings(),
): AgentMeshSettings {
  const base = createDefaultSettings();
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

  const adaptersRaw =
    obj.adapters && typeof obj.adapters === 'object' && !Array.isArray(obj.adapters)
      ? (obj.adapters as Record<string, unknown>)
      : fallback.adapters;

  const adapters: Record<string, AdapterOverrideConfig> = {};
  for (const [id, entry] of Object.entries(adaptersRaw ?? {})) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const normalized: AdapterOverrideConfig = {};
    if (typeof rec.enabled === 'boolean') normalized.enabled = rec.enabled;
    if (typeof rec.command === 'string') {
      const trimmed = rec.command.trim();
      if (trimmed) normalized.command = trimmed;
    }
    if (normalized.enabled !== undefined || normalized.command !== undefined) {
      adapters[id] = normalized;
    }
  }

  return {
    defaultPermissionPolicy: isValidPolicy(obj.defaultPermissionPolicy)
      ? obj.defaultPermissionPolicy
      : fallback.defaultPermissionPolicy ?? base.defaultPermissionPolicy,
    defaultWorkspaceMode:
      obj.defaultWorkspaceMode === 'inherit' || obj.defaultWorkspaceMode === 'worktree'
        ? obj.defaultWorkspaceMode
        : fallback.defaultWorkspaceMode ?? base.defaultWorkspaceMode,
    defaultCwd:
      typeof obj.defaultCwd === 'string'
        ? obj.defaultCwd.trim()
        : fallback.defaultCwd ?? base.defaultCwd,
    defaultEnableCollabBoard:
      typeof obj.defaultEnableCollabBoard === 'boolean'
        ? obj.defaultEnableCollabBoard
        : fallback.defaultEnableCollabBoard ?? base.defaultEnableCollabBoard,
    adapters,
  };
}

export function loadSettingsSync(configFile: string | null | undefined): AgentMeshSettings {
  const target = configFile === undefined ? DEFAULT_CONFIG_FILE : configFile;
  if (!target) {
    return createDefaultSettings();
  }
  try {
    const text = fsSync.readFileSync(target, 'utf8');
    return normalizeSettings(JSON.parse(text));
  } catch {
    return createDefaultSettings();
  }
}

export async function saveSettings(
  configFile: string | null | undefined,
  settings: AgentMeshSettings,
): Promise<void> {
  const target = configFile === undefined ? DEFAULT_CONFIG_FILE : configFile;
  if (!target) return;

  const dir = path.dirname(target);
  await fs.mkdir(dir, { recursive: true });
  const tmpFile = path.join(dir, `.config-${process.pid}-${Date.now()}.tmp`);
  await fs.writeFile(tmpFile, JSON.stringify(settings, null, 2) + '\n', 'utf8');
  await fs.rename(tmpFile, target);
}
