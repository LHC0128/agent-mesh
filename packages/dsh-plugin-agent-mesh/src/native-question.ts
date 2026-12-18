export interface NativeQuestion {
  id: string;
  question: string;
  header?: string;
  detail?: string;
  options?: { label: string; description?: string }[];
  multiSelect?: boolean;
}

export interface NativeAnswer {
  id: string;
  selected: string[];
  custom?: string;
}

export type NativeQuestionHandler = (
  questions: NativeQuestion[],
  signal: AbortSignal,
) => Promise<NativeAnswer[]>;

export interface NativeQuestionContext {
  get?(key: 'userQuestions'): unknown;
}

interface QuestionService {
  ask(request: { agent: object; signal: AbortSignal; questions: NativeQuestion[] }): Promise<unknown>;
}

function isQuestionService(value: unknown): value is QuestionService {
  return typeof value === 'object' && value !== null && 'ask' in value && typeof value.ask === 'function';
}

// Only ordinary questions: never forward an adapter-supplied approval or plan-review intent.
function ordinaryQuestion({ id, question, header, detail, options, multiSelect }: NativeQuestion): NativeQuestion {
  return {
    id,
    question,
    ...(header !== undefined && { header }),
    ...(detail !== undefined && { detail }),
    ...(options && {
      options: options.map(({ label, description }) =>
        description === undefined ? { label } : { label, description }),
    }),
    ...(multiSelect !== undefined && { multiSelect }),
  };
}

function isAnswer(item: unknown): item is NativeAnswer {
  return typeof item === 'object' && item !== null &&
    'id' in item && typeof item.id === 'string' &&
    'selected' in item && Array.isArray(item.selected) &&
    item.selected.every(label => typeof label === 'string') &&
    (!('custom' in item) || item.custom === undefined || typeof item.custom === 'string');
}

function readAnswers(result: unknown, questions: NativeQuestion[]): NativeAnswer[] {
  if (!result || typeof result !== 'object' || !('answers' in result) || !Array.isArray(result.answers)) {
    throw new Error('Invalid DSH userQuestions response');
  }
  const pending = new Map(questions.map(question => [question.id, question]));
  const answers = new Map<string, NativeAnswer>();
  const batch: unknown[] = result.answers;
  for (const item of batch) {
    if (!isAnswer(item)) throw new Error('Malformed DSH userQuestions answer');
    const question = pending.get(item.id);
    if (!question ||
        (!question.multiSelect && (item.selected.length > 1 || (item.selected.length && item.custom))) ||
        new Set(item.selected).size !== item.selected.length ||
        item.selected.some(label => !question.options?.some(option => option.label === label))) {
      throw new Error('Invalid DSH userQuestions answer');
    }
    pending.delete(question.id);
    answers.set(question.id, {
      id: question.id,
      selected: [...item.selected],
      ...(item.custom !== undefined && { custom: item.custom }),
    });
  }
  if (pending.size) throw new Error('Incomplete DSH userQuestions answers');
  return questions.map(question => {
    const answer = answers.get(question.id);
    if (!answer) throw new Error('Incomplete DSH userQuestions answers');
    return answer;
  });
}

/** Scope the blocking ask to this invocation. DSH authenticates the exact live Agent instance. */
export function createNativeQuestionHandler(
  ctx: NativeQuestionContext,
  exec: { agent?: object; signal: AbortSignal },
): NativeQuestionHandler | undefined {
  const { agent, signal: owner } = exec;
  if (!agent) return undefined;
  const service = ctx.get?.('userQuestions');
  if (!isQuestionService(service)) return undefined;
  return async (questions, request) => {
    const signal = AbortSignal.any([owner, request]);
    signal.throwIfAborted();
    if (!questions.length || new Set(questions.map(q => q.id)).size !== questions.length) {
      throw new Error('Expected a nonempty question batch with distinct IDs');
    }
    const result = await service.ask({ agent, signal, questions: questions.map(ordinaryQuestion) });
    signal.throwIfAborted();
    return readAnswers(result, questions);
  };
}
