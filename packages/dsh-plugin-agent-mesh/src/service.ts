import { randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  AcpSessionManager,
  AcpWarmPool,
  mcpServersSignature,
  probeAcpAgent,
  type AcpLaunchSpec,
  type AcpModelState,
  type AcpPermissionDecisionHandler,
  type AcpPermissionPolicy,
  type AcpPrewarmedSession,
  type AcpProbeReport,
  type AcpPromptContent,
  type AcpPromptTurnOptions,
  type AcpPromptTurnResult,
  type AcpSetConfigOptionResult,
  type AcpSetModeResult,
  type AcpSetModelOptions,
  type AcpWarmPoolStats,
  type ManagedAcpSession,
  type ManagedSessionEvent,
  type McpServer,
  type PermissionOption,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionConfigOption,
  type SessionModeState,
} from '@agent-mesh/acp-core';
import {
  discoverAllAdapters,
  findAdapter,
  invalidateAdapterCache,
  type DiscoveredAcpAdapter,
} from '@agent-mesh/adapters';
import {
  CollabBoardStore,
  createCollabMcpServerEntry,
  type CollabBoardData,
} from '@agent-mesh/collab-mcp';
import {
  createWorktree,
  diffWorktree,
  mergeWorktree,
  removeWorktree,
  type DiffWorktreeOptions,
  type ManagedWorktree,
  type MergeWorktreeOptions,
  type MergeWorktreeResult,
  type RemoveWorktreeOptions,
  type WorktreeDiff,
} from '@agent-mesh/worktree-manager';

import {
  loadBindingsSync,
  loadCapabilitiesSync,
  loadSettingsSync,
  normalizeBindingRecord,
  normalizeSettings,
  saveBindings,
  saveCapabilities,
  saveSettings,
  type AdapterCapabilitySnapshot,
  type AgentMeshSettings,
  type SessionBindingRecord,
} from './config-store.js';

export type { AdapterCapabilitySnapshot };

export interface AgentMeshPluginConfig {
  defaultPermissionPolicy?: AcpPermissionPolicy;
  customSpecs?: Record<string, AcpLaunchSpec>;
  trustedHosts?: string[];
  /** Override config file path (pass null to keep settings in-memory only). */
  configFile?: string | null;
  /** Override the directory that holds swarm state files (defaults to `<config dir>/swarms`). */
  swarmDir?: string;
}

/**
 * MCP entries a provider wants to attach to one `session/new` call.
 * ACP has no "add MCP server to an existing session", so entries must be known
 * before the session is created; `bind` receives the managed session id afterwards.
 */
export interface SessionMcpAttachment {
  entries: McpServer[];
  bind(sessionId: string): void;
  discard(): void;
}

export interface SessionMcpProvider {
  createAttachment(context: {
    adapterId: string;
    cwd: string;
    /** MCP entries the caller already requested for this session. */
    existing: McpServer[];
  }): Promise<SessionMcpAttachment | null> | SessionMcpAttachment | null;
  onSessionClosed?(sessionId: string): void;
}

export interface AdapterDetailView {
  id: string;
  title: string;
  tier: DiscoveredAcpAdapter['tier'];
  protocol: string;
  primary: boolean;
  found: boolean;
  enabled: boolean;
  command: string;
  args: string[];
  overriddenCommand?: string;
  defaultModelId?: string;
  defaultReasoningEffort?: string;
  defaultModeId?: string;
  permissionPolicy?: AcpPermissionPolicy;
  workspaceMode?: 'worktree' | 'inherit';
  capabilities?: AdapterCapabilitySnapshot;
  notes?: string;
}

export interface QuickAskOptions {
  adapterId: string;
  prompt: string;
  content?: AcpPromptContent[];
  cwd?: string;
  sessionId?: string;
  workspaceMode?: 'inherit' | 'worktree';
  permissionPolicy?: AcpPermissionPolicy;
  modeId?: string;
  modelId?: string;
  reasoningEffort?: string;
  reuseSession?: boolean;
  signal?: AbortSignal;
}

export interface QuickAskResult {
  sessionId: string;
  adapterId: string;
  reused: boolean;
  cwd: string;
  workspaceMode: 'inherit' | 'worktree';
  turn: AcpPromptTurnResult;
}

export interface MeshSpawnOptions {
  adapterId: string;
  cwd: string;
  workspaceMode?: 'inherit' | 'worktree';
  label?: string;
  baseRef?: string;
  worktreeBaseDir?: string;
  permissionPolicy?: AcpPermissionPolicy;
  onPermissionRequest?: AcpPermissionDecisionHandler;
  enableCollabBoard?: boolean;
  boardFile?: string;
  agentName?: string;
  mcpServers?: McpServer[];
  resumeSessionId?: string;
  modeId?: string;
  modelId?: string;
  reasoningEffort?: string;
  metadata?: Record<string, unknown>;
  /**
   * Apply adapter-level default mode/model/effort after the session exists (default true).
   * Pass false when the caller applies and records those changes itself.
   */
  applySessionPreferences?: boolean;
  /**
   * A warm pool entry taken from `acquireWarmSession`. The session adopts its process and
   * first ACP session instead of cold-starting; `mcpServers` must be the exact list the
   * entry was warmed with.
   */
  prewarmed?: AcpPrewarmedSession;
  /** An already-created worktree to adopt. Only valid together with `prewarmed` and `workspaceMode: 'worktree'`. */
  worktree?: ManagedWorktree;
}

