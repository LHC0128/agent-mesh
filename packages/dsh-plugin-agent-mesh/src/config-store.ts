import { randomUUID } from 'node:crypto';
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
import type {
  AdapterQuotaBucket,
  AdapterQuotaCredits,
  AdapterQuotaGroup,
  AdapterQuotaSnapshot,
  AdapterQuotaStatus,
  AdapterQuotaSupport,
} from '@agent-mesh/adapters';
import { SWARM_DEFAULT_MAX_ACTIVE_WORKERS } from '@agent-mesh/swarm';
import { isAcpPermissionPolicy } from './permissions.js';
import { parseContextLimit } from './context-limit.js';

export interface AdapterOverrideConfig {
  enabled?: boolean;
  title?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  defaultModelId?: string;
  defaultReasoningEffort?: string;
  defaultModeId?: string;
  permissionPolicy?: AcpPermissionPolicy;
  workspaceMode?: 'worktree' | 'inherit';
  /** Models the pickers offer; absent or empty = every model the agent reports. */
  visibleModelIds?: string[];
  /** Session config option id -> value set on new sessions (e.g. a context window). */
  defaultConfigOptions?: Record<string, string>;
  /** Unified "上下文上限" default for MiniMax, Qoder, Claude Code and Codex. */
  defaultContextLimit?: number;
}

export interface AgentMeshSettings {
  interactiveWarmMode: 'economy' | 'balanced' | 'responsive';
  defaultPermissionPolicy: AcpPermissionPolicy;
  defaultWorkspaceMode: 'worktree' | 'inherit';
  defaultCwd: string;
  /** Active-worker ceiling for newly started swarms; the coordinator allocates workers within it. */
  maxActiveWorkers: number;
  /**
   * External CLIs (Claude Code, Codex, Antigravity…) reaching Agent Mesh through the
   * `agent-mesh-mcp` stdio bridge: `off` publishes no entry; otherwise the highest worker
   * permission they may spawn. Conservative default: read-only workers.
   */
  externalCallerCeiling: ExternalCallerCeiling;
  adapters: Record<string, AdapterOverrideConfig>;
}

export type ExternalCallerCeiling = 'off' | 'read_only' | 'workspace_full';

export interface SessionBindingMessage {
  id: string;
  role: 'user' | 'assistant' | 'thought' | 'tool' | 'error';
  text: string;
  cursorId?: string;
  toolCallId?: string;
  status?: string;
  kind?: string;
  /** Agent that produced this row when a conversation changed Agent in place; absent = the binding's adapter. */
  adapterId?: string;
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
  permissionPolicy?: AcpPermissionPolicy;
  updatedAt: string;
  messages: SessionBindingMessage[];
}

/**
 * The same binding without its transcript: the shape every state snapshot and lifecycle event
 * carries. Keeping it a distinct type is what stops a stripped object from being cast back to
 * [SessionBindingRecord] and read for `messages` that the payload never contained.
 */
export type SessionBindingSummary = Omit<SessionBindingRecord, 'messages'> & {
  /** Let a fresh client reveal started chats before their transcripts are requested. */
  hasMessages: boolean;
};

export const DEFAULT_CONFIG_FILE = path.join(os.homedir(), '.dsh', 'agent-mesh', 'config.json');

export function createDefaultSettings(): AgentMeshSettings {
  return {
    interactiveWarmMode: 'balanced',
    defaultPermissionPolicy: 'ask_user',
    defaultWorkspaceMode: 'inherit',
    defaultCwd: '',
    maxActiveWorkers: SWARM_DEFAULT_MAX_ACTIVE_WORKERS,
    externalCallerCeiling: 'read_only',
    adapters: {},
  };
}

