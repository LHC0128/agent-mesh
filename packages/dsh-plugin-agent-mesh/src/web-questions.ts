import type { CordisLikeContext } from './dsh-bridge.js';
import { createNativeQuestionHandler } from './native-question.js';
import type { AgentMeshService } from './service.js';

/** The authenticated owner selects a binding, never an Agent object or an ambient initiator.
 * A persisted DSH conversation need not be live. Never resume it or pick another Agent. */
export function panelQuestions(
  ctx: CordisLikeContext,
  service: AgentMeshService,
  ownerSignal: AbortSignal | undefined,
  body: Record<string, unknown>,
  sessionId?: string,
  adapterId?: string,
  turnSignal?: AbortSignal,
) {
  const id = body.dshSessionId;
  if (!ownerSignal || ownerSignal.aborted || typeof id !== 'string' || !id || id === '__hero__') return {};
  const binding = service.getBinding(id);
  if (!binding || binding.dshSessionId !== id || binding.adapterId === 'dsh') return {};
  if (adapterId && binding.adapterId !== adapterId) return {};
  if (sessionId && (binding.acpSessionId !== sessionId ||
      service.getSession(sessionId, { includeEvents: false })?.session.adapterId !== binding.adapterId)) return {};
  const agents = ctx.get?.('agents');
  if (!agents || typeof agents !== 'object' || !('get' in agents) || typeof agents.get !== 'function') return {};
  const agent: unknown = agents.get(id);
  if (!agent || typeof agent !== 'object' || !('id' in agent) || agent.id !== id) return {};
  const signal = turnSignal ? AbortSignal.any([ownerSignal, turnSignal]) : ownerSignal;
  const askUser = createNativeQuestionHandler(ctx, { agent, signal });
  return askUser ? { askUser } : {};
}