export interface MeshWarmRequest {
  adapterId: string;
  /** Real project or worktree root the warm process must run in. */
  cwd: string;
  mcpServers?: McpServer[];
}

export interface MeshSessionView {
  session: ManagedAcpSession;
  workspaceMode: 'inherit' | 'worktree';
  worktree?: ManagedWorktree;
  boardFile?: string;
}

export interface PendingPermissionView {
  id: string;
  sessionId: string;
  adapterId: string;
  title: string;
  kind?: string;
  toolCall: RequestPermissionRequest['toolCall'];
  options: PermissionOption[];
  createdAt: string;
}

export type PermissionResolution =
  | { outcome: 'selected'; optionId: string }
  | { outcome: 'cancelled' };

export type MeshEvent =
  | ManagedSessionEvent
  | { type: 'approval_requested'; approval: PendingPermissionView; timestamp: string }
  | {
      type: 'approval_resolved';
      approvalId: string;
      sessionId: string;
      resolution: PermissionResolution;
      timestamp: string;
    }
  | {
      type: 'session_merged';
      sessionId: string;
      result: MergeWorktreeResult;
      timestamp: string;
    }
  | {
      type: 'config_updated';
      settings: AgentMeshSettings;
      timestamp: string;
    }
  | {
      type: 'bindings_updated';
      bindings: Record<string, SessionBindingRecord>;
      timestamp: string;
    };

export interface MeshCloseOptions extends RemoveWorktreeOptions {
  removeWorktree?: boolean;
}

const IGNORED_PROJECT_DIRS = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  'target',
  '.venv',
  'venv',
  '__pycache__',
  '.cache',
  '.turbo',
  'coverage',
]);

const MAX_FILE_SCAN = 20_000;
const MAX_FILE_DEPTH = 8;

export interface ProjectFileEntry {
  /** Path relative to the searched root, always with forward slashes. */
  path: string;
  name: string;
}

/** Lists project files under `cwd` for `@` mentions; never follows symlinks or leaves the root. */
export async function listProjectFiles(options: {
  cwd: string;
  query?: string;
  limit?: number;
}): Promise<{ files: ProjectFileEntry[]; truncated: boolean }> {
  const root = path.resolve(options.cwd);
  const stat = await fs.stat(root);
  if (!stat.isDirectory()) {
    throw new Error(`Not a directory: ${root}`);
  }

  const limit = Math.min(200, Math.max(1, Math.floor(options.limit ?? 50)));
  const query = (options.query ?? '').trim().toLowerCase();
  const files: ProjectFileEntry[] = [];
  let scanned = 0;
  let truncated = false;

  const walk = async (dir: string, rel: string, depth: number): Promise<void> => {
    if (truncated || depth > MAX_FILE_DEPTH) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (truncated) return;
      if (entry.isDirectory()) {
        if (IGNORED_PROJECT_DIRS.has(entry.name)) continue;
        await walk(path.join(dir, entry.name), rel ? `${rel}/${entry.name}` : entry.name, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      scanned += 1;
      if (scanned > MAX_FILE_SCAN) {
        truncated = true;
        return;
      }
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (query && !relPath.toLowerCase().includes(query)) continue;
      files.push({ path: relPath, name: entry.name });
      if (files.length >= limit) {
        truncated = true;
        return;
      }
    }
  };

  await walk(root, '', 0);
  files.sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path));
  return { files, truncated };
}

const MAX_CONTENT_BLOCKS = 12;
const MAX_TEXT_CHARS = 200_000;
const MAX_BASE64_CHARS = 12 * 1024 * 1024;
const IMAGE_MIME = /^image\/(png|jpe?g|gif|webp|bmp)$/i;

