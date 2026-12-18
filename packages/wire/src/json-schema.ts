/**
 * Validates tool arguments against the JSON Schema the tool advertises, so the advertised schema
 * is the contract instead of documentation. Hand-written per-field parsers drifted from their
 * schemas (floats accepted for integers, unknown keys dropped, wrong-typed filters ignored);
 * checking every call against the one declared schema closes that gap for every tool at once.
 *
 * Supported subset (what MCP tool schemas here use): type (or a type list), enum, minimum,
 * maximum, minLength, maxLength, pattern, items, minItems, maxItems, properties, required,
 * additionalProperties: false.
 *
 * Fail-closed by default: `null` is only valid where the schema's type allows it. A caller may opt
 * in to `nullAsOmitted` for tools whose optional fields historically treated null as "not set";
 * never for tools where null carries meaning (e.g. "clear this field").
 */
import { isRecord } from './guards.js';

export interface JsonSchema {
  type?: string | readonly string[];
  enum?: readonly unknown[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  items?: JsonSchema;
  minItems?: number;
  maxItems?: number;
  properties?: Readonly<Record<string, JsonSchema>>;
  required?: readonly string[];
  additionalProperties?: boolean;
  description?: string;
  default?: unknown;
}

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
}

function typeMatches(expected: string, actual: string): boolean {
  return expected === actual || (expected === 'number' && actual === 'integer');
}

export interface SchemaOptions {
  /** Optional properties sent as null count as omitted (unless their schema allows null). */
  nullAsOmitted?: boolean;
}

function check(schema: JsonSchema, value: unknown, at: string, errors: string[], options: SchemaOptions): void {
  const actual = typeOf(value);
  if (schema.type !== undefined) {
    const allowed = typeof schema.type === 'string' ? [schema.type] : schema.type;
    if (!allowed.some((type) => typeMatches(type, actual))) {
      errors.push(`${at} must be ${allowed.join(' or ')} (got ${actual})`);
      return;
    }
  }
  if (actual === 'number' && !Number.isFinite(value as number)) {
    errors.push(`${at} must be a finite number`);
    return;
  }
  if (schema.enum !== undefined && !schema.enum.includes(value)) {
    errors.push(`${at} must be one of ${schema.enum.map((v) => JSON.stringify(v)).join(', ')}`);
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${at} must be >= ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${at} must be <= ${schema.maximum}`);
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push(`${at} must have at least ${schema.minLength} character(s)`);
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      errors.push(`${at} must have at most ${schema.maxLength} characters`);
    }
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, 'u').test(value)) {
      errors.push(`${at} must match /${schema.pattern}/`);
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${at} must have at least ${schema.minItems} item(s)`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${at} must have at most ${schema.maxItems} items`);
    const items = schema.items;
    if (items) value.forEach((item, index) => check(items, item, `${at}[${index}]`, errors, options));
  }
  if (isRecord(value) && (schema.properties || schema.required || schema.additionalProperties === false)) {
    const properties = schema.properties ?? {};
    const required = schema.required ?? [];
    for (const key of required) {
      if (value[key] === undefined) errors.push(`${at}.${key} is required`);
    }
    for (const [key, item] of Object.entries(value)) {
      // Own keys only: '__proto__' / 'constructor' must not resolve through Object.prototype.
      const propertySchema = Object.prototype.hasOwnProperty.call(properties, key) ? properties[key] : undefined;
      if (!propertySchema) {
        if (schema.additionalProperties === false) {
          const accepted = Object.keys(properties);
          errors.push(`${at}.${key} is not an accepted field (accepted: ${accepted.length ? accepted.join(', ') : 'none'})`);
        }
        continue;
      }
      if (item === undefined) continue;
      if (options.nullAsOmitted && item === null && !required.includes(key) && !allowsNull(propertySchema)) continue;
      check(propertySchema, item, `${at}.${key}`, errors, options);
    }
  }
}

function allowsNull(schema: JsonSchema): boolean {
  return schema.type === 'null' || (Array.isArray(schema.type) && schema.type.includes('null'));
}

/** Every violation of `schema` by `value`, as readable messages (empty when valid). */
export function schemaErrors(schema: JsonSchema, value: unknown, label = 'arguments', options: SchemaOptions = {}): string[] {
  const errors: string[] = [];
  check(schema, value, label, errors, options);
  return errors;
}

/** Throws one error listing every violation, so a caller can fix all fields in one retry. */
export function assertMatchesSchema(schema: JsonSchema, value: unknown, label = 'arguments', options: SchemaOptions = {}): void {
  const errors = schemaErrors(schema, value, label, options);
  if (errors.length > 0) throw new Error(`Invalid ${label}: ${errors.join('; ')}.`);
}

/** Copy of `value` without optional null properties (for nullAsOmitted callers, see module doc). */
export function dropNullOptionals(schema: JsonSchema, value: Record<string, unknown>): Record<string, unknown> {
  const required = schema.required ?? [];
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    const property =
      schema.properties && Object.prototype.hasOwnProperty.call(schema.properties, key) ? schema.properties[key] : undefined;
    if (item === null && !required.includes(key) && !(property && allowsNull(property))) continue;
    out[key] = item;
  }
  return out;
}
