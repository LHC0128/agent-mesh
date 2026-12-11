import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  AcpModelState,
  AcpPermissionPolicy,
  SessionConfigOption,
  SessionModeState,
} from '@agent-mesh/acp-core';

export interface AdapterOverrideConfig {
  enabled?: boolean;
  command?: string;
  defaultModelId?: string;
  defaultReasoningEffort?: string;
  defaultModeId?: string;
  permissionPolicy?: AcpPermissionPolicy;
  workspaceMode?: 'worktree' | 'inherit';
}

export interface AgentMeshSettings {
  defaultPermissionPolicy: AcpPermissionPolicy;
  defaultWorkspaceMode: 'worktree' | 'inherit';
  defaultCwd: string;
  defaultEnableCollabBoard: boolean;
  adapters: Record<string, AdapterOverrideConfig>;
}

export interface SessionBindingMessage {
  id: string;
  role: 'user' | 'assistant' | 'thought' | 'tool' | 'error';
  text: string;
}

export interface SessionBindingRecord {
  dshSessionId: string;
  adapterId: string;
  acpSessionId?: string;
  title: string;
  cwd: string;
  workspaceMode: 'inherit' | 'worktree';
  modelId?: string;
  reasoningEffort?: string;
  modeId?: string;
  updatedAt: string;
  messages: SessionBindingMessage[];
}

export const DEFAULT_CONFIG_FILE = path.join(os.homedir(), '.dsh', 'agent-mesh', 'config.json');

export function createDefaultSettings(): AgentMeshSettings {
  return {
    defaultPermissionPolicy: 'ask_user',
    defaultWorkspaceMode: 'inherit',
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

function optTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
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
    const cmd = optTrimmedString(rec.command);
    if (cmd) normalized.command = cmd;
    const defaultModelId = optTrimmedString(rec.defaultModelId);
    if (defaultModelId) normalized.defaultModelId = defaultModelId;
    const defaultReasoningEffort = optTrimmedString(rec.defaultReasoningEffort);
    if (defaultReasoningEffort) normalized.defaultReasoningEffort = defaultReasoningEffort;
    const defaultModeId = optTrimmedString(rec.defaultModeId);
    if (defaultModeId) normalized.defaultModeId = defaultModeId;
    if (isValidPolicy(rec.permissionPolicy)) normalized.permissionPolicy = rec.permissionPolicy;
    if (rec.workspaceMode === 'worktree' || rec.workspaceMode === 'inherit') {
      normalized.workspaceMode = rec.workspaceMode;
    }

    if (
      normalized.enabled !== undefined ||
      normalized.command !== undefined ||
      normalized.defaultModelId !== undefined ||
      normalized.defaultReasoningEffort !== undefined ||
      normalized.defaultModeId !== undefined ||
      normalized.permissionPolicy !== undefined ||
      normalized.workspaceMode !== undefined
    ) {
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

function resolveBindingsFile(configFile: string | null | undefined): string | null {
  if (configFile === null) return null;
  const baseConfig = configFile === undefined ? DEFAULT_CONFIG_FILE : configFile;
  return path.join(path.dirname(baseConfig), 'bindings.json');
}

export function normalizeBindingRecord(
  dshSessionId: string,
  raw: unknown,
): SessionBindingRecord | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const adapterId = optTrimmedString(obj.adapterId);
  if (!adapterId) return undefined;

  const messagesRaw = Array.isArray(obj.messages) ? obj.messages : [];
  const messages: SessionBindingMessage[] = [];
  for (const item of messagesRaw) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    const role =
      m.role === 'user' ||
      m.role === 'assistant' ||
      m.role === 'thought' ||
      m.role === 'tool' ||
      m.role === 'error'
        ? m.role
        : undefined;
    if (!role || typeof m.text !== 'string') continue;
    messages.push({
      id: typeof m.id === 'string' && m.id ? m.id : `${messages.length}`,
      role,
      text: m.text,
    });
  }
  const trimmedMessages = messages.length > 150 ? messages.slice(-150) : messages;

  return {
    dshSessionId,
    adapterId,
    ...(optTrimmedString(obj.acpSessionId) ? { acpSessionId: optTrimmedString(obj.acpSessionId) } : {}),
    title: optTrimmedString(obj.title) ?? adapterId,
    cwd: typeof obj.cwd === 'string' ? obj.cwd.trim() : '',
    workspaceMode: obj.workspaceMode === 'worktree' ? 'worktree' : 'inherit',
    ...(optTrimmedString(obj.modelId) ? { modelId: optTrimmedString(obj.modelId) } : {}),
    ...(optTrimmedString(obj.reasoningEffort)
      ? { reasoningEffort: optTrimmedString(obj.reasoningEffort) }
      : {}),
    ...(optTrimmedString(obj.modeId) ? { modeId: optTrimmedString(obj.modeId) } : {}),
    updatedAt: optTrimmedString(obj.updatedAt) ?? new Date().toISOString(),
    messages: trimmedMessages,
  };
}

export function loadBindingsSync(
  configFile: string | null | undefined,
): Record<string, SessionBindingRecord> {
  const target = resolveBindingsFile(configFile);
  if (!target) return {};
  try {
    const raw = JSON.parse(fsSync.readFileSync(target, 'utf8')) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, SessionBindingRecord> = {};
    for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
      const normalized = normalizeBindingRecord(id, value);
      if (normalized) out[id] = normalized;
    }
    return out;
  } catch {
    return {};
  }
}