/** Validates prompt content blocks before they reach `session/prompt`. */
export function normalizePromptContent(raw: unknown): AcpPromptContent[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error("Field 'content' must be an array.");
  if (raw.length > MAX_CONTENT_BLOCKS) {
    throw new Error(`Field 'content' accepts at most ${MAX_CONTENT_BLOCKS} blocks.`);
  }

  const out: AcpPromptContent[] = [];
  for (const [index, item] of raw.entries()) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`content[${index}] must be an object.`);
    }
    const block = item as Record<string, unknown>;
    const label = `content[${index}]`;

    if (block.type === 'text') {
      if (typeof block.text !== 'string' || block.text.length > MAX_TEXT_CHARS) {
        throw new Error(`${label}.text must be a string of at most ${MAX_TEXT_CHARS} characters.`);
      }
      out.push({ type: 'text', text: block.text });
      continue;
    }

    if (block.type === 'image') {
      if (typeof block.data !== 'string' || !block.data) {
        throw new Error(`${label}.data must be a non-empty base64 string.`);
      }
      if (block.data.length > MAX_BASE64_CHARS) {
        throw new Error(`${label}.data exceeds the attachment size limit.`);
      }
      if (typeof block.mimeType !== 'string' || !IMAGE_MIME.test(block.mimeType)) {
        throw new Error(`${label}.mimeType must be a supported image type.`);
      }
      out.push({
        type: 'image',
        data: block.data,
        mimeType: block.mimeType,
        ...(typeof block.uri === 'string' && block.uri ? { uri: block.uri } : {}),
      });
      continue;
    }

    if (block.type === 'resource_link') {
      if (typeof block.uri !== 'string' || !block.uri.trim() || block.uri.length > 4096) {
        throw new Error(`${label}.uri must be a non-empty string.`);
      }
      if (typeof block.name !== 'string' || !block.name.trim() || block.name.length > 512) {
        throw new Error(`${label}.name must be a non-empty string.`);
      }
      out.push({
        type: 'resource_link',
        uri: block.uri.trim(),
        name: block.name.trim(),
        ...(typeof block.mimeType === 'string' && block.mimeType
          ? { mimeType: block.mimeType }
          : {}),
        ...(typeof block.size === 'number' && Number.isFinite(block.size)
          ? { size: block.size }
          : {}),
      });
      continue;
    }

    if (block.type === 'resource') {
      const resource = block.resource;
      if (!resource || typeof resource !== 'object' || Array.isArray(resource)) {
        throw new Error(`${label}.resource must be an object.`);
      }
      const rec = resource as Record<string, unknown>;
      if (typeof rec.uri !== 'string' || !rec.uri.trim()) {
        throw new Error(`${label}.resource.uri must be a non-empty string.`);
      }
      const text = typeof rec.text === 'string' ? rec.text : undefined;
      const blob = typeof rec.blob === 'string' ? rec.blob : undefined;
      if (text === undefined && blob === undefined) {
        throw new Error(`${label}.resource needs either 'text' or 'blob'.`);
      }
      if (text !== undefined && text.length > MAX_TEXT_CHARS) {
        throw new Error(`${label}.resource.text exceeds the size limit.`);
      }
      if (blob !== undefined && blob.length > MAX_BASE64_CHARS) {
        throw new Error(`${label}.resource.blob exceeds the attachment size limit.`);
      }
      out.push({
        type: 'resource',
        resource: {
          uri: rec.uri.trim(),
          ...(typeof rec.mimeType === 'string' && rec.mimeType ? { mimeType: rec.mimeType } : {}),
          ...(text !== undefined ? { text } : {}),
          ...(blob !== undefined ? { blob } : {}),
        },
      });
      continue;
    }

    throw new Error(`${label}.type '${String(block.type)}' is not supported.`);
  }

  return out;
}

export class AgentMeshService {
  private readonly sessionManager = new AcpSessionManager();
  private readonly warmPool = new AcpWarmPool();
  private readonly customSpecs = new Map<string, AcpLaunchSpec>();
  private readonly sessionMcpProviders = new Set<SessionMcpProvider>();
  private readonly meshMeta = new Map<
    string,
    { workspaceMode: 'inherit' | 'worktree'; worktree?: ManagedWorktree; boardFile?: string }
  >();
  private readonly meshListeners = new Set<(event: MeshEvent) => void>();
  private readonly pendingApprovals = new Map<
    string,
    { view: PendingPermissionView; resolve: (response: RequestPermissionResponse) => void }
  >();
  private readonly capabilityCache: Map<string, AdapterCapabilitySnapshot>;
  private readonly unsubManager: () => void;
  private settings: AgentMeshSettings;
  private bindings: Record<string, SessionBindingRecord>;
  private disposed = false;

  constructor(readonly config: AgentMeshPluginConfig = {}) {
    this.settings = loadSettingsSync(config.configFile);
    this.bindings = loadBindingsSync(config.configFile);
    this.capabilityCache = new Map(Object.entries(loadCapabilitiesSync(config.configFile)));
    if (config.defaultPermissionPolicy) {
      this.settings = {
        ...this.settings,
        defaultPermissionPolicy: config.defaultPermissionPolicy,
      };
    }
    if (config.customSpecs) {
      for (const [id, spec] of Object.entries(config.customSpecs)) {
        this.customSpecs.set(id, spec);
      }
    }
    this.unsubManager = this.sessionManager.onEvent((event) => {
      this.emitEvent(event);
    });
  }

  listBindings(): Record<string, SessionBindingRecord> {
    return structuredClone(this.bindings);
  }

  getBinding(dshSessionId: string): SessionBindingRecord | undefined {
    const rec = this.bindings[dshSessionId];
    return rec ? structuredClone(rec) : undefined;
  }

  async upsertBinding(
    dshSessionId: string,
    input: Partial<SessionBindingRecord> & { adapterId: string },
  ): Promise<SessionBindingRecord> {
    this.assertNotDisposed();
    const existing = this.bindings[dshSessionId];
    const merged = normalizeBindingRecord(dshSessionId, {
      ...existing,
      ...input,
      dshSessionId,
      updatedAt: new Date().toISOString(),
    });
    if (!merged) {
      throw new Error(`Invalid session binding payload for '${dshSessionId}'.`);
    }
    this.bindings = {
      ...this.bindings,
      [dshSessionId]: merged,
    };
    await saveBindings(this.config.configFile, this.bindings);
    this.emitEvent({
      type: 'bindings_updated',
      bindings: this.listBindings(),
      timestamp: merged.updatedAt,
    });
    return structuredClone(merged);
  }

