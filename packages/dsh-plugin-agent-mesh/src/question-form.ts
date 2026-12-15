import type { CreateElicitationRequest, CreateElicitationResponse } from '@agent-mesh/acp-core';
import type { NativeAnswer, NativeQuestion, NativeQuestionHandler } from './native-question.js';

type Schema = Record<string, unknown>;
type Value = string | string[] | boolean;
type Choice = { label: string; description?: string; value: string | boolean };
interface Field {
  question: NativeQuestion;
  schema: Schema;
  choices: Choice[];
  companion?: string;
  other?: string;
}

function record(value: unknown): value is Schema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function codex(field: Schema): Schema | undefined {
  return record(field._meta) && record(field._meta.codex) ? field._meta.codex : undefined;
}

function choicesFor(field: Schema): Choice[] | undefined {
  if (field.type === 'boolean') return [{ label: '是', value: true }, { label: '否', value: false }];
  const multi = field.type === 'array';
  const items = multi ? field.items : field;
  if (!record(items) || (items.type != null && items.type !== 'string')) return;
  const titled = multi ? items.anyOf : items.oneOf;
  if (titled != null && items.enum != null) return;
  const options = titled ?? items.enum;
  if (options == null && !multi) return [];
  if (!Array.isArray(options) || !options.length) return;
  const choices: Choice[] = [];
  for (const option of options) {
    const entry = titled == null ? { const: option } : option;
    if (!record(entry) || typeof entry.const !== 'string') return;
    // DSH returns the bare label. Preserve the wire constant even when the UI strips its badge.
    const label = (text(entry.title) ?? text(entry.const))?.replace(/\s*[(（](?:recommended|推荐)[)）]$/iu, '').trim();
    if (!label || choices.some((item) => item.label === label || item.value === entry.const)) return;
    const description = text(entry.description);
    choices.push({ label, value: entry.const, ...(description ? { description } : {}) });
  }
  return choices;
}

// Claude and Codex express the native custom input as a second wire property.
// Only fold known pairs, never treat an arbitrary enum as accepting free text.
function pairCompanions(fields: Map<string, Field>, required: Set<string>): void {
  for (const [id, field] of fields) {
    if (field.choices.length || required.has(id) || field.schema.minLength != null || field.schema.maxLength != null) continue;
    const meta = codex(field.schema);
    const note = meta?.role === 'user_note';
    const mainId = note ? text(meta.questionId) : /^(question_\d+)_custom$/.exec(id)?.[1];
    const main = mainId && fields.get(mainId);
    if (!main || !main.choices.length || main.companion || main.schema.type === 'boolean') continue;
    if (note) {
      if (codex(main.schema)?.isOther !== true || !main.choices.some((c) => c.value === 'None of the above')) continue;
      main.other = 'None of the above';
    }
    main.companion = id;
    fields.delete(id);
  }
}

function parseForm(schema: unknown, message: string, source: string) {
  if (!record(schema) || (schema.type != null && schema.type !== 'object') || !record(schema.properties)) return;
  const requiredKeys = schema.required ?? [];
  if (!Array.isArray(requiredKeys) || !requiredKeys.every((key) => typeof key === 'string')) return;
  const required = new Set<string>(requiredKeys);
  const fields = new Map<string, Field>();
  const entries = Object.entries(schema.properties);
  for (const [id, field] of entries) {
    if (!id.trim() || !record(field) || typeof field.type !== 'string' || !['string', 'array', 'boolean'].includes(field.type)) return;
    if (codex(field)?.isSecret || field.format != null || field.pattern != null) return;
    const choices = choicesFor(field);
    if (!choices) return;
    const title = text(field.title);
    const description = text(field.description);
    const prompt = codex(field) ? title : description;
    const question: NativeQuestion = {
      id,
      header: [source, codex(field) ? description : title].filter(Boolean).join(' · '),
      question: prompt ?? (entries.length === 1 && message ? message : title ?? id),
      ...(choices.length ? { options: choices.map(({ value: _value, ...option }) => option) } : {}),
      ...(field.type === 'array' ? { multiSelect: true } : {}),
    };
    fields.set(id, { schema: field, question, choices });
  }
  if (!fields.size || [...required].some((key) => !fields.has(key))) return;
  pairCompanions(fields, required);
  for (const field of fields.values()) {
    const { question } = field;
    if (fields.size === 1 && field.companion && !codex(field.schema)) question.question = message;
    if (message && question.question !== message) question.detail = message;
  }
  return { fields, required };
}

function withinBounds(length: number, min: unknown, max: unknown): boolean {
  return (min == null || (typeof min === 'number' && length >= min)) &&
    (max == null || (typeof max === 'number' && length <= max));
}

function fill(field: Field, answer: NativeAnswer, content: Map<string, Value>): boolean {
  const { schema, choices, companion, other } = field;
  const { selected, id } = answer;
  const custom = text(answer.custom);
  if (!choices.length) {
    if (selected.length || !custom || !withinBounds([...custom].length, schema.minLength, schema.maxLength)) return false;
    content.set(id, custom);
    return true;
  }
  if (custom) {
    if (!companion) return false;
    content.set(companion, custom);
    if (!selected.length && other) content.set(id, other);
  }
  if (!selected.length) return !!custom;
  if (new Set(selected).size !== selected.length) return false;
  const values = selected.map((label) => choices.find((choice) => choice.label === label)?.value);
  if (schema.type === 'array') {
    if (!values.every((v): v is string => typeof v === 'string') || !withinBounds(values.length, schema.minItems, schema.maxItems)) return false;
    content.set(id, values);
  } else {
    if (values.length !== 1 || values[0] === undefined) return false;
    content.set(id, values[0]);
  }
  return true;
}

export async function answerForm(
  params: CreateElicitationRequest,
  ask: NativeQuestionHandler,
  signal: AbortSignal,
  source: string,
): Promise<CreateElicitationResponse> {
  if (signal.aborted) return { action: 'cancel' };
  if (params.mode !== 'form') return { action: 'decline' };
  const form = parseForm(params.requestedSchema, params.message, source);
  if (!form) return { action: 'decline' };
  const { fields, required } = form;
  let answers: NativeAnswer[];
  try {
    answers = await ask([...fields.values()].map((field) => field.question), signal);
  } catch (error) {
    if (signal.aborted) return { action: 'cancel' };
    throw error;
  }
  if (signal.aborted) return { action: 'cancel' };
  const content = new Map<string, Value>();
  for (const answer of answers) {
    const field = fields.get(answer.id);
    if (!field) return { action: 'decline' };
    fields.delete(answer.id);
    if (!answer.selected.length && !text(answer.custom)) continue;
    if (!fill(field, answer, content)) return { action: 'decline' };
  }
  if (!content.size || [...required].some((key) => !content.has(key))) return { action: 'decline' };
  return { action: 'accept', content: Object.fromEntries(content) };
}