function isValidPolicy(value: unknown): value is AcpPermissionPolicy {
  return isAcpPermissionPolicy(value);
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
    const title = optTrimmedString(rec.title);
    if (title) normalized.title = title;
    const cmd = optTrimmedString(rec.command);
    if (cmd) normalized.command = cmd;
    if (Array.isArray(rec.args)) {
      const stringArgs = rec.args.filter((item): item is string => typeof item === 'string');
      if (stringArgs.length === rec.args.length) {
        normalized.args = stringArgs;
      }
    }
    if (rec.env && typeof rec.env === 'object' && !Array.isArray(rec.env)) {
      const envEntries: Record<string, string> = {};
      for (const [k, v] of Object.entries(rec.env as Record<string, unknown>)) {
        if (k.trim() && typeof v === 'string') {
          envEntries[k] = v;
        }
      }
      if (Object.keys(envEntries).length > 0) {
        normalized.env = envEntries;
      }
    }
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
    if (Array.isArray(rec.visibleModelIds)) {
      const ids = [...new Set(rec.visibleModelIds.map(optTrimmedString).filter((id): id is string => Boolean(id)))];
      if (ids.length > 0) normalized.visibleModelIds = ids.slice(0, 200);
    }
    if (rec.defaultConfigOptions && typeof rec.defaultConfigOptions === 'object' && !Array.isArray(rec.defaultConfigOptions)) {
      const entries = Object.entries(rec.defaultConfigOptions as Record<string, unknown>)
        .map(([k, v]) => [k.trim(), optTrimmedString(v)] as const)
        .filter((entry): entry is readonly [string, string] => Boolean(entry[0] && entry[1]))
        .slice(0, 32);
      if (entries.length > 0) normalized.defaultConfigOptions = Object.fromEntries(entries);
    }
    const defaultContextLimit = parseContextLimit(id, rec.defaultContextLimit);
    if (defaultContextLimit !== undefined) normalized.defaultContextLimit = defaultContextLimit;

    if (
      normalized.enabled !== undefined ||
      normalized.title !== undefined ||
      normalized.command !== undefined ||
      normalized.args !== undefined ||
      normalized.env !== undefined ||
      normalized.defaultModelId !== undefined ||
      normalized.defaultReasoningEffort !== undefined ||
      normalized.defaultModeId !== undefined ||
      normalized.permissionPolicy !== undefined ||
      normalized.workspaceMode !== undefined ||
      normalized.visibleModelIds !== undefined ||
      normalized.defaultConfigOptions !== undefined ||
      normalized.defaultContextLimit !== undefined
    ) {
      adapters[id] = normalized;
    }
  }

  return {
    interactiveWarmMode: obj.interactiveWarmMode === 'economy' || obj.interactiveWarmMode === 'responsive' ||
      obj.interactiveWarmMode === 'balanced' ? obj.interactiveWarmMode : fallback.interactiveWarmMode,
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
    maxActiveWorkers:
      typeof obj.maxActiveWorkers === 'number' &&
      Number.isSafeInteger(obj.maxActiveWorkers) &&
      obj.maxActiveWorkers >= 1
        ? obj.maxActiveWorkers
        : fallback.maxActiveWorkers ?? base.maxActiveWorkers,
    externalCallerCeiling:
      obj.externalCallerCeiling === 'off' ||
      obj.externalCallerCeiling === 'read_only' ||
      obj.externalCallerCeiling === 'workspace_full'
        ? obj.externalCallerCeiling
        : fallback.externalCallerCeiling ?? base.externalCallerCeiling,
    adapters,
  };
}

/**
 * Reads a JSON data file. A corrupt file is moved aside (never silently overwritten on the
 * next save) so the user can recover it; a missing file is simply a first run.
 */
