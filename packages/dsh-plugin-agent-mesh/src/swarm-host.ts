import type { SwarmPlannedWake, SwarmPostResult } from '@agent-mesh/swarm';

import type { AgentMeshService } from './service.js';
import type { SwarmTokenRegistry } from './swarm-tokens.js';
import type {
  SwarmDetailView,
  SwarmEvent,
  SwarmHostPostInput,
  SwarmRuntime,
} from './swarm-types.js';

/**
 * Narrow facade between `SwarmService` and the extracted swarm modules. The service owns every
 * piece of mutable state and the event sink; modules get this bridge instead of the class instance,
 * so private state stays private and no module imports the service class (only its type).
 * Runtimes are read-only here: only `mountRuntime` / `unmountRuntime` change the live set, and every
 * token goes through the `SwarmTokenRegistry`.
 */
export interface SwarmHost {
  readonly service: AgentMeshService;
  readonly runtimes: ReadonlyMap<string, SwarmRuntime>;
  readonly tokens: SwarmTokenRegistry;
  readonly swarmDir: string;
  readonly now: () => Date;
  /** How long a post waits for its checks before the call is answered (see swarm-deliveries.ts). */
  readonly verifyWaitMs: number;
  /** Makes a fully initialized runtime addressable by its swarm id. */
  mountRuntime(rt: SwarmRuntime): void;
  /** Removes this runtime (and only this one) from the live set. */
  unmountRuntime(rt: SwarmRuntime): void;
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
  /** Starts the parked members among these wakes; returns the wakes that can be scheduled now. */
  startParked(rt: SwarmRuntime, wakes: SwarmPlannedWake[]): SwarmPlannedWake[];
  waitForMemberIdle(rt: SwarmRuntime, memberName: string): Promise<void>;
}
