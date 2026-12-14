import type { SwarmMcpToolDefinition } from './server.js';

export interface SwarmMcpUpdateGoalInput {
  expectedRevision: number;
  goal?: string;
  focus?: string | null;
  result?: string | null;
  reason?: string;
}

export const UPDATE_GOAL_TOOL = {
  name: 'swarm_update_goal',
  description:
    'Coordinator only. Send only changes: goal with reason for user scope changes, focus for the current stage, or result for delivery evidence (does not close the swarm). Use the current revision from swarm_status. Clear focus or result with null.',
  inputSchema: {
    type: 'object',
    properties: {
      expectedRevision: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
      goal: { type: 'string', minLength: 1, maxLength: 300 },
      focus: { type: ['string', 'null'], minLength: 1, maxLength: 160 },
      result: { type: ['string', 'null'], minLength: 1, maxLength: 500 },
      reason: { type: 'string', minLength: 1, maxLength: 300 },
    },
    required: ['expectedRevision'],
    additionalProperties: false,
  },
} satisfies SwarmMcpToolDefinition;

export function parseGoalUpdate(args: Record<string, unknown>): SwarmMcpUpdateGoalInput {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('swarm_update_goal arguments must be an object.');
  }
  const { properties } = UPDATE_GOAL_TOOL.inputSchema;
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(properties, key)) throw new Error(`Unexpected goal update field "${key}".`);
  }
  const expectedRevision = Object.hasOwn(args, 'expectedRevision') ? args.expectedRevision : undefined;
  if (typeof expectedRevision !== 'number' || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
    throw new Error('"expectedRevision" must be a non-negative safe integer.');
  }
  const input: SwarmMcpUpdateGoalInput = { expectedRevision };
  for (const key of ['goal', 'focus', 'result', 'reason'] as const) {
    if (!Object.hasOwn(args, key)) continue;
    const value = args[key];
    if (value === null && (key === 'focus' || key === 'result')) {
      input[key] = null;
      continue;
    }
    const { maxLength } = properties[key];
    if (typeof value !== 'string' || !value.trim() || value.length > maxLength) {
      throw new Error(`"${key}" must be a non-empty string of at most ${maxLength} characters.`);
    }
    input[key] = value.trim();
  }
  if (input.goal !== undefined && input.reason === undefined) {
    throw new Error('"reason" is required when setting "goal".');
  }
  if (input.goal === undefined && input.focus === undefined && input.result === undefined) {
    throw new Error('Set at least one of goal, focus or result.');
  }
  return input;
}
