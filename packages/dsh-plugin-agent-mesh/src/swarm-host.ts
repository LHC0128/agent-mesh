import type { SwarmPostResult } from '@agent-mesh/swarm';

import type { AgentMeshService } from './service.js';
import type {
  SwarmDetailView,
  SwarmEvent,
  SwarmHostPostInput,
  SwarmRuntime,
  TokenRecord,
} from './swarm-types.js';

/**
 * Narrow facade between `SwarmService` and the extracted swarm modules. The service owns every
 * piece of mutable state and the event sink; modules get this bridge instead of the class instance,
 * so private state stays private and no module imports the service class (only its type).
 */
export interface SwarmHost {
  readonly service: AgentMeshService;
  readonly runtimes: Map<string, SwarmRuntime>;
  readonly tokens: Map<string, TokenRecord>;
  readonly sessionTokens: Map<string, string>;
  readonly swarmDir: string;
  readonly now: () => Date;
  isDisposed(): boolean;
  emit(event: SwarmEvent): void;
  timestamp(): string;
  emitWarning(swarmId: string, message: string): void;
  notifyIdleChanged(): void;
  /**
   * Marks the attention-inbox projection as changed without emitting a board event. Used by
   * host-side bookkeeping whose input lives outside the board (WorktreeGate evidence).
   */
  notifyInboxChanged(): void;
  ensureGateway(): Promise<string>;
  detail(swarmId: string): SwarmDetailView;
  send(swarmId: string, input: SwarmHostPostInput): Promise<SwarmPostResult>;
  waitForMemberIdle(rt: SwarmRuntime, memberName: string): Promise<void>;
}
