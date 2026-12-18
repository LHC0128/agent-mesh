import type {
  AgentCapabilities,
  AvailableCommand,
  CreateElicitationRequest,
  CreateElicitationResponse,
  Implementation,
  McpServer,
  PermissionOption,
  PlanEntry,
  ProtocolVersion,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionConfigOption,
  SessionModeState,
  SessionNotification,
  StopReason,
  ToolCallContent,
  Usage,
} from '@agentclientprotocol/sdk';
import type { AcpTurnEvent } from './events.js';

export type AcpAgentId = 'dsh' | 'qoder' | 'antigravity' | 'codex' | 'claude' | 'minimax' | 'opencode' | 'pi' | (string & {});

export type AcpAdapterTier = 'native-acp' | 'official-acp-adapter' | 'shim';

export type AcpStartupStage =
  | 'connect'
  | 'initialize'
  | 'session/new'
  | 'session/load'
  | 'session/resume';

export interface AcpLaunchSpec {
  id: AcpAgentId;
  title: string;
  tier: AcpAdapterTier;
  command: string;
  args: string[];
  /** Merged over inherited process.env; never strips HOME/USERPROFILE/APPDATA. */
  env?: Record<string, string>;
  notes?: string;
}

export type AcpPermissionPolicy = 'auto_allow' | 'read_only' | 'deny_all' | 'ask_user';

export type AcpElicitationHandler = (
  params: CreateElicitationRequest,
  signal: AbortSignal,
) => Promise<CreateElicitationResponse>;

export type AcpPermissionDecisionHandler = (
  request: RequestPermissionRequest,
) => Promise<RequestPermissionResponse>;

export type AcpSessionUpdateListener = (notification: SessionNotification) => void;

export type AcpTurnEventListener = (event: AcpTurnEvent) => void;

/** A best-effort failure (observer, teardown, cleanup) reported by the ACP kernel. */
export interface AcpDiagnosticEvent {
  /** Stable, dot-separated origin of the failure, e.g. "connection.session-close". */
  scope: string;
  error: unknown;
  /** ISO-8601 timestamp of the moment the failure was reported. */
  timestamp: string;
}

export type AcpDiagnosticListener = (event: AcpDiagnosticEvent) => void;

export interface AcpModelState {
  availableModels?: Array<{
    modelId: string;
    name?: string;
    description?: string;
  }>;
  currentModelId?: string;
  [key: string]: unknown;
}

export interface AcpCursorCapabilities {
  fork?: Record<string, unknown> | null;
  rewind?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface AcpSessionCursor {
  cursorId: string;
  capabilities?: AcpCursorCapabilities;
  anchor?: unknown;
  updatedAt: string;
}

export interface AcpNewSessionResult {
  sessionId: string;
  modes?: SessionModeState | null;
  models?: AcpModelState | null;
  configOptions?: SessionConfigOption[] | null;
  _meta?: Record<string, unknown> | null;
}

export type AcpLoadSessionResult = AcpNewSessionResult;
export type AcpResumeSessionResult = AcpNewSessionResult;
export type AcpForkSessionResult = AcpNewSessionResult;

export interface AcpSteerOptions {
  content?: AcpPromptContent[];
  idleBehavior?: 'promptRequired';
}

export interface AcpSteerResult {
  outcome: 'injected' | 'startedNewTurn' | 'promptRequired';
  reason?: string;
  _meta?: Record<string, unknown> | null;
}

export interface AcpSetModeResult {
  _meta?: Record<string, unknown> | null;
}

export interface AcpSetConfigOptionResult {
  configOptions: SessionConfigOption[];
  _meta?: Record<string, unknown> | null;
}

export interface AcpPromptResult {
  stopReason: StopReason;
  _meta?: Record<string, unknown> | null;
}

export interface AcpTurnToolCall {
  toolCallId: string;
  title: string;
  kind?: string;
  status?: string;
}

/** Extra prompt blocks sent next to the text block of a `session/prompt` turn. */
export type AcpPromptContent =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string; uri?: string }
  | { type: 'resource_link'; uri: string; name: string; mimeType?: string; size?: number }
  | {
      type: 'resource';
      resource: { uri: string; mimeType?: string; text?: string; blob?: string };
    };

export interface AcpUsageSnapshot {
  /** Tokens currently in context. */
  used: number;
  /** Total context window size in tokens. */
  size: number;
  cost?: { amount: number; currency: string } | null;
  updatedAt: string;
}

export interface AcpPromptTurnOptions {
  signal?: AbortSignal;
  onElicitation?: AcpElicitationHandler;
  onEvent?: AcpTurnEventListener;
  content?: AcpPromptContent[];
  /**
   * Opt in to collecting every turn event into `result.events`. Off by default:
   * a long turn accumulates events without bound and most callers only need
   * `text` / `thoughts` / `toolCalls` or the `onEvent` stream.
   */
  collectEvents?: boolean;
}

export interface AcpPromptTurnResult {
  stopReason: StopReason;
  text: string;
  thoughts: string;
  toolCalls: AcpTurnToolCall[];
  /** Present only when the turn was started with `collectEvents: true`. */
  events?: AcpTurnEvent[];
  usage?: Usage | null;
  _meta?: Record<string, unknown> | null;
}

export interface AcpConnectionOptions {
  cwd: string;
  enableElicitation?: boolean;
  permissionPolicy?: AcpPermissionPolicy;
  onPermissionRequest?: AcpPermissionDecisionHandler;
  onSessionUpdate?: AcpSessionUpdateListener;
  requestTimeoutMs?: number;
  /** Receives best-effort teardown/observer failures; omitted keeps them silent. */
  onDiagnostic?: AcpDiagnosticListener;
}

export interface AcpProbeOptions {
  cwd?: string;
  /** Time to wait after session/new for async available_commands_update frames. */
  commandWaitMs?: number;
  /** Per-RPC timeout during probe. */
  timeoutMs?: number;
  /** Receives teardown/cleanup failures; omitted keeps them silent. */
  onDiagnostic?: AcpDiagnosticListener;
}

export interface AcpProbeReport {
  id: string;
  title: string;
  tier: AcpAdapterTier;
  command: string;
  args: string[];
  cwd: string;
  ok: boolean;
  durationMs: number;
  protocolVersion?: ProtocolVersion;
  agentInfo?: Implementation | null;
  agentCapabilities?: AgentCapabilities;
  sessionId?: string;
  modes?: SessionModeState | null;
  models?: AcpModelState | null;
  configOptions?: SessionConfigOption[] | null;
  availableCommands?: AvailableCommand[];
  initMeta?: Record<string, unknown> | null;
  sessionMeta?: Record<string, unknown> | null;
  stderrTail?: string;
  error?: {
    code?: number | string;
    message: string;
  };
}

export type {
  AgentCapabilities,
  AvailableCommand,
  CreateElicitationRequest,
  CreateElicitationResponse,
  Implementation,
  McpServer,
  PermissionOption,
  PlanEntry,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionConfigOption,
  SessionModeState,
  SessionNotification,
  StopReason,
  ToolCallContent,
  Usage,
};