  async deleteBinding(dshSessionId: string): Promise<boolean> {
    this.assertNotDisposed();
    if (!this.bindings[dshSessionId]) return false;
    const next = { ...this.bindings };
    delete next[dshSessionId];
    this.bindings = next;
    await saveBindings(this.config.configFile, this.bindings);
    this.emitEvent({
      type: 'bindings_updated',
      bindings: this.listBindings(),
      timestamp: new Date().toISOString(),
    });
    return true;
  }

  getSettings(): AgentMeshSettings {
    return structuredClone(this.settings);
  }

  async updateSettings(patch: Partial<AgentMeshSettings>): Promise<AgentMeshSettings> {
    this.assertNotDisposed();
    const merged: AgentMeshSettings = normalizeSettings(
      {
        ...this.settings,
        ...patch,
        adapters: patch.adapters !== undefined ? patch.adapters : this.settings.adapters,
      },
      this.settings,
    );
    await saveSettings(this.config.configFile, merged);
    this.settings = merged;
    if (patch.adapters !== undefined) {
      // Enabling, disabling or re-pointing an adapter changes what discovery must find.
      invalidateAdapterCache();
    }
    this.emitEvent({
      type: 'config_updated',
      settings: structuredClone(merged),
      timestamp: new Date().toISOString(),
    });
    return this.getSettings();
  }

  private emitEvent(event: MeshEvent): void {
    for (const listener of this.meshListeners) {
      try {
        listener(event);
      } catch {
        // Observer errors must not break mesh orchestration.
      }
    }
  }

  subscribe(listener: (event: MeshEvent) => void): () => void {
    this.meshListeners.add(listener);
    return () => {
      this.meshListeners.delete(listener);
    };
  }

  listPendingApprovals(): PendingPermissionView[] {
    return Array.from(this.pendingApprovals.values(), (entry) => ({
      ...entry.view,
      options: [...entry.view.options],
    }));
  }

  resolveApproval(approvalId: string, resolution: PermissionResolution): boolean {
    const pending = this.pendingApprovals.get(approvalId);
    if (!pending) return false;
    this.pendingApprovals.delete(approvalId);
    const response: RequestPermissionResponse =
      resolution.outcome === 'selected'
        ? { outcome: { outcome: 'selected', optionId: resolution.optionId } }
        : { outcome: { outcome: 'cancelled' } };
    pending.resolve(response);
    this.emitEvent({
      type: 'approval_resolved',
      approvalId,
      sessionId: pending.view.sessionId,
      resolution,
      timestamp: new Date().toISOString(),
    });
    return true;
  }

  private cancelApprovalsForSession(sessionId: string): void {
    for (const [approvalId, pending] of this.pendingApprovals.entries()) {
      if (pending.view.sessionId === sessionId) {
        this.resolveApproval(approvalId, { outcome: 'cancelled' });
      }
    }
  }

  private assertNotDisposed(): void {
    if (this.disposed) {
      throw new Error('AgentMeshService has been disposed.');
    }
  }

  registerCustomAdapter(spec: AcpLaunchSpec): void {
    this.assertNotDisposed();
    this.customSpecs.set(spec.id, spec);
    invalidateAdapterCache();
  }

  /**
   * Warms one agent process (`spawn` → `initialize` → `session/new`) so a later session can
   * adopt it. Never sends a prompt and never touches model / config options.
   */
  async prewarmSession(request: MeshWarmRequest): Promise<AcpPrewarmedSession> {
    this.assertNotDisposed();
    const spec = this.resolveLaunchSpec(request.adapterId);
    if (!spec) {
      throw new Error(`Adapter '${request.adapterId}' is not available on this machine.`);
    }
    return this.warmPool.warm({
      spec,
      cwd: request.cwd,
      mcpServers: request.mcpServers ?? [],
    });
  }

  /**
   * Takes a warm entry that matches adapter, cwd and MCP servers. `undefined` means a miss,
   * and the caller must cold-start explicitly.
   */
  acquireWarmSession(request: MeshWarmRequest): AcpPrewarmedSession | undefined {
    this.assertNotDisposed();
    const spec = this.resolveLaunchSpec(request.adapterId);
    if (!spec) return undefined;
    return this.warmPool.acquire({
      spec,
      cwd: request.cwd,
      mcpServers: request.mcpServers ?? [],
    });
  }

  /** Destroys a warm entry this service still owns (never one already handed to a session). */
  async destroyWarmSession(entry: AcpPrewarmedSession): Promise<void> {
    if (entry.state === 'handed_off') return;
    await this.warmPool.destroy(entry, 'manual').catch(() => {});
  }

  warmPoolStats(): AcpWarmPoolStats {
    return this.warmPool.stats();
  }

  /**
   * Registers a provider that attaches extra MCP servers to every external session
   * this plugin creates. Returns a disposer.
   */
  addSessionMcpProvider(provider: SessionMcpProvider): () => void {
    this.sessionMcpProviders.add(provider);
    return () => {
      this.sessionMcpProviders.delete(provider);
    };
  }

