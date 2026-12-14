import { SwarmError, type SwarmGoalActor, type SwarmGoalUpdate, type SwarmRecord } from './contracts.js';

export class SwarmGoalConflictError extends SwarmError {
  constructor(readonly expectedRevision: number, readonly currentRevision: number) {
    super('CONFLICT', `Goal revision conflict: expected ${expectedRevision}, current ${currentRevision}.`);
    this.name = 'SwarmGoalConflictError';
  }
}

const textLimits = { goal: 300, focus: 160, result: 500, reason: 300 };

function invalid(message: string): never {
  throw new SwarmError('INVALID_REQUEST', message);
}

function validRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function goalText(field: keyof typeof textLimits, value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > textLimits[field] || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) {
    invalid(`${field} must be non-empty text of at most ${textLimits[field]} characters.`);
  }
  return text;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Accept a JSON patch, never a supplied actor, original goal or history. */
export function parseSwarmGoalUpdate(input: unknown): SwarmGoalUpdate {
  if (!isObject(input)) invalid('Goal update must be an object.');
  const proto = Object.getPrototypeOf(input);
  if (proto !== null && proto !== Object.prototype) invalid('Goal update must be a plain object.');
  if (!Object.hasOwn(input, 'expectedRevision') || !validRevision(input.expectedRevision)) {
    invalid('expectedRevision must be a non-negative safe integer.');
  }
  const patch: SwarmGoalUpdate = { expectedRevision: input.expectedRevision };
  for (const [key, value] of Object.entries(input)) {
    switch (key) {
      case 'expectedRevision': break;
      case 'goal':
      case 'reason':
        patch[key] = goalText(key, value);
        break;
      case 'focus':
      case 'result':
        patch[key] = value === null ? null : goalText(key, value);
        break;
      case 'locked':
        if (typeof value !== 'boolean') invalid('locked must be a boolean.');
        patch.locked = value;
        break;
      case 'restoreRevision':
        if (!validRevision(value)) invalid('restoreRevision must be a non-negative safe integer.');
        patch.restoreRevision = value;
        break;
      default:
        invalid(`Unknown goal update field: ${key}.`);
    }
  }
  if (patch.goal !== undefined) {
    if (patch.restoreRevision !== undefined) invalid('Cannot combine goal and restoreRevision.');
    if (!patch.reason) invalid('A goal change requires a reason.');
  }
  if (patch.goal === undefined && patch.restoreRevision === undefined && patch.locked === undefined &&
      patch.focus === undefined && patch.result === undefined) {
    invalid('Goal update must specify at least one change.');
  }
  return patch;
}

/** Validate and apply synchronously, before the store yields to checkpoint I/O. */
export function applyGoalUpdate(
  swarm: SwarmRecord,
  actor: SwarmGoalActor,
  input: SwarmGoalUpdate,
  now: () => Date,
): boolean {
  if (swarm.status === 'closed') throw new SwarmError('STATE_CONFLICT', 'Swarm is closed.');
  if (actor !== 'user' && actor !== 'coordinator') {
    throw new SwarmError('SCOPE_DENIED', 'Only the user or coordinator may update the objective.');
  }
  const patch = parseSwarmGoalUpdate(input);
  const current = swarm.objective;
  if (actor === 'coordinator' && (patch.locked !== undefined || patch.restoreRevision !== undefined)) {
    throw new SwarmError('SCOPE_DENIED', 'Only the user may lock, unlock or restore a goal.');
  }
  if (patch.expectedRevision !== current.revision) {
    throw new SwarmGoalConflictError(patch.expectedRevision, current.revision);
  }
  if (actor === 'coordinator' && current.locked && patch.goal !== undefined) {
    throw new SwarmError('SCOPE_DENIED', 'The user has locked the goal. Update focus or result only.');
  }

  let goal = patch.goal ?? swarm.goal;
  if (patch.restoreRevision !== undefined) {
    const restored = patch.restoreRevision === 0
      ? current.originalGoal
      : current.history.find((row) => row.revision === patch.restoreRevision)?.goal;
    if (!restored?.trim()) invalid(`No goal at revision ${patch.restoreRevision}.`);
    goal = restored;
  }
  const changed = goal !== swarm.goal;
  const locked = patch.locked ?? current.locked;
  const focus = patch.focus !== undefined ? patch.focus : changed ? null : current.focus;
  const resetResult = changed || focus !== current.focus;
  const result = patch.result !== undefined ? patch.result : resetResult ? null : current.result;
  if (!resetResult && result === current.result && locked === current.locked) return false;

  const revision = current.revision + 1;
  if (!Number.isSafeInteger(revision)) invalid('Goal revision exhausted.');
  const updatedAt = now().toISOString();
  const stamp = { revision, updatedAt, updatedBy: actor };
  if (changed && goal !== null) {
    const reason = patch.reason ?? `Restored goal revision ${patch.restoreRevision}.`;
    current.history.push({ ...stamp, goal, reason });
  }
  swarm.goal = goal;
  swarm.objective = { ...current, ...stamp, focus, result, locked };
  swarm.updatedAt = updatedAt;
  return true;
}

function validStamp(value: Record<string, unknown>): boolean {
  return (value.updatedBy === 'user' || value.updatedBy === 'coordinator') &&
    typeof value.updatedAt === 'string' && Number.isFinite(Date.parse(value.updatedAt));
}

/** Never recover a lock or a restorable revision by guessing. */
export function validateObjective(swarm: Record<string, unknown>, filePath: string): void {
  const value = swarm.objective;
  const error = `Corrupt swarm state file ${filePath}: invalid swarm.objective`;
  if (!isObject(value) || !validStamp(value) || !validRevision(value.revision) ||
      typeof value.locked !== 'boolean' || !Array.isArray(value.history) ||
      (value.originalGoal !== null && typeof value.originalGoal !== 'string')) {
    invalid(error);
  }
  if (value.focus !== null) goalText('focus', value.focus);
  if (value.result !== null) goalText('result', value.result);
  if (value.revision === 0 && (value.locked || value.focus !== null || value.result !== null ||
      value.updatedBy !== 'user')) invalid(error);
  let lastGoal = value.originalGoal;
  let revision = 0;
  for (const row of value.history) {
    if (!isObject(row) || !validStamp(row) || !validRevision(row.revision) ||
        row.revision <= revision || row.revision > value.revision ||
        typeof row.goal !== 'string' || !row.goal.trim() || row.goal === lastGoal) {
      invalid(`${error}.history`);
    }
    if (row.goal !== value.originalGoal || row.updatedBy !== 'user') goalText('goal', row.goal);
    goalText('reason', row.reason);
    lastGoal = row.goal;
    revision = row.revision;
  }
  if (swarm.goal !== lastGoal) invalid(`${error}: goal and history disagree`);
}
