import { randomBytes, randomUUID } from 'node:crypto';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  AcpSessionManager,
  AcpWarmPool,
  decidePermissionByPolicy,
  findLaunchSpecViolation,
  mcpServersSignature,
  probeAcpAgent,
  type AcpDiagnosticEvent,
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
  buildAdapterLaunchSpec,
  discoverAllAdapters,
  findAdapter,
  invalidateAdapterCache,
  type AdapterQuirks,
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
  shortName?: string;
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
  quirks?: AdapterQuirks;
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
    }
  | {
      type: 'capabilities_updated';
      adapterId: string;
      capabilities: AdapterCapabilitySnapshot;
      timestamp: string;
    }
  | {
      /** Non-fatal degraded failure: the operation continued, but something was lost. */
      type: 'diagnostics';
      level: 'warning';
      scope: string;
      message: string;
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
const FILE_INDEX_TTL_MS = 15_000;
const FILE_INDEX_MAX_ROOTS = 16;
const FILE_SCAN_CONCURRENCY = 16;

export interface ProjectFileEntry {
  /** Path relative to the searched root, always with forward slashes. */
  path: string;
  name: string;
}

interface IndexedProjectFile extends ProjectFileEntry {
  pathLower: string;
  nameLower: string;
}

interface ProjectFileIndex {
  files: IndexedProjectFile[];
  truncated: boolean;
  builtAt: number;
}

const projectFileIndexes = new Map<string, ProjectFileIndex>();
const inFlightFileScans = new Map<string, Promise<ProjectFileIndex>>();

function normalizeIndexRoot(root: string): string {
  return process.platform === 'win32' ? root.toLowerCase() : root;
}

/** Clears cached project file indexes (used by tests or after bulk filesystem changes). */
export function invalidateProjectFileCache(cwd?: string): void {
  if (!cwd) {
    projectFileIndexes.clear();
    return;
  }
  projectFileIndexes.delete(normalizeIndexRoot(path.resolve(cwd)));
}

async function scanProjectFiles(root: string): Promise<ProjectFileIndex> {
  const files: IndexedProjectFile[] = [];
  let truncated = false;
  const queue: Array<{ dir: string; rel: string; depth: number }> = [{ dir: root, rel: '', depth: 0 }];
  let cursor = 0;

  const worker = async (): Promise<void> => {
    while (cursor < queue.length && !truncated) {
      const current = queue[cursor++];
      if (current.depth > MAX_FILE_DEPTH) continue;
      let entries;
      try {
        entries = await fs.readdir(current.dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (truncated) return;
        if (entry.isDirectory()) {
          if (IGNORED_PROJECT_DIRS.has(entry.name)) continue;
          if (current.depth < MAX_FILE_DEPTH) {
            queue.push({
              dir: path.join(current.dir, entry.name),
              rel: current.rel ? `${current.rel}/${entry.name}` : entry.name,
              depth: current.depth + 1,
            });
          }
          continue;
        }
        if (!entry.isFile()) continue;
        if (files.length >= MAX_FILE_SCAN) {
          truncated = true;
          return;
        }
        const relPath = current.rel ? `${current.rel}/${entry.name}` : entry.name;
        files.push({
          path: relPath,
          name: entry.name,
          pathLower: relPath.toLowerCase(),
          nameLower: entry.name.toLowerCase(),
        });
      }
    }
  };

  await worker();
  if (cursor < queue.length && !truncated) {
    const workers = Array.from(
      { length: Math.min(FILE_SCAN_CONCURRENCY, queue.length - cursor) },
      () => worker(),
    );
    await Promise.all(workers);
  }

  files.sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path));
  return { files, truncated, builtAt: Date.now() };
}

async function getProjectFileIndex(root: string): Promise<ProjectFileIndex> {
  const key = normalizeIndexRoot(root);
  const cached = projectFileIndexes.get(key);
  if (cached && Date.now() - cached.builtAt < FILE_INDEX_TTL_MS) {
    projectFileIndexes.delete(key);
    projectFileIndexes.set(key, cached);
    return cached;
  }
  const existing = inFlightFileScans.get(key);
  if (existing) return existing;

  const promise = scanProjectFiles(root)
    .then((index) => {
      projectFileIndexes.delete(key);
      projectFileIndexes.set(key, index);
      while (projectFileIndexes.size > FILE_INDEX_MAX_ROOTS) {
        const oldest = projectFileIndexes.keys().next();
        if (oldest.done) break;
        projectFileIndexes.delete(oldest.value);
      }
      return index;
    })
    .finally(() => {
      if (inFlightFileScans.get(key) === promise) {
        inFlightFileScans.delete(key);
      }
    });
  inFlightFileScans.set(key, promise);
  return promise;
}