  resolveLaunchSpec(id: string): AcpLaunchSpec | undefined {
    const override = this.settings.adapters[id];
    if (override?.enabled === false) {
      return undefined;
    }
    const custom = this.customSpecs.get(id);
    if (custom) {
      return override?.command ? { ...custom, command: override.command } : custom;
    }
    const found = findAdapter(id);
    if (found?.found && found.spec) {
      return override?.command ? { ...found.spec, command: override.command } : found.spec;
    }
    if (override?.command && found) {
      const defaultArgs =
        id === 'qoder'
          ? ['--acp']
          : id === 'antigravity'
            ? ['acp', '--stdio']
            : id === 'dsh'
              ? ['--profile', 'acp']
              : [];
      return {
        id,
        title: found.title,
        tier: found.tier,
        command: override.command,
        args: defaultArgs,
        ...(id === 'antigravity' ? { env: { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } } : {}),
      };
    }
    return undefined;
  }

  listDiscoveredAdapters(): DiscoveredAcpAdapter[] {
    const builtIn = discoverAllAdapters();
    const extras: DiscoveredAcpAdapter[] = [];
    for (const [id, spec] of this.customSpecs) {
      if (builtIn.some((entry) => entry.id === id)) continue;
      extras.push({
        id,
        title: spec.title,
        tier: spec.tier,
        primary: false,
        found: true,
        spec,
        searchedPaths: [spec.command],
        notes: spec.notes,
      });
    }
    return [...builtIn, ...extras];
  }

  listAdapterDetails(): AdapterDetailView[] {
    return this.listDiscoveredAdapters().map((entry) => {
      const override = this.settings.adapters[entry.id];
      const enabled = override?.enabled !== false;
      const effectiveSpec = this.resolveLaunchSpec(entry.id);
      const found = entry.found || Boolean(override?.command);
      const cached = this.capabilityCache.get(entry.id);
      return {
        id: entry.id,
        title: entry.title,
        tier: entry.tier,
        protocol: 'ACP v1 (JSON-RPC over stdio)',
        primary: entry.primary,
        found,
        enabled,
        command: effectiveSpec?.command ?? entry.spec?.command ?? entry.searchedPaths[0] ?? entry.id,
        args: effectiveSpec?.args ?? entry.spec?.args ?? [],
        ...(override?.command ? { overriddenCommand: override.command } : {}),
        ...(override?.defaultModelId ? { defaultModelId: override.defaultModelId } : {}),
        ...(override?.defaultReasoningEffort
          ? { defaultReasoningEffort: override.defaultReasoningEffort }
          : {}),
        ...(override?.defaultModeId ? { defaultModeId: override.defaultModeId } : {}),
        ...(override?.permissionPolicy ? { permissionPolicy: override.permissionPolicy } : {}),
        ...(override?.workspaceMode ? { workspaceMode: override.workspaceMode } : {}),
        ...(cached ? { capabilities: structuredClone(cached) } : {}),
        notes: entry.notes,
      };
    });
  }

  private async recordCapabilities(
    adapterId: string,
    caps: {
      modes?: SessionModeState | null;
      models?: AcpModelState | null;
      configOptions?: SessionConfigOption[] | null;
    },
  ): Promise<void> {
    this.capabilityCache.set(adapterId, {
      modes: caps.modes ?? null,
      models: caps.models ?? null,
      configOptions: caps.configOptions ?? null,
      updatedAt: new Date().toISOString(),
    });

    const known = new Set(this.listDiscoveredAdapters().map((entry) => entry.id));
    const persisted = Object.fromEntries(
      [...this.capabilityCache].filter(([id]) => known.has(id)),
    );
    await saveCapabilities(this.config.configFile, persisted).catch(() => {});
  }

  async probeAdapter(id: string, cwd?: string): Promise<AcpProbeReport> {
    this.assertNotDisposed();
    if (this.settings.adapters[id]?.enabled === false) {
      return {
        id,
        title: id,
        tier: 'native-acp',
        command: id,
        args: [],
        cwd: cwd ?? '',
        ok: false,
        durationMs: 0,
        error: { code: 'DISABLED', message: `Adapter '${id}' is disabled in Agent Mesh settings.` },
      };
    }
    const spec = this.resolveLaunchSpec(id);
    if (!spec) {
      const adapter = findAdapter(id);
      return {
        id,
        title: adapter?.title ?? id,
        tier: adapter?.tier ?? 'native-acp',
        command: adapter?.searchedPaths[0] ?? id,
        args: [],
        cwd: cwd ?? '',
        ok: false,
        durationMs: 0,
        error: { code: 'NOT_FOUND', message: `Adapter '${id}' was not found on this machine.` },
      };
    }
    const report = await probeAcpAgent(spec, cwd ? { cwd } : {});
    if (report.ok) {
      await this.recordCapabilities(id, {
        modes: report.modes ?? null,
        models: report.models ?? null,
        configOptions: report.configOptions ?? null,
      });
    }
    return report;
  }

