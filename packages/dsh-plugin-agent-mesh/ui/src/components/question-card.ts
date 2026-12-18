/**
 * Inline card for a DSH native pending question on a Mesh-bound session.
 *
 * The host's own QuestionComposer lives in the same `conversation.composer` chain but renders
 * instead of the transcript container; electing the Mesh takeover for the whole pending
 * interaction keeps the conversation mounted while the external agent waits for an answer.
 * The carrier below is the host's `PendingQuestion` instance passed through the chain owner; it
 * is consumed structurally so this module never imports host client internals.
 */
import type { AmDomEvent, AmNode } from '../ui-types.js';
import { h, React } from '../runtime.js';
import { tr } from '../i18n/index.js';

export interface PendingQuestionOption {
  label: string;
  description?: string;
}

export interface PendingQuestionItem {
  id: string;
  question: string;
  header?: string;
  detail?: string;
  options?: readonly PendingQuestionOption[];
  multiSelect?: boolean;
  intent?: unknown;
}

export interface PendingQuestionAnswerItem {
  id: string;
  selected: string[];
  custom?: string;
}

export interface PendingQuestionAnswer {
  answers: PendingQuestionAnswerItem[];
}

export interface PendingQuestionSnapshot {
  channel?: string;
  closed?: boolean;
  state?: string;
}

export interface PendingQuestionCarrier {
  readonly key?: string;
  readonly questions: readonly PendingQuestionItem[];
  answer(answer: PendingQuestionAnswer): Promise<void>;
  dismiss(): Promise<void>;
  snapshot?(): PendingQuestionSnapshot;
  subscribe?(listener: () => void): () => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isQuestionItem(value: unknown): value is PendingQuestionItem {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || !value.id || typeof value.question !== 'string') return false;
  // Specialized presentations (plan review / approval) stay with the host's own surfaces.
  if (value.intent !== undefined) return false;
  if (value.options === undefined) return true;
  if (!Array.isArray(value.options)) return false;
  return value.options.every((option) => isRecord(option) && typeof option.label === 'string' && option.label.length > 0);
}

/**
 * Narrow a chain `pendingInteraction` to a plain question this panel can render inline.
 * Anything else (other interaction kinds, host-owned plan reviews, malformed carriers) returns
 * null so the composer chain falls through to the host's entry.
 */
export function pendingQuestionOf(value: unknown): PendingQuestionCarrier | null {
  if (!isRecord(value)) return null;
  if (value.kind !== undefined && value.kind !== 'question') return null;
  if (value.review !== undefined) return null;
  if (typeof value.answer !== 'function' || typeof value.dismiss !== 'function') return null;
  const questions = value.questions;
  if (!Array.isArray(questions) || questions.length === 0 || !questions.every(isQuestionItem)) return null;
  const answer = value.answer as (payload: PendingQuestionAnswer) => Promise<void>;
  const dismiss = value.dismiss as () => Promise<void>;
  const snapshot = typeof value.snapshot === 'function' ? (value.snapshot as () => PendingQuestionSnapshot) : undefined;
  const subscribe = typeof value.subscribe === 'function' ? (value.subscribe as (listener: () => void) => () => void) : undefined;
  return {
    ...(typeof value.key === 'string' ? { key: value.key } : {}),
    questions: questions as readonly PendingQuestionItem[],
    answer: (payload) => answer.call(value, payload),
    dismiss: () => dismiss.call(value),
    ...(snapshot ? { snapshot: () => snapshot.call(value) } : {}),
    ...(subscribe ? { subscribe: (listener: () => void) => subscribe.call(value, listener) } : {}),
  };
}

interface QuestionDraft {
  selected: string[];
  custom: string;
  skipped: boolean;
}

function emptyDrafts(questions: readonly PendingQuestionItem[]): QuestionDraft[] {
  return questions.map(() => ({ selected: [], custom: '', skipped: false }));
}

