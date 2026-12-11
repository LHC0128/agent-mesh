import type {
  AgentCapabilities,
  AvailableCommand,
  Implementation,
  McpServer,
  PermissionOption,
  ProtocolVersion,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionConfigOption,
  SessionModeState,
  SessionNotification,
  StopReason,
} from '@agentclientprotocol/sdk';
import type { AcpTurnEvent } from './events.js';

export type AcpAgentId = 'dsh' | 'qoder' | 'antigravity' | 'codex' | 'claude' | (string & {});

export type AcpAdapterTier = 'native-acp' | 'official-acp-adapter' | 'shim';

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

export type AcpPermissionDecisionHandler = (
  request: RequestPermissionRequest,
) => Promise<RequestPermissionResponse>;

export type AcpSessionUpdateListener = (notification: SessionNotification) => void;

export type AcpTurnEventListener = (event: AcpTurnEvent) => void;

export interface AcpModelState {
  availableModels?: Array<{
    modelId: string;
    name?: string;
    description?: string;
  }>;
  currentModelId?: string;
  [key: string]: unknown;
}

export interface AcpNewSessionResult {
  sessionId: string;
  modes?: SessionModeState | null;
  models?: AcpModelState | null;
  configOptions?: SessionConfigOption[] | null;
  _meta?: Record<string, unknown> | null;
}

export type AcpLoadSessionResult = AcpNewSessionResult;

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

export interface AcpPromptTurnOptions {
  signal?: AbortSignal;
  onEvent?: AcpTurnEventListener;
}

export interface AcpPromptTurnResult {
  stopReason: StopReason;
  text: string;
  thoughts: string;
  toolCalls: AcpTurnToolCall[];
  events: AcpTurnEvent[];
  _meta?: Record<string, unknown> | null;
}

export interface AcpConnectionOptions {
  cwd: string;
  permissionPolicy?: AcpPermissionPolicy;
  onPermissionRequest?: AcpPermissionDecisionHandler;
  onSessionUpdate?: AcpSessionUpdateListener;
  requestTimeoutMs?: number;
}

export interface AcpProbeOptions {
  cwd?: string;
  /** Time to wait after session/new for async available_commands_update frames. */
  commandWaitMs?: number;
  /** Per-RPC timeout during probe. */
  timeoutMs?: number;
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
  Implementation,
  McpServer,
  PermissionOption,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionConfigOption,
  SessionModeState,
  SessionNotification,
  StopReason,
};
