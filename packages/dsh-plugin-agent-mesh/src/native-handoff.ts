/**
 * Handing an Agent Mesh conversation back to native DSH. The external Agent's turns are not
 * replayed as DSH messages (that would forge DSH's history); they enter the next DSH turn once,
 * as a source-attributed context message that DSH's own chat renders as a "context injection"
 * row, the same way DSH shows its runtime and time context.
 */
import { randomUUID } from 'node:crypto';
import type { HandoffBundle } from './handoff.js';

/** Durable source kind DSH shows as the row's producer. */
export const NATIVE_HANDOFF_SOURCE_KIND = 'agent-mesh';
/** DSH bounds a `notice` summary to this many characters. */
const SUMMARY_MAX_CHARS = 120;

interface StagedHandoff {
  bundle: HandoffBundle;
  summary: string;
}

/** Handoffs waiting for their native DSH session's next turn, keyed by DSH session id. */
export class NativeHandoffStage {
  private readonly staged = new Map<string, StagedHandoff>();

  stage(dshSessionId: string, bundle: HandoffBundle, summary: string): void {
    const text = summary.trim() || `${bundle.sourceAdapterId} · ${bundle.messageCount}`;
    this.staged.set(dshSessionId, {
      bundle,
      summary: text.length <= SUMMARY_MAX_CHARS ? text : `${text.slice(0, SUMMARY_MAX_CHARS - 1)}…`,
    });
  }

  cancel(dshSessionId: string): boolean {
    return this.staged.delete(dshSessionId);
  }

  peek(dshSessionId: string): HandoffBundle | undefined {
    return this.staged.get(dshSessionId)?.bundle;
  }

  /** Removes and returns the staged handoff: it enters exactly one turn. */
  take(dshSessionId: string): StagedHandoff | undefined {
    const staged = this.staged.get(dshSessionId);
    this.staged.delete(dshSessionId);
    return staged;
  }
}

/** The slice of DSH's `UserMessage` this module produces. */
export interface NativeContextMessage {
  readonly id: string;
  readonly role: 'user';
  readonly content: ReadonlyArray<{ readonly type: 'text'; readonly text: string }>;
  readonly source: {
    readonly kind: typeof NATIVE_HANDOFF_SOURCE_KIND;
    readonly form: 'notice';
    readonly summary: string;
    readonly handoffId: string;
    readonly sourceAdapterId: string;
    readonly sourceSessionId: string;
    readonly messageCount: number;
  };
}

export function nativeHandoffMessage(staged: StagedHandoff): NativeContextMessage {
  const { bundle, summary } = staged;
  const message: NativeContextMessage = {
    id: randomUUID(),
    role: 'user',
    content: [Object.freeze({ type: 'text', text: bundle.promptBlock })],
    source: Object.freeze({
      kind: NATIVE_HANDOFF_SOURCE_KIND,
      form: 'notice',
      summary,
      handoffId: bundle.id,
      sourceAdapterId: bundle.sourceAdapterId,
      sourceSessionId: bundle.sourceSessionId,
      messageCount: bundle.messageCount,
    }),
  };
  return Object.freeze({ ...message, content: Object.freeze([...message.content]) });
}

type PreStepDecision = { kind: 'reject' } | { kind: 'enter'; messages: unknown[]; [key: string]: unknown };

interface PreStepPayload {
  agent: { session: { id: string } };
  step: number;
  signal: AbortSignal;
}

/** The DSH `agents` context: only the pre-step hook is used. */
export interface DshAgentsContext {
  on(
    event: 'agent/pre-step',
    handler: (payload: PreStepPayload, next: () => Promise<PreStepDecision>) => Promise<PreStepDecision>,
    options?: { prepend?: boolean },
  ): () => void;
}

export function isDshAgentsContext(value: unknown): value is DshAgentsContext {
  return Boolean(value && typeof (value as { on?: unknown }).on === 'function');
}

/** Appends a staged handoff to the first step of its session's next native DSH turn. */
export function registerNativeHandoffInjection(ctx: DshAgentsContext, stage: NativeHandoffStage): Array<() => void> {
  const dispose = ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next();
    if (decision.kind !== 'enter' || payload.signal.aborted || payload.step !== 1) return decision;
    const staged = stage.take(payload.agent.session.id);
    if (!staged) return decision;
    return { ...decision, messages: [...decision.messages, nativeHandoffMessage(staged)] };
  }, { prepend: true });
  return [dispose];
}
