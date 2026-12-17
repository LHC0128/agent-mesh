import type {
  AcpLaunchSpec,
  AcpPermissionDecisionHandler,
  AcpPermissionPolicy,
  AcpPrewarmedSession,
  AcpPromptContent,
  AcpPromptTurnResult,
  ManagedAcpSession,
  ManagedSessionEvent,
  McpServer,
} from '@agent-mesh/acp-core';
import type {
  MergeWorktreeResult,
  ManagedWorktree,
  RemoveWorktreeOptions,
} from '@agent-mesh/worktree-manager';
import type { AdapterQuotaFetcher, AdapterQuotaSnapshot } from '@agent-mesh/adapters';

import type { PendingPermissionView, PermissionResolution } from './approval-queue.js';
import type {
  AdapterCapabilitySnapshot,
  AgentMeshSettings,
  SessionBindingSummary,
} from './config-store.js';

/** Public contract types of the mesh service: plugin config, session/spawn requests, session
 * views, mesh events and close options. Kept apart from the implementation so adapters, tools,
 * the web panel and the swarm layer can depend on the shapes without importing the class. */

export interface AgentMeshPluginConfig {
  startupLimits?: import('./startup-scheduler.js').StartupLimits;
  warmPoolLimits?: { maxTotal?: number; maxPerAdapter?: number };
  defaultPermissionPolicy?: AcpPermissionPolicy;
  customSpecs?: Record<string, AcpLaunchSpec>;
  /** Omit to follow authenticated DSH peers; an explicit list pins additional hosts. */
  trustedHosts?: string[];
  /** Override config file path (pass null to keep settings in-memory only). */
  configFile?: string | null;
  /** Override the directory that holds swarm state files (defaults to `<config dir>/swarms`). */
  swarmDir?: string;
  /** Optional read-only quota fetcher override for isolated tests. */
  quotaFetcher?: AdapterQuotaFetcher;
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
    permissionPolicy?: AcpPermissionPolicy;
    cwd: string;
    /** MCP entries the caller already requested for this session. */
    existing: McpServer[];
  }): Promise<SessionMcpAttachment | null> | SessionMcpAttachment | null;
  onSessionClosed?(sessionId: string): void;
  /** May authorize one specific attached MCP invocation under a read-only policy. */
  permitsReadOnlyCall?(sessionId: string, request: Parameters<AcpPermissionDecisionHandler>[0]): boolean;
  /** Reserved sessions must be addressed explicitly, never selected by adapter + cwd. */
  isSessionReserved?(sessionId: string): boolean;
}

export interface QuickAskOptions {
  askUser?: import('./native-question.js').NativeQuestionHandler;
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
  /**
   * Caller-scoped key (the panel's `<dshSession>:<adapterId>` pair). Registering it makes the
   * in-flight turn addressable by `cancelPendingAsk`, which is the only way to stop a turn whose
   * ACP session id is not known yet (the very first turn of a conversation).
   */
  requestKey?: string;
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
  signal?: AbortSignal;
  adapterId: string;
  cwd: string;
  workspaceMode?: 'inherit' | 'worktree';
  label?: string;
  baseRef?: string;
  worktreeBaseDir?: string;
  permissionPolicy?: AcpPermissionPolicy;
  onPermissionRequest?: AcpPermissionDecisionHandler;
  mcpServers?: McpServer[];
  resumeSessionId?: string;
  /** See `AcpSessionSpawnOptions.resumeStrategy`; default `load`. */
  resumeStrategy?: 'load' | 'resume-or-load';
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
  phase: 'initializing' | 'ready' | 'running' | 'awaiting_approval' | 'error' | 'closed';
  session: ManagedAcpSession;
  workspaceMode: 'inherit' | 'worktree';
  worktree?: ManagedWorktree;
}

export type StartupSnapshot = ReturnType<import('./startup-scheduler.js').StartupScheduler['stats']> & {
  interactiveWarm: ReturnType<import('./interactive-warm.js').InteractiveWarmCoordinator['stats']>;
};

export type MeshEvent =
  | { type: 'startup_updated'; startup: StartupSnapshot; timestamp: string }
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
      /** Summaries only: a lifecycle event must never carry whole transcripts. */
      bindings: Record<string, SessionBindingSummary>;
      timestamp: string;
    }
  | {
      type: 'capabilities_updated';
      adapterId: string;
      capabilities: AdapterCapabilitySnapshot;
      timestamp: string;
    }
  | {
      type: 'quota_updated';
      adapterId: string;
      quota: AdapterQuotaSnapshot;
      timestamp: string;
    }
  | {
      /**
       * Emitted by `quickAsk` as soon as the target managed session is known (spawned or reused),
       * strictly before `session/prompt` runs. Lets the UI bind `requestKey -> sessionId` in time
       * to receive the first turn's live SSE `turn_event` stream.
       */
      type: 'ask_bound';
      requestKey: string;
      sessionId: string;
      adapterId: string;
      reused: boolean;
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