/** Lists project files under `cwd` for `@` mentions; never follows symlinks or leaves the root. */
export async function listProjectFiles(options: {
  cwd: string;
  query?: string;
  limit?: number;
}): Promise<{ files: ProjectFileEntry[]; truncated: boolean }> {
  const root = path.resolve(options.cwd);
  const key = normalizeIndexRoot(root);
  const cached = projectFileIndexes.get(key);
  if (!cached || Date.now() - cached.builtAt >= FILE_INDEX_TTL_MS) {
    const stat = await fs.stat(root);
    if (!stat.isDirectory()) {
      throw new Error(`Not a directory: ${root}`);
    }
  }

  const limit = Math.min(200, Math.max(1, Math.floor(options.limit ?? 50)));
  const query = (options.query ?? '').trim().toLowerCase();
  const index = await getProjectFileIndex(root);

  if (!query) {
    const slice = index.files.slice(0, limit).map(({ path: p, name }) => ({ path: p, name }));
    return { files: slice, truncated: index.truncated || index.files.length > limit };
  }

  const ranked: Array<{ rank: number; entry: IndexedProjectFile }> = [];
  for (const entry of index.files) {
    let rank = -1;
    if (entry.nameLower === query) rank = 0;
    else if (entry.nameLower.startsWith(query)) rank = 1;
    else if (entry.nameLower.includes(query)) rank = 2;
    else if (entry.pathLower.includes(query)) rank = 3;
    if (rank >= 0) ranked.push({ rank, entry });
  }
  ranked.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.entry.path.length - b.entry.path.length ||
      a.entry.path.localeCompare(b.entry.path),
  );
  const files = ranked.slice(0, limit).map(({ entry }) => ({ path: entry.path, name: entry.name }));
  return { files, truncated: index.truncated || ranked.length > limit };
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

interface InteractiveWarmSlot {
  key: string;
  adapterId: string;
  cwd: string;
  ready: Promise<AcpPrewarmedSession | null>;
  entry: AcpPrewarmedSession | null;
  attachments: SessionMcpAttachment[];
  mcpServers: McpServer[];
  claimed: boolean;
}