function readJsonDataFileSync(target: string, label: string): unknown {
  let text: string;
  try {
    text = fsSync.readFileSync(target, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    quarantineCorruptFileSync(target, label, error);
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    quarantineCorruptFileSync(target, label, error);
    return undefined;
  }
}

function quarantineCorruptFileSync(target: string, label: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  const backup = `${target}.corrupt-${Date.now()}`;
  try {
    fsSync.renameSync(target, backup);
    console.warn(
      `[agent-mesh] ${label} at ${target} was unreadable (${message}); quarantined to ${backup} and fell back to defaults.`,
    );
  } catch (renameError) {
    const renameMessage = renameError instanceof Error ? renameError.message : String(renameError);
    console.warn(
      `[agent-mesh] ${label} at ${target} was unreadable (${message}); quarantine failed (${renameMessage}).`,
    );
  }
}

export function loadSettingsSync(configFile: string | null | undefined): AgentMeshSettings {
  const target = configFile === undefined ? DEFAULT_CONFIG_FILE : configFile;
  if (!target) {
    return createDefaultSettings();
  }
  return normalizeSettings(readJsonDataFileSync(target, 'agent-mesh config'));
}

const TRANSIENT_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_MAX_ATTEMPTS = 8;
const fileWriteQueues = new Map<string, Promise<void>>();
const ensuredDirs = new Set<string>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function enqueueFileWrite(target: string, op: () => Promise<void>): Promise<void> {
  const prev = fileWriteQueues.get(target) ?? Promise.resolve();
  const next = prev.then(op, op);
  const tail = next.then(
    () => undefined,
    () => undefined,
  );
  fileWriteQueues.set(target, tail);
  void tail.finally(() => {
    if (fileWriteQueues.get(target) === tail) {
      fileWriteQueues.delete(target);
    }
  });
  return next;
}

async function atomicWriteJson(target: string, prefix: string, payload: string): Promise<void> {
  await enqueueFileWrite(target, async () => {
    const dir = path.dirname(target);
    if (!ensuredDirs.has(dir)) {
      await fs.mkdir(dir, { recursive: true });
      ensuredDirs.add(dir);
    }
    const tmpFile = path.join(dir, `.${prefix}-${process.pid}-${randomUUID().slice(0, 8)}.tmp`);
    await fs.writeFile(tmpFile, payload, 'utf8');
    for (let attempt = 1; attempt <= RENAME_MAX_ATTEMPTS; attempt += 1) {
      try {
        await fs.rename(tmpFile, target);
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (!code || !TRANSIENT_FS_CODES.has(code) || attempt === RENAME_MAX_ATTEMPTS) {
          await fs.rm(tmpFile, { force: true }).catch((cleanupError) => {
            // The rename error below is the authoritative failure; the leaked temp file is
            // still worth surfacing on stderr.
            console.warn(
              `[agent-mesh] failed to remove temp file ${tmpFile} after a failed rename`,
              cleanupError,
            );
          });
          throw error;
        }
        await sleep(15 * attempt);
      }
    }
  });
}

export async function saveSettings(
  configFile: string | null | undefined,
  settings: AgentMeshSettings,
): Promise<void> {
  const target = configFile === undefined ? DEFAULT_CONFIG_FILE : configFile;
  if (!target) return;
  await atomicWriteJson(target, 'config', JSON.stringify(settings, null, 2) + '\n');
}

function resolveBindingsFile(configFile: string | null | undefined): string | null {
  if (configFile === null) return null;
  const baseConfig = configFile === undefined ? DEFAULT_CONFIG_FILE : configFile;
  return path.join(path.dirname(baseConfig), 'bindings.json');
}

/** Panel rows that mark where a conversation changed hands; they outlive low-level tool records. */
const DURABLE_TOOL_KINDS: ReadonlySet<string> = new Set(['swarm_receipt', 'agent_switch', 'handoff_receipt']);

function isEvictableLowLevelBindingMessage(row: SessionBindingMessage): boolean {
  if (row.role === 'thought') return true;
  if (row.role === 'tool') return Boolean(row.toolCallId) || !DURABLE_TOOL_KINDS.has(row.kind ?? '');
  return false;
}

/**
 * Caps persisted binding messages at `maxItems` by evicting the oldest low-level thought/tool
 * records before dropping `user`, `assistant`, or `error` turns.
 */
function trimBindingMessages(messages: SessionBindingMessage[], maxItems: number): SessionBindingMessage[] {
  if (messages.length <= maxItems) return messages;
  let excess = messages.length - maxItems;
  const kept: SessionBindingMessage[] = [];
  for (const item of messages) {
    if (excess > 0 && isEvictableLowLevelBindingMessage(item)) {
      excess -= 1;
      continue;
    }
    kept.push(item);
  }
  return kept.length > maxItems ? kept.slice(kept.length - maxItems) : kept;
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
    const cursorId = optTrimmedString(m.cursorId);
    const toolCallId = optTrimmedString(m.toolCallId);
    const status = optTrimmedString(m.status);
    const kind = optTrimmedString(m.kind);
    const speaker = optTrimmedString(m.adapterId);
    messages.push({
      id: typeof m.id === 'string' && m.id ? m.id : `${messages.length}`,
      role,
      text: m.text,
      ...(cursorId ? { cursorId } : {}),
      ...(toolCallId ? { toolCallId } : {}),
      ...(status ? { status } : {}),
      ...(kind ? { kind } : {}),
      ...(speaker ? { adapterId: speaker } : {}),
    });
  }
  const trimmedMessages = trimBindingMessages(messages, 150);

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
    ...(isValidPolicy(obj.permissionPolicy) ? { permissionPolicy: obj.permissionPolicy } : {}),
    updatedAt: optTrimmedString(obj.updatedAt) ?? new Date().toISOString(),
    messages: trimmedMessages,
  };
}