export async function saveBindings(
  configFile: string | null | undefined,
  bindings: Record<string, SessionBindingRecord>,
): Promise<void> {
  const target = resolveBindingsFile(configFile);
  if (!target) return;

  const dir = path.dirname(target);
  await fs.mkdir(dir, { recursive: true });
  const tmpFile = path.join(dir, `.bindings-${process.pid}-${Date.now()}.tmp`);
  await fs.writeFile(tmpFile, JSON.stringify(bindings, null, 2) + '\n', 'utf8');
  await fs.rename(tmpFile, target);
}

/** Cached probe result for one adapter. */
export interface AdapterCapabilitySnapshot {
  modes: SessionModeState | null;
  models: AcpModelState | null;
  configOptions: SessionConfigOption[] | null;
  updatedAt: string;
}

function resolveCapabilitiesFile(configFile: string | null | undefined): string | null {
  if (configFile === null) return null;
  const baseConfig = configFile === undefined ? DEFAULT_CONFIG_FILE : configFile;
  return path.join(path.dirname(baseConfig), 'capabilities.json');
}

function normalizeCapabilitySnapshot(raw: unknown): AdapterCapabilitySnapshot | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const modes =
    obj.modes && typeof obj.modes === 'object' && !Array.isArray(obj.modes)
      ? (obj.modes as SessionModeState)
      : null;
  const models =
    obj.models && typeof obj.models === 'object' && !Array.isArray(obj.models)
      ? (obj.models as AcpModelState)
      : null;
  const configOptions = Array.isArray(obj.configOptions)
    ? (obj.configOptions as SessionConfigOption[])
    : null;
  if (!modes && !models && !configOptions) return undefined;
  return {
    modes,
    models,
    configOptions,
    updatedAt: optTrimmedString(obj.updatedAt) ?? new Date().toISOString(),
  };
}

export function loadCapabilitiesSync(
  configFile: string | null | undefined,
): Record<string, AdapterCapabilitySnapshot> {
  const target = resolveCapabilitiesFile(configFile);
  if (!target) return {};
  try {
    const raw = JSON.parse(fsSync.readFileSync(target, 'utf8')) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, AdapterCapabilitySnapshot> = {};
    for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
      const normalized = normalizeCapabilitySnapshot(value);
      if (normalized) out[id] = normalized;
    }
    return out;
  } catch {
    return {};
  }
}

export async function saveCapabilities(
  configFile: string | null | undefined,
  capabilities: Record<string, AdapterCapabilitySnapshot>,
): Promise<void> {
  const target = resolveCapabilitiesFile(configFile);
  if (!target) return;

  const dir = path.dirname(target);
  await fs.mkdir(dir, { recursive: true });
  const tmpFile = path.join(dir, `.capabilities-${process.pid}-${Date.now()}.tmp`);
  await fs.writeFile(tmpFile, JSON.stringify(capabilities, null, 2) + '\n', 'utf8');
  await fs.rename(tmpFile, target);
}