export function PendingQuestionCard(props: { question: PendingQuestionCarrier }): AmNode {
  const question = props.question;
  const items = question.questions;
  const [drafts, setDrafts] = React.useState<QuestionDraft[]>(() => emptyDrafts(items));
  const [busy, setBusy] = React.useState('');
  const [error, setError] = React.useState('');
  const [, setRevision] = React.useState(0);

  React.useEffect(() => {
    setDrafts(emptyDrafts(question.questions));
    setBusy('');
    setError('');
  }, [question]);

  React.useEffect(() => {
    if (typeof question.subscribe !== 'function') return undefined;
    return question.subscribe(() => setRevision((value) => value + 1));
  }, [question]);

  const snapshot = typeof question.snapshot === 'function' ? question.snapshot() : undefined;
  const closed = snapshot?.closed === true;
  // A card can exist for a beat before its answer channel attaches; mirror the host flow and
  // refuse to submit while the carrier reports no channel.
  const canSubmit = snapshot?.channel !== 'none';
  const locked = busy !== '' || closed;
  const currentDrafts = items.map((_, index) => drafts[index] || { selected: [], custom: '', skipped: false });

  const choose = (questionIndex: number, item: PendingQuestionItem, label: string): void => {
    setDrafts((prev) => {
      const base = emptyDrafts(items);
      const next = items.map((_, index) => prev[index] || base[index]);
      const draft = next[questionIndex];
      if (item.multiSelect === true) {
        const selected = draft.selected.includes(label)
          ? draft.selected.filter((value) => value !== label)
          : [...draft.selected, label];
        next[questionIndex] = { ...draft, selected, skipped: false };
      } else {
        next[questionIndex] = { ...draft, selected: [label], custom: '', skipped: false };
      }
      return next;
    });
    setError('');
  };

  const setCustom = (questionIndex: number, item: PendingQuestionItem, custom: string): void => {
    setDrafts((prev) => {
      const base = emptyDrafts(items);
      const next = items.map((_, index) => prev[index] || base[index]);
      const draft = next[questionIndex];
      next[questionIndex] = {
        ...draft,
        custom,
        skipped: false,
        selected: item.multiSelect === true || custom.trim() === '' ? draft.selected : [],
      };
      return next;
    });
    setError('');
  };

  const skipQuestion = (questionIndex: number): void => {
    setDrafts((prev) => {
      const base = emptyDrafts(items);
      const next = items.map((_, index) => prev[index] || base[index]);
      next[questionIndex] = { selected: [], custom: '', skipped: true };
      return next;
    });
    setError('');
  };

  const submit = (): void => {
    if (currentDrafts.some((draft) => !draft.skipped && draft.selected.length === 0 && draft.custom.trim() === '')) {
      setError(tr('chat.questionIncomplete'));
      return;
    }
    const answers: PendingQuestionAnswerItem[] = items.map((item, index) => {
      const draft = currentDrafts[index];
      if (draft.skipped) return { id: item.id, selected: [] };
      const custom = draft.custom.trim();
      return {
        id: item.id,
        selected: custom === '' || item.multiSelect === true ? draft.selected : [],
        ...(custom === '' ? {} : { custom }),
      };
    });
    if (!canSubmit) {
      setError(tr('chat.questionUnavailable'));
      return;
    }
    setBusy('answer');
    setError('');
    void Promise.resolve(question.answer({ answers })).catch((cause: unknown) => {
      setBusy('');
      setError(cause instanceof Error ? cause.message : String(cause));
    });
  };

  const cancel = (): void => {
    setBusy('cancel');
    setError('');
    void Promise.resolve(question.dismiss()).catch((cause: unknown) => {
      setBusy('');
      setError(cause instanceof Error ? cause.message : String(cause));
    });
  };

  return h(
    'div',
    { className: 'am-question-card', role: 'group', 'aria-label': tr('chat.questionAwaiting'), 'data-question-key': question.key || '' },
    ...items.map((item, questionIndex) => {
      const draft = currentDrafts[questionIndex];
      const options = item.options || [];
      return h(
        'div',
        { key: item.id || String(questionIndex), className: 'am-question-item' },
        h(
          'div',
          { className: 'am-question-head' },
          h('span', { className: 'am-question-eyebrow' }, item.header || tr('chat.questionAwaiting')),
          draft.skipped
            ? h('span', { className: 'am-question-skipped' }, tr('chat.questionSkipped'))
            : h(
                'button',
                {
                  type: 'button',
                  className: 'am-question-skip',
                  disabled: locked,
                  onClick: () => skipQuestion(questionIndex),
                },
                tr('chat.questionSkip'),
              ),
        ),
        h('div', { className: 'am-question-title' }, item.question),
        item.detail ? h('div', { className: 'am-question-detail' }, item.detail) : null,
        options.length > 0
          ? h(
              'div',
              { className: 'am-question-options', role: item.multiSelect === true ? 'group' : 'radiogroup' },
              ...options.map((option, optionIndex) => {
                const selected = draft.selected.includes(option.label);
                return h(
                  'button',
                  {
                    key: `${option.label}-${String(optionIndex)}`,
                    type: 'button',
                    className: 'am-question-option',
                    'data-selected': String(selected),
                    role: item.multiSelect === true ? 'checkbox' : 'radio',
                    'aria-checked': selected,
                    'aria-label': option.label,
                    disabled: locked,
                    onClick: () => choose(questionIndex, item, option.label),
                  },
                  h('span', { className: 'am-question-mark', 'aria-hidden': true }, selected ? '✓' : ''),
                  h(
                    'span',
                    { className: 'am-question-option-copy' },
                    h('span', { className: 'am-question-option-label' }, option.label),
                    option.description ? h('span', { className: 'am-question-option-desc' }, option.description) : null,
                  ),
                );
              }),
            )
          : null,
        h('input', {
          type: 'text',
          className: 'am-question-custom',
          value: draft.custom,
          disabled: locked,
          placeholder: options.length > 0 ? tr('chat.questionOther') : tr('chat.questionPlaceholder'),
          'aria-label': item.question,
          onChange: (event: AmDomEvent) => setCustom(questionIndex, item, event.target.value),
        }),
      );
    }),
    h(
      'div',
      { className: 'am-question-actions am-ctrl-group' },
      error ? h('span', { className: 'am-question-error', role: 'alert' }, error) : null,
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          disabled: locked,
          onClick: cancel,
        },
        tr('common.cancel'),
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny primary',
          disabled: locked || !canSubmit,
          onClick: submit,
        },
        busy === 'answer' ? tr('chat.questionSubmitting') : tr('chat.questionSubmit'),
      ),
    ),
  );
}