export function loadBindingsSync(
  configFile: string | null | undefined,
): Record<string, SessionBindingRecord> {
  const target = resolveBindingsFile(configFile);
  if (!target) return {};
  const raw = readJsonDataFileSync(target, 'agent-mesh bindings');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, SessionBindingRecord> = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const normalized = normalizeBindingRecord(id, value);
    if (normalized) out[id] = normalized;
  }
  return out;
}

export async function saveBindings(
  configFile: string | null | undefined,
  bindings: Record<string, SessionBindingRecord>,
): Promise<void> {
  const target = resolveBindingsFile(configFile);
  if (!target) return;
  await atomicWriteJson(target, 'bindings', JSON.stringify(bindings) + '\n');
}

export interface AdapterFeatureFlags {
  steering?: boolean;
  fork?: boolean;
  promptQueueing?: boolean;
}

/** Cached probe result for one adapter. */
export interface AdapterCapabilitySnapshot {
  modes: SessionModeState | null;
  models: AcpModelState | null;
  configOptions: SessionConfigOption[] | null;
  features?: AdapterFeatureFlags;
  accountTier?: string;
  updatedAt: string;
  /** Optional stamp of external overlay inputs (e.g. DSH desktop cordis.patch.yml mtime) used to invalidate stale caches. */
  sourceStamp?: string;
}

function resolveCapabilitiesFile(configFile: string | null | undefined): string | null {
  if (configFile === null) return null;
  const baseConfig = configFile === undefined ? DEFAULT_CONFIG_FILE : configFile;
  return path.join(path.dirname(baseConfig), 'capabilities.json');
}

function normalizeFeatureFlags(raw: unknown): AdapterFeatureFlags | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const out: AdapterFeatureFlags = {};
  if (typeof obj.steering === 'boolean') out.steering = obj.steering;
  if (typeof obj.fork === 'boolean') out.fork = obj.fork;
  if (typeof obj.promptQueueing === 'boolean') out.promptQueueing = obj.promptQueueing;
  return Object.keys(out).length > 0 ? out : undefined;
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
  const features = normalizeFeatureFlags(obj.features);
  const accountTier = optTrimmedString(obj.accountTier);
  if (!modes && !models && !configOptions && !features && !accountTier) return undefined;
  const sourceStamp = optTrimmedString(obj.sourceStamp);
  return {
    modes,
    models,
    configOptions,
    ...(features ? { features } : {}),
    ...(accountTier ? { accountTier } : {}),
    updatedAt: optTrimmedString(obj.updatedAt) ?? new Date().toISOString(),
    ...(sourceStamp ? { sourceStamp } : {}),
  };
}

export function loadCapabilitiesSync(
  configFile: string | null | undefined,
): Record<string, AdapterCapabilitySnapshot> {
  const target = resolveCapabilitiesFile(configFile);
  if (!target) return {};
  const raw = readJsonDataFileSync(target, 'agent-mesh capabilities');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, AdapterCapabilitySnapshot> = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const normalized = normalizeCapabilitySnapshot(value);
    if (normalized) out[id] = normalized;
  }
  return out;
}

export async function saveCapabilities(
  configFile: string | null | undefined,
  capabilities: Record<string, AdapterCapabilitySnapshot>,
): Promise<void> {
  const target = resolveCapabilitiesFile(configFile);
  if (!target) return;
  await atomicWriteJson(target, 'capabilities', JSON.stringify(capabilities) + '\n');
}

const VALID_QUOTA_SUPPORTS = new Set<AdapterQuotaSupport>(['full', 'account-only', 'unsupported']);
const VALID_QUOTA_STATUSES = new Set<AdapterQuotaStatus>([
  'ok',
  'limited',
  'account_only',
  'unauthenticated',
  'unsupported',
  'unavailable',
  'error',
]);

function resolveQuotasFile(configFile: string | null | undefined): string | null {
  if (configFile === null) return null;
  const baseConfig = configFile === undefined ? DEFAULT_CONFIG_FILE : configFile;
  return path.join(path.dirname(baseConfig), 'quotas.json');
}

function clampQuotaPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 100) return 100;
  return Math.round(value);
}