  async spawnSession(options: MeshSpawnOptions): Promise<MeshSessionView> {
    this.assertNotDisposed();
    if (this.settings.adapters[options.adapterId]?.enabled === false) {
      throw new Error(`Adapter '${options.adapterId}' is disabled in Agent Mesh settings.`);
    }
    const spec = this.resolveLaunchSpec(options.adapterId);
    if (!spec) {
      throw new Error(`Adapter '${options.adapterId}' is not available on this machine.`);
    }

    const override = this.settings.adapters[options.adapterId];
    const workspaceMode = options.workspaceMode ?? override?.workspaceMode ?? 'inherit';
    let worktree: ManagedWorktree | undefined;
    let effectiveCwd = options.cwd;
    let adoptedWorktree = false;

    if (options.worktree) {
      if (workspaceMode !== 'worktree') {
        throw new Error(
          "A prebuilt worktree can only be adopted together with workspaceMode 'worktree'.",
        );
      }
      worktree = options.worktree;
      adoptedWorktree = true;
      effectiveCwd = worktree.worktreePath;
    } else if (workspaceMode === 'worktree') {
      worktree = await createWorktree(options.cwd, {
        label: options.label ?? options.adapterId,
        baseRef: options.baseRef,
        baseDir: options.worktreeBaseDir,
      });
      effectiveCwd = worktree.worktreePath;
    }

    let boardFile = options.boardFile;
    const mcpServers: McpServer[] = [...(options.mcpServers ?? [])];

    if (options.enableCollabBoard) {
      if (!boardFile) {
        const dir = path.join(os.tmpdir(), 'agent-mesh-boards');
        await fs.mkdir(dir, { recursive: true });
        boardFile = path.join(dir, `board-${randomBytes(4).toString('hex')}.json`);
      }
      const agentName =
        options.agentName ?? `${options.adapterId}-${randomBytes(2).toString('hex')}`;
      mcpServers.push(
        createCollabMcpServerEntry({
          boardFile,
          agentName,
        }) as unknown as McpServer,
      );
    }

    const effectivePolicy =
      options.permissionPolicy ??
      override?.permissionPolicy ??
      this.settings.defaultPermissionPolicy ??
      'auto_allow';

    const attachments: SessionMcpAttachment[] = [];
    try {
      for (const provider of this.sessionMcpProviders) {
        const attachment = await provider.createAttachment({
          adapterId: options.adapterId,
          cwd: effectiveCwd,
          existing: mcpServers,
        });
        if (!attachment || attachment.entries.length === 0) continue;
        attachments.push(attachment);
        mcpServers.push(...attachment.entries);
      }
    } catch (error) {
      if (worktree && !adoptedWorktree) {
        await removeWorktree(worktree, { deleteBranch: true, force: true }).catch(() => {});
      }
      throw error;
    }

    const sessionBox: { sessionId?: string } = {};
    const earlyApprovals: PendingPermissionView[] = [];
    const permissionHandler: AcpPermissionDecisionHandler | undefined =
      options.onPermissionRequest ??
      (effectivePolicy === 'ask_user'
        ? (request) => {
            if (this.disposed) {
              return Promise.resolve({ outcome: { outcome: 'cancelled' } });
            }
            const approvalId = randomUUID();
            const now = new Date().toISOString();
            const view: PendingPermissionView = {
              id: approvalId,
              sessionId: sessionBox.sessionId ?? 'pending',
              adapterId: options.adapterId,
              title: request.toolCall?.title ?? 'Permission Request',
              ...(request.toolCall?.kind ? { kind: request.toolCall.kind } : {}),
              toolCall: request.toolCall,
              options: [...(request.options ?? [])],
              createdAt: now,
            };
            if (!sessionBox.sessionId) {
              earlyApprovals.push(view);
            }
            return new Promise<RequestPermissionResponse>((resolve) => {
              this.pendingApprovals.set(approvalId, { view, resolve });
              this.emitEvent({
                type: 'approval_requested',
                approval: { ...view, options: [...view.options] },
                timestamp: now,
              });
            });
          }
        : undefined);

    if (
      options.prewarmed &&
      mcpServersSignature(options.prewarmed.mcpServers) !== mcpServersSignature(mcpServers)
    ) {
      await this.discardWarmEntry(options.prewarmed);
      throw new Error(
        `Prewarmed entry for '${options.adapterId}' was warmed with a different MCP server list; ` +
          'pass the exact list the entry was warmed with or cold-start without it.',
      );
    }

    try {
      const session = await this.sessionManager.spawn(spec, {
        cwd: effectiveCwd,
        permissionPolicy: effectivePolicy,
        onPermissionRequest: permissionHandler,
        mcpServers,
        resumeSessionId: options.resumeSessionId,
        metadata: {
          ...(options.metadata ?? {}),
          workspaceMode,
          permissionPolicy: effectivePolicy,
          ...(worktree ? { worktreePath: worktree.worktreePath, branch: worktree.branch } : {}),
          ...(boardFile ? { boardFile } : {}),
        },
        ...(options.prewarmed ? { prewarmed: options.prewarmed } : {}),
      });
      sessionBox.sessionId = session.id;
      for (const attachment of attachments) {
        try {
          attachment.bind(session.id);
        } catch {
          // A provider that fails to bind must not invalidate an otherwise usable session.
        }
      }
      for (const view of earlyApprovals) {
        view.sessionId = session.id;
      }
      this.meshMeta.set(session.id, { workspaceMode, worktree, boardFile });
      await this.recordCapabilities(options.adapterId, {
        modes: session.modes,
        models: session.models,
        configOptions: session.configOptions,
      });
      if (options.applySessionPreferences !== false) {
        await this.applySessionPreferences(session.id, {
          modeId: options.modeId ?? override?.defaultModeId,
          modelId: options.modelId ?? override?.defaultModelId,
          reasoningEffort: options.reasoningEffort ?? override?.defaultReasoningEffort,
        });
      }
      const updatedSession = this.sessionManager.get(session.id) ?? session;
      return { session: updatedSession, workspaceMode, worktree, boardFile };
    } catch (error) {
      if (options.prewarmed) {
        await this.discardWarmEntry(options.prewarmed);
      }
      for (const attachment of attachments) {
        try {
          attachment.discard();
        } catch {
          // Ignore provider cleanup errors; the spawn failure is the important signal.
        }
      }
      for (const view of earlyApprovals) {
        this.resolveApproval(view.id, { outcome: 'cancelled' });
      }
      if (worktree && !adoptedWorktree) {
        await removeWorktree(worktree, { deleteBranch: true, force: true }).catch(() => {});
      }
      throw error;
    }
  }