function normCwdKey(cwd: string): string {
  const resolved = path.resolve(cwd);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export class AgentMeshService {
  private readonly sessionManager = new AcpSessionManager({
    onDiagnostic: (event) => this.reportAcpDiagnostic(event),
  });
  private readonly warmPool = new AcpWarmPool({
    onDiagnostic: (event) => this.reportAcpDiagnostic(event),
  });
  private readonly customSpecs = new Map<string, AcpLaunchSpec>();
  private readonly sessionMcpProviders = new Set<SessionMcpProvider>();
  private readonly interactiveWarms = new Map<string, InteractiveWarmSlot>();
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
  private readonly capabilitySignatures = new Map<string, string>();
  private readonly sourceStampCache = new Map<string, { value: string | undefined; checkedAt: number }>();
  private readonly unsubManager: () => void;
  private settings: AgentMeshSettings;
  private bindings: Record<string, SessionBindingRecord>;
  private disposed = false;

  constructor(readonly config: AgentMeshPluginConfig = {}) {
    this.settings = loadSettingsSync(config.configFile);
    this.bindings = loadBindingsSync(config.configFile);
    this.capabilityCache = new Map(Object.entries(loadCapabilitiesSync(config.configFile)));
    for (const [id, snap] of this.capabilityCache) {
      this.capabilitySignatures.set(
        id,
        JSON.stringify([snap.modes, snap.models, snap.configOptions, snap.sourceStamp ?? null]),
      );
    }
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

  listBindings(options?: { includeMessages?: boolean }): Record<string, SessionBindingRecord> {
    if (options?.includeMessages === false) {
      const out: Record<string, SessionBindingRecord> = {};
      for (const [id, record] of Object.entries(this.bindings)) {
        const { messages: _messages, ...rest } = record;
        out[id] = rest as SessionBindingRecord;
      }
      return out;
    }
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
      } catch (error) {
        // A throwing observer must not break orchestration, and reporting it through the same
        // event bus would recurse into this loop; stderr is the last-resort sink.
        console.warn('[agent-mesh] mesh event listener threw', error);
      }
    }
  }

  /**
   * Reports a degraded-but-survivable failure. Cleanup paths must call this instead of
   * swallowing the error: silent loss of a worktree/branch/attachment is not observable.
   */
  reportCleanupFailure(scope: string, error: unknown): void {
    this.emitEvent({
      type: 'diagnostics',
      level: 'warning',
      scope,
      message: error instanceof Error ? error.message : String(error),
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Turns an ACP kernel diagnostic into a service diagnostics event. The kernel callback is the
   * last observability boundary: it must never throw and must not report through a channel that
   * could re-enter the same callback.
   */
  private reportAcpDiagnostic(event: AcpDiagnosticEvent): void {
    try {
      const raw = event.error;
      const message =
        raw instanceof Error
          ? raw.message
          : typeof raw === 'string'
            ? raw
            : raw === null || raw === undefined
              ? ''
              : String(raw);
      const scope = event.scope?.trim() ? event.scope.trim() : 'acp.diagnostic';
      this.reportCleanupFailure(scope, message.trim() ? message : 'Unknown ACP failure');
    } catch (error) {
      // Diagnostics are best-effort; a broken sink must stay visible without recursing.
      console.warn('[agent-mesh] failed to report an ACP diagnostic', error);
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

  private createAskUserHandler(
    adapterId: string,
    getSessionId: () => string | undefined,
    earlyApprovals?: PendingPermissionView[],
  ): AcpPermissionDecisionHandler {
    return (request) => {
      if (this.disposed) {
        return Promise.resolve({ outcome: { outcome: 'cancelled' } });
      }
      const approvalId = randomUUID();
      const now = new Date().toISOString();
      const sessionId = getSessionId();
      const view: PendingPermissionView = {
        id: approvalId,
        sessionId: sessionId ?? 'pending',
        adapterId,
        title: request.toolCall?.title ?? 'Permission Request',
        ...(request.toolCall?.kind ? { kind: request.toolCall.kind } : {}),
        toolCall: request.toolCall,
        options: [...(request.options ?? [])],
        createdAt: now,
      };
      if (!sessionId && earlyApprovals) {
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
    };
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
    await this.warmPool
      .destroy(entry, 'manual')
      .catch((error) => this.reportCleanupFailure('destroy-warm-session', error));
  }

  warmPoolStats(): AcpWarmPoolStats {
    return this.warmPool.stats();
  }

  /**
   * Starts warming an interactive `inherit` session in the background (with real `cwd` and
   * real MCP attachments) so the user's first prompt adopts it in < 5ms instead of paying a
   * 2.5–4.2s CLI cold start. Idempotent and safe to fire-and-forget.
   */
  prewarmInteractiveSession(
    adapterId: string,
    cwd: string,
  ): { status: 'ready' | 'warming' | 'live' | 'skipped' } {
    if (this.disposed) return { status: 'skipped' };
    if (this.settings.adapters[adapterId]?.enabled === false) return { status: 'skipped' };
    const spec = this.resolveLaunchSpec(adapterId);
    if (!spec) return { status: 'skipped' };
    const trimmedCwd = (cwd ?? '').trim();
    if (!trimmedCwd) return { status: 'skipped' };

    const resolvedCwd = path.resolve(trimmedCwd);
    const key = `${adapterId}\u0000${normCwdKey(resolvedCwd)}`;

    const hasIdleLive = this.sessionManager
      .list({ includeEvents: false })
      .some(
        (sess) =>
          sess.adapterId === adapterId &&
          sess.status === 'idle' &&
          normCwdKey(sess.cwd) === normCwdKey(resolvedCwd),
      );
    if (hasIdleLive) return { status: 'live' };

    const existing = this.interactiveWarms.get(key);
    if (existing && !existing.claimed) {
      if (existing.entry && !existing.entry.dead && existing.entry.state === 'idle') {
        return { status: 'ready' };
      }
      if (!existing.entry) {
        return { status: 'warming' };
      }
      this.discardInteractiveSlot(existing);
    }

    const slot: InteractiveWarmSlot = {
      key,
      adapterId,
      cwd: resolvedCwd,
      ready: Promise.resolve(null),
      entry: null,
      attachments: [],
      mcpServers: [],
      claimed: false,
    };

    slot.ready = (async (): Promise<AcpPrewarmedSession | null> => {
      try {
        const stat = await fs.stat(resolvedCwd).catch((error) => {
          this.reportCleanupFailure('interactive-warm-cwd-probe', error);
          return null;
        });
        if (!stat?.isDirectory() || this.disposed) {
          this.discardInteractiveSlot(slot);
          return null;
        }
        const mcpServers: McpServer[] = [];
        const attachments: SessionMcpAttachment[] = [];
        for (const provider of this.sessionMcpProviders) {
          const attachment = await provider.createAttachment({
            adapterId,
            cwd: resolvedCwd,
            existing: mcpServers,
          });
          if (!attachment || attachment.entries.length === 0) continue;
          attachments.push(attachment);
          mcpServers.push(...attachment.entries);
        }
        if (this.disposed) {
          this.discardAttachments(attachments);
          this.discardInteractiveSlot(slot);
          return null;
        }
        slot.attachments = attachments;
        slot.mcpServers = mcpServers;

        const entry = await this.warmPool.warm({
          spec,
          cwd: resolvedCwd,
          mcpServers,
        });
        slot.entry = entry;
        void this.recordCapabilities(adapterId, {
          modes: entry.session.modes,
          models: entry.session.models,
          configOptions: entry.session.configOptions,
        });
        return entry;
      } catch {
        this.discardInteractiveSlot(slot);
        return null;
      }
    })();

    this.interactiveWarms.set(key, slot);
    return { status: 'warming' };
  }

  private discardInteractiveSlot(slot: InteractiveWarmSlot): void {
    if (this.interactiveWarms.get(slot.key) === slot) {
      this.interactiveWarms.delete(slot.key);
    }
    if (slot.claimed) return;
    this.discardAttachments(slot.attachments.splice(0));
  }

  private discardAttachments(attachments: SessionMcpAttachment[]): void {
    for (const att of attachments) {
      try {
        att.discard();
      } catch (error) {
        this.reportCleanupFailure('discard-mcp-attachment', error);
      }
    }
  }

  private async claimInteractiveWarm(
    adapterId: string,
    cwd: string,
  ): Promise<{
    entry: AcpPrewarmedSession;
    attachments: SessionMcpAttachment[];
    mcpServers: McpServer[];
  } | null> {
    const key = `${adapterId}\u0000${normCwdKey(cwd)}`;
    const slot = this.interactiveWarms.get(key);
    if (!slot || slot.claimed) return null;
    slot.claimed = true;
    this.interactiveWarms.delete(key);

    const warmed = await slot.ready;
    if (!warmed || warmed.dead || warmed.state !== 'idle' || this.disposed) {
      this.discardAttachments(slot.attachments.splice(0));
      return null;
    }

    const acquired = this.acquireWarmSession({
      adapterId,
      cwd: slot.cwd,
      mcpServers: slot.mcpServers,
    });
    if (!acquired) {
      this.discardAttachments(slot.attachments.splice(0));
      return null;
    }

    return {
      entry: acquired,
      attachments: slot.attachments,
      mcpServers: slot.mcpServers,
    };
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

  private applySpecOverrides(
    base: AcpLaunchSpec,
    override: AgentMeshSettings['adapters'][string] | undefined,
  ): AcpLaunchSpec {
    if (!override) return base;
    const hasCustomFields =
      override.title !== undefined ||
      override.command !== undefined ||
      override.args !== undefined ||
      override.env !== undefined;
    if (!hasCustomFields) return base;
    const merged: AcpLaunchSpec = {
      ...base,
      ...(override.title ? { title: override.title } : {}),
      ...(override.command ? { command: override.command } : {}),
      ...(override.args !== undefined ? { args: [...override.args] } : {}),
      ...(override.env ? { env: { ...(base.env ?? {}), ...override.env } } : {}),
    };
    const violation = findLaunchSpecViolation(merged);
    if (violation) {
      throw new Error(`Adapter '${base.id}' violates Agent Mesh guardrails: ${violation}.`);
    }
    return merged;
  }

  resolveLaunchSpec(id: string): AcpLaunchSpec | undefined {
    const override = this.settings.adapters[id];
    if (override?.enabled === false) {
      return undefined;
    }
    const custom = this.customSpecs.get(id);
    if (custom) {
      return this.applySpecOverrides(custom, override);
    }
    const found = findAdapter(id);
    if (override?.command) {
      const built = buildAdapterLaunchSpec(id, override.command);
      if (built) {
        return this.applySpecOverrides(built, {
          ...override,
          command: undefined,
        });
      }
      const spec: AcpLaunchSpec = {
        id,
        title: override.title ?? found?.title ?? id,
        tier: found?.tier ?? 'native-acp',
        command: override.command,
        args: override.args ? [...override.args] : [],
        ...(override.env ? { env: { ...override.env } } : {}),
        notes: found ? undefined : 'Configured via Agent Mesh config.json.',
      };
      const violation = findLaunchSpecViolation(spec);
      if (violation) {
        throw new Error(`Adapter '${id}' violates Agent Mesh guardrails: ${violation}.`);
      }
      return spec;
    }
    if (found?.found && found.spec) {
      return this.applySpecOverrides(found.spec, override);
    }
    return undefined;
  }

  listDiscoveredAdapters(): DiscoveredAcpAdapter[] {
    const builtIn = discoverAllAdapters();
    const seen = new Set<string>(builtIn.map((entry) => entry.id));
    const extras: DiscoveredAcpAdapter[] = [];
    for (const [id, spec] of this.customSpecs) {
      if (seen.has(id)) continue;
      seen.add(id);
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
    for (const [id, override] of Object.entries(this.settings.adapters)) {
      if (seen.has(id) || !override.command) continue;
      seen.add(id);
      const spec: AcpLaunchSpec = {
        id,
        title: override.title ?? id,
        tier: 'native-acp',
        command: override.command,
        args: override.args ? [...override.args] : [],
        ...(override.env ? { env: { ...override.env } } : {}),
        notes: 'Configured via Agent Mesh config.json.',
      };
      const violation = findLaunchSpecViolation(spec);
      extras.push({
        id,
        title: spec.title,
        tier: spec.tier,
        primary: false,
        found: !violation,
        ...(violation ? {} : { spec }),
        searchedPaths: [spec.command],
        notes: violation
          ? `Blocked by Agent Mesh guardrails: ${violation}.`
          : spec.notes,
      });
    }
    return [...builtIn, ...extras];
  }

  private resolveCapabilitySourceStamp(spec: AcpLaunchSpec | undefined): string | undefined {
    if (!spec?.args?.length) return undefined;
    const patchIdx = spec.args.indexOf('--patch');
    if (patchIdx < 0) return undefined;
    const patchPath = spec.args[patchIdx + 1];
    if (!patchPath) return undefined;
    const now = Date.now();
    const cached = this.sourceStampCache.get(patchPath);
    if (cached && now - cached.checkedAt < 2000) {
      return cached.value;
    }
    let value: string | undefined;
    try {
      const stat = fsSync.statSync(patchPath);
      value = `patch:${Math.floor(stat.mtimeMs)}:${stat.size}`;
    } catch {
      value = undefined;
    }
    this.sourceStampCache.set(patchPath, { value, checkedAt: now });
    return value;
  }

  listAdapterDetails(options?: { cloneCapabilities?: boolean }): AdapterDetailView[] {
    const cloneCapabilities = options?.cloneCapabilities ?? true;
    return this.listDiscoveredAdapters().map((entry) => {
      const override = this.settings.adapters[entry.id];
      const enabled = override?.enabled !== false;
      let effectiveSpec: AcpLaunchSpec | undefined;
      let guardrailError: string | undefined;
      try {
        effectiveSpec = this.resolveLaunchSpec(entry.id);
      } catch (err) {
        guardrailError = err instanceof Error ? err.message : String(err);
      }
      const found = !guardrailError && (entry.found || Boolean(override?.command));
      const rawCached = this.capabilityCache.get(entry.id);
      const currentStamp = this.resolveCapabilitySourceStamp(effectiveSpec);
      const cached =
        rawCached && (!currentStamp || rawCached.sourceStamp === currentStamp)
          ? rawCached
          : undefined;
      return {
        id: entry.id,
        title: override?.title ?? entry.title,
        ...(entry.shortName ? { shortName: entry.shortName } : {}),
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
        ...(cached
          ? { capabilities: cloneCapabilities ? structuredClone(cached) : cached }
          : {}),
        ...(entry.quirks ? { quirks: entry.quirks } : {}),
        notes: guardrailError ?? entry.notes,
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
    const modes = caps.modes ?? null;
    const models = caps.models ?? null;
    const configOptions = caps.configOptions ?? null;
    const sourceStamp = this.resolveCapabilitySourceStamp(this.resolveLaunchSpec(adapterId));
    const sig = JSON.stringify([modes, models, configOptions, sourceStamp ?? null]);
    if (this.capabilitySignatures.get(adapterId) === sig) {
      return;
    }
    const updatedAt = new Date().toISOString();
    const snapshot: AdapterCapabilitySnapshot = {
      modes,
      models,
      configOptions,
      updatedAt,
      ...(sourceStamp ? { sourceStamp } : {}),
    };
    this.capabilitySignatures.set(adapterId, sig);
    this.capabilityCache.set(adapterId, snapshot);
    this.emitEvent({
      type: 'capabilities_updated',
      adapterId,
      capabilities: structuredClone(snapshot),
      timestamp: updatedAt,
    });

    const known = new Set(this.listDiscoveredAdapters().map((entry) => entry.id));
    const persisted = Object.fromEntries(
      [...this.capabilityCache].filter(([id]) => known.has(id)),
    );
    await saveCapabilities(this.config.configFile, persisted).catch((error) =>
      this.reportCleanupFailure('persist-capabilities', error),
    );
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
    let spec: AcpLaunchSpec | undefined;
    try {
      spec = this.resolveLaunchSpec(id);
    } catch (err) {
      const adapter = findAdapter(id);
      return {
        id,
        title: this.settings.adapters[id]?.title ?? adapter?.title ?? id,
        tier: adapter?.tier ?? 'native-acp',
        command: this.settings.adapters[id]?.command ?? adapter?.searchedPaths[0] ?? id,
        args: this.settings.adapters[id]?.args ?? [],
        cwd: cwd ?? '',
        ok: false,
        durationMs: 0,
        error: {
          code: 'GUARDRAIL_VIOLATION',
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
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
    const report = await probeAcpAgent(spec, {
      ...(cwd ? { cwd } : {}),
      onDiagnostic: (event) => this.reportAcpDiagnostic(event),
    });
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
    let mcpServers: McpServer[] = [...(options.mcpServers ?? [])];
    let prewarmed = options.prewarmed;
    const attachments: SessionMcpAttachment[] = [];
    let claimedInteractive = false;

    if (
      !prewarmed &&
      workspaceMode === 'inherit' &&
      !options.resumeSessionId &&
      !options.enableCollabBoard &&
      mcpServers.length === 0
    ) {
      const claimed = await this.claimInteractiveWarm(options.adapterId, effectiveCwd);
      if (claimed) {
        prewarmed = claimed.entry;
        mcpServers = [...claimed.mcpServers];
        attachments.push(...claimed.attachments);
        claimedInteractive = true;
      }
    }

    if (options.enableCollabBoard) {
      if (boardFile) {
        boardFile = this.resolveBoardFile(boardFile, [options.cwd]);
      } else {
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
      this.settings.defaultPermissionPolicy;

    if (!claimedInteractive) {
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
          await removeWorktree(worktree, { deleteBranch: true, force: true }).catch((cleanupError) =>
            this.reportCleanupFailure('remove-worktree-after-attachment-failure', cleanupError),
          );
        }
        throw error;
      }
    }

    const sessionBox: { sessionId?: string } = {};
    const earlyApprovals: PendingPermissionView[] = [];
    const permissionHandler: AcpPermissionDecisionHandler | undefined =
      options.onPermissionRequest ??
      (effectivePolicy === 'ask_user'
        ? this.createAskUserHandler(options.adapterId, () => sessionBox.sessionId, earlyApprovals)
        : undefined);

    if (
      prewarmed &&
      mcpServersSignature(prewarmed.mcpServers) !== mcpServersSignature(mcpServers)
    ) {
      await this.discardWarmEntry(prewarmed);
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
        ...(prewarmed ? { prewarmed } : {}),
      });
      sessionBox.sessionId = session.id;
      for (const attachment of attachments) {
        try {
          attachment.bind(session.id);
        } catch (error) {
          // A provider that fails to bind must not invalidate an otherwise usable session,
          // but the lost attachment has to stay observable.
          this.reportCleanupFailure('bind-session-mcp-attachment', error);
        }
      }
      for (const view of earlyApprovals) {
        view.sessionId = session.id;
      }
      this.meshMeta.set(session.id, { workspaceMode, worktree, boardFile });
      void this.recordCapabilities(options.adapterId, {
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
      if (prewarmed) {
        await this.discardWarmEntry(prewarmed);
      }
      this.discardAttachments(attachments);
      for (const view of earlyApprovals) {
        this.resolveApproval(view.id, { outcome: 'cancelled' });
      }
      if (worktree && !adoptedWorktree) {
        await removeWorktree(worktree, { deleteBranch: true, force: true }).catch((cleanupError) =>
          this.reportCleanupFailure('remove-worktree-after-spawn-failure', cleanupError),
        );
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
    } catch (error) {
      // The pool may already have reclaimed it (process exit, idle timeout or drain); the
      // failed destroy still has to stay observable instead of vanishing.
      this.reportCleanupFailure('discard-warm-entry', error);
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

    if (
      prefs.modeId &&
      current.modes?.availableModes?.length &&
      current.modes.currentModeId !== prefs.modeId
    ) {
      await this.setMode(sessionId, prefs.modeId);
    }
    if (prefs.modelId) {
      const modelOpt = current.configOptions?.find(
        (opt) => opt.category === 'model' || opt.id === 'model',
      );
      if (modelOpt || current.models) {
        const currentModel = modelOpt?.currentValue ?? current.models?.currentModelId;
        if (currentModel !== prefs.modelId) {
          await this.setModel(sessionId, prefs.modelId);
        }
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
      if (
        options.permissionPolicy &&
        existing.session.metadata?.permissionPolicy !== options.permissionPolicy
      ) {
        this.setPermissionPolicy(existing.session.id, options.permissionPolicy);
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
        if (
          options.permissionPolicy &&
          idleMatch.session.metadata?.permissionPolicy !== options.permissionPolicy
        ) {
          this.setPermissionPolicy(idleMatch.session.id, options.permissionPolicy);
        }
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

  setPermissionPolicy(sessionId: string, policy: AcpPermissionPolicy): MeshSessionView {
    this.assertNotDisposed();
    const view = this.getSession(sessionId);
    if (!view) {
      throw new Error(`Managed session not found: ${sessionId}`);
    }
    const handler =
      policy === 'ask_user'
        ? this.createAskUserHandler(view.session.adapterId, () => sessionId)
        : undefined;
    this.sessionManager.setPermissionPolicy(sessionId, policy, handler);

    if (policy !== 'ask_user') {
      for (const [approvalId, pending] of Array.from(this.pendingApprovals.entries())) {
        if (pending.view.sessionId !== sessionId) continue;
        const decided = decidePermissionByPolicy(policy, {
          sessionId: view.session.acpSessionId,
          toolCall: pending.view.toolCall,
          options: pending.view.options,
        });
        const resolution: PermissionResolution =
          decided.outcome.outcome === 'selected'
            ? { outcome: 'selected', optionId: decided.outcome.optionId }
            : { outcome: 'cancelled' };
        this.resolveApproval(approvalId, resolution);
      }
    }

    return this.getSession(sessionId) ?? view;
  }

  getSession(sessionId: string, options?: { includeEvents?: boolean }): MeshSessionView | undefined {
    const session = this.sessionManager.get(sessionId, options);
    if (!session) return undefined;
    const meta = this.meshMeta.get(sessionId) ?? { workspaceMode: 'inherit' as const };
    return {
      session,
      workspaceMode: meta.workspaceMode,
      worktree: meta.worktree,
      boardFile: meta.boardFile,
    };
  }

  listSessions(options?: { includeEvents?: boolean }): MeshSessionView[] {
    return this.sessionManager.list(options).map((session) => {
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
    if (result.merged) {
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
    const store = new CollabBoardStore(this.resolveBoardFile(boardFile));
    return store.snapshot();
  }

  /**
   * True when `target` is `root` itself or lives underneath it (case-insensitive on Windows via
   * path.relative). Shared by the board-file and project-file allowlists so they cannot drift.
   */
  private isWithinRoots(target: string, roots: readonly string[]): boolean {
    for (const root of roots) {
      const relative = path.relative(root, target);
      if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
        return true;
      }
    }
    return false;
  }

  /**
   * Filesystem roots the read-only project file index may touch: temp dir, the config dir, the
   * configured default project, and the workspaces of live sessions (including worktrees).
   */
  private allowedProjectRoots(): string[] {
    const roots = [path.resolve(os.tmpdir())];
    if (this.config.configFile !== null && this.config.configFile !== undefined) {
      roots.push(path.dirname(path.resolve(this.config.configFile)));
    }
    const defaultCwd = this.settings.defaultCwd.trim();
    if (defaultCwd) roots.push(path.resolve(defaultCwd));
    for (const view of this.listSessions({ includeEvents: false })) {
      if (view.session.cwd.trim()) roots.push(path.resolve(view.session.cwd));
      const worktreePath = view.worktree?.worktreePath;
      if (worktreePath?.trim()) roots.push(path.resolve(worktreePath));
    }
    return roots;
  }

  /**
   * Lists project files for `@` mentions, confined to the same roots a caller may legitimately
   * browse. `/api/files` must use this instead of the raw scanner: a model/HTTP supplied `cwd`
   * would otherwise let anyone enumerate the whole disk.
   */
  async listProjectFiles(
    cwd: string,
    options: { query?: string; limit?: number } = {},
  ): Promise<{ files: ProjectFileEntry[]; truncated: boolean }> {
    this.assertNotDisposed();
    const requested = (cwd ?? '').trim();
    if (!requested) {
      throw new Error("Field 'cwd' is required to list project files.");
    }
    const resolved = path.resolve(requested);
    if (!this.isWithinRoots(resolved, this.allowedProjectRoots())) {
      throw new Error(
        `Project file root is outside the allowed roots (temp dir, config dir, default project, live session workspaces): ${resolved}. ` +
          'Spawn a session in that project (so its workspace becomes allowed) or pass a cwd inside an allowed root.',
      );
    }
    return listProjectFiles({ cwd: resolved, ...options });
  }

  /**
   * Caller/model supplied board paths are confined to the temp dir, the configured project
   * root, the agent-mesh data dir, or the session workspace. Otherwise a tool argument could
   * overwrite any file the host process can write.
   */
  private resolveBoardFile(file: string, extraRoots: string[] = []): string {
    const resolved = path.resolve(file);
    const roots = [path.resolve(os.tmpdir())];
    if (this.config.configFile !== null && this.config.configFile !== undefined) {
      roots.push(path.dirname(path.resolve(this.config.configFile)));
    }
    const defaultCwd = this.settings.defaultCwd.trim();
    if (defaultCwd) roots.push(path.resolve(defaultCwd));
    for (const root of extraRoots) {
      if (root && root.trim()) roots.push(path.resolve(root));
    }
    if (this.isWithinRoots(resolved, roots)) return resolved;
    throw new Error(
      `Board file is outside the allowed roots (temp dir, project root, agent-mesh data dir): ${resolved}`,
    );
  }

  async closeSession(sessionId: string, options: MeshCloseOptions = {}): Promise<void> {
    this.cancelApprovalsForSession(sessionId);
    const meta = this.meshMeta.get(sessionId);
    await this.sessionManager.close(sessionId);
    this.meshMeta.delete(sessionId);
    for (const provider of this.sessionMcpProviders) {
      try {
        provider.onSessionClosed?.(sessionId);
      } catch (error) {
        // Provider bookkeeping errors must not break session teardown, but they must be visible.
        this.reportCleanupFailure('notify-session-closed', error);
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
    for (const slot of Array.from(this.interactiveWarms.values())) {
      this.discardInteractiveSlot(slot);
    }
    this.interactiveWarms.clear();
    this.unsubManager();
    this.meshListeners.clear();
    this.sessionMcpProviders.clear();
    await this.warmPool.drain();
    await this.sessionManager.closeAll();
    this.meshMeta.clear();
  }
}
