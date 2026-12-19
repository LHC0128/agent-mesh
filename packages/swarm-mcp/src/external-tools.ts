/**
 * Tool surface for an external coordinator: a CLI outside Agent Mesh (Claude Code, Codex,
 * Antigravity…) that drives a swarm through MCP instead of being an ACP session of the mesh.
 *
 * The board semantics are the same as for a mesh coordinator. Only the wake path differs: the
 * mesh cannot prompt an external CLI, so replies are queued and collected with `swarm_wait`
 * (a bounded long poll) instead of "end your turn and get woken".
 */

export interface SwarmMcpWaitInput {
  /** Seconds to hold the call open when nothing is queued yet (clamped to 1..50). */
  timeout_seconds?: number;
}

/** Upper bound of one `swarm_wait` hold: below the 60s tool timeout common MCP clients use. */
export const SWARM_WAIT_MAX_SECONDS = 50;
export const SWARM_WAIT_DEFAULT_SECONDS = 45;

export const WAIT_TOOL_NAME = 'swarm_wait';

export const WAIT_TOOL_DESCRIPTION =
  'External coordinators only. Collect replies addressed to you (worker results, questions, blockers, wake="all" batch completions). ' +
  'Returns at once when something is queued; otherwise holds up to timeout_seconds. status="delivered" carries the messages; ' +
  'status="timeout" means members are still working (call swarm_wait again, or do other work first); ' +
  'status="idle" means nothing is in flight, so nothing will arrive until you post or spawn again. ' +
  'blockedOnApproval lists members waiting for the user to approve a tool call in the Agent Mesh panel: tell the user.';

export const WAIT_TOOL_SCHEMA = {
  type: 'object' as const,
  properties: {
    timeout_seconds: {
      type: 'integer',
      minimum: 1,
      maximum: SWARM_WAIT_MAX_SECONDS,
      description: `Seconds to hold when nothing is queued (default ${SWARM_WAIT_DEFAULT_SECONDS}, max ${SWARM_WAIT_MAX_SECONDS}).`,
    },
  },
  additionalProperties: false as const,
};

/**
 * Descriptions that replace the mesh-coordinator wording for the external view. The mesh wording
 * says "end your turn, you will be woken": an external CLI that ends its turn is simply done.
 */
export const EXTERNAL_TOOL_DESCRIPTIONS: Readonly<Record<string, string>> = Object.freeze({
  swarm_status:
    'Show your Agent Mesh swarm: goal, roster with states, board head and remaining wake budget. Before your first swarm_spawn it lists the adapters you can spawn and your permission ceiling.',
  swarm_post:
    'Append a message to the shared swarm board. Mention member names to wake them asynchronously. wake="each" (default) queues each reply for you; wake="all" on every dispatch since your last swarm_wait batches them into one delivery once all settle. Collect replies with swarm_wait.',
  swarm_spawn:
    'Start a sub-agent (another CLI driven by Agent Mesh over ACP) with a brief. The first call creates your swarm in your working directory. Mention-free: the brief itself dispatches the work. ' +
    'Respect the active-worker quota shown by swarm_status (retire one with swarm_retire first). permission cannot exceed your ceiling; use workspace_mode="worktree" for coding workers so they edit an isolated Git worktree. ' +
    'Spawns since your last swarm_wait batch into one delivery by default (wake="each" to get each reply). Then call swarm_wait to collect the result. Depth is limited: your workers may spawn once more.',
});

export const RESUME_TOOL_NAME = 'swarm_resume';

export const RESUME_TOOL_DESCRIPTION =
  'Reconnect to an earlier swarm of this project (ids from swarm_status), e.g. after a restart. Starts no agent: afterwards swarm_post to a member continues its own conversation, and the post result says so explicitly when only a new context was possible. ' +
  'Uncollected replies are delivered by the next swarm_wait; entries marked maybeSeen may repeat, so compare seq.';

export const RESUME_TOOL_SCHEMA = {
  type: 'object' as const,
  properties: { swarm_id: { type: 'string', pattern: '^swarm_[0-9a-f]{16}$' } },
  required: ['swarm_id'] as const,
  additionalProperties: false as const,
};

export function parseWaitInput(args: Record<string, unknown>): SwarmMcpWaitInput {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('swarm_wait arguments must be an object.');
  }
  for (const key of Object.keys(args)) {
    if (key !== 'timeout_seconds') throw new Error(`Unexpected swarm_wait field "${key}".`);
  }
  const raw = args.timeout_seconds;
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    throw new Error('"timeout_seconds" must be a number.');
  }
  return { timeout_seconds: raw };
}

/** Clamps a requested hold to the supported window, in milliseconds. */
export function waitHoldMs(input: SwarmMcpWaitInput): number {
  const seconds = input.timeout_seconds ?? SWARM_WAIT_DEFAULT_SECONDS;
  return Math.round(Math.min(SWARM_WAIT_MAX_SECONDS, Math.max(1, seconds)) * 1000);
}