  /**
   * Hands a warm entry back after a failed spawn. An entry the session manager already took
   * over owns its own process, so the pool must not touch it.
   */
  private async discardWarmEntry(entry: AcpPrewarmedSession): Promise<void> {
    try {
      if (entry.state === 'acquired') {
        this.warmPool.release(entry);
        return;
      }
      if (entry.state === 'handed_off' || entry.state === 'destroyed') return;
      await this.warmPool.destroy(entry, 'manual');
    } catch {
      // The pool already reclaimed it (process exit, idle timeout or drain).
    }
  }

  async send(
    sessionId: string,
    prompt: string,
    options?: AcpPromptTurnOptions,
  ): Promise<AcpPromptTurnResult> {
    this.assertNotDisposed();
    return this.sessionManager.send(sessionId, prompt, options);
  }

  private async applySessionPreferences(
    sessionId: string,
    prefs: { modeId?: string; modelId?: string; reasoningEffort?: string },
  ): Promise<void> {
    const current = this.sessionManager.get(sessionId);
    if (!current) return;

    if (prefs.modeId && current.modes?.currentModeId !== prefs.modeId) {
      await this.setMode(sessionId, prefs.modeId);
    }
    if (prefs.modelId) {
      const modelOpt = current.configOptions?.find(
        (opt) => opt.category === 'model' || opt.id === 'model',
      );
      const currentModel = modelOpt?.currentValue ?? current.models?.currentModelId;
      if (currentModel !== prefs.modelId) {
        await this.setModel(sessionId, prefs.modelId);
      }
    }
    if (prefs.reasoningEffort) {
      const latest = this.sessionManager.get(sessionId) ?? current;
      const effortOpt = latest.configOptions?.find(
        (opt) => opt.category === 'thought_level' || /reason|thought|effort/i.test(opt.id),
      );
      if (effortOpt && effortOpt.currentValue !== prefs.reasoningEffort) {
        await this.setConfigOption(sessionId, effortOpt.id, prefs.reasoningEffort);
      }
    }
  }

  async quickAsk(options: QuickAskOptions): Promise<QuickAskResult> {
    this.assertNotDisposed();
    const effectiveCwd =
      options.cwd?.trim() || this.settings.defaultCwd.trim() || process.cwd();

    if (options.sessionId) {
      const existing = this.getSession(options.sessionId);
      if (!existing) {
        throw new Error(`Managed session not found: ${options.sessionId}`);
      }
      await this.applySessionPreferences(existing.session.id, {
        modeId: options.modeId,
        modelId: options.modelId,
        reasoningEffort: options.reasoningEffort,
      });
      const turn = await this.send(existing.session.id, options.prompt, {
        signal: options.signal,
        content: options.content,
      });
      return {
        sessionId: existing.session.id,
        adapterId: existing.session.adapterId,
        reused: true,
        cwd: existing.session.cwd,
        workspaceMode: existing.workspaceMode,
        turn,
      };
    }

    const norm = (p: string) =>
      process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p);

    if (options.reuseSession !== false) {
      const idleMatch = this.listSessions().find(
        (view) =>
          view.session.adapterId === options.adapterId &&
          view.session.status === 'idle' &&
          norm(view.session.cwd) === norm(effectiveCwd),
      );
      if (idleMatch) {
        await this.applySessionPreferences(idleMatch.session.id, {
          modeId: options.modeId,
          modelId: options.modelId,
          reasoningEffort: options.reasoningEffort,
        });
        const turn = await this.send(idleMatch.session.id, options.prompt, {
          signal: options.signal,
          content: options.content,
        });
        return {
          sessionId: idleMatch.session.id,
          adapterId: idleMatch.session.adapterId,
          reused: true,
          cwd: idleMatch.session.cwd,
          workspaceMode: idleMatch.workspaceMode,
          turn,
        };
      }
    }