function normalizeIsoDateString(value: unknown): string | undefined {
  const text = optTrimmedString(value);
  if (!text) return undefined;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

function normalizeQuotaBucket(raw: unknown): AdapterQuotaBucket | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const id = optTrimmedString(obj.id);
  const label = optTrimmedString(obj.label);
  if (!id || !label) return undefined;
  if (typeof obj.remainingPercent !== 'number' || !Number.isFinite(obj.remainingPercent)) {
    return undefined;
  }
  const remainingPercent = clampQuotaPercent(obj.remainingPercent);
  const usedPercent =
    typeof obj.usedPercent === 'number' && Number.isFinite(obj.usedPercent)
      ? clampQuotaPercent(obj.usedPercent)
      : 100 - remainingPercent;
  const window = optTrimmedString(obj.window);
  const resetAt = normalizeIsoDateString(obj.resetAt);
  const description = optTrimmedString(obj.description);
  return {
    id,
    label,
    ...(window ? { window } : {}),
    remainingPercent,
    usedPercent,
    ...(resetAt ? { resetAt } : {}),
    ...(description ? { description } : {}),
  };
}

function normalizeQuotaGroup(raw: unknown): AdapterQuotaGroup | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const id = optTrimmedString(obj.id);
  const name = optTrimmedString(obj.name);
  if (!id || !name || !Array.isArray(obj.buckets)) return undefined;
  const buckets: AdapterQuotaBucket[] = [];
  for (const item of obj.buckets) {
    const normalized = normalizeQuotaBucket(item);
    if (normalized) buckets.push(normalized);
  }
  if (buckets.length === 0) return undefined;
  const description = optTrimmedString(obj.description);
  return {
    id,
    name,
    ...(description ? { description } : {}),
    buckets,
  };
}

function normalizeQuotaCredits(raw: unknown): AdapterQuotaCredits | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.hasCredits !== 'boolean' || typeof obj.unlimited !== 'boolean') {
    return undefined;
  }
  const balance = optTrimmedString(obj.balance);
  return {
    hasCredits: obj.hasCredits,
    unlimited: obj.unlimited,
    ...(balance !== undefined ? { balance } : {}),
  };
}

/** Validates and strips a persisted quota snapshot, dropping unknown or PII fields. */
export function normalizeQuotaSnapshot(
  adapterId: string,
  raw: unknown,
): AdapterQuotaSnapshot | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const support =
    typeof obj.support === 'string' && VALID_QUOTA_SUPPORTS.has(obj.support as AdapterQuotaSupport)
      ? (obj.support as AdapterQuotaSupport)
      : undefined;
  const status =
    typeof obj.status === 'string' && VALID_QUOTA_STATUSES.has(obj.status as AdapterQuotaStatus)
      ? (obj.status as AdapterQuotaStatus)
      : undefined;
  const fetchedAt = normalizeIsoDateString(obj.fetchedAt);
  if (!support || !status || !fetchedAt) return undefined;

  const groups: AdapterQuotaGroup[] = [];
  if (Array.isArray(obj.groups)) {
    for (const item of obj.groups) {
      const normalized = normalizeQuotaGroup(item);
      if (normalized) groups.push(normalized);
    }
  }
  const plan = optTrimmedString(obj.plan);
  const source = optTrimmedString(obj.source);
  const note = optTrimmedString(obj.note);
  const credits = normalizeQuotaCredits(obj.credits);
  const durationMs =
    typeof obj.durationMs === 'number' && Number.isFinite(obj.durationMs) && obj.durationMs >= 0
      ? obj.durationMs
      : undefined;

  return {
    adapterId: optTrimmedString(obj.adapterId) ?? adapterId,
    support,
    status,
    ...(plan ? { plan } : {}),
    ...(source ? { source } : {}),
    ...(note ? { note } : {}),
    groups,
    ...(credits ? { credits } : {}),
    fetchedAt,
    ...(durationMs !== undefined ? { durationMs } : {}),
  };
}

export function loadQuotasSync(
  configFile: string | null | undefined,
): Record<string, AdapterQuotaSnapshot> {
  const target = resolveQuotasFile(configFile);
  if (!target) return {};
  const raw = readJsonDataFileSync(target, 'agent-mesh quotas');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, AdapterQuotaSnapshot> = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const normalized = normalizeQuotaSnapshot(id, value);
    if (normalized) out[id] = normalized;
  }
  return out;
}

export async function saveQuotas(
  configFile: string | null | undefined,
  quotas: Record<string, AdapterQuotaSnapshot>,
): Promise<void> {
  const target = resolveQuotasFile(configFile);
  if (!target) return;
  await atomicWriteJson(target, 'quotas', JSON.stringify(quotas, null, 2) + '\n');
}
