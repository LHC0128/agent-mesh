/**
 * @agent-mesh/wire: the one home for data-boundary helpers every package needs (type guards,
 * error text, JSON input). Leaf package with no dependencies and no Node types, so it can be used
 * from any layer. Re-defining these helpers elsewhere is rejected by dup/canonical-helper.
 */
export { isRecord, parseJson, trimToUndefined } from './guards.js';
export { describeFsError, errorCode, errorMessage } from './errors.js';
export { assertMatchesSchema, dropNullOptionals, schemaErrors, type JsonSchema, type SchemaOptions } from './json-schema.js';
export { onSettled } from './promises.js';