    const override = this.settings.adapters[options.adapterId];
    const workspaceMode = options.workspaceMode ?? override?.workspaceMode ?? 'inherit';
    const spawned = await this.spawnSession({
      adapterId: options.adapterId,
      cwd: effectiveCwd,
      workspaceMode,
      permissionPolicy:
        options.permissionPolicy ??
        override?.permissionPolicy ??
        this.settings.defaultPermissionPolicy,
      modeId: options.modeId ?? override?.defaultModeId,
      modelId: options.modelId ?? override?.defaultModelId,
      reasoningEffort: options.reasoningEffort ?? override?.defaultReasoningEffort,
    });
    const turn = await this.send(spawned.session.id, options.prompt, {
      signal: options.signal,
      content: options.content,
    });
    return {
      sessionId: spawned.session.id,
      adapterId: spawned.session.adapterId,
      reused: false,
      cwd: spawned.session.cwd,
      workspaceMode: spawned.workspaceMode,
      turn,
    };
  }

  async cancel(sessionId: string): Promise<void> {
    this.assertNotDisposed();
    await this.sessionManager.cancel(sessionId);
  }

  async setMode(sessionId: string, modeId: string): Promise<AcpSetModeResult> {
    this.assertNotDisposed();
    return this.sessionManager.setMode(sessionId, modeId);
  }

  async setModel(
    sessionId: string,
    modelId: string,
    options?: AcpSetModelOptions,
  ): Promise<void> {
    this.assertNotDisposed();
    await this.sessionManager.setModel(sessionId, modelId, options);
  }

  async setConfigOption(
    sessionId: string,
    configId: string,
    value: string,
  ): Promise<AcpSetConfigOptionResult> {
    this.assertNotDisposed();
    return this.sessionManager.setConfigOption(sessionId, configId, value);
  }

  getSession(sessionId: string): MeshSessionView | undefined {
    const session = this.sessionManager.get(sessionId);
    if (!session) return undefined;
    const meta = this.meshMeta.get(sessionId) ?? { workspaceMode: 'inherit' as const };
    return {
      session,
      workspaceMode: meta.workspaceMode,
      worktree: meta.worktree,
      boardFile: meta.boardFile,
    };
  }

  listSessions(): MeshSessionView[] {
    return this.sessionManager.list().map((session) => {
      const meta = this.meshMeta.get(session.id) ?? { workspaceMode: 'inherit' as const };
      return {
        session,
        workspaceMode: meta.workspaceMode,
        worktree: meta.worktree,
        boardFile: meta.boardFile,
      };
    });
  }

  async diff(sessionId: string, options?: DiffWorktreeOptions): Promise<WorktreeDiff> {
    this.assertNotDisposed();
    const view = this.getSession(sessionId);
    if (!view) {
      throw new Error(`Managed session not found: ${sessionId}`);
    }
    const targetPath = view.worktree?.worktreePath ?? view.session.cwd;
    return diffWorktree(targetPath, {
      baseRef: options?.baseRef ?? view.worktree?.baseCommit,
      maxDiffBytes: options?.maxDiffBytes,
    });
  }

  async merge(
    sessionId: string,
    options?: MergeWorktreeOptions,
  ): Promise<MergeWorktreeResult> {
    this.assertNotDisposed();
    const view = this.getSession(sessionId);
    if (!view) {
      throw new Error(`Managed session not found: ${sessionId}`);
    }
    if (!view.worktree) {
      throw new Error(`Session '${sessionId}' is not running inside an isolated worktree.`);
    }
    const result = await mergeWorktree(view.worktree, options);
    if (!options?.dryRun && result.merged) {
      this.emitEvent({
        type: 'session_merged',
        sessionId,
        result,
        timestamp: new Date().toISOString(),
      });
    }
    return result;
  }

  async readCollabBoard(boardFile: string): Promise<CollabBoardData> {
    this.assertNotDisposed();
    const store = new CollabBoardStore(boardFile);
    return store.snapshot();
  }

  async closeSession(sessionId: string, options: MeshCloseOptions = {}): Promise<void> {
    this.cancelApprovalsForSession(sessionId);
    const meta = this.meshMeta.get(sessionId);
    await this.sessionManager.close(sessionId);
    this.meshMeta.delete(sessionId);
    for (const provider of this.sessionMcpProviders) {
      try {
        provider.onSessionClosed?.(sessionId);
      } catch {
        // Provider bookkeeping errors must not break session teardown.
      }
    }
    if (options.removeWorktree && meta?.worktree) {
      await removeWorktree(meta.worktree, {
        deleteBranch: options.deleteBranch,
        force: options.force,
      });
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    for (const approvalId of Array.from(this.pendingApprovals.keys())) {
      this.resolveApproval(approvalId, { outcome: 'cancelled' });
    }
    this.unsubManager();
    this.meshListeners.clear();
    this.sessionMcpProviders.clear();
    await this.warmPool.drain();
    await this.sessionManager.closeAll();
    this.meshMeta.clear();
  }
}
